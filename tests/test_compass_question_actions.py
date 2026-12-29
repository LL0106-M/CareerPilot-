import pytest
import json
from types import SimpleNamespace

from careerpilot.product_store import ProductStore
from careerpilot.compass_workspace import WorkspaceConflictError
from tests.test_compass_workspace import direction


@pytest.fixture
def actions(tmp_path):
    from careerpilot.compass_question_actions import CompassQuestionActionService
    p = ProductStore(tmp_path / 'p.db')
    d = direction(p)
    q = p.compass_workspace.create_entry('alice', d['id'], kind='question', content='日常工作适合我吗？', request_id='q')
    yield p, d, q, CompassQuestionActionService(p, model=None)
    p.close()


def confirm(s, d, q, request_id='create'):
    return s.confirm('alice', d['id'], q['id'], action='访谈一位从业者', time_budget_minutes=30,
        completion_criteria=['记录三件日常工作'], expected_question_version=1, request_id=request_id)


@pytest.mark.asyncio
async def test_draft_unavailable_model_creates_nothing(actions):
    p, d, q, s = actions
    draft = await s.draft('alice', d['id'], q['id'])
    assert draft['question_id'] == q['id']
    assert draft['model_status'] == 'unavailable'
    assert p._connection.execute('SELECT count(*) FROM journey_tasks').fetchone()[0] == 0


def test_confirm_creates_exactly_one_question_task(actions):
    p, d, q, s = actions
    task = confirm(s, d, q)
    assert task['id'] == confirm(s, d, q)['id']
    assert task['question_id'] == q['id']
    assert p._connection.execute('SELECT count(*) FROM journey_tasks').fetchone()[0] == 1
    assert p.list_collection_jobs('alice') == []


def test_complete_is_fact_not_support_and_retry_is_idempotent(actions):
    p, d, q, s = actions
    task = confirm(s, d, q)
    args = dict(state='已完成', reflection='还需要了解', stance='undecided', expected_version=1, request_id='done')
    assert s.update_task('alice', task['id'], **args)['version'] == 2
    s.update_task('alice', task['id'], **args)
    facts = s.facts('alice', d['id'])
    assert len(facts) == 1 and facts[0]['kind'] == 'fact'
    assert facts[0]['stance'] == 'undecided'
    assert p.compass_workspace.entry('alice', d['id'], q['id'])['resolution'] == 'open'
    with pytest.raises(WorkspaceConflictError):
        p.update_task('alice', task['id'], '进行中', None)
    with pytest.raises(LookupError):
        s.update_task('bob', task['id'], **args)


def test_stale_question_or_update_cannot_overwrite(actions):
    p, d, q, s = actions
    task = confirm(s, d, q)
    p.compass_workspace.update_entry('alice', d['id'], q['id'], expected_version=1, content='修改后的问题')
    with pytest.raises(WorkspaceConflictError):
        confirm(s, d, q, 'new')
    s.update_task('alice', task['id'], state='进行中', reflection=None, stance='undecided', expected_version=1, request_id='start')
    with pytest.raises(WorkspaceConflictError):
        s.update_task('alice', task['id'], state='已完成', reflection=None, stance='continue', expected_version=1, request_id='stale')


def test_lost_version_race_cannot_overwrite_winning_fact(actions, tmp_path, monkeypatch):
    from careerpilot.compass_question_actions import CompassQuestionActionService
    p, d, q, loser = actions
    task = confirm(loser, d, q)
    other = ProductStore(tmp_path / 'p.db')
    winner = CompassQuestionActionService(other, model=None)
    original = loser.task
    raced = False

    def interleave(owner, identifier):
        nonlocal raced
        snapshot = original(owner, identifier)
        if not raced:
            raced = True
            winner.update_task(owner, identifier, state='已完成', reflection='winner',
                               expected_version=1, request_id='winner')
        return snapshot

    monkeypatch.setattr(loser, 'task', interleave)
    try:
        with pytest.raises(WorkspaceConflictError):
            loser.update_task('alice', task['id'], state='已完成', reflection='loser',
                              expected_version=1, request_id='loser')
        assert winner.task('alice', task['id'])['reflection'] == 'winner'
        assert len(winner.facts('alice', d['id'])) == 1
        assert winner.facts('alice', d['id'])[0]['content'].endswith('winner')
    finally:
        other.close()


@pytest.mark.asyncio
@pytest.mark.parametrize('change', ['direction', 'paused_question', 'failure_after_change'])
async def test_draft_rechecks_inputs_even_when_model_fails(actions, change):
    p, d, q, s = actions
    class ChangingModel:
        async def generate(self, request):
            if change == 'paused_question':
                p.compass_workspace.update_entry('alice', d['id'], q['id'], expected_version=1, state='paused')
            else:
                with p._connection:
                    p._connection.execute('UPDATE directions SET label=?,version=version+1 WHERE id=?', ('Nursing', d['id']))
            if change == 'failure_after_change':
                raise RuntimeError('provider unavailable')
            return SimpleNamespace(text=json.dumps(dict(action='Interview a product manager',
                time_budget_minutes=30, completion_criteria=['Learn the work'])) )
    s.model = ChangingModel()
    with pytest.raises(WorkspaceConflictError):
        await s.draft('alice', d['id'], q['id'])
