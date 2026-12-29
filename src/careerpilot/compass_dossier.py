"""Private, target-scoped JD documents and user-authored requirement assessments."""

import hashlib
import re
import sqlite3
from datetime import UTC, datetime


def parse_job_document(text: str) -> dict:
    """Extract explicit sections only; never infer department or suitability."""
    fields = {
        "岗位职责": "responsibilities",
        "工作职责": "responsibilities",
        "职责描述": "responsibilities",
        "工作内容": "responsibilities",
        "核心职责": "responsibilities",
        "任职要求": "requirements",
        "任职资格": "requirements",
        "岗位要求": "requirements",
        "职位要求": "requirements",
        "能力要求": "requirements",
        "业务介绍": "business_summary",
        "业务背景": "business_summary",
        "团队介绍": "business_summary",
        "岗位介绍": "summary",
        "岗位概述": "summary",
        "职位概述": "summary",
        "岗位方向": "summary",
        "工作地点": "location",
        "地点": "location",
        "工作经验": "experience",
        "经验要求": "experience",
        "所属部门": "department",
        "业务线": "department",
        "薪资范围": "salary",
        "薪资": "salary",
    }
    result = {
        key: [] if key in ("responsibilities", "requirements") else ""
        for key in set(fields.values())
    }
    section = None
    for raw in text.splitlines():
        line = re.sub(r"^\s*(?:[-*•]+\s*|\d+[.、)）]\s*)", "", raw.strip())
        line = re.sub(r"^#+\s*", "", line).replace("**", "").strip()
        if not line:
            continue
        parts = re.split(r"[:：]", line, maxsplit=1)
        heading = parts[0].strip()
        if heading in fields:
            section = fields[heading]
            line = parts[1].strip() if len(parts) > 1 else ""
        elif raw.lstrip().startswith("#") or line.endswith((":", "：")):
            section = None
        if not line or section is None:
            continue
        if isinstance(result[section], list):
            if line not in result[section]:
                result[section].append(line)
        elif section in ("location", "experience", "department", "salary"):
            # Single-value metadata must not absorb the following paragraph.
            result[section] = line
            section = None
        else:
            result[section] = "\n".join(filter(None, (result[section], line)))
    return result


def requirement_id(document_id: str, text: str) -> str:
    return "requirement-" + hashlib.sha256(f"{document_id}\n{text}".encode()).hexdigest()[:24]


