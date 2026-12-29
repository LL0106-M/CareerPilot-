from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from careerpilot.api.auth import Identity
from careerpilot.compass_workspace import WorkspaceConflictError
from careerpilot.compass_workspace_service import CompassWorkspaceService


class WorkspaceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DirectionCreate(WorkspaceRequest):
    label: str = Field(min_length=1, max_length=120)
    reason: str = Field(default="", max_length=2000)
    context: dict[str, str] = Field(default_factory=dict)
    request_id: str = Field(min_length=1, max_length=128)


class EntryCreate(WorkspaceRequest):
    kind: Literal["interest", "question", "concern", "experience", "constraint"]
    content: str = Field(min_length=1, max_length=4000)
    request_id: str = Field(min_length=1, max_length=128)


class EntryUpdate(WorkspaceRequest):
    expected_version: int = Field(ge=1)
    content: str | None = Field(default=None, min_length=1, max_length=4000)
    confirmation: Literal["confirmed", "pending"] | None = None
    resolution: Literal["open", "referenced", "resolved"] | None = None
    state: Literal["active", "paused", "archived"] | None = None

    @model_validator(mode="after")
    def changes_required(self):
        if self.model_fields_set <= {"expected_version"}:
            raise ValueError("at least one change required")
        return self


class LinkRequest(WorkspaceRequest):
    expected_version: int = Field(ge=0)
    request_id: str = Field(min_length=1, max_length=128)


@contextmanager
def workspace_errors():
    try:
        yield
    except WorkspaceConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except LookupError as error:
        raise HTTPException(status_code=404, detail="记录不存在或不可访问。") from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def build_compass_workspace_router(
    *, resolve_identity, resolve_product_store, resolve_idea_service, resolve_memory_service,
    resolve_compass_services=None,
) -> APIRouter:
    router = APIRouter(prefix="/v1/me")
    identity_dependency = Depends(resolve_identity)

    def service():
        return CompassWorkspaceService(
            resolve_product_store(), resolve_idea_service(), resolve_memory_service()
        )

    @router.get("/compass/workspace")
    async def index(identity: Identity = identity_dependency):
        return {
            "directions": resolve_product_store().compass_workspace.list_directions(
                identity.owner_id
            )
        }

    @router.post("/compass/directions", status_code=201)
    async def create_direction(
        body: DirectionCreate, response: Response, identity: Identity = identity_dependency
    ):
        store = resolve_product_store()
        with workspace_errors():
            replay = store.compass_workspace.replay(
                identity.owner_id,
                body.request_id,
                {
                    "op": "direction",
                    "label": body.label,
                    "reason": body.reason,
                    "context": store.compass_workspace.clean_context(body.context),
                },
            )
            result = store.create_compass_direction(identity.owner_id, **body.model_dump())
            if replay:
                response.status_code = 200
            return result

    @router.get("/compass/directions/{direction_id}/workspace")
    async def workspace(direction_id: str, identity: Identity = identity_dependency):
        with workspace_errors():
            result = service().get_workspace(identity.owner_id, direction_id)
            if resolve_compass_services:
                services = resolve_compass_services()
                result['role_research'] = services[0].get(identity.owner_id, direction_id)
                result['action_facts'] = {'status': 'ready', 'items': services[2].facts(identity.owner_id, direction_id)}
            return result

    @router.post("/compass/directions/{direction_id}/entries", status_code=201)
    async def create_entry(
        direction_id: str, body: EntryCreate, identity: Identity = identity_dependency
    ):
        with workspace_errors():
            return resolve_product_store().compass_workspace.create_entry(
                identity.owner_id, direction_id, **body.model_dump()
            )

    @router.patch("/compass/directions/{direction_id}/entries/{entry_id}")
    async def update_entry(
        direction_id: str,
        entry_id: str,
        body: EntryUpdate,
        identity: Identity = identity_dependency,
    ):
        with workspace_errors():
            return resolve_product_store().compass_workspace.update_entry(
                identity.owner_id, direction_id, entry_id, **body.model_dump(exclude_unset=True)
            )

    @router.get("/compass/ideas")
    async def inbox(
        filter: Literal["unlinked", "linked", "archived"] = "unlinked",
        offset: int = Query(default=0, ge=0),
        limit: int = Query(default=20, ge=1, le=50),
        identity: Identity = identity_dependency,
    ):
        return service().list_ideas(identity.owner_id, filter=filter, offset=offset, limit=limit)

    @router.put("/ideas/{idea_id}/directions/{direction_id}")
    async def link(
        idea_id: str,
        direction_id: str,
        body: LinkRequest,
        identity: Identity = identity_dependency,
    ):
        with workspace_errors():
            return service().set_idea_link(
                identity.owner_id, idea_id, direction_id, linked=True, **body.model_dump()
            )

    @router.delete("/ideas/{idea_id}/directions/{direction_id}")
    async def unlink(
        idea_id: str,
        direction_id: str,
        expected_version: int = Query(ge=1),
        request_id: str = Query(min_length=1, max_length=128),
        identity: Identity = identity_dependency,
    ):
        with workspace_errors():
            return service().set_idea_link(
                identity.owner_id,
                idea_id,
                direction_id,
                linked=False,
                expected_version=expected_version,
                request_id=request_id,
            )

    return router
