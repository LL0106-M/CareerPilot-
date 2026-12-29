from fastapi.testclient import TestClient

from careerpilot.api.app import create_app
from careerpilot.knowledge.collection import KnowledgeCollectionProcessor
from careerpilot.product_store import ProductStore
from careerpilot.rag.store import SqliteRagStore
from tests.api.auth_helpers import build_auth_service, issue_session
from tests.api.test_directions import OWNER_A, OWNER_B, settings
from tests.knowledge.test_collection import RecordingSearch


def test_target_jd_and_requirement_assessment_survive_reload_and_are_owner_scoped(tmp_path):
    product = ProductStore(tmp_path / "product.db")
    batch = product.commit_compass_update(
        OWNER_A,
        run_id="target",
        conversation_id="thread",
        label="AI产品经理",
        explicitness="explicit",
        source_quote="投京东变色龙",
        reason="目标",
        confidence=0.98,
        company="京东",
        business="变色龙业务部",
        role="AI产品经理",
    )
    auth = build_auth_service(tmp_path / "auth.db")
    rag = SqliteRagStore(tmp_path / "rag.db")
    client = TestClient(
        create_app(
            settings=settings(tmp_path), product_store=product, rag_store=rag, auth_service=auth
        )
    )
    client.cookies.update(issue_session(auth, owner_id=OWNER_A))
    path = f"/v1/me/compass/directions/{batch['direction_id']}"
    target_path = f"{path}/targets/{batch['branch_id']}"
    body = {
        "title": "变色龙 AI 产品经理",
        "url": "https://example.com/job/123",
        "text": (
            "业务介绍：面向商家的经营工具\n工作地点：北京\n岗位职责：\n1. 定义产品指标\n"
            "2. 推进上线\n任职要求：\n1. 熟悉 RAG\n2. 有产品评估经验"
        ),
    }
    response = client.post(f"{target_path}/documents", json=body)
    assert response.status_code == 201
    document_id = response.json()["id"]
    assert client.post(f"{target_path}/documents", json=body).json()["id"] == document_id
    detail = client.get(path).json()
    dossier = detail["dossiers"][0]
    assert dossier["target_id"] == batch["branch_id"]
    assert dossier["documents"][0]["location"] == "北京"
    assert dossier["documents"][0]["business_summary"] == "面向商家的经营工具"
    assert len(dossier["requirements"]) == 2
    requirement = dossier["requirements"][0]
    assert requirement["assessment"]["status"] == "unprovided"
    assert (
        client.put(
            f"{target_path}/requirements/{requirement['id']}",
            json={
                "document_id": document_id,
                "status": "supported",
                "evidence": "",
            },
        ).status_code
        == 422
    )
    saved = client.put(
        f"{target_path}/requirements/{requirement['id']}",
        json={
            "document_id": document_id,
            "status": "related",
            "evidence": "我做过课程知识库检索项目，但还没有线上业务评估。",
        },
    )
    assert saved.status_code == 200
    again = client.get(path).json()["dossiers"][0]
    assert again["requirements"][0]["assessment"]["status"] == "related"
    assert "课程知识库" in again["requirements"][0]["assessment"]["evidence"]
    assert again["assessment_summary"]["related"] == 1
    assert again["assessment_summary"]["unprovided"] == 1
    client.cookies.clear()
    client.cookies.update(issue_session(auth, owner_id=OWNER_B))
    assert client.post(f"{target_path}/documents", json=body).status_code == 404
    assert client.get(path).status_code == 404
    assert (
        client.put(
            f"{target_path}/requirements/{requirement['id']}",
            json={
                "document_id": document_id,
                "status": "related",
                "evidence": "他人的经历",
            },
        ).status_code
        == 404
    )
    product.close()
    reopened = ProductStore(tmp_path / "product.db")
    assert (
        reopened.compass_dossiers.list_for_direction(OWNER_A, batch["direction_id"])[0][
            "requirements"
        ][0]["assessment"]["status"]
        == "related"
    )
    reopened.close()
    rag.close()


def test_followup_new_company_does_not_overwrite_previous_target(tmp_path):
    store = ProductStore(tmp_path / "product.db")
    first = store.commit_compass_update(
        OWNER_A,
        run_id="first",
        conversation_id="thread",
        label="AI产品经理",
        explicitness="explicit",
        source_quote="京东变色龙",
        reason="目标",
        confidence=0.98,
        company="京东",
        business="变色龙",
        role="AI产品经理",
    )
    second = store.commit_compass_update(
        OWNER_A,
        run_id="second",
        conversation_id="thread",
        label=None,
        explicitness="explicit",
        source_quote="也看看腾讯混元",
        reason="另一目标",
        confidence=0.98,
        signal_kind="target",
        company="腾讯",
        business="混元",
    )
    assert first["branch_id"] != second["branch_id"]
    branches = store.get_compass_direction(OWNER_A, first["direction_id"])["branches"]
    assert {item["company"] for item in branches} == {"京东", "腾讯"}
    store.close()


def test_target_research_uses_complete_target_and_does_not_claim_other_jobs(tmp_path):
    product = ProductStore(tmp_path / "product.db")
    first = product.commit_compass_update(
        OWNER_A,
        run_id="target",
        conversation_id="thread",
        label="AI产品经理",
        explicitness="explicit",
        source_quote="京东",
        reason="目标",
        confidence=0.98,
        company="京东",
        role="AI产品经理",
    )
    product.commit_compass_update(
        OWNER_A,
        run_id="followup",
        conversation_id="thread",
        label=None,
        explicitness="explicit",
        source_quote="变色龙业务部",
        reason="补充业务",
        confidence=0.98,
        signal_kind="target",
        business="变色龙业务部",
    )
    rag = SqliteRagStore(tmp_path / "rag.db")
    search = RecordingSearch()
    auth = build_auth_service(tmp_path / "auth.db")
    client = TestClient(
        create_app(
            settings=settings(tmp_path),
            product_store=product,
            rag_store=rag,
            auth_service=auth,
            knowledge_collection_processor=KnowledgeCollectionProcessor(product, rag, search),
        )
    )
    client.cookies.update(issue_session(auth, owner_id=OWNER_A))
    path = (
        f"/v1/me/compass/directions/{first['direction_id']}/targets/{first['branch_id']}/research"
    )
    response = client.post(path)
    assert response.status_code == 200
    assert response.json()["processed"] == 1
    assert response.json()["saved"] == 1
    assert len(search.calls) == 1
    assert "京东 变色龙业务部 AI产品经理" in search.calls[0][0]
    jobs = product.list_collection_jobs(OWNER_A)
    assert any(item["status"] == "queued" for item in jobs if not item.get("compass_branch_id"))
    client.cookies.clear()
    client.cookies.update(issue_session(auth, owner_id=OWNER_B))
    assert client.post(path).status_code == 404
    product.close()
    rag.close()


def test_jd_parser_keeps_metadata_out_of_requirements():
    from careerpilot.compass_dossier import parse_job_document

    parsed = parse_job_document(
        "## 核心职责\n- 设计评估方案\n任职资格：\n1、熟悉 RAG\n福利待遇：\n带薪年假\n工作地点：北京"
    )
    assert parsed["responsibilities"] == ["设计评估方案"]
    assert parsed["requirements"] == ["熟悉 RAG"]
    assert parsed["location"] == "北京"
