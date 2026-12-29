import json
import sqlite3

from careerpilot.product_store import ProductStore


def test_new_owner_starts_with_empty_product_state(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        dashboard = store.dashboard("owner-1")

        assert dashboard == {
            "hypotheses": [],
            "journey": [],
            "memories": [],
            "dreaming": [],
            "directions": [],
            "direction_signals": [],
            "journeys": [],
            "collection_jobs": [],
            "compass_update_batches": [],
            "direction_branches": [],
            "career_profile": [],
            "direction_evidence": [],
            "exploration_views": [],
            "direction_summaries": [],
            "journey_branches": [],
        }
        assert store.decide_hypothesis("owner-1", "hyp-001", "confirm") is False
        assert store.create_verification_task("owner-1", "hyp-001") is None
        assert store.update_task("owner-1", "task-001", "已完成", None) is False
    finally:
        store.close()


def test_canonical_conversation_turn_is_idempotent_and_owner_scoped(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        first = store.record_conversation_turn(
            "owner-1",
            "conversation-1",
            "我想继续看看开发",
            "我们可以先拆开看看。",
            turn_id="run-1",
            page_context={"page": "compass", "path": "/compass"},
            support_mode="explore",
            primary_intent="career_exploration",
        )
        repeated = store.record_conversation_turn(
            "owner-1",
            "conversation-1",
            "我想继续看看开发",
            "我们可以先拆开看看。",
            turn_id="run-1",
            page_context={"page": "compass", "path": "/compass"},
            support_mode="explore",
            primary_intent="career_exploration",
        )

        assert repeated == first
        assert first["id"] == "run-1"
        assert first["page_context"] == {"page": "compass", "path": "/compass"}
        assert first["support_mode"] == "explore"
        assert first["primary_intent"] == "career_exploration"
        assert store.get_conversation_turn("owner-1", "run-1") == first
        assert store.get_conversation_turn("owner-2", "run-1") is None
        assert store.list_conversations("owner-1")[0]["message_count"] == 2
    finally:
        store.close()


def test_existing_conversation_database_migrates_additively(tmp_path) -> None:
    path = tmp_path / "legacy-product.db"
    connection = sqlite3.connect(path)
    connection.executescript(
        """
        CREATE TABLE conversations (
            owner_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
            PRIMARY KEY(owner_id, id)
        );
        CREATE TABLE conversation_messages (
            sequence INTEGER PRIMARY KEY AUTOINCREMENT,
            owner_id TEXT NOT NULL, conversation_id TEXT NOT NULL,
            role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
        );
        INSERT INTO conversations VALUES (
            'owner-1','legacy-thread','旧对话','2026-01-01','2026-01-01'
        );
        INSERT INTO conversation_messages
            (owner_id,conversation_id,role,content,created_at)
        VALUES ('owner-1','legacy-thread','user','旧消息','2026-01-01');
        """
    )
    connection.commit()
    connection.close()

    store = ProductStore(path)
    try:
        assert store.get_conversation("owner-1", "legacy-thread")["messages"] == [
            {"role": "user", "content": "旧消息"}
        ]
        created = store.record_conversation_turn(
            "owner-1",
            "legacy-thread",
            "继续聊",
            "可以。",
            turn_id="run-after-migration",
        )
        assert created["id"] == "run-after-migration"
        assert len(store.get_conversation("owner-1", "legacy-thread")["messages"]) == 3
    finally:
        store.close()


def test_journey_event_keeps_calendar_fields_owner_scoped(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        event = store.create_journey_event(
            "owner-1",
            title="腾讯产品二面",
            start_at="2026-10-30T15:00:00+08:00",
            end_at="2026-10-30T16:00:00+08:00",
            reminder_minutes=30,
            meeting_url="https://meeting.tencent.com/dm/abc",
            notes="准备三个项目案例",
            created_via="manual",
        )

        assert event["due"] == "2026-10-30"
        assert event["start_at"] == "2026-10-30T15:00:00+08:00"
        assert event["reminder_minutes"] == 30
        assert event["meeting_url"] == "https://meeting.tencent.com/dm/abc"
        assert event["created_via"] == "manual"
        assert store.dashboard("owner-1")["journey"] == [event]
        assert store.dashboard("owner-2")["journey"] == []
    finally:
        store.close()


def test_confirmed_direction_queues_jobs_but_waits_for_user_to_start_journey(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.record_direction_signal(
            "owner-1",
            source_run_id="run-1",
            label="新能源产品经理",
            explicitness="explicit",
            source_quote="我想申请新能源产品经理",
            reason="用户明确表达申请意图",
            confidence=0.95,
        )

        dashboard = store.dashboard("owner-1")

        assert dashboard["journeys"] == []
        assert dashboard["journey"] == []
        assert [job["purpose"] for job in dashboard["collection_jobs"]] == [
            "job_opportunity"
        ]
        assert dashboard["collection_jobs"][0]["query"] == "新能源产品经理"
        assert dashboard["collection_jobs"][0]["status"] == "queued"
    finally:
        store.close()


def test_collection_jobs_can_be_claimed_and_completed_without_crossing_owners(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        for owner in ("owner-1", "owner-2"):
            store.record_direction_signal(
                owner,
                source_run_id=f"run-{owner}",
                label="AI 产品经理",
                explicitness="explicit",
                source_quote="我想申请 AI 产品经理",
                reason="用户明确表达申请意图",
                confidence=0.95,
            )

        claimed = store.claim_collection_jobs("owner-1", purpose="job_opportunity")

        assert len(claimed) == 1
        assert claimed[0]["status"] == "collecting"
        assert claimed[0]["attempts"] == 1
        assert store.claim_collection_jobs("owner-1", purpose="job_opportunity") == []
        assert store.list_collection_jobs("owner-2")[0]["status"] == "queued"

        store.finish_collection_job(
            "owner-1", str(claimed[0]["id"]), status="completed", result_count=3
        )
        completed = store.list_collection_jobs("owner-1")[0]
        assert completed["status"] == "completed"
        assert completed["result_count"] == 3
        assert completed["last_error"] is None
    finally:
        store.close()


def test_start_direction_journey_is_owner_scoped_idempotent_and_enqueues_preparation(
    tmp_path,
) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.record_direction_signal(
            "owner-1",
            source_run_id="run-1",
            label="新能源产品经理",
            explicitness="explicit",
            source_quote="我想申请新能源产品经理",
            reason="用户明确表达申请意图",
            confidence=0.95,
        )
        direction = store.list_directions("owner-1")[0]

        assert store.start_direction_journey("owner-2", str(direction["id"])) is None
        started = store.start_direction_journey("owner-1", str(direction["id"]))
        repeated = store.start_direction_journey("owner-1", str(direction["id"]))

        assert started is not None
        assert repeated == started
        assert started["journey"]["title"] == "新能源产品经理"
        assert started["journey"]["direction_id"] == direction["id"]
        assert [task["step_kind"] for task in started["tasks"]] == [
            "role_profile",
            "interview_archive",
            "learning_resource",
        ]
        assert [job["purpose"] for job in started["collection_jobs"]] == [
            "job_opportunity",
            "interview_archive",
            "learning_resource",
        ]
        assert len(store.dashboard("owner-1")["journeys"]) == 1
        assert len(store.dashboard("owner-1")["journey"]) == 3
        assert store.dashboard("owner-2")["journeys"] == []
    finally:
        store.close()


def test_compass_update_batch_creates_one_direction_and_target_branch(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        result = store.commit_compass_update(
            "owner-1",
            run_id="run-branch-1",
            conversation_id="thread-1",
            label="AI 产品经理",
            explicitness="explicit",
            source_quote="我想看腾讯混元的 AI 产品经理，最好在深圳",
            reason="用户明确给出目标",
            confidence=0.98,
            signal_kind="direction",
            company="腾讯",
            business="混元",
            role="AI 产品经理",
            location="深圳",
            constraints=(),
        )
        repeated = store.commit_compass_update(
            "owner-1",
            run_id="run-branch-1",
            conversation_id="thread-1",
            label="AI 产品经理",
            explicitness="explicit",
            source_quote="我想看腾讯混元的 AI 产品经理，最好在深圳",
            reason="用户明确给出目标",
            confidence=0.98,
            signal_kind="direction",
            company="腾讯",
            business="混元",
            role="AI 产品经理",
            location="深圳",
            constraints=(),
        )

        dashboard = store.dashboard("owner-1")
        assert repeated == result
        assert len(dashboard["directions"]) == 1
        assert dashboard["direction_branches"][0]["company"] == "腾讯"
        assert dashboard["direction_branches"][0]["business"] == "混元"
        assert dashboard["direction_branches"][0]["location"] == "深圳"
        assert [item["kind"] for item in result["items"]] == [
            "direction", "company", "business", "role", "location"
        ]
    finally:
        store.close()


def test_target_only_update_uses_conversation_bound_direction(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.commit_compass_update(
            "owner-1", run_id="run-direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想试试 AI 产品经理", reason="明确方向", confidence=0.96,
            signal_kind="direction", company=None, business=None,
            role="AI 产品经理", location=None, constraints=(),
        )
        update = store.commit_compass_update(
            "owner-1", run_id="run-target", conversation_id="thread-1",
            label=None, explicitness="explicit", source_quote="我更想看腾讯混元",
            reason="明确目标公司和业务", confidence=0.94, signal_kind="target",
            company="腾讯", business="混元", role=None, location=None, constraints=(),
        )

        dashboard = store.dashboard("owner-1")
        assert len(dashboard["directions"]) == 1
        assert (
            dashboard["direction_branches"][0]["direction_id"]
            == dashboard["directions"][0]["id"]
        )
        assert update["direction_id"] == dashboard["directions"][0]["id"]
    finally:
        store.close()


def test_follow_up_target_reuses_direction_already_bound_in_same_conversation(
    tmp_path,
) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.commit_compass_update(
            "owner-1", run_id="run-direction", conversation_id="thread-old",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想试试 AI 产品经理", reason="明确方向", confidence=0.96,
            signal_kind="direction", role="AI 产品经理",
        )
        first_target = store.commit_compass_update(
            "owner-1", run_id="run-target-1", conversation_id="thread-new",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想投递京东的 AI 产品经理", reason="明确目标",
            confidence=0.97, signal_kind="target", company="京东",
            role="AI 产品经理",
        )
        follow_up = store.commit_compass_update(
            "owner-1", run_id="run-target-2", conversation_id="thread-new",
            label=None, explicitness="implicit",
            source_quote="我想要一些关于京东变色龙的资料", reason="继续了解目标",
            confidence=0.82, signal_kind="target", company="京东",
            business="变色龙",
        )

        assert first_target["direction_id"] is not None
        assert follow_up["direction_id"] == first_target["direction_id"]
        assert follow_up["branch_id"] is not None
    finally:
        store.close()


def test_conversation_turn_becomes_a_visible_compass_record(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        direction_batch = store.commit_compass_update(
            "owner-1", run_id="run-direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想投递京东 AI 产品经理", reason="明确方向",
            confidence=0.97, signal_kind="direction", company="京东",
            role="AI 产品经理",
        )
        store.record_conversation_turn(
            "owner-1", "thread-1",
            "主要是经历不匹配，我想要一些关于京东变色龙的资料",
            "我们先找真实岗位资料，再对照你的经历。",
            turn_id="run-concern", primary_intent="career_direction",
        )

        record = store.record_compass_conversation(
            "owner-1", "run-concern", direction_id=direction_batch["direction_id"]
        )
        home = store.compass_home("owner-1")
        detail = store.get_compass_direction(
            "owner-1", str(direction_batch["direction_id"])
        )

        assert record is not None
        assert record["kind"] == "concern"
        assert record["content"] == "主要是经历不匹配，我想要一些关于京东变色龙的资料"
        assert home["records"][0]["id"] == record["id"]
        assert detail is not None
        assert detail["records"][0]["id"] == record["id"]
    finally:
        store.close()


def test_compass_detail_ignores_generic_tasks_as_evidence_and_counts_evidence_kind(
    tmp_path,
) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        batch = store.commit_compass_update(
            "owner-1", run_id="run-direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想做 AI 产品经理", reason="明确方向", confidence=0.96,
            signal_kind="direction", role="AI 产品经理",
        )
        direction_id = str(batch["direction_id"])
        now = "2026-11-25T00:00:00+00:00"
        store._connection.executemany(
            """INSERT INTO direction_evidence
            (owner_id,id,direction_id,branch_id,kind,content,status,source_kind,
             source_reference,source_quote,created_at)
            VALUES (?,?,?,NULL,?,?,?,?,?,?,?)""",
            (
                ("owner-1", "fake-task", direction_id, "fact",
                 "查看往年题目与面经证据", "confirmed", "journey_task",
                 "task-1", None, now),
                ("owner-1", "real-unknown", direction_id, "unknown",
                 "经历与岗位要求是否匹配", "active", "conversation",
                 "turn-1", "主要是经历不匹配", now),
            ),
        )
        store._connection.commit()

        detail = store.get_compass_direction("owner-1", direction_id)
        home = store.compass_home("owner-1")

        assert detail is not None
        assert [item["content"] for item in detail["evidence"]] == [
            "经历与岗位要求是否匹配"
        ]
        assert detail["evidence_summary"]["unknown"] == 1
        assert home["directions"][0]["unknown_count"] == 1
    finally:
        store.close()


def test_target_in_another_conversation_binds_by_role_and_exposes_identity(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.commit_compass_update(
            "owner-1", run_id="run-direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想试试 AI 产品经理", reason="明确方向", confidence=0.96,
            signal_kind="direction", company=None, business=None,
            role="AI 产品经理", location=None, constraints=(),
        )
        direction = store.list_directions("owner-1")[0]
        started = store.start_direction_journey("owner-1", str(direction["id"]))
        assert started is not None

        update = store.commit_compass_update(
            "owner-1", run_id="run-target", conversation_id="thread-2",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想投递京东零售的 AI 产品经理", reason="明确目标",
            confidence=0.97, signal_kind="target", company="京东",
            business="京东零售", role="AI 产品经理", location="北京", constraints=(),
        )

        dashboard = store.dashboard("owner-1")
        target = next(
            branch for branch in dashboard["journey_branches"]
            if branch["kind"] == "target"
        )
        assert update["direction_id"] == direction["id"]
        assert target["company"] == "京东"
        assert target["business"] == "京东零售"
        assert target["role"] == "AI 产品经理"
        assert target["location"] == "北京"
    finally:
        store.close()


def test_store_reopen_repairs_historical_unbound_explicit_target(tmp_path) -> None:
    path = tmp_path / "product.db"
    store = ProductStore(path)
    try:
        store.commit_compass_update(
            "owner-1", run_id="run-direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想试试 AI 产品经理", reason="明确方向", confidence=0.96,
            signal_kind="direction", role="AI 产品经理",
        )
        direction = store.list_directions("owner-1")[0]
        started = store.start_direction_journey("owner-1", str(direction["id"]))
        assert started is not None
    finally:
        store.close()

    connection = sqlite3.connect(path)
    try:
        now = "2026-11-05T00:00:00+00:00"
        connection.execute(
            """INSERT INTO direction_signals
            (owner_id,id,source_run_id,label,explicitness,source_quote,reason,
             confidence,status,conversation_id,signal_kind,context_json,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                "owner-1", "signal-target", "run-target", "AI 产品经理", "explicit",
                "我想投递京东物流的 AI 产品经理", "明确目标", 0.97, "accepted",
                "thread-2", "target", json.dumps({
                    "company": "京东", "business": "京东物流",
                    "role": "AI 产品经理", "location": "北京", "constraints": [],
                }, ensure_ascii=False), now, now,
            ),
        )
        connection.execute(
            """INSERT INTO compass_update_batches
            (owner_id,id,run_id,conversation_id,direction_id,branch_id,source_quote,
             status,created_at)
            VALUES (?,?,?,?,NULL,NULL,?,'committed',?)""",
            (
                "owner-1", "compass-target", "run-target", "thread-2",
                "我想投递京东物流的 AI 产品经理", now,
            ),
        )
        connection.commit()
    finally:
        connection.close()

    reopened = ProductStore(path)
    try:
        dashboard = reopened.dashboard("owner-1")
        target = next(
            branch for branch in dashboard["journey_branches"]
            if branch["kind"] == "target"
        )
        repaired_batch = next(
            batch for batch in dashboard["compass_update_batches"]
            if batch["run_id"] == "run-target"
        )
        assert repaired_batch["direction_id"] == direction["id"]
        assert repaired_batch["branch_id"] == target["compass_branch_id"]
        assert target["company"] == "京东"
        assert target["business"] == "京东物流"
    finally:
        reopened.close()


def test_direction_journey_reuses_common_tasks_and_activates_target_branch(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.commit_compass_update(
            "owner-1", run_id="run-branch", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想看腾讯混元的 AI 产品经理", reason="明确目标",
            confidence=0.98, signal_kind="direction", company="腾讯",
            business="混元", role="AI 产品经理", location=None, constraints=(),
        )
        direction = store.list_directions("owner-1")[0]
        branch = store.dashboard("owner-1")["direction_branches"][0]

        started = store.start_direction_journey("owner-1", str(direction["id"]))
        assert started is not None
        journey_branches = store.dashboard("owner-1")["journey_branches"]
        common = next(item for item in journey_branches if item["kind"] == "common")
        target = next(item for item in journey_branches if item["kind"] == "target")
        assert target["status"] == "draft"
        assert target["compass_branch_id"] == branch["id"]
        assert {task["journey_branch_id"] for task in started["tasks"]} == {common["id"]}

        activated = store.activate_journey_branch(
            "owner-1", str(started["journey"]["id"]), str(target["id"])
        )
        repeated = store.activate_journey_branch(
            "owner-1", str(started["journey"]["id"]), str(target["id"])
        )
        assert activated == repeated
        branch_tasks = [task for task in activated["tasks"] if task["scope"] == "branch_specific"]
        assert len(branch_tasks) == 2
        assert {task["journey_branch_id"] for task in branch_tasks} == {target["id"]}
        assert len([task for task in activated["tasks"] if task["scope"] == "common"]) == 3
        branch_jobs = [
            job
            for job in activated["collection_jobs"]
            if job.get("compass_branch_id") == branch["id"]
        ]
        assert {job["purpose"] for job in branch_jobs} == {
            "job_opportunity", "interview_archive", "learning_resource"
        }
        assert {
            job.get("journey_branch_id")
            for job in branch_jobs
            if job["purpose"] != "job_opportunity"
        } == {target["id"]}
    finally:
        store.close()


def test_new_explicit_target_adds_draft_to_existing_journey(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.commit_compass_update(
            "owner-1", run_id="direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想试试 AI 产品经理", reason="明确方向", confidence=0.96,
        )
        direction = store.list_directions("owner-1")[0]
        started = store.start_direction_journey("owner-1", str(direction["id"]))
        assert started is not None

        store.commit_compass_update(
            "owner-1", run_id="target", conversation_id="thread-1",
            label=None, explicitness="explicit", source_quote="我更想看腾讯混元",
            reason="明确目标", confidence=0.95, signal_kind="target",
            company="腾讯", business="混元",
        )

        targets = [
            branch for branch in store.dashboard("owner-1")["journey_branches"]
            if branch["kind"] == "target"
        ]
        assert len(targets) == 1
        assert targets[0]["status"] == "draft"
        assert not [
            task for task in store.dashboard("owner-1")["journey"]
            if task["journey_branch_id"] == targets[0]["id"]
        ]
    finally:
        store.close()


def test_implicit_target_stays_candidate_without_collection_job(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        store.commit_compass_update(
            "owner-1", run_id="direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想试试 AI 产品经理", reason="明确方向", confidence=0.96,
        )
        update = store.commit_compass_update(
            "owner-1", run_id="target", conversation_id="thread-1",
            label=None, explicitness="implicit", source_quote="最近总看到腾讯混元",
            reason="可能感兴趣", confidence=0.7, signal_kind="target",
            company="腾讯", business="混元",
        )

        dashboard = store.dashboard("owner-1")
        assert update["items"][0]["status"] == "pending"
        assert dashboard["direction_branches"][0]["status"] == "candidate"
        assert not [
            job for job in dashboard["collection_jobs"]
            if job.get("compass_branch_id") == update["branch_id"]
        ]
    finally:
        store.close()


def test_followup_fragments_in_one_conversation_merge_into_one_target(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        first = store.commit_compass_update(
            "owner-1", run_id="direction", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想投递京东的 AI 产品经理", reason="明确方向",
            confidence=0.98, company="京东", business="AI", role="AI 产品经理",
        )
        second = store.commit_compass_update(
            "owner-1", run_id="business", conversation_id="thread-1",
            label="变色龙业务部", explicitness="explicit", signal_kind="target",
            source_quote="是变色龙业务部", reason="补充业务线", confidence=0.98,
            business="变色龙业务部",
        )
        third = store.commit_compass_update(
            "owner-1", run_id="company-business", conversation_id="thread-1",
            label="京东变色龙", explicitness="implicit", signal_kind="target",
            source_quote="想了解京东变色龙", reason="补充公司和业务线", confidence=0.85,
            company="京东", business="变色龙",
        )

        branches = [
            branch for branch in store.dashboard("owner-1")["direction_branches"]
            if branch["status"] != "archived"
        ]
        batches = store.dashboard("owner-1")["compass_update_batches"]

        assert len(branches) == 1
        assert branches[0]["company"] == "京东"
        assert branches[0]["business"] == "变色龙业务部"
        assert branches[0]["role"] == "AI 产品经理"
        assert {first["branch_id"], second["branch_id"], third["branch_id"]} == {
            branches[0]["id"]
        }
        assert {batch["branch_id"] for batch in batches} == {branches[0]["id"]}
    finally:
        store.close()


def test_legacy_user_messages_for_a_direction_are_repaired_into_compass_records(tmp_path) -> None:
    path = tmp_path / "product.db"
    store = ProductStore(path)
    batch = store.commit_compass_update(
        "owner-1", run_id="direction", conversation_id="thread-1",
        label="AI 产品经理", explicitness="explicit",
        source_quote="我想投递京东 AI 产品经理", reason="明确方向",
        confidence=0.98, company="京东", business="变色龙业务部", role="AI 产品经理",
    )
    store.close()

    connection = sqlite3.connect(path)
    connection.executemany(
        """INSERT INTO conversation_messages
        (owner_id,conversation_id,role,content,created_at) VALUES (?,?,?,?,?)""",
        [
            ("owner-1", "thread-1", "user", "我现在非常焦虑", "2026-11-25T01:00:00+00:00"),
            ("owner-1", "thread-1", "user", "主要是经历不匹配，我想要岗位资料", "2026-11-25T01:01:00+00:00"),
        ],
    )
    connection.commit()
    connection.close()

    reopened = ProductStore(path)
    try:
        detail = reopened.get_compass_direction("owner-1", str(batch["direction_id"]))
        assert detail is not None
        assert {record["content"] for record in detail["records"]} >= {
            "我现在非常焦虑", "主要是经历不匹配，我想要岗位资料"
        }
        assert next(
            record for record in detail["records"]
            if record["content"] == "主要是经历不匹配，我想要岗位资料"
        )["kind"] == "concern"
    finally:
        reopened.close()


def test_repeated_direction_reuses_identity_and_later_batch_protects_branch(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        first = store.commit_compass_update(
            "owner-1", run_id="first", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="我想看腾讯混元的 AI 产品经理", reason="明确目标",
            confidence=0.97, company="腾讯", business="混元", role="AI 产品经理",
        )
        second = store.commit_compass_update(
            "owner-1", run_id="second", conversation_id="thread-1",
            label="AI 产品经理", explicitness="explicit",
            source_quote="还是腾讯混元的 AI 产品经理", reason="再次确认",
            confidence=0.98, company="腾讯", business="混元", role="AI 产品经理",
        )
        assert second["direction_id"] == first["direction_id"]
        assert second["branch_id"] == first["branch_id"]

        store.undo_compass_update("owner-1", str(first["id"]))
        dashboard = store.dashboard("owner-1")
        assert len(dashboard["directions"]) == 1
        branch = next(
            item
            for item in dashboard["direction_branches"]
            if item["id"] == first["branch_id"]
        )
        assert branch["status"] == "active"
    finally:
        store.close()
