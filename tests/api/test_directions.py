from dataclasses import dataclass

from fastapi.testclient import TestClient

from careerpilot.agent.service import ChatCommand, ChatResult, ChatStreamEvent
from careerpilot.api.app import create_app
from careerpilot.config import Settings
from careerpilot.context.contracts import TaskIntent
from careerpilot.memory.direction_signals import (
    DirectionExplicitness,
    DirectionSignal,
    DirectionSignalAction,
)
from careerpilot.product_store import ProductStore
from careerpilot.rag.indexer import RagIndexer
from careerpilot.rag.models import KnowledgeOrigin, SourceDocument
from careerpilot.rag.store import SqliteRagStore
from careerpilot.support.policy import SupportMode
from tests.api.auth_helpers import build_auth_service, issue_session

OWNER_A = "550e8400-e29b-41d4-a716-446655440010"
OWNER_B = "550e8400-e29b-41d4-a716-446655440011"


def settings(tmp_path) -> Settings:
    return Settings(
        CAREERPILOT_SESSION_DB_PATH=tmp_path / "sessions.db",
        CAREERPILOT_MEMORY_DB_PATH=tmp_path / "memory.db",
        CAREERPILOT_RAG_DB_PATH=tmp_path / "rag.db",
        CAREERPILOT_PRODUCT_DB_PATH=tmp_path / "product.db",
        CAREERPILOT_ACTION_DB_PATH=tmp_path / "actions.db",
    )


@dataclass
class DirectionChatService:
    signal: DirectionSignal

    async def chat(self, command: ChatCommand) -> ChatResult:
        return self._result(command)

    async def stream_chat(self, command: ChatCommand):
        result = self._result(command)
        yield ChatStreamEvent(type="delta", text=result.reply)
        yield ChatStreamEvent(type="completed", result=result)

    def _result(self, command: ChatCommand) -> ChatResult:
        return ChatResult(
            conversation_id=command.conversation_id,
            run_id="run-direction-1",
            result_status="completed",
            citation_ids=(),
            citation_warnings=(),
            reply="我听到了这条方向线索。",
            support_mode=SupportMode.ORGANIZE,
            primary_intent=TaskIntent.CAREER_DIRECTION,
            retrieval_sources=(),
            memory_read_status="skipped",
            memory_write_status="skipped",
            dreaming_status="skipped",
            direction_signal=self.signal,
        )


