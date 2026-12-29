import json
import asyncio
from types import SimpleNamespace

import pytest

from tests.test_compass_workspace_service import workspace, capture
from tests.test_compass_workspace import direction
from careerpilot.compass_workspace import WorkspaceConflictError


class IdeaModel:
    async def generate(self, request):
        data = json.loads(request.messages[-1].content)
        return SimpleNamespace(text=json.dumps({'suggestions': [{
            'title': '工作方式', 'reason': '这些记录都在关注岗位日常',
            'idea_ids': [i['id'] for i in data['ideas']],
            'direction_ids': [d['id'] for d in data['directions']],
            'question': '产品的工作方式是否适合我？',
        }]}))


def service_for(workspace):
    from careerpilot.compass_idea_suggestions import CompassIdeaSuggestionService
    w, p, ideas, memories = workspace
    return CompassIdeaSuggestionService(w, memories, IdeaModel()), w, p, ideas, memories


@pytest.mark.asyncio
async def test_proposal_writes_no_links_or_tasks(workspace):
    s, w, p, ideas, _ = service_for(workspace)
    d = direction(p)
    i = capture(ideas)
    batch = await s.propose('alice', idea_ids=[i.id], request_id='proposal')
    assert batch['status'] == 'ready'
    assert w.store.list_idea_links('alice') == []
    assert p._connection.execute('SELECT count(*) FROM journey_tasks').fetchone()[0] == 0
    assert batch['suggestions'][0]['direction_ids'] == [d['id']]
    assert (await s.propose('alice', idea_ids=[i.id], request_id='proposal'))['id'] == batch['id']


@pytest.mark.asyncio
async def test_confirm_replay_does_not_restore_later_unlink(workspace):
    s, w, p, ideas, _ = service_for(workspace)
    d = direction(p)
    i = capture(ideas)
    batch = await s.propose('alice', idea_ids=[i.id], request_id='p')
    sid = batch['suggestions'][0]['id']
    args = dict(decision='link', direction_id=d['id'], expected_version=1, request_id='accept')
    s.decide('alice', batch['id'], sid, **args)
    w.set_idea_link('alice', i.id, d['id'], linked=False, expected_version=1, request_id='unlink')
    s.decide('alice', batch['id'], sid, **args)
    assert w.store.list_idea_links('alice')[0]['state'] == 'removed'
    assert ideas.get('alice', i.id).stage.value == 'captured'


@pytest.mark.asyncio
async def test_rejected_snapshot_not_suggested_again(workspace):
    s, w, p, ideas, _ = service_for(workspace)
    direction(p)
    i = capture(ideas)
    b = await s.propose('alice', idea_ids=[i.id], request_id='p')
    s.decide('alice', b['id'], b['suggestions'][0]['id'], decision='reject',
             expected_version=1, request_id='reject')
    again = await s.propose('alice', idea_ids=[i.id], request_id='p2')
    assert again['suggestions'] == []


@pytest.mark.asyncio
async def test_read_and_confirm_after_revoke_hide_derived_text(workspace):
    s, w, p, ideas, memories = service_for(workspace)
    d = direction(p)
    i = capture(ideas)
    b = await s.propose('alice', idea_ids=[i.id], request_id='p')
    memories.pause('alice', i.memory_id, expected_version=1)
    assert s.get('alice', b['id'])['suggestions'] == []
    with pytest.raises((LookupError, WorkspaceConflictError)):
        s.decide('alice', b['id'], b['suggestions'][0]['id'], decision='link',
                 direction_id=d['id'], expected_version=1, request_id='bad')
    assert w.store.list_idea_links('alice') == []


@pytest.mark.asyncio
async def test_question_confirm_preserves_sources_without_task(workspace):
    s, w, p, ideas, _ = service_for(workspace)
    d = direction(p)
    i = capture(ideas)
    b = await s.propose('alice', idea_ids=[i.id], request_id='p')
    s.decide('alice', b['id'], b['suggestions'][0]['id'], decision='question',
             direction_id=d['id'], content='我想问的原问题', expected_version=1, request_id='q')
    e = w.store.list_entries('alice', d['id'])[0]
    assert e['content'] == '我想问的原问题'
    assert e['source']['idea_ids'] == [i.id]
    assert p._connection.execute('SELECT count(*) FROM journey_tasks').fetchone()[0] == 0


