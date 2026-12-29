import pytest

from careerpilot.memory.ideas import IdeaService, StorageAuthorization
from careerpilot.memory.service import MemoryService
from careerpilot.memory.unified_store import SqliteUnifiedMemoryStore
from careerpilot.product_store import ProductStore
from tests.test_compass_workspace import direction


@pytest.fixture
def workspace(tmp_path):
    from careerpilot.compass_workspace_service import CompassWorkspaceService

    product = ProductStore(tmp_path / "p.db")
    store = SqliteUnifiedMemoryStore(tmp_path / "m.db")
    memories = MemoryService(store)
    ideas = IdeaService(memories)
    service = CompassWorkspaceService(product, ideas, memories)
    yield service, product, ideas, memories
    product.close()
    store.close()


def capture(ideas, text="想了解供应链产品", request_id="idea-1"):
    return ideas.capture_explicit(
        owner_id="alice",
        raw_text=text,
        title=text,
        authorization=StorageAuthorization.GRANTED,
        request_id=request_id,
    )


def test_multidirection_links_preserve_original_and_ignore_late_replay(workspace):
    service, product, ideas, memories = workspace
    a = direction(product)["id"]
    b = direction(product, "设计", "direction-2")["id"]
    idea = capture(ideas)
    assert capture(ideas).id == idea.id
    with pytest.raises(ValueError):
        capture(ideas, "不同内容")
    service.set_idea_link("alice", idea.id, a, linked=True, expected_version=0, request_id="link-a")
    service.set_idea_link("alice", idea.id, b, linked=True, expected_version=0, request_id="link-b")
    inbox = service.list_ideas("alice", filter="linked")
    assert {r["direction_id"] for r in inbox["items"][0]["links"]} == {a, b}
    service.set_idea_link(
        "alice", idea.id, a, linked=False, expected_version=1, request_id="unlink-a"
    )
    replay = service.set_idea_link(
        "alice", idea.id, a, linked=True, expected_version=0, request_id="link-a"
    )
    assert replay["state"] == "removed"
    assert service.get_linked_ideas("alice", a) == []
    assert len(service.get_linked_ideas("alice", b)) == 1
    assert memories.get("alice", idea.memory_id).content == "想了解供应链产品"
    assert ideas.get("alice", idea.id).stage.value == "captured"


def test_revoked_source_cannot_leak_through_linked_ideas(workspace):
    service, product, ideas, memories = workspace
    d = direction(product)["id"]
    idea = capture(ideas)
    with pytest.raises(LookupError):
        service.set_idea_link(
            "bob", idea.id, d, linked=True, expected_version=0, request_id="guess"
        )
    service.set_idea_link("alice", idea.id, d, linked=True, expected_version=0, request_id="link")
    memories.pause("alice", idea.memory_id, expected_version=1)
    assert service.get_linked_ideas("alice", d) == [{"id": idea.id, "availability": "removed"}]
    assert service.list_ideas("alice", filter="linked")["items"] == []
    with pytest.raises(LookupError):
        service.set_idea_link(
            "alice", idea.id, d, linked=True, expected_version=1, request_id="again"
        )
    # Removing a stale reference must remain possible without reading its source.
    assert (
        service.set_idea_link(
            "alice", idea.id, d, linked=False, expected_version=1, request_id="remove"
        )["state"]
        == "removed"
    )


def test_idea_pagination_filters_before_slicing_and_has_no_200_record_cap(workspace):
    service, product, ideas, _ = workspace
    d = direction(product)["id"]
    for index in range(205):
        item = capture(ideas, f"想法 {index}", f"idea-{index}")
        if index < 3:
            service.set_idea_link(
                "alice", item.id, d, linked=True, expected_version=0, request_id=f"link-{index}"
            )
    assert len(service.list_ideas("alice", filter="linked")["items"]) == 3
    last = service.list_ideas("alice", filter="unlinked", offset=200)
    assert len(last["items"]) == 2
    assert last["next_offset"] is None


def test_capture_rolls_back_memory_and_idempotency_on_failure(workspace, monkeypatch):
    _, _, ideas, memories = workspace
    original = ideas._create_or_existing

    def fail(**kwargs):
        raise RuntimeError("storage failure")

    monkeypatch.setattr(ideas, "_create_or_existing", fail)
    with pytest.raises(RuntimeError):
        capture(ideas)
    assert memories.list("alice") == ()
    monkeypatch.setattr(ideas, "_create_or_existing", original)
    assert capture(ideas).id == capture(ideas).id


def test_new_manual_capture_preserves_original_format_and_separate_records(workspace):
    _, _, ideas, memories = workspace
    text = "第一点\n第二点  有两格\nhttps://example.com/a"
    first = capture(ideas, text, "original-1")
    second = capture(ideas, text, "original-2")
    assert memories.get("alice", first.memory_id).content == text
    assert second.id != first.id
    assert capture(ideas, text, "original-1").id == first.id
