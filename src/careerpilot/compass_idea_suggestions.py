"""Suggestions are proposals, never implicit changes to a person's direction."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic import Field

from careerpilot.compass_research_models import StrictModel, generate_json
from careerpilot.compass_workspace import WorkspaceConflictError, now, payload
from careerpilot.memory.service import MemoryQueryPurpose


class Suggestion(StrictModel):
    title: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=1, max_length=1000)
    idea_ids: list[str] = Field(min_length=1, max_length=20)
    direction_ids: list[str] = Field(default_factory=list, max_length=20)
    question: str = Field(min_length=1, max_length=2000)


class Suggestions(StrictModel):
    suggestions: list[Suggestion] = Field(max_length=12)


class CompassIdeaSuggestionService:
    def __init__(self, workspace, memories, model):
        self.workspace, self.memories, self.model = workspace, memories, model
        self.store, self.db = workspace.store, workspace.store.db
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS compass_suggestion_batches (
                owner_id TEXT NOT NULL,id TEXT NOT NULL,status TEXT NOT NULL,
                input_json TEXT NOT NULL,suggestions_json TEXT NOT NULL,
                version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,
                PRIMARY KEY(owner_id,id)
            );
            CREATE TABLE IF NOT EXISTS compass_suggestion_suppressions (
                owner_id TEXT NOT NULL,fingerprint TEXT NOT NULL,PRIMARY KEY(owner_id,fingerprint)
            );
        """)

    def sources(self, owner, ids):
        result = []
        for identifier in ids:
            item = self.workspace.idea(owner, identifier)
            if item["stage"] == "archived":
                raise LookupError("idea unavailable")
            memory = self.memories.get(owner, self.workspace.ideas.get(owner, identifier).memory_id)
            result.append(
                dict(
                    id=identifier,
                    version=item["version"],
                    memory_version=memory.version,
                    raw_text=item["raw_text"],
                )
            )
        return result

    def fingerprint(self, records):
        return self.store.fingerprint({"sources": sorted(records, key=lambda r: r["id"])})

    def row(self, owner, batch_id):
        row = self.db.execute(
            "SELECT * FROM compass_suggestion_batches WHERE owner_id=? AND id=?", (owner, batch_id)
        ).fetchone()
        if row is None:
            raise LookupError("batch not found")
        return payload(row)

    def valid(self, owner, data):
        try:
            records = self.sources(owner, list(data["sources"]))
            return all(
                data["sources"][r["id"]] == [r["version"], r["memory_version"]] for r in records
            )
        except LookupError:
            return False

    def get(self, owner_id, batch_id):
        batch = self.row(owner_id, batch_id)
        deadline = (datetime.now(UTC) - timedelta(seconds=120)).isoformat()
        if batch["status"] == "generating" and batch["created_at"] < deadline:
            with self.store.lock, self.db:
                self.db.execute(
                    "UPDATE compass_suggestion_batches SET status='failed',version=version+1 "
                    "WHERE owner_id=? AND id=? AND status='generating' AND created_at<?",
                    (owner_id, batch_id, deadline),
                )
            batch = self.row(owner_id, batch_id)
        if not self.valid(owner_id, batch["input"]):
            batch["status"], batch["suggestions"] = "stale", []
        batch.pop("input")
        return batch

    def latest(self, owner_id):
        row = self.db.execute(
            "SELECT id FROM compass_suggestion_batches WHERE owner_id=? "
            "ORDER BY rowid DESC LIMIT 1",
            (owner_id,),
        ).fetchone()
        return self.get(owner_id, row["id"]) if row else None

    async def propose(self, owner_id, *, idea_ids, request_id):
        ids = sorted(set(idea_ids))
        if not 1 <= len(ids) <= 20:
            raise ValueError("一次请选择 1–20 条想法。")
        operation = {"op": "idea_proposal", "ids": ids}
        previous = self.store.replay(owner_id, request_id, operation)
        if previous:
            return self.get(owner_id, previous)
        records = self.sources(owner_id, ids)
        # Reuse governed semantic recall, but only include accessible idea records.
        related = self.memories.search_context(
            owner_id=owner_id,
            query=" ".join(r["raw_text"] for r in records)[:3000],
            purpose=MemoryQueryPurpose.PLANNING,
            limit=8,
        )
        memory_ids = {r.id for r in related.records}
        for item in self.workspace.ideas.list_workspace_candidates(owner_id):
            if len(records) >= 20:
                break
            if item.memory_id in memory_ids and item.id not in {r["id"] for r in records}:
                try:
                    records.extend(self.sources(owner_id, [item.id]))
                except LookupError:
                    pass
        directions = [d for d in self.store.list_directions(owner_id) if d["status"] != "archived"]
        fingerprint = self.fingerprint(records)
        batch_id = f"suggestions-{uuid4().hex}"
        data = {
            "sources": {r["id"]: [r["version"], r["memory_version"]] for r in records},
            "directions": {d["id"]: d["version"] for d in directions},
            "fingerprint": fingerprint,
        }
        with self.store.lock, self.db:
            previous = self.store.replay(owner_id, request_id, operation)
            if previous:
                return self.get(owner_id, previous)
            self.db.execute(
                "INSERT INTO compass_suggestion_batches VALUES (?,?,?, ?,?,1,?)",
                (owner_id, batch_id, "generating", json.dumps(data), "[]", now()),
            )
            self.store.remember(owner_id, request_id, operation, batch_id)
        suggestions, status = [], "ready"
        suppressed = self.db.execute(
            "SELECT 1 FROM compass_suggestion_suppressions WHERE owner_id=? AND fingerprint=?",
            (owner_id, fingerprint),
        ).fetchone()
        if not suppressed:
            try:
                result = Suggestions.model_validate(
                    await generate_json(
                        self.model,
                        "将相近小想法分组，建议可能关联的已有方向，不替用户作决定。"
                        "不得把情绪解释为长期偏好。没有合适方向时 direction_ids 留空，"
                        "title 可作为新方向建议。输出 {suggestions:[{title,reason,"
                        "idea_ids:[原记录id],direction_ids:[已有方向id],question:待确认问题}]}。",
                        {
                            "ideas": records,
                            "directions": [
                                {"id": d["id"], "label": d["label"]} for d in directions
                            ],
                        },
                    )
                )
                for suggestion in result.suggestions:
                    if not set(suggestion.idea_ids) <= set(data["sources"]) or not set(
                        suggestion.direction_ids
                    ) <= set(data["directions"]):
                        raise ValueError("unknown reference")
                suggestions = [
                    dict(s.model_dump(), id=uuid4().hex, decision=None) for s in result.suggestions
                ]
            except asyncio.CancelledError:
                with self.store.lock, self.db:
                    self.db.execute(
                        "UPDATE compass_suggestion_batches SET status='failed' "
                        "WHERE owner_id=? AND id=? AND status='generating'",
                        (owner_id, batch_id),
                    )
                raise
            except Exception:
                status = "failed"
        if not self.valid(owner_id, data):
            status, suggestions = "stale", []
        with self.store.lock, self.db:
            self.db.execute(
                "UPDATE compass_suggestion_batches SET status=?,suggestions_json=? "
                "WHERE owner_id=? AND id=? AND status='generating'",
                (status, json.dumps(suggestions, ensure_ascii=False), owner_id, batch_id),
            )
        return self.get(owner_id, batch_id)

    def decide(
        self,
        owner_id,
        batch_id,
        suggestion_id,
        *,
        decision,
        expected_version,
        request_id,
        direction_id=None,
        content=None,
    ):
        if decision not in {"link", "question", "new_direction", "keep", "reject"}:
            raise ValueError("invalid decision")
        operation = dict(
            op="idea_decision",
            batch=batch_id,
            suggestion=suggestion_id,
            decision=decision,
            version=expected_version,
            direction=direction_id,
            content=content,
        )
        with self.store.lock, self.db:
            if self.store.replay(owner_id, request_id, operation):
                return self.get(owner_id, batch_id)
            batch = self.row(owner_id, batch_id)
            if (
                batch["version"] != expected_version
                or batch["status"] != "ready"
                or not self.valid(owner_id, batch["input"])
            ):
                raise WorkspaceConflictError("原记录或建议已有变化，请重新整理。")
            suggestion = next((s for s in batch["suggestions"] if s["id"] == suggestion_id), None)
            if not suggestion:
                raise LookupError("suggestion not found")
            if suggestion["decision"]:
                raise WorkspaceConflictError("这条建议已经处理。")
            # Claim the version before any canonical write, across independent connections.
            claimed = self.db.execute(
                "UPDATE compass_suggestion_batches SET version=version+1 "
                "WHERE owner_id=? AND id=? AND version=? AND status='ready'",
                (owner_id, batch_id, expected_version),
            )
            if claimed.rowcount != 1:
                raise WorkspaceConflictError("建议已在另一处处理，请重新读取。")
            stamp = now()
            if decision in {"link", "question"}:
                d = self.store.direction(owner_id, direction_id, writable=True)
                if d["version"] != batch["input"]["directions"].get(direction_id):
                    raise WorkspaceConflictError("方向已有更新，请重新整理。")
            elif decision == "new_direction":
                label = (content or suggestion["title"]).strip()
                if not 1 <= len(label) <= 120:
                    raise ValueError("方向名称需要 1–120 字。")
                direction_id = f"direction-{uuid4().hex}"
                self.db.execute(
                    """INSERT INTO directions
                    (owner_id,id,label,status,source_signal_id,source_kind,source_quote,reason,confidence,created_at,updated_at)
                    VALUES (?,?,?,'confirmed',?,'manual',?,'',1,?,?)""",
                    (owner_id, direction_id, label, f"manual:{direction_id}", label, stamp, stamp),
                )
            if decision in {"link", "new_direction"}:
                for idea_id in suggestion["idea_ids"]:
                    self.db.execute(
                        """INSERT INTO idea_direction_links VALUES (?,?,?,'active',1,?,?)
                        ON CONFLICT(owner_id,idea_id,direction_id) DO UPDATE SET state='active',
                        version=idea_direction_links.version+1,updated_at=excluded.updated_at""",
                        (owner_id, idea_id, direction_id, stamp, stamp),
                    )
            elif decision == "question":
                question = (content or suggestion["question"]).strip()
                if not 1 <= len(question) <= 4000:
                    raise ValueError("invalid question")
                self.db.execute(
                    """INSERT INTO compass_entries
                    (owner_id,id,direction_id,kind,content,confirmation,resolution,state,source_json,created_at,updated_at)
                    VALUES (?,?,?,'question',?,'confirmed','open','active',?,?,?)""",
                    (
                        owner_id,
                        f"entry-{uuid4().hex}",
                        direction_id,
                        question,
                        json.dumps(
                            {"kind": "confirmed_suggestion", "idea_ids": suggestion["idea_ids"]}
                        ),
                        stamp,
                        stamp,
                    ),
                )
            elif decision in {"keep", "reject"}:
                self.db.execute(
                    "INSERT OR IGNORE INTO compass_suggestion_suppressions VALUES (?,?)",
                    (owner_id, batch["input"]["fingerprint"]),
                )
            suggestion["decision"] = decision
            self.db.execute(
                "UPDATE compass_suggestion_batches SET suggestions_json=? "
                "WHERE owner_id=? AND id=?",
                (json.dumps(batch["suggestions"], ensure_ascii=False), owner_id, batch_id),
            )
            self.store.remember(owner_id, request_id, operation, batch_id)
        return self.get(owner_id, batch_id)