@pytest.mark.asyncio
async def test_latest_batch_restores_after_service_reopen_and_is_owner_scoped(workspace):
    s, w, p, ideas, memories = service_for(workspace)
    direction(p)
    i = capture(ideas)
    b = await s.propose('alice', idea_ids=[i.id], request_id='persist')
    from careerpilot.compass_idea_suggestions import CompassIdeaSuggestionService
    restored = CompassIdeaSuggestionService(w, memories, IdeaModel())
    assert restored.latest('alice')['id'] == b['id']
    assert restored.latest('bob') is None


@pytest.mark.asyncio
async def test_revocation_during_model_generation_discards_suggestion(workspace):
    s, w, p, ideas, memories = service_for(workspace)
    direction(p)
    i = capture(ideas)
    class RevokingModel(IdeaModel):
        async def generate(self, request):
            memories.pause('alice', i.memory_id, expected_version=1)
            return await super().generate(request)
    s.model = RevokingModel()
    b = await s.propose('alice', idea_ids=[i.id], request_id='revoking')
    assert b['status'] == 'stale'
    assert b['suggestions'] == []


@pytest.mark.asyncio
async def test_two_connections_cannot_confirm_same_suggestion_twice(workspace, tmp_path, monkeypatch):
    from careerpilot.product_store import ProductStore
    from careerpilot.compass_workspace_service import CompassWorkspaceService
    from careerpilot.compass_idea_suggestions import CompassIdeaSuggestionService
    loser, w, p, ideas, memories = service_for(workspace)
    i = capture(ideas)
    batch = await loser.propose('alice', idea_ids=[i.id], request_id='proposal')
    sid = batch['suggestions'][0]['id']
    other = ProductStore(tmp_path / 'p.db')
    winner = CompassIdeaSuggestionService(CompassWorkspaceService(other, ideas, memories), memories, IdeaModel())
    original = loser.row
    raced = False
    def interleave(owner, identifier):
        nonlocal raced
        snapshot = original(owner, identifier)
        if not raced:
            raced = True
            winner.decide(owner, identifier, sid, decision='new_direction', expected_version=1, request_id='winner')
        return snapshot
    monkeypatch.setattr(loser, 'row', interleave)
    try:
        with pytest.raises(WorkspaceConflictError):
            loser.decide('alice', batch['id'], sid, decision='new_direction', expected_version=1, request_id='loser')
        assert len(w.store.list_directions('alice')) == 1
        assert len(w.store.list_idea_links('alice')) == 1
        assert winner.get('alice', batch['id'])['version'] == 2
    finally:
        other.close()


@pytest.mark.asyncio
async def test_cancelled_generation_is_failed_and_new_request_can_retry(workspace):
    s, w, p, ideas, _ = service_for(workspace)
    i = capture(ideas)
    class CancelledModel:
        async def generate(self, request):
            raise asyncio.CancelledError()
    s.model = CancelledModel()
    with pytest.raises(asyncio.CancelledError):
        await s.propose('alice', idea_ids=[i.id], request_id='cancelled')
    assert s.latest('alice')['status'] == 'failed'
    s.model = IdeaModel()
    assert (await s.propose('alice', idea_ids=[i.id], request_id='retry'))['status'] == 'ready'


@pytest.mark.asyncio
async def test_abandoned_generation_expires_without_republishing_late_result(workspace):
    s, w, p, ideas, _ = service_for(workspace)
    i = capture(ideas)
    observed = []
    class ExpiredModel(IdeaModel):
        async def generate(self, request):
            with s.db:
                s.db.execute("UPDATE compass_suggestion_batches SET created_at='2000-01-01T00:00:00+00:00'")
            observed.append(s.latest('alice')['status'])
            return await super().generate(request)
    s.model = ExpiredModel()
    batch = await s.propose('alice', idea_ids=[i.id], request_id='expired')
    assert observed == ['failed']
    assert batch['status'] == 'failed'
    assert batch['suggestions'] == []
