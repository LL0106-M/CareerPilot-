import pytest

from tests.journey.test_workspaces import setup, future
from tests.test_compass_workspace import direction
from careerpilot.compass_workspace import WorkspaceConflictError


async def ready(s):
    b = future(s)
    return await s.send('alice', b['id'], text='我的取舍', expected_version=1, request_id='turn')


@pytest.mark.asyncio
async def test_action_takeaway_keeps_action_provenance(setup):
    from careerpilot.journey.workspace_takeaways import WorkspaceTakeaways
    from careerpilot.compass_question_actions import CompassQuestionActionService
    s, p, _ = setup
    d = direction(p)
    q = p.compass_workspace.create_entry('alice', d['id'], kind='question', content='工作节奏', request_id='q')
    task = CompassQuestionActionService(p, model=None).confirm('alice', d['id'], q['id'], action='访谈', time_budget_minutes=30, completion_criteria=['记录发现'], expected_question_version=1, request_id='task')
    w = s.action_workspace('alice', task['id'])
    b = await s.send('alice', w['id'], text='再了解一下', expected_version=1, request_id='turn')
    item = takeaway(WorkspaceTakeaways(s), b, d)
    assert p.compass_workspace.entry('alice', d['id'], item['result_id'])['source']['kind'] == 'action_takeaway'
    draft = takeaway(WorkspaceTakeaways(s), b, d, kind='action', request_id='draft')
    assert confirm(WorkspaceTakeaways(s), draft)['created_via'] == 'action_workspace'


def takeaway(service, b, d, kind='question', request_id='take'):
    return service.create('alice', b['id'], turn_id=b['turns'][0]['id'], kind=kind,
        content='我想了解团队协作', direction_id=d['id'], expected_version=b['version'], request_id=request_id)


def confirm(service, draft, **overrides):
    args = dict(action='访谈一位产品经理', question='团队如何协作？', time_budget_minutes=30,
        completion_criteria=['记下两个协作过程'], expected_version=draft['version'], request_id='confirm')
    args.update(overrides)
    return service.confirm('alice', draft['id'], **args)


@pytest.mark.asyncio
async def test_only_confirmed_takeaways_create_canonical_entries_with_provenance(setup):
    from careerpilot.journey.workspace_takeaways import WorkspaceTakeaways
    s, p, _ = setup
    t = WorkspaceTakeaways(s)
    b, d = await ready(s), direction(p)
    assert s.db.execute('SELECT COUNT(*) FROM compass_entries').fetchone()[0] == 0
    item = takeaway(t, b, d)
    entry = p.compass_workspace.entry('alice', d['id'], item['result_id'])
    assert entry['kind'] == 'question'
    assert entry['source']['workspace_id'] == b['id']
    assert takeaway(t, b, d)['id'] == item['id']
    with pytest.raises(LookupError):
        t.create('bob', b['id'], turn_id=b['turns'][0]['id'], kind='interest', content='x',
            direction_id=d['id'], expected_version=b['version'], request_id='steal')


@pytest.mark.asyncio
async def test_draft_is_not_task_and_confirmation_is_atomic_idempotent_and_editable(setup):
    from careerpilot.journey.workspace_takeaways import WorkspaceTakeaways
    s, p, _ = setup
    t = WorkspaceTakeaways(s)
    b, d = await ready(s), direction(p)
    draft = takeaway(t, b, d, kind='action')
    assert t.drafts('bob') == []
    assert t.drafts('alice')[0]['id'] == draft['id']
    assert s.db.execute('SELECT COUNT(*) FROM journey_tasks').fetchone()[0] == 0
    assert s.db.execute('SELECT COUNT(*) FROM compass_entries').fetchone()[0] == 0
    task = confirm(t, draft)
    assert task['title'] == '访谈一位产品经理'
    assert task['why'] == '团队如何协作？'
    assert task['question_id']
    assert confirm(t, draft)['id'] == task['id']
    with pytest.raises(WorkspaceConflictError):
        confirm(t, draft, request_id='duplicate')
    assert s.db.execute('SELECT COUNT(*) FROM journey_tasks').fetchone()[0] == 1


@pytest.mark.asyncio
async def test_stale_and_archived_directions_do_not_receive_takeaways(setup):
    from careerpilot.journey.workspace_takeaways import WorkspaceTakeaways
    s, p, _ = setup
    t = WorkspaceTakeaways(s)
    b, d = await ready(s), direction(p)
    draft = takeaway(t, b, d, kind='action')
    s.update_notes('alice', b['id'], notes={'draft': 'changed'}, expected_version=b['version'])
    with pytest.raises(WorkspaceConflictError):
        takeaway(t, b, d, request_id='stale')
    with s.db:
        s.db.execute("UPDATE directions SET status='archived',version=version+1 WHERE id=?", (d['id'],))
    with pytest.raises((WorkspaceConflictError, ValueError)):
        confirm(t, draft)
    assert s.db.execute('SELECT COUNT(*) FROM journey_tasks').fetchone()[0] == 0
