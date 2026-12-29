"""Persistent, explicitly requested direction research; no work is queued by reads."""

from __future__ import annotations

import asyncio
import json
import time
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

from careerpilot.compass_research_models import RoleOutput, generate_json
from careerpilot.compass_workspace import WorkspaceConflictError, now, payload


class CompassResearchService:
    def __init__(self, product, *, retriever, search, model, page_reader=None):
        self.product, self.store = product, product.compass_workspace
        self.db = self.store.db
        self.retriever, self.search, self.model = retriever, search, model
        self.page_reader = page_reader
        columns = {
            r["name"] for r in self.db.execute("PRAGMA table_info(knowledge_collection_jobs)")
        }
        for name, definition in {
            "lease_token": "TEXT",
            "lease_until": "REAL",
            "research_run_id": "TEXT",
        }.items():
            if name not in columns:
                self.db.execute(
                    f"ALTER TABLE knowledge_collection_jobs ADD COLUMN {name} {definition}"
                )
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS compass_research_runs (
                owner_id TEXT NOT NULL,id TEXT NOT NULL,direction_id TEXT NOT NULL,
                input_json TEXT NOT NULL,created_at TEXT NOT NULL,
                PRIMARY KEY(owner_id,id)
            );
            CREATE TABLE IF NOT EXISTS compass_role_snapshots (
                owner_id TEXT NOT NULL,id TEXT NOT NULL,direction_id TEXT NOT NULL,
                content_json TEXT NOT NULL,created_at TEXT NOT NULL,
                PRIMARY KEY(owner_id,id)
            );
        """)

    def queue(self, owner_id, direction_id, *, expected_version, request_id, question_id=None):
        data = dict(
            op="role_research",
            direction=direction_id,
            version=expected_version,
            question=question_id,
        )
        with self.store.lock, self.db:
            direction = self.store.direction(owner_id, direction_id, writable=True)
            if self.store.replay(owner_id, request_id, data):
                return self.get(owner_id, direction_id)
            if direction["version"] != expected_version:
                raise WorkspaceConflictError("方向已有更新，请刷新后重新研究。")
            question = (
                self.store.entry(owner_id, direction_id, question_id) if question_id else None
            )
            if question and (
                question["state"] != "active" or question["kind"] not in {"question", "concern"}
            ):
                raise ValueError("请选择一个正在了解的问题。")
            query = " ".join([direction["label"], *direction["context"].values()])
            job = self.product._ensure_collection_job(owner_id, direction_id, "compass_role", query)
            if job["status"] in {"queued", "collecting"} and job["research_run_id"]:
                raise WorkspaceConflictError("这个方向已有研究正在进行。")
            run_id = f"research-{uuid4().hex}"
            self.db.execute(
                "INSERT INTO compass_research_runs VALUES (?,?,?,?,?)",
                (
                    owner_id,
                    run_id,
                    direction_id,
                    json.dumps({"direction": direction, "question": question}, ensure_ascii=False),
                    now(),
                ),
            )
            self.db.execute(
                """UPDATE knowledge_collection_jobs SET status='queued',query=?,
                research_run_id=?,lease_token=NULL,lease_until=NULL,last_error=NULL,result_count=0,
                updated_at=? WHERE owner_id=? AND id=?""",
                (query, run_id, now(), owner_id, job["id"]),
            )
            self.store.remember(owner_id, request_id, data, run_id)
        return self.get(owner_id, direction_id)

    def get(self, owner_id, direction_id):
        self.store.direction(owner_id, direction_id)
        row = self.db.execute(
            """SELECT * FROM knowledge_collection_jobs
            WHERE owner_id=? AND direction_id=? AND purpose='compass_role' """,
            (owner_id, direction_id),
        ).fetchone()
        snapshot = self.db.execute(
            """SELECT * FROM compass_role_snapshots
            WHERE owner_id=? AND direction_id=? ORDER BY rowid DESC LIMIT 1""",
            (owner_id, direction_id),
        ).fetchone()
        job = payload(row) if row else None
        if job:
            for key in ("lease_token", "lease_until"):
                job.pop(key, None)
        result = payload(snapshot) if snapshot else None
        if result:
            result["content"] = self.accessible_content(owner_id, result["content"])
        return {"job": job, "snapshot": result}

    def accessible_content(self, owner, content):
        """Revalidate private references, including generated text derived from them."""
        content = json.loads(json.dumps(content))
        private = [s for s in content.get("sources", []) if s.get("private")]
        allowed = set()
        if private and self.retriever:
            allowed = {
                r["id"]
                for r in self.retriever._store.list_user_documents(owner)
                if r["retrieval_enabled"]
            }
        removed = {s["id"] for s in private if s.get("document_id") not in allowed}
        if removed:
            content["sources"] = [
                s if s["id"] not in removed else {"id": s["id"], "availability": "removed"}
                for s in content["sources"]
            ]
            content["fragments"] = [
                f
                for f in content.get("fragments", [])
                if not removed.intersection(f["source_refs"])
            ]
            content["source_removed"] = True
        return content

    async def process_one(self):
        job = self.claim()
        if not job:
            return False
        sources, fragments, error = [], [], None
        owner = job["owner_id"]
        query = job["query"] + " 岗位 工作内容 工作方式 要求 进入路径"
        try:
            if self.retriever:
                hits = self.retriever.retrieve(query, user_id=owner, limit=8).hits
                for hit in hits:
                    if hit.owner_user_id and hit.owner_user_id != owner:
                        continue
                    sources.append(
                        dict(
                            id=f"s{len(sources) + 1}",
                            url=self.safe_url(hit.source_uri),
                            title=hit.title,
                            excerpt=hit.content[:3000],
                            access_level="snippet",
                            source_kind="unknown",
                            document_id=hit.document_id,
                            private=bool(hit.owner_user_id),
                            collected_at=now(),
                        )
                    )
            if self.search:
                try:
                    response = await asyncio.wait_for(self.search.search(query), timeout=55)
                    seen = {s["url"] for s in sources if s["url"]}
                    for source in response.sources[:12]:
                        url = self.safe_url(source.url)
                        if not url or url in seen:
                            continue
                        seen.add(url)
                        sources.append(
                            dict(
                                id=f"s{len(sources) + 1}",
                                url=url,
                                title=source.title,
                                excerpt=(source.snippet or "")[:3000],
                                access_level="snippet",
                                source_kind="unknown",
                                private=False,
                                collected_at=now(),
                            )
                        )
                    if response.partial:
                        error = "partial_search"
                except Exception:
                    error = "search_unavailable"
            elif not sources:
                error = "provider_unavailable"
            if self.page_reader:
                candidates = [s for s in sources if not s["excerpt"] and s["url"]][:4]
                texts = await asyncio.gather(*(self.page_reader.read(s["url"]) for s in candidates))
                for source, text in zip(candidates, texts, strict=True):
                    if text:
                        source["excerpt"] = text[:8000]
                        source["access_level"] = "page_excerpt"
            if sources:
                question = job["input"]["question"]
                try:
                    result = RoleOutput.model_validate(
                        await generate_json(
                            self.model,
                            "整理该方向的岗位情况。仅根据给出的摘要或正文摘录归纳，不冒充完整全文。各片段必须限定适用范围；"
                            "不同样本冲突并列保留，用 conflict_group 标注，不能据此判断用户适配。"
                            "仅当资料直接涉及问题才填 question_ids，不能宣称问题已解决。"
                            "输出 {fragments:[{theme:work|output|style|requirements|"
                            "entry_path|context_difference,"
                            "content,scope,source_refs:[来源id],question_ids:[],"
                            "needs_verification:true,conflict_group:null}]}。",
                            {"scope": job["query"], "question": question, "sources": sources},
                        )
                    )
                    ids = {s["id"] for s in sources if s["excerpt"]}
                    qids = {question["id"]} if question else set()
                    for item in result.fragments:
                        if not set(item.source_refs) <= ids or not set(item.question_ids) <= qids:
                            raise ValueError("unknown citation")
                    fragments = [
                        dict(
                            f.model_dump(),
                            id=f"fragment-{uuid4().hex}",
                            collected_at=now(),
                            synthesized_at=now(),
                            version=1,
                            origin="model_synthesis",
                        )
                        for f in result.fragments
                    ]
                except Exception:
                    error = "synthesis_unavailable"
            content = self.accessible_content(owner, {"sources": sources, "fragments": fragments})
            if content.get("source_removed"):
                self.finish(job, status="failed", error="stale_input")
            else:
                status = (
                    "completed" if fragments and not error else ("partial" if sources else "failed")
                )
                self.finish(
                    job,
                    status=status,
                    snapshot=content if sources else None,
                    error=error or (None if fragments else "no_sources"),
                )
        except Exception:
            self.finish(job, status="failed", error="research_failed")
        return True

    @staticmethod
    def safe_url(value):
        parts = urlsplit(value)
        if (
            parts.scheme not in {"http", "https"}
            or not parts.hostname
            or parts.username
            or parts.password
        ):
            return None
        return urlunsplit((parts.scheme, parts.netloc, parts.path, parts.query, ""))

    def claim(self):
        timestamp = time.time()
        with self.store.lock, self.db:
            row = self.db.execute(
                """SELECT * FROM knowledge_collection_jobs
                WHERE purpose='compass_role' AND research_run_id IS NOT NULL
                AND (status='queued' OR (status='collecting' AND lease_until < ?))
                ORDER BY updated_at LIMIT 1""",
                (timestamp,),
            ).fetchone()
            if row is None:
                return None
            token = uuid4().hex
            changed = self.db.execute(
                """UPDATE knowledge_collection_jobs SET status='collecting',
                lease_token=?,lease_until=?,attempts=attempts+1,updated_at=?
                WHERE owner_id=? AND id=? AND research_run_id=?
                AND (status='queued' OR (status='collecting' AND lease_until < ?))""",
                (
                    token,
                    timestamp + 300,
                    now(),
                    row["owner_id"],
                    row["id"],
                    row["research_run_id"],
                    timestamp,
                ),
            )
            if changed.rowcount != 1:
                return None
            job = dict(row)
            job["lease_token"] = token
            run = self.db.execute(
                "SELECT input_json FROM compass_research_runs WHERE owner_id=? AND id=?",
                (row["owner_id"], row["research_run_id"]),
            ).fetchone()
            job["input"] = json.loads(run["input_json"])
            return job

    def finish(self, job, *, status, snapshot=None, error=None):
        if status not in {"completed", "partial", "failed"}:
            raise ValueError("invalid terminal status")
        owner, direction_id = job["owner_id"], job["direction_id"]
        with self.store.lock, self.db:
            try:
                current = self.store.direction(owner, direction_id, writable=True)
                fresh = current["version"] == job["input"]["direction"]["version"]
                question = job["input"]["question"]
                if question:
                    fresh = (
                        fresh
                        and self.store.entry(owner, direction_id, question["id"])["version"]
                        == question["version"]
                    )
            except (LookupError, WorkspaceConflictError):
                fresh = False
            if not fresh:
                status, snapshot, error = "failed", None, "stale_input"
            changed = self.db.execute(
                """UPDATE knowledge_collection_jobs SET status=?,last_error=?,
                result_count=?,lease_token=NULL,lease_until=NULL,updated_at=?
                WHERE owner_id=? AND id=? AND research_run_id=? AND lease_token=?
                AND status='collecting' """,
                (
                    status,
                    error,
                    len(snapshot.get("fragments", [])) if snapshot else 0,
                    now(),
                    owner,
                    job["id"],
                    job["research_run_id"],
                    job["lease_token"],
                ),
            )
            if changed.rowcount != 1:
                return False
            if snapshot is not None:
                self.db.execute(
                    "INSERT INTO compass_role_snapshots VALUES (?,?,?,?,?)",
                    (
                        owner,
                        job["research_run_id"],
                        direction_id,
                        json.dumps(snapshot, ensure_ascii=False),
                        now(),
                    ),
                )
        return True
