from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field

from careerpilot.api.auth import Identity
from careerpilot.api.compass_workspace import WorkspaceRequest, workspace_errors
from careerpilot.compass_question_actions import ActionDraft
from careerpilot.journey.workspace_takeaways import WorkspaceTakeaways


class FutureCreate(WorkspaceRequest):
    title: str = Field(min_length=1, max_length=120)
    prompt: str = Field(min_length=1, max_length=2000)
    assumptions: dict[str, str] = Field(default_factory=dict)
    direction_id: str | None = None
    parent_id: str | None = None
    request_id: str = Field(min_length=1, max_length=128)


class TurnCreate(WorkspaceRequest):
    text: str = Field(min_length=1, max_length=4000)
    expected_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)
    use_sources: bool = False
    use_personal_context: bool = False


class NotesUpdate(WorkspaceRequest):
    notes: dict[str, str]
    expected_version: int = Field(ge=1)


class TakeawayCreate(WorkspaceRequest):
    turn_id: str
    kind: Literal['question', 'interest', 'action']
    content: str = Field(min_length=1, max_length=2000)
    direction_id: str
    expected_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)


class DraftConfirm(ActionDraft):
    question: str = Field(min_length=1, max_length=2000)
    expected_version: int = Field(ge=1)
    request_id: str = Field(min_length=1, max_length=128)


def build_journey_workspace_router(*, resolve_identity, resolve_service):
    router = APIRouter(prefix='/v1/me/journey-workspaces')
    identity_dependency = Depends(resolve_identity)
    takeaways = None

    def extracts():
        nonlocal takeaways
        if takeaways is None:
            takeaways = WorkspaceTakeaways(resolve_service())
        return takeaways

    @router.get('/futures')
    async def futures(identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_service().list_futures(identity.owner_id)

    @router.post('/futures', status_code=201)
    async def create(body: FutureCreate, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_service().create_future(identity.owner_id, **body.model_dump())

    @router.get('/drafts')
    async def drafts(identity: Identity = identity_dependency):
        with workspace_errors():
            return extracts().drafts(identity.owner_id)

    @router.post('/drafts/{draft_id}/confirm')
    async def confirm(draft_id: str, body: DraftConfirm, identity: Identity = identity_dependency):
        with workspace_errors():
            return extracts().confirm(identity.owner_id, draft_id, **body.model_dump())

    @router.post('/actions/{task_id}')
    async def action(task_id: str, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_service().action_workspace(identity.owner_id, task_id)

    @router.get('/{workspace_id}')
    async def get(workspace_id: str, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_service().get(identity.owner_id, workspace_id)

    @router.patch('/{workspace_id}/notes')
    async def notes(workspace_id: str, body: NotesUpdate, identity: Identity = identity_dependency):
        with workspace_errors():
            return resolve_service().update_notes(identity.owner_id, workspace_id, **body.model_dump())

    @router.post('/{workspace_id}/turns')
    async def send(workspace_id: str, body: TurnCreate, identity: Identity = identity_dependency):
        with workspace_errors():
            return await resolve_service().send(identity.owner_id, workspace_id, **body.model_dump())

    @router.post('/{workspace_id}/takeaways', status_code=201)
    async def takeaway(workspace_id: str, body: TakeawayCreate, identity: Identity = identity_dependency):
        with workspace_errors():
            return extracts().create(identity.owner_id, workspace_id, **body.model_dump())

    return router
