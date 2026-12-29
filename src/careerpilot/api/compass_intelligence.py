from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field

from careerpilot.api.auth import Identity
from careerpilot.api.compass_workspace import WorkspaceRequest, workspace_errors
from careerpilot.compass_question_actions import ActionDraft


class ResearchRequest(WorkspaceRequest):
    question_id: str | None = None
    expected_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)


class ProposalRequest(WorkspaceRequest):
    idea_ids: list[str] = Field(min_length=1, max_length=20)
    request_id: str = Field(min_length=1, max_length=128)


class SuggestionDecision(WorkspaceRequest):
    decision: Literal["link", "question", "new_direction", "keep", "reject"]
    expected_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)
    direction_id: str | None = None
    content: str | None = Field(default=None, max_length=4000)


class ConfirmAction(ActionDraft):
    expected_question_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)


class ActionUpdate(WorkspaceRequest):
    state: Literal["准备开始", "进行中", "已完成"]
    reflection: str | None = Field(default=None, max_length=2000)
    stance: Literal["continue", "concern", "undecided"] = "undecided"
    expected_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)


def build_compass_intelligence_router(*, resolve_identity, resolve_services):
    router = APIRouter(prefix="/v1/me/compass")
    identity_dependency = Depends(resolve_identity)

    @router.get("/directions/{direction_id}/research")
    async def read_research(direction_id: str, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_services()[0].get(identity.owner_id, direction_id)

    @router.post("/directions/{direction_id}/research", status_code=202)
    async def queue_research(
        direction_id: str, body: ResearchRequest, identity: Identity = identity_dependency
    ):
        with workspace_errors():
            return resolve_services()[0].queue(identity.owner_id, direction_id, **body.model_dump())

    @router.post("/idea-suggestions")
    async def suggest(body: ProposalRequest, identity: Identity = identity_dependency):
        with workspace_errors():
            return await resolve_services()[1].propose(identity.owner_id, **body.model_dump())

    @router.get("/idea-suggestions")
    async def latest_suggestions(identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_services()[1].latest(identity.owner_id)

    @router.get("/idea-suggestions/{batch_id}")
    async def read_suggestions(batch_id: str, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_services()[1].get(identity.owner_id, batch_id)

    @router.post("/idea-suggestions/{batch_id}/{suggestion_id}/decision")
    async def decide(
        batch_id: str,
        suggestion_id: str,
        body: SuggestionDecision,
        identity: Identity = identity_dependency,
    ):
        with workspace_errors():
            return resolve_services()[1].decide(
                identity.owner_id, batch_id, suggestion_id, **body.model_dump()
            )

    @router.post("/directions/{direction_id}/entries/{question_id}/action-draft")
    async def draft(direction_id: str, question_id: str, identity: Identity = identity_dependency):
        with workspace_errors():
            return await resolve_services()[2].draft(identity.owner_id, direction_id, question_id)

    @router.post("/directions/{direction_id}/entries/{question_id}/actions", status_code=201)
    async def confirm(
        direction_id: str,
        question_id: str,
        body: ConfirmAction,
        identity: Identity = identity_dependency,
    ):
        with workspace_errors():
            return resolve_services()[2].confirm(
                identity.owner_id, direction_id, question_id, **body.model_dump()
            )

    @router.patch("/actions/{task_id}")
    async def update(task_id: str, body: ActionUpdate, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_services()[2].update_task(
                identity.owner_id, task_id, **body.model_dump()
            )

    return router
