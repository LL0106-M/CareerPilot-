import sqlite3

import pytest
from fastapi.testclient import TestClient

from careerpilot.api.app import create_app
from careerpilot.memory.ideas import IdeaService
from careerpilot.memory.service import MemoryService
from careerpilot.memory.unified_store import SqliteUnifiedMemoryStore
from careerpilot.product_store import ProductStore
from tests.api.auth_helpers import build_auth_service, issue_session
from tests.api.test_directions import OWNER_A, OWNER_B, settings


@pytest.fixture
def setup(tmp_path):
    product = ProductStore(tmp_path / "product.db")
    memory = SqliteUnifiedMemoryStore(tmp_path / "memory.db")
    memories = MemoryService(memory)
    ideas = IdeaService(memories)
    auth = build_auth_service(tmp_path / "auth.db")

    def client_for(owner=OWNER_A):
        client = TestClient(
            create_app(
                settings=settings(tmp_path),
                product_store=product,
                memory_service=memories,
                idea_service=ideas,
                auth_service=auth,
            )
        )
        if owner:
            client.cookies.update(issue_session(auth, owner_id=owner))
        return client

    yield client_for, product, ideas
    product.close()
    memory.close()


def create_direction(client):
    response = client.post(
        "/v1/me/compass/directions", json={"label": "产品", "request_id": "create-direction"}
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_workspace_real_api_roundtrip_and_legacy_compatibility(setup):
    factory, product, _ = setup
    client = factory()
    d = create_direction(client)
    path = f"/v1/me/compass/directions/{d}"
    replay = client.post(
        "/v1/me/compass/directions", json={"label": "产品", "request_id": "create-direction"}
    )
    assert replay.status_code == 200
    assert replay.json()["id"] == d
    entry = client.post(
        f"{path}/entries",
        json={"kind": "question", "content": "工作日常是什么？", "request_id": "entry"},
    )
    assert entry.status_code == 201
    idea_body = {
        "raw_text": "想了解供应链",
        "title": "供应链",
        "authorization": "granted",
        "request_id": "idea",
    }
    idea = client.post("/v1/me/ideas", json=idea_body)
    assert idea.status_code == 201
    idea_id = idea.json()["id"]
    assert client.post("/v1/me/ideas", json=idea_body).json()["id"] == idea_id
    link = f"/v1/me/ideas/{idea_id}/directions/{d}"
    assert client.put(link, json={"expected_version": 0, "request_id": "link"}).status_code == 200
    reloaded = factory().get(f"{path}/workspace")
    assert reloaded.status_code == 200
    assert reloaded.json()["entries"]["items"][0]["content"] == "工作日常是什么？"
    assert reloaded.json()["linked_ideas"]["items"][0]["raw_text"] == "想了解供应链"
    assert reloaded.json()["role_info"] == {"status": "ready", "items": []}
    assert client.get("/v1/me/compass/workspace").json()["directions"][0]["id"] == d
    assert client.get(path).status_code == 200
    assert client.get("/v1/me/compass").status_code == 200
    assert client.patch(path, json={"label": "策略产品"}).status_code == 200
    assert client.patch(path, json={"label": "过时编辑", "expected_version": 1}).status_code == 409
    assert (
        client.delete(link, params={"expected_version": 1, "request_id": "unlink"}).status_code
        == 200
    )
    assert client.get("/v1/me/compass/ideas?filter=unlinked").json()["items"][0]["id"] == idea_id
    assert product.list_collection_jobs(OWNER_A, d) == []


def test_workspace_api_validation_auth_and_archival(setup):
    factory, _, _ = setup
    client = factory()
    assert factory(None).get("/v1/me/compass/workspace").status_code == 401
    assert (
        client.post(
            "/v1/me/compass/directions",
            json={"label": "产品", "request_id": "id", "owner_id": OWNER_B},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/me/compass/directions", json={"label": "   ", "request_id": "id"}
        ).status_code
        == 422
    )
    d = create_direction(client)
    path = f"/v1/me/compass/directions/{d}"
    assert factory(OWNER_B).get(f"{path}/workspace").status_code == 404
    assert (
        factory(OWNER_B)
        .post(f"{path}/entries", json={"kind": "question", "content": "盗写", "request_id": "id"})
        .status_code
        == 404
    )
    assert client.patch(path, json={"status": "archived", "expected_version": 1}).status_code == 200
    assert client.get(f"{path}/workspace").status_code == 200
    assert (
        client.post(
            f"{path}/entries",
            json={"kind": "question", "content": "归档不能写", "request_id": "id"},
        ).status_code
        == 409
    )


def test_workspace_section_failure_is_not_an_empty_success(setup, monkeypatch):
    factory, _, ideas = setup
    client = factory()
    d = create_direction(client)

    def fail(*args, **kwargs):
        raise sqlite3.OperationalError("private database path")

    monkeypatch.setattr(ideas, "get", fail)
    # No linked ideas means no memory read. Force only the linked section to fail.
    from careerpilot.compass_workspace_service import CompassWorkspaceService

    monkeypatch.setattr(CompassWorkspaceService, "get_linked_ideas", fail)
    result = client.get(f"/v1/me/compass/directions/{d}/workspace").json()
    assert result["entries"]["status"] == "ready"
    assert result["linked_ideas"]["status"] == "error"
    assert "private database path" not in str(result)