def test_product_store_keeps_implicit_signal_pending_until_acceptance(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        signal = store.record_direction_signal(
            OWNER_A,
            source_run_id="run-implicit",
            label="平台型产品工作",
            explicitness="implicit",
            source_quote="最近总是在关注平台型产品",
            reason="持续关注但未明确选择",
            confidence=0.76,
        )

        assert signal["status"] == "pending"
        assert store.list_directions(OWNER_A) == []

        direction = store.accept_direction_signal(OWNER_A, signal["id"])
        repeated = store.accept_direction_signal(OWNER_A, signal["id"])

        assert direction is not None
        assert direction["status"] == "confirmed"
        assert repeated == direction
        assert store.list_directions(OWNER_A) == [direction]
        assert store.list_directions(OWNER_B) == []
        assert store.accept_direction_signal(OWNER_B, signal["id"]) is None
    finally:
        store.close()


def test_product_store_auto_confirms_explicit_signal_without_creating_journey(tmp_path) -> None:
    store = ProductStore(tmp_path / "product.db")
    try:
        signal = store.record_direction_signal(
            OWNER_A,
            source_run_id="run-explicit",
            label="用户明确表达的方向",
            explicitness="explicit",
            source_quote="我确定要推进这个方向",
            reason="用户明确表达",
            confidence=0.99,
        )

        assert signal["status"] == "accepted"
        assert store.list_directions(OWNER_A)[0]["label"] == "用户明确表达的方向"
        assert store.dashboard(OWNER_A)["journey"] == []
    finally:
        store.close()


def test_chat_persists_explicit_direction_and_returns_server_signal_id(tmp_path) -> None:
    signal = DirectionSignal(
        explicitness=DirectionExplicitness.EXPLICIT,
        action=DirectionSignalAction.ADD_TO_COMPASS,
        label="用户明确表达的方向",
        source_quote="我确定要推进这个方向",
        reason="用户明确表达",
        confidence=0.99,
    )
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(
        create_app(
            settings=settings(tmp_path),
            chat_service=DirectionChatService(signal),
            auth_service=auth,
        )
    )
    client.cookies.update(issue_session(auth, owner_id=OWNER_A))

    response = client.post("/v1/chat", json={"message": "我确定要推进这个方向"})

    assert response.status_code == 200
    payload = response.json()["direction_signal"]
    assert payload["id"].startswith("signal-")
    assert payload["status"] == "accepted"
    batch = response.json()["compass_update_batch"]
    assert batch["conversation_id"] == response.json()["conversation_id"]
    assert batch["items"][0]["kind"] == "direction"
    assert batch["items"][0]["status"] == "applied"
    record = response.json()["compass_record"]
    assert record["content"] == "我确定要推进这个方向"
    assert record["direction_id"] == batch["direction_id"]
    dashboard = client.get("/v1/me/dashboard").json()
    assert [item["label"] for item in dashboard["directions"]] == ["用户明确表达的方向"]
    assert dashboard["journey"] == []


def test_accept_direction_signal_is_owner_scoped(tmp_path) -> None:
    product = ProductStore(tmp_path / "product.db")
    signal = product.record_direction_signal(
        OWNER_A,
        source_run_id="run-owner",
        label="候选方向",
        explicitness="implicit",
        source_quote="我最近总在关注这个方向",
        reason="隐含兴趣",
        confidence=0.7,
    )
    auth = build_auth_service(tmp_path / "auth.db")
    app = create_app(settings=settings(tmp_path), product_store=product, auth_service=auth)
    client = TestClient(app)
    client.cookies.update(issue_session(auth, owner_id=OWNER_B))

    response = client.post(f"/v1/me/direction-signals/{signal['id']}/accept")

    assert response.status_code == 404
    assert product.list_directions(OWNER_A) == []


def test_direction_journey_endpoint_requires_owner_and_reuses_existing_journey(tmp_path) -> None:
    product = ProductStore(tmp_path / "product.db")
    product.record_direction_signal(
        OWNER_A,
        source_run_id="run-journey",
        label="新能源产品经理",
        explicitness="explicit",
        source_quote="我想申请新能源产品经理",
        reason="明确申请意图",
        confidence=0.96,
    )
    direction = product.list_directions(OWNER_A)[0]
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(create_app(product_store=product, auth_service=auth))

    denied = client.post(
        f"/v1/me/directions/{direction['id']}/journey",
        cookies=issue_session(auth, owner_id=OWNER_B),
    )
    first = client.post(
        f"/v1/me/directions/{direction['id']}/journey",
        cookies=issue_session(auth, owner_id=OWNER_A),
    )
    repeated = client.post(
        f"/v1/me/directions/{direction['id']}/journey",
        cookies=issue_session(auth, owner_id=OWNER_A),
    )

    assert denied.status_code == 404
    assert first.status_code == 201
    assert repeated.status_code == 201
    assert repeated.json() == first.json()
    assert len(first.json()["tasks"]) == 3
    assert {job["purpose"] for job in first.json()["collection_jobs"]} == {
        "job_opportunity",
        "interview_archive",
        "learning_resource",
    }
    product.close()


def test_compass_home_and_detail_return_compact_real_state(tmp_path) -> None:
    product = ProductStore(tmp_path / "product.db")
    product.commit_compass_update(
        OWNER_A,
        run_id="run-compass-contract",
        conversation_id="conversation-compass-contract",
        label="AI 产品经理",
        explicitness="explicit",
        source_quote="我想投递京东的 AI 产品经理",
        reason="用户明确表达了目标岗位",
        confidence=0.98,
        company="京东",
        business="零售 AI",
        role="AI 产品经理",
        location="北京",
        constraints=("希望两个月内开始投递",),
    )
    direction = product.list_directions(OWNER_A)[0]
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(create_app(product_store=product, auth_service=auth))
    cookies = issue_session(auth, owner_id=OWNER_A)

    home = client.get("/v1/me/compass", cookies=cookies)
    detail = client.get(
        f"/v1/me/compass/directions/{direction['id']}", cookies=cookies
    )

    assert home.status_code == 200
    assert home.json()["mode"] == "single_direction"
    assert home.json()["directions"][0]["label"] == "AI 产品经理"
    assert home.json()["directions"][0]["branch_count"] == 1
    assert home.json()["focus_question"]
    assert detail.status_code == 200
    assert detail.json()["direction"]["label"] == "AI 产品经理"
    assert detail.json()["branches"][0]["company"] == "京东"
    assert detail.json()["branches"][0]["business"] == "零售 AI"
    assert detail.json()["source"]["quote"] == "我想投递京东的 AI 产品经理"
    assert detail.json()["open_questions"]
    product.close()


def test_compass_detail_returns_real_job_sources_for_its_business_line(tmp_path) -> None:
    product = ProductStore(tmp_path / "product.db")
    batch = product.commit_compass_update(
        OWNER_A,
        run_id="run-job-source",
        conversation_id="conversation-job-source",
        label="AI 产品经理",
        explicitness="explicit",
        source_quote="我想投递京东变色龙的 AI 产品经理",
        reason="明确目标岗位",
        confidence=0.98,
        company="京东",
        business="变色龙",
        role="AI 产品经理",
    )
    rag = SqliteRagStore(tmp_path / "rag.db")
    RagIndexer(rag).ingest_document(SourceDocument(
        id="job-source-1",
        title="京东变色龙 AI 产品经理招聘",
        source_uri="https://careers.example.com/jd-ai-pm",
        source_type="web_search",
        domain="job_source",
        text="负责大模型产品规划、需求拆解和跨团队落地，要求有 AI 项目经验。",
        metadata={
            "publisher": "京东招聘",
            "direction_id": batch["direction_id"],
            "compass_branch_id": batch["branch_id"],
        },
        knowledge_origin=KnowledgeOrigin.SYSTEM_WEB,
    ))
    RagIndexer(rag).ingest_document(SourceDocument(
        id="related-job-1",
        title="京东 AI Agent 产品经理",
        source_uri="https://careers.example.com/jd-agent-pm",
        source_type="official_job_page",
        domain="job_opportunity",
        text=(
            "## 岗位概述\n\n负责企业 AI Agent 产品规划。\n\n"
            "## 核心职责\n\n- 识别业务场景并设计 Agent 产品\n- 协同研发推动产品落地\n\n"
            "## 任职要求\n\n- 3 年以上产品经验\n- 有 AI 项目经验\n"
        ),
        metadata={"organization": "京东", "location": "北京", "experience": "3年以上"},
        knowledge_origin=KnowledgeOrigin.SYSTEM_CURATED,
    ))
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(create_app(
        product_store=product, rag_store=rag, auth_service=auth
    ))

    response = client.get(
        f"/v1/me/compass/directions/{batch['direction_id']}",
        cookies=issue_session(auth, owner_id=OWNER_A),
    )

    assert response.status_code == 200
    assert response.json()["job_sources"][0] == {
        "id": "job-source-1",
        "branch_id": batch["branch_id"],
        "title": "京东变色龙 AI 产品经理招聘",
        "publisher": "京东招聘",
        "url": "https://careers.example.com/jd-ai-pm",
        "excerpt": "负责大模型产品规划、需求拆解和跨团队落地，要求有 AI 项目经验。",
        "summary": "负责大模型产品规划、需求拆解和跨团队落地，要求有 AI 项目经验。",
        "updated_at": "",
        "match_type": "candidate_target",
    }
    assert response.json()["job_sources"][1]["title"] == "京东 AI Agent 产品经理"
    assert response.json()["job_sources"][1]["match_type"] == "same_company"
    assert response.json()["job_sources"][1]["branch_id"] is None
    assert response.json()["job_sources"][1]["target_ids"] == [batch["branch_id"]]
    assert response.json()["job_sources"][1]["summary"] == "负责企业 AI Agent 产品规划。"
    assert response.json()["job_sources"][1]["responsibilities"] == [
        "识别业务场景并设计 Agent 产品", "协同研发推动产品落地"
    ]
    assert response.json()["job_sources"][1]["requirements"] == [
        "3 年以上产品经验", "有 AI 项目经验"
    ]
    assert response.json()["job_sources"][1]["location"] == "北京"
    assert response.json()["job_sources"][1]["experience"] == "3年以上"
    product.close()
    rag.close()


def test_compass_direction_update_is_owner_scoped_and_can_pause(tmp_path) -> None:
    product = ProductStore(tmp_path / "product.db")
    product.record_direction_signal(
        OWNER_A,
        source_run_id="run-update-direction",
        label="旧方向名称",
        explicitness="explicit",
        source_quote="我要验证这个方向",
        reason="明确方向",
        confidence=0.93,
    )
    direction = product.list_directions(OWNER_A)[0]
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(create_app(product_store=product, auth_service=auth))

    denied = client.patch(
        f"/v1/me/compass/directions/{direction['id']}",
        json={"label": "不应写入"},
        cookies=issue_session(auth, owner_id=OWNER_B),
    )
    updated = client.patch(
        f"/v1/me/compass/directions/{direction['id']}",
        json={"label": "AI 产品方向", "status": "paused"},
        cookies=issue_session(auth, owner_id=OWNER_A),
    )

    assert denied.status_code == 404
    assert updated.status_code == 200
    assert updated.json()["label"] == "AI 产品方向"
    assert updated.json()["status"] == "paused"
    detail = product.get_compass_direction(OWNER_A, direction["id"])
    assert detail is not None
    assert detail["direction"]["status"] == "paused"
    product.close()


def test_journey_draft_is_editable_and_confirmed_values_are_persisted(tmp_path) -> None:
    product = ProductStore(tmp_path / "product.db")
    product.record_direction_signal(
        OWNER_A,
        source_run_id="run-draft-direction",
        label="AI 产品经理",
        explicitness="explicit",
        source_quote="我要验证 AI 产品经理方向",
        reason="明确方向",
        confidence=0.96,
    )
    direction = product.list_directions(OWNER_A)[0]
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(create_app(product_store=product, auth_service=auth))
    cookies = issue_session(auth, owner_id=OWNER_A)

    draft = client.post(
        f"/v1/me/compass/directions/{direction['id']}/journey-draft",
        cookies=cookies,
    )
    assert draft.status_code == 200
    assert draft.json()["time_budget_minutes"] == 30
    assert len(draft.json()["completion_criteria"]) == 3

    confirmed = client.post(
        f"/v1/me/directions/{direction['id']}/journey",
        json={
            "question": "京东的岗位要求和我当前证据差多少？",
            "action": "拆解一份京东 AI 产品经理 JD",
            "time_budget_minutes": 25,
            "completion_criteria": ["找到真实 JD", "标出三条要求"],
        },
        cookies=cookies,
    )

    assert confirmed.status_code == 201
    assert confirmed.json()["journey"]["why"] == "京东的岗位要求和我当前证据差多少？"
    validation = next(
        item for item in confirmed.json()["tasks"] if item["step_kind"] == "validation"
    )
    assert validation["title"] == "拆解一份京东 AI 产品经理 JD"
    assert validation["due"] == "25 分钟"
    assert "找到真实 JD" in validation["why"]
    product.close()
