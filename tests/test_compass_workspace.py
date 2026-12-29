import pytest

from careerpilot.product_store import ProductStore


def direction(store, label="产品", request_id="direction-1"):
    return store.create_compass_direction(
        "alice", label=label, reason="想了解实际工作", context={}, request_id=request_id
    )


def test_manual_direction_persists_without_jobs_or_suitability_evidence(tmp_path):
    path = tmp_path / "product.db"
    store = ProductStore(path)
    first = direction(store)
    assert direction(store)["id"] == first["id"]
    assert first["source_kind"] == "manual"
    assert first["status"] == "confirmed"
    assert store.list_collection_jobs("alice", first["id"]) == []
    detail = store.get_compass_direction("alice", first["id"])
    assert detail["branches"] == []
    assert detail["evidence"] == []
    entry = store.compass_workspace.create_entry(
        "alice", first["id"], kind="question", content="工作日常是什么？", request_id="entry-1"
    )
    store.close()
    store = ProductStore(path)
    assert store.compass_workspace.list_entries("alice", first["id"])[0] == entry
    store.close()


def test_direction_and_entry_edits_are_versioned_and_owner_scoped(tmp_path):
    store = ProductStore(tmp_path / "p.db")
    try:
        d = direction(store)
        with pytest.raises(ValueError):
            direction(store, label="设计")
        store.update_compass_direction("alice", d["id"], label="策略产品")
        with pytest.raises(ValueError):
            store.update_compass_direction("alice", d["id"], label="旧编辑", expected_version=1)
        w = store.compass_workspace
        with pytest.raises(LookupError):
            w.create_entry("bob", d["id"], kind="question", content="他人数据", request_id="e")
        e = w.create_entry("alice", d["id"], kind="question", content="原问题", request_id="e")
        assert (
            w.create_entry("alice", d["id"], kind="question", content="原问题", request_id="e")[
                "id"
            ]
            == e["id"]
        )
        updated = w.update_entry(
            "alice", d["id"], e["id"], expected_version=1, content="新问题", resolution="resolved"
        )
        assert updated["version"] == 2
        with pytest.raises(ValueError):
            w.update_entry("alice", d["id"], e["id"], expected_version=1, content="过时内容")
        reopened = w.update_entry("alice", d["id"], e["id"], expected_version=2, resolution="open")
        assert reopened["resolution"] == "open"
        clue = w.create_entry(
            "alice", d["id"], kind="experience", content="做过项目", request_id="clue"
        )
        assert clue["resolution"] is None
        with pytest.raises(ValueError):
            w.update_entry("alice", d["id"], clue["id"], expected_version=1, resolution="resolved")
        store.update_compass_direction("alice", d["id"], status="archived")
        assert len(w.list_entries("alice", d["id"])) == 2
        with pytest.raises(ValueError):
            w.create_entry(
                "alice", d["id"], kind="interest", content="不能写归档方向", request_id="arch"
            )
    finally:
        store.close()


def test_import_unknowns_is_idempotent_and_never_overwrites_edits(tmp_path):
    store = ProductStore(tmp_path / "p.db")
    try:
        d = direction(store)
        thread = store._exploration.create_thread(
            "alice", seed_text="产品", working_question="日常", source_direction_id=d["id"]
        )
        store._connection.execute(
            "INSERT INTO career_evidence VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "alice",
                "old-unknown",
                thread["id"],
                None,
                "unknown",
                "conversation",
                "turn-1",
                "旧问题",
                0.5,
                "pending",
                "active",
                "2026",
                "2026",
            ),
        )
        store._connection.commit()
        w = store.compass_workspace
        assert w.import_legacy_unknowns() == 1
        e = w.list_entries("alice", d["id"])[0]
        assert e["confirmation"] == "pending"
        w.update_entry(
            "alice",
            d["id"],
            e["id"],
            expected_version=1,
            content="用户修订",
            confirmation="confirmed",
        )
        assert w.import_legacy_unknowns() == 0
        assert w.list_entries("alice", d["id"])[0]["content"] == "用户修订"
    finally:
        store.close()
