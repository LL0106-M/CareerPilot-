from tests.api.test_compass_workspace import setup, create_direction
from tests.api.test_directions import OWNER_B


def test_research_auth_owner_and_persisted_queue(setup):
    factory, _, _ = setup
    client = factory()
    d = create_direction(client)
    path = f'/v1/me/compass/directions/{d}/research'
    assert factory(None).get(path).status_code == 401
    assert factory(OWNER_B).get(path).status_code == 404
    assert client.get(path).json() == {'job': None, 'snapshot': None}
    response = client.post(path, json={'expected_version': 1, 'request_id': 'research'})
    assert response.status_code == 202
    assert factory().get(path).json()['job']['status'] == 'queued'
    assert client.post(path, json={'expected_version': 0, 'request_id': 'stale'}).status_code == 422


def test_question_action_api_roundtrip_and_legacy_conflict(setup):
    factory, _, _ = setup
    client = factory()
    d = create_direction(client)
    q = client.post(f'/v1/me/compass/directions/{d}/entries', json={
        'kind': 'question', 'content': '适合我吗', 'request_id': 'q'}).json()
    response = client.post(f'/v1/me/compass/directions/{d}/entries/{q["id"]}/actions', json={
        'action': '进行一次访谈', 'time_budget_minutes': 30, 'completion_criteria': ['记录日常'],
        'expected_question_version': 1, 'request_id': 'action'})
    assert response.status_code == 201
    task = response.json()
    response = client.patch(f'/v1/me/compass/actions/{task["id"]}', json={
        'state': '已完成', 'expected_version': 1, 'request_id': 'done'})
    assert response.status_code == 200
    assert response.json()['stance'] == 'undecided'
    workspace = client.get(f'/v1/me/compass/directions/{d}/workspace').json()
    assert workspace['action_facts']['items'][0]['question_id'] == q['id']
