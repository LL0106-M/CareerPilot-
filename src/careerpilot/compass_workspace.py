"""Editable direction state. Idea text belongs exclusively to the memory store."""

from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import UTC, datetime
from threading import RLock
from uuid import uuid4


class WorkspaceConflictError(ValueError):
    pass


def now() -> str:
    return datetime.now(UTC).isoformat()


def payload(row: sqlite3.Row) -> dict:
    result = {k: row[k] for k in row.keys() if k != "owner_id"}
    for key in tuple(result):
        if key.endswith("_json"):
            result[key[:-5]] = json.loads(result.pop(key))
    return result


class CompassWorkspaceStore:
    def __init__(self, connection: sqlite3.Connection):
        self.db = connection
        self.lock = RLock()
        columns = {r["name"] for r in self.db.execute("PRAGMA table_info(directions)")}
        for name, definition in {
            "version": "INTEGER NOT NULL DEFAULT 1",
            "context_json": "TEXT NOT NULL DEFAULT '{}'",
        }.items():
            if name not in columns:
                self.db.execute(f"ALTER TABLE directions ADD COLUMN {name} {definition}")
        self.db.executescript("""
            CREATE TRIGGER IF NOT EXISTS direction_workspace_version
            AFTER UPDATE ON directions WHEN NEW.version = OLD.version
            BEGIN
                UPDATE directions SET version = OLD.version + 1
                WHERE owner_id = NEW.owner_id AND id = NEW.id;
            END;
            CREATE TABLE IF NOT EXISTS compass_entries (
                owner_id TEXT NOT NULL, id TEXT NOT NULL, direction_id TEXT NOT NULL,
                kind TEXT NOT NULL, content TEXT NOT NULL, confirmation TEXT NOT NULL,
                resolution TEXT, state TEXT NOT NULL, source_json TEXT NOT NULL,
                source_key TEXT, version INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                PRIMARY KEY(owner_id,id), UNIQUE(owner_id,source_key)
            );
            CREATE INDEX IF NOT EXISTS compass_entries_direction
            ON compass_entries(owner_id,direction_id,created_at);
            CREATE TABLE IF NOT EXISTS idea_direction_links (
                owner_id TEXT NOT NULL, idea_id TEXT NOT NULL, direction_id TEXT NOT NULL,
                state TEXT NOT NULL, version INTEGER NOT NULL,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                PRIMARY KEY(owner_id,idea_id,direction_id)
            );
            CREATE TABLE IF NOT EXISTS compass_workspace_operations (
                owner_id TEXT NOT NULL, request_id TEXT NOT NULL,
                fingerprint TEXT NOT NULL, result_id TEXT NOT NULL,
                PRIMARY KEY(owner_id,request_id)
            );
        """)
        self.import_legacy_unknowns()

    def replay(self, owner: str, request_id: str, data: dict) -> str | None:
        if not request_id or len(request_id) > 128:
            raise ValueError("invalid request id")
        row = self.db.execute(
            "SELECT * FROM compass_workspace_operations WHERE owner_id=? AND request_id=?",
            (owner, request_id),
        ).fetchone()
        if row is None:
            return None
        if row["fingerprint"] != self.fingerprint(data):
            raise WorkspaceConflictError("这个提交标识已用于其他内容，请重新提交。")
        return row["result_id"]

    @staticmethod
    def fingerprint(data: dict) -> str:
        return hashlib.sha256(
            json.dumps(data, sort_keys=True, ensure_ascii=False).encode()
        ).hexdigest()

    def remember(self, owner: str, request_id: str, data: dict, result_id: str):
        self.db.execute(
            "INSERT INTO compass_workspace_operations VALUES (?,?,?,?)",
            (owner, request_id, self.fingerprint(data), result_id),
        )

    def direction(self, owner: str, direction_id: str, *, writable=False) -> dict:
        row = self.db.execute(
            "SELECT * FROM directions WHERE owner_id=? AND id=?", (owner, direction_id)
        ).fetchone()
        if row is None:
            raise LookupError("direction not found")
        if writable and row["status"] == "archived":
            raise WorkspaceConflictError("这个方向已归档，请先恢复再编辑。")
        return payload(row)

    def list_directions(self, owner: str) -> list[dict]:
        return [
            payload(r)
            for r in self.db.execute(
                "SELECT * FROM directions WHERE owner_id=? ORDER BY updated_at DESC,id", (owner,)
            )
        ]

    @staticmethod
    def clean_context(context: dict) -> dict:
        if not set(context) <= {"organization_type", "industry", "business_line"}:
            raise ValueError("unsupported direction context")
        if any(not isinstance(v, str) or len(v.strip()) > 120 for v in context.values()):
            raise ValueError("invalid direction context")
        return {k: v.strip() for k, v in context.items()}

    def create_direction(
        self, owner: str, *, label: str, reason: str, context: dict, request_id: str
    ) -> dict:
        label, reason, context = label.strip(), reason.strip(), self.clean_context(context)
        if not 1 <= len(label) <= 120 or len(reason) > 2000:
            raise ValueError("invalid direction")
        data = {"op": "direction", "label": label, "reason": reason, "context": context}
        with self.lock, self.db:
            previous = self.replay(owner, request_id, data)
            if previous:
                return self.direction(owner, previous)
            identifier, timestamp = f"direction-{uuid4().hex}", now()
            # A manual source is not a model signal and must not queue research.
            self.db.execute(
                """INSERT INTO directions
                (owner_id,id,label,status,source_signal_id,source_kind,source_quote,
                 reason,confidence,created_at,updated_at,context_json)
                VALUES (?,?,?,'confirmed',?,'manual',?,?,1,?,?,?)""",
                (
                    owner,
                    identifier,
                    label,
                    f"manual:{identifier}",
                    label,
                    reason,
                    timestamp,
                    timestamp,
                    json.dumps(context, ensure_ascii=False),
                ),
            )
            self.remember(owner, request_id, data, identifier)
        return self.direction(owner, identifier)

    def create_entry(
        self, owner_id: str, direction_id: str, *, kind: str, content: str, request_id: str
    ) -> dict:
        content = content.strip()
        if (
            kind not in {"interest", "question", "concern", "experience", "constraint"}
            or not 1 <= len(content) <= 4000
        ):
            raise ValueError("invalid entry")
        data = {"op": "entry", "direction": direction_id, "kind": kind, "content": content}
        with self.lock, self.db:
            self.direction(owner_id, direction_id, writable=True)
            previous = self.replay(owner_id, request_id, data)
            if previous:
                return self.entry(owner_id, direction_id, previous)
            identifier, timestamp = f"entry-{uuid4().hex}", now()
            self.db.execute(
                """INSERT INTO compass_entries
                (owner_id,id,direction_id,kind,content,confirmation,resolution,state,source_json,created_at,updated_at)
                VALUES (?,?,?,?,?,'confirmed',?,'active',?,?,?)""",
                (
                    owner_id,
                    identifier,
                    direction_id,
                    kind,
                    content,
                    "open" if kind in {"question", "concern"} else None,
                    json.dumps({"kind": "manual", "reference": None}),
                    timestamp,
                    timestamp,
                ),
            )
            self.remember(owner_id, request_id, data, identifier)
        return self.entry(owner_id, direction_id, identifier)

    def entry(self, owner: str, direction_id: str, entry_id: str) -> dict:
        row = self.db.execute(
            "SELECT * FROM compass_entries WHERE owner_id=? AND direction_id=? AND id=?",
            (owner, direction_id, entry_id),
        ).fetchone()
        if row is None:
            raise LookupError("entry not found")
        result = payload(row)
        result.pop("source_key", None)
        return result

    def list_entries(self, owner_id: str, direction_id: str) -> list[dict]:
        self.direction(owner_id, direction_id)
        return [
            self.entry(owner_id, direction_id, r["id"])
            for r in self.db.execute(
                "SELECT id FROM compass_entries WHERE owner_id=? AND direction_id=? "
                "ORDER BY created_at,id",
                (owner_id, direction_id),
            ).fetchall()
        ]

    def update_entry(
        self, owner_id: str, direction_id: str, entry_id: str, *, expected_version: int, **changes
    ) -> dict:
        if not changes or not set(changes) <= {"content", "confirmation", "resolution", "state"}:
            raise ValueError("invalid entry changes")
        with self.lock, self.db:
            self.direction(owner_id, direction_id, writable=True)
            current = self.entry(owner_id, direction_id, entry_id)
            updated = {**current, **changes}
            if (
                not isinstance(updated["content"], str)
                or not 1 <= len(updated["content"].strip()) <= 4000
            ):
                raise ValueError("invalid content")
            if updated["confirmation"] not in {"confirmed", "pending"} or updated["state"] not in {
                "active",
                "paused",
                "archived",
            }:
                raise ValueError("invalid status")
            allowed = (
                {"open", "referenced", "resolved"}
                if current["kind"] in {"question", "concern"}
                else {None}
            )
            if updated["resolution"] not in allowed:
                raise ValueError("only questions have a resolution")
            cursor = self.db.execute(
                """UPDATE compass_entries SET content=?,confirmation=?,resolution=?,state=?,
                version=version+1,updated_at=?
                WHERE owner_id=? AND direction_id=? AND id=? AND version=?""",
                (
                    updated["content"].strip(),
                    updated["confirmation"],
                    updated["resolution"],
                    updated["state"],
                    now(),
                    owner_id,
                    direction_id,
                    entry_id,
                    expected_version,
                ),
            )
            if cursor.rowcount != 1:
                raise WorkspaceConflictError("内容已有更新，你的输入已保留，请先读取最新版本。")
        return self.entry(owner_id, direction_id, entry_id)

    def import_legacy_unknowns(self) -> int:
        with self.lock, self.db:
            cursor = self.db.execute("""INSERT OR IGNORE INTO compass_entries
                (owner_id,id,direction_id,kind,content,confirmation,resolution,state,source_json,source_key,created_at,updated_at)
                SELECT e.owner_id,'legacy:'||e.id,t.source_direction_id,'question',e.excerpt,
                'pending','open','active',json_object('kind','exploration','reference',e.id),
                'exploration:'||e.id,e.created_at,e.updated_at
                FROM career_evidence e JOIN exploration_threads t
                ON t.owner_id=e.owner_id AND t.id=e.thread_id
                JOIN directions d ON d.owner_id=t.owner_id AND d.id=t.source_direction_id
                WHERE e.kind='unknown' AND e.status='active' AND length(trim(e.excerpt))>0""")
        return cursor.rowcount

    def list_idea_links(self, owner_id: str, *, idea_id=None, direction_id=None) -> list[dict]:
        clauses, values = ["l.owner_id=?"], [owner_id]
        if idea_id is not None:
            clauses.append("l.idea_id=?")
            values.append(idea_id)
        if direction_id is not None:
            clauses.append("l.direction_id=?")
            values.append(direction_id)
        rows = self.db.execute(
            f"""SELECT l.*,d.label AS direction_label,d.status AS direction_status
            FROM idea_direction_links l JOIN directions d
            ON d.owner_id=l.owner_id AND d.id=l.direction_id
            WHERE {" AND ".join(clauses)} ORDER BY l.created_at,l.direction_id""",
            values,
        ).fetchall()
        return [payload(row) for row in rows]

    def set_idea_link(
        self,
        owner_id: str,
        idea_id: str,
        direction_id: str,
        *,
        linked: bool,
        expected_version: int,
        request_id: str,
    ) -> dict:
        data = {
            "op": "link",
            "idea": idea_id,
            "direction": direction_id,
            "linked": linked,
            "version": expected_version,
        }
        with self.lock, self.db:
            self.direction(owner_id, direction_id, writable=True)
            previous = self.replay(owner_id, request_id, data)
            rows = self.list_idea_links(owner_id, idea_id=idea_id, direction_id=direction_id)
            current = rows[0] if rows else None
            if previous and current:
                return current
            if expected_version != (current["version"] if current else 0):
                raise WorkspaceConflictError("关联已有更新，请刷新后重试。")
            if not linked and current is None:
                raise LookupError("link not found")
            state, timestamp = "active" if linked else "removed", now()
            if current:
                cursor = self.db.execute(
                    """UPDATE idea_direction_links SET state=?,version=version+1,updated_at=?
                    WHERE owner_id=? AND idea_id=? AND direction_id=? AND version=?""",
                    (state, timestamp, owner_id, idea_id, direction_id, expected_version),
                )
                if cursor.rowcount != 1:
                    raise WorkspaceConflictError("关联已有更新，请刷新后重试。")
            else:
                self.db.execute(
                    "INSERT INTO idea_direction_links VALUES (?,?,?,?,1,?,?)",
                    (owner_id, idea_id, direction_id, state, timestamp, timestamp),
                )
            self.remember(owner_id, request_id, data, f"{idea_id}:{direction_id}")
        return self.list_idea_links(owner_id, idea_id=idea_id, direction_id=direction_id)[0]
