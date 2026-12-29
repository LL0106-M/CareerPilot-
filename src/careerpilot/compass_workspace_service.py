"""Owner-checked composition across product and memory databases."""

from __future__ import annotations

import logging
import sqlite3

from careerpilot.memory.ideas import IdeaService, StorageAuthorization
from careerpilot.memory.models import MemoryStatus
from careerpilot.memory.service import MemoryService
from careerpilot.memory.unified_store import MemoryNotFoundError
from careerpilot.product_store import ProductStore

logger = logging.getLogger(__name__)


class CompassWorkspaceService:
    def __init__(self, product: ProductStore, ideas: IdeaService, memories: MemoryService):
        self.product, self.ideas, self.memories = product, ideas, memories
        self.store = product.compass_workspace

    def idea(self, owner: str, idea_id: str, *, allow_candidate=False) -> dict:
        try:
            item = self.ideas.get(owner, idea_id)
            memory = self.memories.get(owner, item.memory_id)
        except MemoryNotFoundError as error:
            raise LookupError("idea not found") from error
        statuses = (
            {MemoryStatus.ACTIVE, MemoryStatus.CANDIDATE}
            if allow_candidate
            else {MemoryStatus.ACTIVE}
        )
        if item.authorization != StorageAuthorization.GRANTED or memory.status not in statuses:
            raise LookupError("idea unavailable")
        return {
            "id": item.id,
            "title": item.title,
            "raw_text": memory.content,
            "stage": item.stage.value,
            "authorization": item.authorization.value,
            "memory_status": memory.status.value,
            "version": item.version,
            "created_at": item.created_at.isoformat(),
            "updated_at": item.updated_at.isoformat(),
            "links": self.store.list_idea_links(owner, idea_id=idea_id),
        }

    def list_ideas(self, owner_id: str, *, filter: str, offset=0, limit=20) -> dict:
        if filter not in {"unlinked", "linked", "archived"} or offset < 0 or not 1 <= limit <= 50:
            raise ValueError("invalid inbox filter")
        items = []
        for candidate in self.ideas.list_workspace_candidates(owner_id):
            try:
                item = self.idea(owner_id, candidate.id, allow_candidate=True)
            except LookupError:
                continue
            archived = item["stage"] == "archived"
            linked = any(link["state"] == "active" for link in item["links"])
            if (filter == "archived" and archived) or (
                not archived
                and ((filter == "linked" and linked) or (filter == "unlinked" and not linked))
            ):
                items.append(item)
        return {
            "items": items[offset : offset + limit],
            "next_offset": offset + limit if len(items) > offset + limit else None,
        }

    def get_linked_ideas(self, owner_id: str, direction_id: str) -> list[dict]:
        self.store.direction(owner_id, direction_id)
        result = []
        for link in self.store.list_idea_links(owner_id, direction_id=direction_id):
            if link["state"] != "active":
                continue
            try:
                result.append(self.idea(owner_id, link["idea_id"]))
            except LookupError:
                result.append({"id": link["idea_id"], "availability": "removed"})
        return result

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
        self.store.direction(owner_id, direction_id, writable=True)
        if linked:
            self.idea(owner_id, idea_id)
        elif not self.store.list_idea_links(owner_id, idea_id=idea_id, direction_id=direction_id):
            raise LookupError("link not found")
        return self.store.set_idea_link(
            owner_id,
            idea_id,
            direction_id,
            linked=linked,
            expected_version=expected_version,
            request_id=request_id,
        )

    def get_workspace(self, owner_id: str, direction_id: str) -> dict:
        direction = self.store.direction(owner_id, direction_id)
        result = {"direction": direction, "section_errors": {}}

        def roles():
            detail = self.product.get_compass_direction(owner_id, direction_id)
            dossiers = self.product.compass_dossiers.list_for_direction(owner_id, direction_id)
            counts = {d["target_id"]: len(d["documents"]) for d in dossiers}
            return [
                {
                    "target_id": b["id"],
                    "company": b["company"],
                    "business": b["business"],
                    "role": b["role"],
                    "location": b["location"],
                    "document_count": counts.get(b["id"], 0),
                }
                for b in detail["branches"]
            ]

        for name, read in {
            "entries": lambda: self.store.list_entries(owner_id, direction_id),
            "linked_ideas": lambda: self.get_linked_ideas(owner_id, direction_id),
            "role_info": roles,
        }.items():
            try:
                result[name] = {"status": "ready", "items": read()}
            except sqlite3.Error:
                logger.warning("Compass workspace section unavailable: %s", name)
                result[name] = {"status": "error", "items": []}
                result["section_errors"][name] = "暂时无法读取，请重试。"
        return result
