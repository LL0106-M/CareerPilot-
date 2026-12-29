import pytest
import json
from types import SimpleNamespace

from careerpilot.product_store import ProductStore
from careerpilot.compass_workspace import WorkspaceConflictError


def setup_research(tmp_path):
    from careerpilot.compass_research import CompassResearchService
    product = ProductStore(tmp_path / 'p.db')
    direction = product.create_compass_direction(
        'alice', label='产品', reason='私人顾虑', context={'industry': '能源'}, request_id='d'
    )
    service = CompassResearchService(product, retriever=None, search=None, model=None)
    return product, direction, service


def test_queue_without_target_has_no_journey_side_effect(tmp_path):
    product, d, service = setup_research(tmp_path)
    result = service.queue('alice', d['id'], expected_version=1, request_id='r')
    assert result['job']['status'] == 'queued'
    assert result['snapshot'] is None
    assert product._connection.execute('SELECT count(*) FROM journey_tasks').fetchone()[0] == 0
    assert product.claim_collection_jobs('alice') == []
    product.close()


def test_request_replay_and_changed_payload_conflict(tmp_path):
    product, d, service = setup_research(tmp_path)
    one = service.queue('alice', d['id'], expected_version=1, request_id='r')
    assert service.queue('alice', d['id'], expected_version=1, request_id='r') == one
    with pytest.raises(WorkspaceConflictError):
        service.queue('alice', d['id'], expected_version=2, request_id='r')
    with pytest.raises(LookupError):
        service.get('bob', d['id'])
    with pytest.raises(WorkspaceConflictError):
        service.queue('alice', d['id'], expected_version=0, request_id='new')
    product.close()


def test_expired_lease_can_resume_but_old_token_cannot_finish(tmp_path):
    product, d, service = setup_research(tmp_path)
    service.queue('alice', d['id'], expected_version=1, request_id='r')
    first = service.claim()
    assert first and service.claim() is None
    product._connection.execute('UPDATE knowledge_collection_jobs SET lease_until=0')
    product._connection.commit()
    second = service.claim()
    assert second['lease_token'] != first['lease_token']
    assert not service.finish(first, status='failed', error='old_worker')
    assert service.finish(second, status='failed', error='provider_unavailable')
    assert service.get('alice', d['id'])['job']['last_error'] == 'provider_unavailable'
    product.close()


def test_refresh_keeps_previous_snapshot_and_persists(tmp_path):
    product, d, service = setup_research(tmp_path)
    service.queue('alice', d['id'], expected_version=1, request_id='r')
    job = service.claim()
    assert service.finish(job, status='completed', snapshot={'fragments': [], 'sources': []})
    previous = service.get('alice', d['id'])['snapshot']
    service.queue('alice', d['id'], expected_version=1, request_id='refresh')
    assert service.get('alice', d['id'])['snapshot'] == previous
    product.close()
    from careerpilot.compass_research import CompassResearchService
    product = ProductStore(tmp_path / 'p.db')
    service = CompassResearchService(product, retriever=None, search=None, model=None)
    assert service.get('alice', d['id'])['job']['status'] == 'queued'
    assert service.get('alice', d['id'])['snapshot'] == previous
    product.close()


def test_changed_direction_cannot_publish_old_result(tmp_path):
    product, d, service = setup_research(tmp_path)
    service.queue('alice', d['id'], expected_version=1, request_id='r')
    job = service.claim()
    product.update_compass_direction('alice', d['id'], label='设计')
    assert service.finish(job, status='completed', snapshot={'fragments': [], 'sources': []})
    result = service.get('alice', d['id'])
    assert result['job']['last_error'] == 'stale_input'
    assert result['snapshot'] is None
    product.close()


class Search:
    def __init__(self):
        self.queries = []

    async def search(self, query, **kwargs):
        from careerpilot.search.models import WebSearchResponse, WebSearchSource, SearchStrategy
        self.queries.append(query)
        return WebSearchResponse('不应无来源使用此回答', (
            WebSearchSource('https://example.org/a', '岗位说明', snippet='需要需求分析'),
            WebSearchSource('https://example.org/b', '个人经历', snippet='工作更多是项目协调'),
        ), SearchStrategy.TURBO)


class Model:
    def __init__(self, invalid=False):
        self.invalid = invalid

    async def generate(self, request):
        return SimpleNamespace(text=json.dumps({'fragments': [
            {'theme': 'work', 'content': '需求分析', 'scope': '样本 A',
             'source_refs': ['fake' if self.invalid else 's1'], 'question_ids': [],
             'needs_verification': True, 'conflict_group': '工作差异'},
            {'theme': 'work', 'content': '项目协调', 'scope': '样本 B',
             'source_refs': ['s2'], 'question_ids': [],
             'needs_verification': True, 'conflict_group': '工作差异'},
        ]}))


@pytest.mark.asyncio
async def test_public_query_excludes_private_question_and_keeps_conflicts(tmp_path):
    product, d, service = setup_research(tmp_path)
    q = product.compass_workspace.create_entry('alice', d['id'], kind='question',
        content='私人健康问题', request_id='q')
    service.search, service.model = Search(), Model()
    service.queue('alice', d['id'], question_id=q['id'], expected_version=1, request_id='r')
    assert await service.process_one()
    result = service.get('alice', d['id'])
    assert result['job']['status'] == 'completed'
    assert len(result['snapshot']['content']['fragments']) == 2
    assert result['snapshot']['content']['sources'][0]['access_level'] == 'snippet'
    assert service.search.queries == ['产品 能源 岗位 工作内容 工作方式 要求 进入路径']
    product.close()


@pytest.mark.asyncio
async def test_unknown_citations_rejected_but_sources_remain_partial(tmp_path):
    product, d, service = setup_research(tmp_path)
    service.search, service.model = Search(), Model(invalid=True)
    service.queue('alice', d['id'], expected_version=1, request_id='r')
    await service.process_one()
    result = service.get('alice', d['id'])
    assert result['job']['status'] == 'partial'
    assert result['snapshot']['content']['fragments'] == []
    assert len(result['snapshot']['content']['sources']) == 2
    product.close()


@pytest.mark.asyncio
async def test_unavailable_provider_is_honest_failure(tmp_path):
    product, d, service = setup_research(tmp_path)
    service.queue('alice', d['id'], expected_version=1, request_id='r')
    await service.process_one()
    assert service.get('alice', d['id'])['job']['last_error'] == 'provider_unavailable'
    assert product.compass_workspace.create_entry('alice', d['id'], kind='interest',
        content='仍然可以手动写', request_id='manual')['content'] == '仍然可以手动写'
    product.close()


def test_disabled_private_source_hides_derived_text(tmp_path):
    product, d, service = setup_research(tmp_path)
    service.retriever = SimpleNamespace(_store=SimpleNamespace(list_user_documents=lambda owner: [
        {'id': 'private-doc', 'retrieval_enabled': 0, 'status': 'ready'},
    ]))
    content = service.accessible_content('alice', {
        'sources': [{'id': 's', 'private': True, 'document_id': 'private-doc', 'excerpt': 'private'}],
        'fragments': [{'content': 'private synthesis', 'source_refs': ['s']}],
    })
    assert content['fragments'] == []
    assert content['sources'] == [{'id': 's', 'availability': 'removed'}]
    product.close()
