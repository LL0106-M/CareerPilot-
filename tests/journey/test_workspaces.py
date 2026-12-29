import asyncio
import json
from types import SimpleNamespace

import pytest

from careerpilot.product_store import ProductStore
from careerpilot.compass_workspace import WorkspaceConflictError


class Model:
    def __init__(self):
        self.inputs = []

    async def generate(self, request):
        data = json.loads(request.messages[-1].content)
        self.inputs.append(data)
        return SimpleNamespace(text=json.dumps({
            'reply': '在这个假设中，我们可以讨论工作节奏，而不是预测结果。',
            'daily_life': ['可能需要协调不同团队'], 'tradeoffs': ['成长与可支配时间的取舍'],
            'unknowns': ['具体团队的工作方式'],
            'source_refs': [s['id'] for s in data.get('sources', [])],
        }))


@pytest.fixture
def setup(tmp_path):
    from careerpilot.journey.workspaces import JourneyWorkspaceService
    product = ProductStore(tmp_path / 'product.db')
    model = Model()
    service = JourneyWorkspaceService(product, model=model)
    yield service, product, model
    product.close()


def future(service, **changes):
    return service.create_future('alice', title='产品的一种未来', prompt='我想了解工作节奏',
        assumptions={'horizon': '两年后', 'city': '上海'}, request_id='create', **changes)


def test_task_free_future_persists_and_fork_does_not_rewrite_parent(setup, tmp_path):
    from careerpilot.journey.workspaces import JourneyWorkspaceService
    s, p, _ = setup
    parent = future(s)
    child = s.create_future('alice', title='另一种未来', prompt='如果换个城市',
        assumptions={'city': '杭州'}, parent_id=parent['id'], request_id='fork')
    reopened = ProductStore(tmp_path / 'product.db')
    try:
        restored = JourneyWorkspaceService(reopened, model=None)
        assert restored.get('alice', parent['id'])['assumptions']['city'] == '上海'
        assert restored.get('alice', child['id'])['parent_id'] == parent['id']
        assert len(restored.list_futures('alice')) == 2
        assert restored.list_futures('bob') == []
        assert p._connection.execute('SELECT COUNT(*) FROM journey_tasks').fetchone()[0] == 0
        with pytest.raises(LookupError):
            restored.get('bob', parent['id'])
    finally:
        reopened.close()


@pytest.mark.asyncio
async def test_send_is_durable_idempotent_and_branch_scoped(setup):
    s, p, model = setup
    b = future(s)
    result = await s.send('alice', b['id'], text='平常的一天如何度过？', expected_version=1, request_id='turn')
    assert result['turns'][0]['status'] == 'ready'
    assert result['turns'][0]['response']['tradeoffs'] == ['成长与可支配时间的取舍']
    replay = await s.send('alice', b['id'], text='平常的一天如何度过？', expected_version=1, request_id='turn')
    assert len(replay['turns']) == 1 and len(model.inputs) == 1
    with pytest.raises(WorkspaceConflictError):
        await s.send('alice', b['id'], text='旧版本不能覆盖', expected_version=1, request_id='stale')
    other = s.create_future('alice', title='另一条路', prompt='不一样的问题', assumptions={}, request_id='other')
    await s.send('alice', other['id'], text='聊另一条路', expected_version=1, request_id='other-turn')
    assert model.inputs[-1]['history'] == []
    assert p._connection.execute('SELECT COUNT(*) FROM compass_entries').fetchone()[0] == 0


@pytest.mark.asyncio
async def test_failed_turn_retries_without_duplicate_user_message(setup):
    s, _, model = setup
    b = future(s)
    s.model = None
    failed = await s.send('alice', b['id'], text='保留我的问题', expected_version=1, request_id='turn')
    assert failed['turns'][0]['status'] == 'failed'
    s.model = model
    retried = await s.send('alice', b['id'], text='保留我的问题', expected_version=failed['version'], request_id='turn')
    assert len(retried['turns']) == 1
    assert retried['turns'][0]['status'] == 'ready'


@pytest.mark.asyncio
async def test_cancelled_and_expired_generation_cannot_publish_late_result(setup):
    s, _, _ = setup
    b = future(s)
    class Interrupted:
        async def generate(self, request):
            raise asyncio.CancelledError()
    s.model = Interrupted()
    with pytest.raises(asyncio.CancelledError):
        await s.send('alice', b['id'], text='取消请求', expected_version=1, request_id='cancel')
    assert s.get('alice', b['id'])['turns'][0]['status'] == 'failed'
    observed = []
    class Expired(Model):
        async def generate(self, request):
            with s.db:
                s.db.execute("UPDATE journey_workspace_turns SET lease_until='2000-01-01T00:00:00+00:00'")
            observed.append(s.get('alice', b['id'])['turns'][-1]['status'])
            return await super().generate(request)
    s.model = Expired()
    result = await s.send('alice', b['id'], text='迟到请求', expected_version=2, request_id='late')
    assert observed == ['failed']
    assert result['turns'][-1]['status'] == 'failed'


