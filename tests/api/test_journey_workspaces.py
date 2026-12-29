from fastapi.testclient import TestClient

from careerpilot.api.app import create_app
from careerpilot.journey.workspaces import JourneyWorkspaceService
from careerpilot.product_store import ProductStore
from tests.api.auth_helpers import build_auth_service, issue_session
from tests.api.test_directions import OWNER_A, OWNER_B, settings
from tests.journey.test_workspaces import Model


def test_authenticated_future_to_action_roundtrip(tmp_path):
    product = ProductStore(tmp_path / 'product.db')
    auth = build_auth_service(tmp_path / 'auth.db')
    workspace = JourneyWorkspaceService(product, model=Model())
    app = create_app(settings=settings(tmp_path), product_store=product, auth_service=auth,
                     journey_workspace_service=workspace)
    root = '/v1/me/journey-workspaces'
    client = TestClient(app)
    assert client.get(root + '/futures').status_code == 401
    client.cookies.update(issue_session(auth, owner_id=OWNER_A))
    created = client.post(root + '/futures', json={
        'title': '一种未来', 'prompt': '想了解日常', 'assumptions': {}, 'request_id': 'future'})
    assert created.status_code == 201
    b = created.json()
    response = client.post(root + f"/{b['id']}/turns", json={
        'text': '一天如何度过？', 'expected_version': 1, 'request_id': 'turn'})
    assert response.status_code == 200
    b = response.json()
    assert b['turns'][0]['status'] == 'ready'
    d = product.create_compass_direction(OWNER_A, label='产品', reason='', context={}, request_id='dir')
    response = client.post(root + f"/{b['id']}/takeaways", json={
        'turn_id': b['turns'][0]['id'], 'kind': 'action', 'content': '了解真实工作',
        'direction_id': d['id'], 'expected_version': 2, 'request_id': 'take'})
    assert response.status_code == 201
    draft = response.json()
    assert len(client.get(root + '/drafts').json()) == 1
    task = client.post(root + f"/drafts/{draft['id']}/confirm", json={
        'action': '访谈同学', 'question': '具体做什么？', 'time_budget_minutes': 20,
        'completion_criteria': ['记下真实反馈'], 'expected_version': 1, 'request_id': 'confirm'})
    assert task.status_code == 200
    assert client.post(root + f"/actions/{task.json()['id']}").status_code == 200
    assert client.patch(root + f"/{b['id']}/notes", json={'notes': {}, 'expected_version': 1}).status_code == 409
    other = TestClient(app)
    other.cookies.update(issue_session(auth, owner_id=OWNER_B))
    assert other.get(root + f"/{b['id']}").status_code == 404
    assert other.get(root + '/futures').json() == []
    assert other.post(root + f"/actions/{task.json()['id']}").status_code == 404
    product.close()