class CompassDossierStore:
    def __init__(self, connection: sqlite3.Connection):
        self.db = connection
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS compass_job_documents (
                owner_id TEXT NOT NULL, id TEXT NOT NULL, direction_id TEXT NOT NULL,
                target_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL,
                text TEXT NOT NULL, created_at TEXT NOT NULL,
                PRIMARY KEY(owner_id, id)
            );
            CREATE INDEX IF NOT EXISTS compass_documents_target_idx
                ON compass_job_documents(owner_id, direction_id, target_id);
            CREATE TABLE IF NOT EXISTS compass_requirement_assessments (
                owner_id TEXT NOT NULL, target_id TEXT NOT NULL, document_id TEXT NOT NULL,
                requirement_id TEXT NOT NULL, status TEXT NOT NULL, evidence TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY(owner_id, target_id, document_id, requirement_id)
            );
        """)

    def require_target(self, owner_id: str, direction_id: str, target_id: str):
        row = self.db.execute(
            """SELECT * FROM direction_branches
            WHERE owner_id = ? AND direction_id = ? AND id = ? AND status != 'archived'""",
            (owner_id, direction_id, target_id),
        ).fetchone()
        if row is None:
            raise LookupError("target not found")
        return row

    def add_document(
        self, owner_id: str, direction_id: str, target_id: str, *, title: str, url: str, text: str
    ):
        self.require_target(owner_id, direction_id, target_id)
        fingerprint = hashlib.sha256(f"{target_id}\n{title}\n{url}\n{text}".encode()).hexdigest()
        doc_id = "jd-" + fingerprint[:32]
        with self.db:
            self.db.execute(
                """INSERT OR IGNORE INTO compass_job_documents
                (owner_id,id,direction_id,target_id,title,url,text,created_at)
                VALUES (?,?,?,?,?,?,?,?)""",
                (
                    owner_id,
                    doc_id,
                    direction_id,
                    target_id,
                    title,
                    url,
                    text,
                    datetime.now(UTC).isoformat(),
                ),
            )
        return {"id": doc_id}

    def save_assessment(
        self,
        owner_id: str,
        direction_id: str,
        target_id: str,
        req_id: str,
        *,
        document_id: str,
        status: str,
        evidence: str,
    ):
        self.require_target(owner_id, direction_id, target_id)
        doc = self.db.execute(
            """SELECT text FROM compass_job_documents
            WHERE owner_id = ? AND direction_id = ? AND target_id = ? AND id = ?""",
            (owner_id, direction_id, target_id, document_id),
        ).fetchone()
        if doc is None or req_id not in {
            requirement_id(document_id, text)
            for text in parse_job_document(doc["text"])["requirements"]
        }:
            raise LookupError("requirement not found")
        if status not in ("supported", "related", "unprovided", "conflict") or (
            status != "unprovided" and not evidence.strip()
        ):
            raise ValueError("assessment requires evidence")
        now = datetime.now(UTC).isoformat()
        with self.db:
            self.db.execute(
                """INSERT INTO compass_requirement_assessments
                (owner_id,target_id,document_id,requirement_id,status,evidence,updated_at)
                VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(owner_id,target_id,document_id,requirement_id)
                DO UPDATE SET status=excluded.status,evidence=excluded.evidence,
                    updated_at=excluded.updated_at""",
                (owner_id, target_id, document_id, req_id, status, evidence, now),
            )
        return {
            "status": status,
            "evidence": evidence,
            "updated_at": now,
            "source": "user_assessment",
        }

    def list_for_direction(self, owner_id: str, direction_id: str):
        targets = self.db.execute(
            """SELECT id FROM direction_branches
            WHERE owner_id = ? AND direction_id = ? AND status != 'archived'
            ORDER BY created_at,id""",
            (owner_id, direction_id),
        ).fetchall()
        dossiers = []
        for target in targets:
            documents, requirements = [], []
            summary = dict.fromkeys(("supported", "related", "unprovided", "conflict"), 0)
            rows = self.db.execute(
                """SELECT * FROM compass_job_documents
                WHERE owner_id = ? AND direction_id = ? AND target_id = ?
                ORDER BY created_at DESC,id""",
                (owner_id, direction_id, target["id"]),
            ).fetchall()
            assessments = {
                (row["document_id"], row["requirement_id"]): row
                for row in self.db.execute(
                    """SELECT * FROM compass_requirement_assessments
                    WHERE owner_id = ? AND target_id = ?""",
                    (owner_id, target["id"]),
                )
            }
            for row in rows:
                parsed = parse_job_document(row["text"])
                documents.append({**dict(row), **parsed, "origin": "user_provided"})
                for text in parsed["requirements"]:
                    req_id = requirement_id(row["id"], text)
                    saved = assessments.get((row["id"], req_id))
                    assessment = {
                        "status": saved["status"] if saved else "unprovided",
                        "evidence": saved["evidence"] if saved else "",
                        "updated_at": saved["updated_at"] if saved else None,
                        "source": "user_assessment",
                    }
                    summary[assessment["status"]] += 1
                    requirements.append(
                        {
                            "id": req_id,
                            "document_id": row["id"],
                            "text": text,
                            "assessment": assessment,
                        }
                    )
            dossiers.append(
                {
                    "target_id": target["id"],
                    "documents": documents,
                    "requirements": requirements,
                    "assessment_summary": summary,
                }
            )
        return dossiers