@pytest.mark.asyncio
async def test_sources_are_opt_in_and_revocation_hides_derived_history(setup):
    from tests.test_compass_workspace import direction
    s, p, model = setup
    d = direction(p)
    class Research:
        removed = False
        def get(self, owner, identifier):
            return {'snapshot': {'id': 'snapshot', 'content': {'sources': [
                {'id': 's1', 'title': '资料', 'excerpt': '合成测试材料', 'private': True, 'document_id': 'doc'}]}}}
        def accessible_content(self, owner, content):
            return {**content, 'source_removed': self.removed}
    s.research = Research()
    b = future(s, direction_id=d['id'])
    first = await s.send('alice', b['id'], text='先聊假设', expected_version=1, request_id='t1')
    assert model.inputs[-1]['sources'] == []
    second = await s.send('alice', b['id'], text='参考资料', expected_version=first['version'], request_id='t2', use_sources=True)
    assert model.inputs[-1]['sources'][0]['excerpt'] == '合成测试材料'
    s.research.removed = True
    assert s.get('alice', b['id'])['turns'][1]['status'] == 'source_removed'
    third = await s.send('alice', b['id'], text='继续讨论', expected_version=second['version'], request_id='t3')
    assert len(model.inputs[-1]['history']) == 1
    assert third['turns'][-1]['status'] == 'ready'


def test_notes_conflict_keeps_saved_work(setup):
    s, _, _ = setup
    b = future(s)
    updated = s.update_notes('alice', b['id'], notes={'draft': '我的材料', 'blocker': '时间不足'}, expected_version=1)
    assert updated['notes']['draft'] == '我的材料'
    with pytest.raises(WorkspaceConflictError):
        s.update_notes('alice', b['id'], notes={'draft': '旧编辑'}, expected_version=1)
    assert s.get('alice', b['id'])['notes']['draft'] == '我的材料'


@pytest.mark.asyncio
async def test_retry_exposes_source_choice_and_does_not_drop_history_provenance(setup):
    from tests.test_compass_workspace import direction
    s, p, model = setup
    d = direction(p)
    class Research:
        snapshot = 0
        def get(self, owner, identifier):
            self.snapshot += 1
            return {'snapshot': {'id': str(self.snapshot), 'content': {'sources': [
                {'id': str(i), 'excerpt': 'synthetic', 'private': True, 'document_id': str(i)}
                for i in range(8)]}}}
        def accessible_content(self, owner, content):
            return content
    s.research = Research()
    b = future(s, direction_id=d['id'])
    one = await s.send('alice', b['id'], text='first', expected_version=1, request_id='s1', use_sources=True)
    two = await s.send('alice', b['id'], text='second', expected_version=2, request_id='s2', use_sources=True)
    assert two['turns'][-1]['use_sources'] == 1
    # If an old reply is included, ALL of its provenance must be retained.
    if model.inputs[-1]['history']:
        assert {x['id'] for x in one['turns'][0]['sources']} <= {x['id'] for x in two['turns'][-1]['sources']}
    assert any(x['id'].startswith('2:') for x in two['turns'][-1]['sources'])


@pytest.mark.asyncio
async def test_concurrent_send_has_one_claim_and_task_change_invalidates_reply(setup):
    s, p, _ = setup
    from tests.test_compass_workspace import direction
    from careerpilot.compass_question_actions import CompassQuestionActionService
    d = direction(p)
    q = p.compass_workspace.create_entry('alice', d['id'], kind='question', content='协作日常', request_id='q')
    task = CompassQuestionActionService(p, model=None).confirm('alice', d['id'], q['id'],
        action='访谈同学', time_budget_minutes=30, completion_criteria=['记下发现'], expected_question_version=1, request_id='task')
    b = s.action_workspace('alice', task['id'])
    with s.db:
        s.db.execute("UPDATE journey_tasks SET title='新的任务标题',version=version+1 WHERE id=?", (task['id'],))
    entered, release = asyncio.Event(), asyncio.Event()
    class Paused(Model):
        async def generate(self, request):
            entered.set()
            await release.wait()
            return await super().generate(request)
    s.model = Paused()
    running = asyncio.create_task(s.send('alice', b['id'], text='帮我准备', expected_version=1, request_id='t'))
    await entered.wait()
    replay = await s.send('alice', b['id'], text='帮我准备', expected_version=1, request_id='t')
    assert replay['turns'][0]['status'] == 'pending'
    with pytest.raises(WorkspaceConflictError):
        await s.send('alice', b['id'], text='另一个请求', expected_version=2, request_id='other')
    with s.db:
        s.db.execute("UPDATE journey_tasks SET state='已完成',version=version+1 WHERE id=?", (task['id'],))
    release.set()
    result = await running
    assert s.model.inputs[0]['task']['title'] == '新的任务标题'
    assert result['turns'][0]['status'] == 'failed'
    assert result['turns'][0]['error'] == 'inputs_changed'


@pytest.mark.asyncio
async def test_revoked_failed_turn_stays_retryable_without_exposing_sources(setup):
    from tests.test_compass_workspace import direction
    s, p, model = setup
    d = direction(p)
    class Research:
        removed = False
        def get(self, owner, identifier):
            return {'snapshot': {'id': 'snapshot', 'content': {'sources': [] if self.removed else [
                {'id': 'private', 'excerpt': 'synthetic private source', 'private': True, 'document_id': 'doc'}]}}}
        def accessible_content(self, owner, content):
            return {**content, 'source_removed': self.removed}
    research = Research()
    s.research = research
    class Revoking(Model):
        async def generate(self, request):
            research.removed = True
            return await super().generate(request)
    s.model = Revoking()
    b = future(s, direction_id=d['id'])
    failed = await s.send('alice', b['id'], text='参考资料', expected_version=1, request_id='revoked', use_sources=True)
    assert failed['turns'][0]['status'] == 'failed'
    assert failed['turns'][0]['sources'] == []
    assert failed['turns'][0]['response'] == {}
    assert failed['turns'][0]['error'] == 'source_removed'
    s.model = model
    retried = await s.send('alice', b['id'], text='参考资料', expected_version=2, request_id='revoked', use_sources=True)
    assert len(retried['turns']) == 1
    assert retried['turns'][0]['status'] == 'ready'
    assert model.inputs[-1]['sources'] == []
