"""One confirmed question creates one action, not a fixed preparation programme."""

import json
from uuid import uuid4

from pydantic import Field, field_validator

from careerpilot.compass_research_models import StrictModel, generate_json
from careerpilot.compass_workspace import WorkspaceConflictError, now, payload


class ActionDraft(StrictModel):
    action: str = Field(min_length=1, max_length=500)
    time_budget_minutes: int = Field(ge=10, le=240)
    completion_criteria: list[str] = Field(min_length=1, max_length=6)

    @field_validator("completion_criteria")
    @classmethod
    def criteria(cls, value):
        if any(not c.strip() or len(c) > 500 for c in value):
            raise ValueError("invalid criteria")
        return [c.strip() for c in value]


class CompassQuestionActionService:
    def __init__(self, product, *, model):
        self.product, self.store, self.model = product, product.compass_workspace, model
        self.db = self.store.db

    def question(self, owner, direction, question):
        self.store.direction(owner, direction, writable=True)
        result = self.store.entry(owner, direction, question)
        if result["kind"] not in {"question", "concern"} or result["state"] != "active":
            raise ValueError("请选择正在了解的问题。")
        return result

    async def draft(self, owner_id, direction_id, question_id):
        question = self.question(owner_id, direction_id, question_id)
        direction = self.store.direction(owner_id, direction_id, writable=True)
        result = dict(
            direction_id=direction_id,
            question_id=question_id,
            question=question["content"],
            question_version=question["version"],
            action="",
            time_budget_minutes=30,
            completion_criteria=[],
            model_status="unavailable",
        )
        try:
            generated = ActionDraft.model_validate(
                await generate_json(
                    self.model,
                    "为个人待了解问题建议一次小尝试，可查资料、访谈或短体验，不默认拆 JD。"
                    "不得创建外部日程或承诺替用户执行。输出 {action,time_budget_minutes:10到240,"
                    "completion_criteria:[1到6条可观察结果]}。",
                    {
                        "direction": direction["label"],
                        "question": question["content"],
                    },
                )
            )
            result.update(generated.model_dump(), model_status="ready")
        except Exception:
            pass
        # Validate even when the provider failed; fallback must not revive stale inputs.
        try:
            current_question = self.question(owner_id, direction_id, question_id)
            current_direction = self.store.direction(owner_id, direction_id, writable=True)
        except (LookupError, ValueError) as exc:
            raise WorkspaceConflictError("方向或问题已有变化，请重新读取。") from exc
        if (
            current_question["version"] != question["version"]
            or current_direction["version"] != direction["version"]
        ):
            raise WorkspaceConflictError("方向或问题已有修改，请重新生成。")
        return result

    def task(self, owner, task_id):
        row = self.db.execute(
            "SELECT * FROM journey_tasks WHERE owner_id=? AND id=? AND question_id IS NOT NULL",
            (owner, task_id),
        ).fetchone()
        if row is None:
            raise LookupError("task not found")
        return payload(row)

    def confirm(
        self,
        owner_id,
        direction_id,
        question_id,
        *,
        action,
        time_budget_minutes,
        completion_criteria,
        expected_question_version,
        request_id,
    ):
        draft = ActionDraft(
            action=action,
            time_budget_minutes=time_budget_minutes,
            completion_criteria=completion_criteria,
        )
        data = dict(
            op="question_action",
            direction=direction_id,
            question=question_id,
            version=expected_question_version,
            **draft.model_dump(),
        )
        with self.store.lock, self.db:
            previous = self.store.replay(owner_id, request_id, data)
            if previous:
                return self.task(owner_id, previous)
            question = self.question(owner_id, direction_id, question_id)
            if question["version"] != expected_question_version:
                raise WorkspaceConflictError("问题已有更新，请核对后再安排。")
            direction = self.store.direction(owner_id, direction_id)
            stamp = now()
            journey = self.db.execute(
                "SELECT id FROM journeys WHERE owner_id=? AND direction_id=?",
                (owner_id, direction_id),
            ).fetchone()
            journey_id = journey["id"] if journey else f"journey-{uuid4().hex}"
            if journey is None:
                self.db.execute(
                    """INSERT INTO journeys
                    (owner_id,id,direction_id,title,status,why,created_at,updated_at)
                    VALUES (?,?,?,?,'active',?,?,?)""",
                    (
                        owner_id,
                        journey_id,
                        direction_id,
                        direction["label"],
                        question["content"],
                        stamp,
                        stamp,
                    ),
                )
            branch = self.db.execute(
                "SELECT id FROM journey_branches "
                "WHERE owner_id=? AND journey_id=? AND kind='common'",
                (owner_id, journey_id),
            ).fetchone()
            branch_id = branch["id"] if branch else f"jbranch-{uuid4().hex}"
            if branch is None:
                self.db.execute(
                    """INSERT INTO journey_branches
                    (owner_id,id,journey_id,kind,title,status,priority,rationale,created_at,updated_at)
                    VALUES (?,?,?,'common',?,'active',0,?,?,?)""",
                    (
                        owner_id,
                        branch_id,
                        journey_id,
                        "围绕问题的小尝试",
                        question["content"],
                        stamp,
                        stamp,
                    ),
                )
            task_id = f"task-{uuid4().hex}"
            self.db.execute(
                """INSERT INTO journey_tasks
                (owner_id,id,title,due,state,related,why,journey_id,direction_id,journey_branch_id,
                 created_via,question_id,question_version,criteria_json,source_reference)
                VALUES (?,?,?,?,'准备开始',?,?,?,?,?,'compass_question',?,?,?,?)""",
                (
                    owner_id,
                    task_id,
                    draft.action,
                    f"{draft.time_budget_minutes} 分钟",
                    direction["label"],
                    question["content"],
                    journey_id,
                    direction_id,
                    branch_id,
                    question_id,
                    question["version"],
                    json.dumps(draft.completion_criteria, ensure_ascii=False),
                    f"question-action:{task_id}",
                ),
            )
            self.store.remember(owner_id, request_id, data, task_id)
        return self.task(owner_id, task_id)

    def update_task(
        self,
        owner_id,
        task_id,
        *,
        state,
        reflection,
        stance="undecided",
        expected_version,
        request_id,
    ):
        if state not in {"准备开始", "进行中", "已完成"} or stance not in {
            "continue",
            "concern",
            "undecided",
        }:
            raise ValueError("invalid task state")
        if reflection is not None and len(reflection) > 2000:
            raise ValueError("reflection too long")
        data = dict(
            op="question_action_update",
            task=task_id,
            state=state,
            reflection=reflection,
            stance=stance,
            version=expected_version,
        )
        with self.store.lock, self.db:
            task = self.task(owner_id, task_id)
            if self.store.replay(owner_id, request_id, data):
                return task
            self.store.direction(owner_id, task["direction_id"], writable=True)
            if task["version"] != expected_version:
                raise WorkspaceConflictError("任务已有更新，请刷新后核对。")
            updated = self.db.execute(
                """UPDATE journey_tasks SET state=?,reflection=COALESCE(?,reflection),
                stance=?,version=version+1 WHERE owner_id=? AND id=? AND version=?""",
                (state, reflection, stance, owner_id, task_id, expected_version),
            )
            if updated.rowcount != 1:
                raise WorkspaceConflictError("任务已有更新，请刷新后核对。")
            if state == "已完成":
                text = task["title"] + (f"：{reflection}" if reflection else "")
                self.db.execute(
                    """INSERT INTO direction_evidence
                    (owner_id,id,direction_id,kind,content,status,source_kind,source_reference,created_at)
                    VALUES (?,?,?,'fact',?,'confirmed','journey_task',?,?)
                    ON CONFLICT DO UPDATE SET content=excluded.content""",
                    (
                        owner_id,
                        f"evidence-{uuid4().hex}",
                        task["direction_id"],
                        text,
                        task_id,
                        now(),
                    ),
                )
            self.store.remember(owner_id, request_id, data, task_id)
        return self.task(owner_id, task_id)

    def facts(self, owner_id, direction_id):
        self.store.direction(owner_id, direction_id)
        return [
            payload(r)
            for r in self.db.execute(
                """SELECT e.*,t.question_id,t.stance,t.reflection,
            t.state AS task_state,t.version AS task_version,q.content AS question
            FROM direction_evidence e JOIN journey_tasks t
            ON t.owner_id=e.owner_id AND t.id=e.source_reference
            LEFT JOIN compass_entries q ON q.owner_id=t.owner_id AND q.id=t.question_id
            WHERE e.owner_id=? AND e.direction_id=? AND e.kind='fact'
                AND e.source_kind='journey_task'
            ORDER BY e.created_at DESC""",
                (owner_id, direction_id),
            )
        ]
