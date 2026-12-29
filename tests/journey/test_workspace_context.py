import pytest

from careerpilot.journey.workspaces import JourneyWorkspaceService
from careerpilot.memory.models import MemoryType
from careerpilot.memory.service import MemoryService
from careerpilot.memory.unified_store import SqliteUnifiedMemoryStore
from careerpilot.product_store import ProductStore
from careerpilot.compass_question_actions import CompassQuestionActionService
from tests.journey.test_workspaces import Model
from tests.test_compass_workspace import direction


@pytest.mark.asyncio
async def test_workspace_context_is_opt_in_owner_scoped_and_revocable(tmp_path):
    product = ProductStore(tmp_path / 'product.db')
    memory = MemoryService(SqliteUnifiedMemoryStore(tmp_path / 'memory.db'))
    model = Model()
    service = JourneyWorkspaceService(product, model=model, memory=memory)
    record = memory.create_explicit(owner_id='alice', memory_type=MemoryType.PREFERENCE, content='产品工作需要保留自主时间')
    memory.create_explicit(owner_id='bob', memory_type=MemoryType.PREFERENCE, content='产品工作另一个人的秘密')
    d = direction(product)
    q = product.compass_workspace.create_entry('alice', d['id'], kind='question', content='产品工作怎样协作', request_id='q')
    task = CompassQuestionActionService(product, model=None).confirm('alice', d['id'], q['id'], action='访谈产品同学', time_budget_minutes=30, completion_criteria=['记录两个发现'], expected_question_version=1, request_id='task')
    workspace = service.action_workspace('alice', task['id'])
    first = await service.send('alice', workspace['id'], text='产品工作', expected_version=1, request_id='one')
    # Previously persisted request fingerprints remain replayable after opt-in was added.
    assert product.compass_workspace.replay('alice', 'one', dict(op='workspace_turn', workspace=workspace['id'], text='产品工作', use_sources=False)) == first['turns'][0]['id']
    assert not any(source.get('context_kind') for source in model.inputs[-1]['sources'])
    assert model.inputs[-1]['task']['criteria'] == ['记录两个发现']
    assert model.inputs[-1]['task']['due'] == '30 分钟'
    second = await service.send('alice', workspace['id'], text='产品工作', expected_version=first['version'], request_id='two', use_personal_context=True)
    sources = model.inputs[-1]['sources']
    assert any(s['excerpt'] == record.content for s in sources)
    assert any(s['excerpt'] == '产品工作怎样协作' for s in sources)
    assert not any('秘密' in s['excerpt'] for s in sources)
    assert second['turns'][-1]['status'] == 'ready'
    await service.send('alice', workspace['id'], text='不带个人背景继续', expected_version=second['version'], request_id='opt-out')
    assert model.inputs[-1]['sources'] == []
    assert len(model.inputs[-1]['history']) == 1
    memory.pause('alice', record.id, expected_version=record.version)
    assert service.get('alice', workspace['id'])['turns'][1]['status'] == 'source_removed'
    product.close()


@pytest.mark.asyncio
async def test_research_opt_out_excludes_derived_history(tmp_path):
    from types import SimpleNamespace
    product = ProductStore(tmp_path / 'research.db')
    model = Model()
    research = SimpleNamespace(
        get=lambda *_: {'snapshot': {'id': 'snap', 'content': {'sources': [{'id': 's', 'excerpt': 'synthetic role data'}]}}},
        accessible_content=lambda owner, content: content,
    )
    service = JourneyWorkspaceService(product, model=model, research=research)
    d = direction(product)
    w = service.create_future('alice', title='方向', prompt='了解日常', assumptions={}, direction_id=d['id'], request_id='create')
    first = await service.send('alice', w['id'], text='参考岗位资料', expected_version=1, request_id='one', use_sources=True)
    assert model.inputs[-1]['sources']
    await service.send('alice', w['id'], text='只聊假设', expected_version=first['version'], request_id='two', use_sources=False)
    assert model.inputs[-1]['sources'] == []
    assert model.inputs[-1]['history'] == []
    product.close()
