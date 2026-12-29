from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from math import sqrt
from typing import Protocol

from careerpilot.memory.contracts import AdmissionDecision, MemoryPatch, PatchOperation
from careerpilot.memory.models import (
    MemoryConfidence,
    MemoryOrigin,
    MemoryRecord,
    MemorySensitivity,
    MemorySourceType,
    MemoryStatus,
    MemoryType,
    MemoryUsageType,
    ProviderSyncState,
)
from careerpilot.memory.unified_store import MemoryVersionConflictError, SqliteUnifiedMemoryStore
from careerpilot.memory.write_policy import (
    MemoryWriteCandidate,
    classify_memory_sensitivity,
    strictest_sensitivity,
)


class MemoryQueryPurpose(StrEnum):
    COMPANION = "companion"
    PLANNING = "planning"
    REVIEW = "review"
    ACTION_PREVIEW = "action_preview"


@dataclass(frozen=True, slots=True)
class MemoryContextBundle:
    records: tuple[MemoryRecord, ...]
    relevance: dict[str, float] = field(default_factory=dict)


class MemoryEmbeddingProvider(Protocol):
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class MemoryService:
    def __init__(
        self,
        store: SqliteUnifiedMemoryStore,
        embedder: MemoryEmbeddingProvider | None = None,
        candidate_pool_limit: int = 200,
    ) -> None:
        self.store = store
        self._embedder = embedder
        self._candidate_pool_limit = max(20, min(int(candidate_pool_limit), 5000))

    def create_explicit(
        self,
        *,
        owner_id: str,
        memory_type: MemoryType,
        content: str,
        sensitivity: MemorySensitivity = MemorySensitivity.NORMAL,
        importance: int = 3,
        source_type: MemorySourceType = MemorySourceType.MANUAL,
        source_reference: str | None = None,
        preserve_original: bool = False,
    ) -> MemoryRecord:
        sensitivity = strictest_sensitivity(
            MemorySensitivity(sensitivity), classify_memory_sensitivity(content)
        )
        status = (
            MemoryStatus.CANDIDATE
            if sensitivity is MemorySensitivity.SENSITIVE
            else MemoryStatus.ACTIVE
        )
        existing = None if preserve_original else self._find_duplicate(owner_id, memory_type, content)
        if existing is not None:
            self._add_statement_evidence(existing, source_reference, content)
            return existing
        with self.store.transaction():
            record = self.store.create_memory(
                owner_id=owner_id,
                memory_type=memory_type,
                content=content,
                status=status,
                sensitivity=sensitivity,
                origin=MemoryOrigin.USER_EXPLICIT,
                source_type=source_type,
                source_reference=source_reference,
                confidence=MemoryConfidence.HIGH,
                importance=importance,
                actor_kind="user",
                preserve_content=preserve_original,
            )
            self._add_statement_evidence(record, source_reference, content)
            self._index(record)
        return record

    def remember_many_from_conversation(
        self,
        *,
        owner_id: str,
        candidates: tuple[MemoryWriteCandidate, ...],
        source_reference: str,
    ) -> tuple[MemoryRecord, ...]:
        """Persist all candidates from one completed turn, or persist none."""

        records: list[MemoryRecord] = []
        with self.store.transaction():
            for candidate in candidates:
                records.append(
                    self.remember_from_conversation(
                        owner_id=owner_id,
                        memory_type=candidate.type,
                        content=candidate.content,
                        sensitivity=candidate.sensitivity,
                        importance=candidate.importance,
                        source_reference=source_reference,
                        correction=candidate.correction,
                    )
                )
        return tuple(records)

    def remember_from_conversation(
        self,
        *,
        owner_id: str,
        memory_type: MemoryType,
        content: str,
        sensitivity: MemorySensitivity,
        importance: int,
        source_reference: str,
        correction: bool = False,
    ) -> MemoryRecord:
        """Persist an explicit user statement and retire a clearly corrected value."""

        previous = self.store.list_active_memories(owner_id, limit=200)
        record = self.create_explicit(
            owner_id=owner_id,
            memory_type=memory_type,
            content=content,
            sensitivity=sensitivity,
            importance=importance,
            source_type=MemorySourceType.CONVERSATION,
            source_reference=source_reference,
        )
        if not correction or record.status is not MemoryStatus.ACTIVE:
            return record
        for old in previous:
            if old.id == record.id or old.type is not memory_type:
                continue
            if not _is_specific_correction(record.content, old.content):
                continue
            self.store.transition_memory(
                owner_id,
                old.id,
                expected_version=old.version,
                target=MemoryStatus.SUPERSEDED,
                actor_kind="user",
            )
            self.store.add_relation(owner_id, record.id, old.id, "supersedes")
        return record

    def propose(
        self,
        *,
        owner_id: str,
        memory_type: MemoryType,
        content: str,
        origin: MemoryOrigin,
        source_type: MemorySourceType,
        source_reference: str | None = None,
        sensitivity: MemorySensitivity = MemorySensitivity.NORMAL,
        confidence: MemoryConfidence = MemoryConfidence.MEDIUM,
        importance: int = 3,
        contradicts_memory_id: str | None = None,
        metadata: dict[str, object] | None = None,
    ) -> MemoryRecord:
        sensitivity = strictest_sensitivity(
            MemorySensitivity(sensitivity), classify_memory_sensitivity(content)
        )
        existing = self._find_duplicate(owner_id, memory_type, content)
        if existing is not None:
            self._add_statement_evidence(existing, source_reference, content)
            return existing
        record = self.store.create_memory(
            owner_id=owner_id,
            memory_type=memory_type,
            content=content,
            status=MemoryStatus.CANDIDATE,
            sensitivity=sensitivity,
            origin=origin,
            source_type=source_type,
            source_reference=source_reference,
            confidence=confidence,
            importance=importance,
            metadata=metadata,
            actor_kind="agent" if origin is MemoryOrigin.AGENT_EXTRACTED else "system",
        )
        self._add_statement_evidence(record, source_reference, content)
        self._index(record)
        if contradicts_memory_id is not None:
            self.store.add_relation(owner_id, record.id, contradicts_memory_id, "contradicts")
        return record

    def get(self, owner_id: str, memory_id: str) -> MemoryRecord:
        return self.store.get_memory(owner_id, memory_id)

    def update(
        self,
        owner_id: str,
        memory_id: str,
        *,
        expected_version: int,
        **changes: object,
    ) -> MemoryRecord:
        current = self.get(owner_id, memory_id)
        if current.version != expected_version:
            raise MemoryVersionConflictError("Memory version conflict")
        content = str(changes.get("content", current.content))
        sensitivity = strictest_sensitivity(
            current.sensitivity,
            MemorySensitivity(changes.get("sensitivity", current.sensitivity)),
            classify_memory_sensitivity(content),
        )
        changes["sensitivity"] = sensitivity
        if (
            current.status is MemoryStatus.ACTIVE
            and sensitivity is MemorySensitivity.SENSITIVE
            and current.sensitivity is not MemorySensitivity.SENSITIVE
        ):
            replacement = self._create_sensitive_replacement(
                current,
                owner_id=owner_id,
                memory_type=changes.get("type", current.type),
                content=content,
                confidence=changes.get("confidence", current.confidence),
                importance=int(changes.get("importance", current.importance)),
                metadata=changes.get("metadata", current.metadata),
            )
            return replacement
        updated = self.store.update_memory(
            owner_id, memory_id, expected_version=expected_version, **changes
        )
        if "content" in changes:
            self._index(updated)
        return updated

    def list(
        self,
        owner_id: str,
        *,
        statuses: tuple[MemoryStatus, ...] | None = None,
        types: tuple[MemoryType, ...] | None = None,
        query: str | None = None,
        limit: int = 100,
    ) -> tuple[MemoryRecord, ...]:
        return self.store.list_memories(
            owner_id, statuses=statuses, types=types, query=query, limit=limit
        )

    def confirm(self, owner_id: str, memory_id: str, *, expected_version: int) -> MemoryRecord:
        supersedes = tuple(
            target_id
            for _source_id, target_id, relation_type in self.store.list_relations(
                owner_id, memory_id
            )
            if relation_type == "supersedes"
        )
        if len(supersedes) == 1:
            candidate = self.get(owner_id, memory_id)
            replaced_version = candidate.metadata.get("replaces_version")
            if not isinstance(replaced_version, int):
                raise MemoryVersionConflictError("Replacement source version missing")
            return self.store.activate_replacement(
                owner_id,
                memory_id,
                expected_version=expected_version,
                replaced_memory_id=supersedes[0],
                expected_replaced_version=replaced_version,
            )
        return self.store.transition_memory(
            owner_id,
            memory_id,
            expected_version=expected_version,
            target=MemoryStatus.ACTIVE,
            actor_kind="user",
        )

    def pause(self, owner_id: str, memory_id: str, *, expected_version: int) -> MemoryRecord:
        return self.store.transition_memory(
            owner_id,
            memory_id,
            expected_version=expected_version,
            target=MemoryStatus.PAUSED,
            actor_kind="user",
        )

    def resume(self, owner_id: str, memory_id: str, *, expected_version: int) -> MemoryRecord:
        return self.store.transition_memory(
            owner_id,
            memory_id,
            expected_version=expected_version,
            target=MemoryStatus.ACTIVE,
            actor_kind="user",
        )

    def delete(self, owner_id: str, memory_id: str, *, expected_version: int) -> MemoryRecord:
        with self.store.transaction():
            deleted = self.store.transition_memory(
                owner_id,
                memory_id,
                expected_version=expected_version,
                target=MemoryStatus.DELETED,
                actor_kind="user",
            )
            self.store.upsert_provider_sync(
                owner_id,
                memory_id,
                state=ProviderSyncState.DELETE_PENDING,
            )
        return deleted

    def apply_patch_plan(
        self,
        *,
        owner_id: str,
        source_turn_id: str,
        patches: tuple[MemoryPatch, ...],
    ) -> tuple[MemoryRecord, ...]:
        """Apply one governed turn atomically and audit every proposal."""

        results: list[MemoryRecord] = []
        with self.store.transaction():
            for patch in patches:
                result: MemoryRecord | None = None
                decision = patch.admission.decision
                if decision in {AdmissionDecision.IGNORE, AdmissionDecision.REJECT}:
                    self._record_patch_audit(owner_id, source_turn_id, patch, None)
                    continue
                if patch.operation is PatchOperation.NOOP:
                    if patch.target_memory_id is not None:
                        result = self.store.get_memory(owner_id, patch.target_memory_id)
                elif patch.operation is PatchOperation.DELETE:
                    target = self.store.get_memory(owner_id, str(patch.target_memory_id))
                    if decision is AdmissionDecision.COMMIT:
                        result = self.store.transition_memory(
                            owner_id,
                            target.id,
                            expected_version=target.version,
                            target=MemoryStatus.DELETED,
                            actor_kind="memory_pipeline",
                        )
                        self.store.upsert_provider_sync(
                            owner_id,
                            target.id,
                            state=ProviderSyncState.DELETE_PENDING,
                        )
                elif patch.operation is PatchOperation.UPDATE:
                    target = self.store.get_memory(owner_id, str(patch.target_memory_id))
                    if decision is AdmissionDecision.COMMIT:
                        result = self.store.update_memory(
                            owner_id,
                            target.id,
                            expected_version=target.version,
                            actor_kind="memory_pipeline",
                            content=patch.claim.content[:1000],
                            sensitivity=patch.claim.sensitivity,
                            confidence=patch.claim.confidence,
                        )
                        self._queue_provider_sync(result)
                else:
                    result = self._create_from_patch(
                        owner_id=owner_id,
                        source_turn_id=source_turn_id,
                        patch=patch,
                    )
                    if (
                        patch.operation is PatchOperation.SUPERSEDE
                        and decision is AdmissionDecision.COMMIT
                    ):
                        target = self.store.get_memory(owner_id, str(patch.target_memory_id))
                        self.store.transition_memory(
                            owner_id,
                            target.id,
                            expected_version=target.version,
                            target=MemoryStatus.SUPERSEDED,
                            actor_kind="memory_pipeline",
                        )
                        self.store.add_relation(owner_id, result.id, target.id, "supersedes")
                    if decision is AdmissionDecision.COMMIT:
                        self._queue_provider_sync(result)
                if result is not None:
                    results.append(result)
                self._record_patch_audit(owner_id, source_turn_id, patch, result)
        return tuple(results)

    def _create_from_patch(
        self,
        *,
        owner_id: str,
        source_turn_id: str,
        patch: MemoryPatch,
    ) -> MemoryRecord:
        claim = patch.claim
        status = (
            MemoryStatus.ACTIVE
            if patch.admission.decision is AdmissionDecision.COMMIT
            else MemoryStatus.CANDIDATE
        )
        record = self.store.create_memory(
            owner_id=owner_id,
            memory_type=claim.memory_type,
            content=claim.content[:1000],
            status=status,
            sensitivity=claim.sensitivity,
            origin=(
                MemoryOrigin.AGENT_EXTRACTED
                if claim.authorship.value in {"agent_inferred", "system_observed"}
                else MemoryOrigin.USER_EXPLICIT
            ),
            source_type=MemorySourceType.CONVERSATION,
            source_reference=source_turn_id,
            confidence=claim.confidence,
            importance=3,
            metadata={
                "cognitive_class": claim.cognitive_class.value,
                "authorship": claim.authorship.value,
                "durability": claim.durability.value,
                "admission_reason": patch.admission.reason_code,
            },
            actor_kind="memory_pipeline",
        )
        for evidence in claim.evidence:
            self.store.add_evidence(
                owner_id,
                record.id,
                kind="claim_source",
                source_reference=evidence.message_id,
                excerpt=evidence.excerpt,
            )
        self._index(record)
        return record

    def _queue_provider_sync(self, record: MemoryRecord) -> None:
        from hashlib import sha256

        self.store.upsert_provider_sync(
            record.owner_id,
            record.id,
            state=ProviderSyncState.PENDING,
            content_hash=sha256(record.content.encode("utf-8")).hexdigest(),
        )

    def _record_patch_audit(
        self,
        owner_id: str,
        source_turn_id: str,
        patch: MemoryPatch,
        result: MemoryRecord | None,
    ) -> None:
        self.store.record_patch_audit(
            owner_id=owner_id,
            source_turn_id=source_turn_id,
            operation=patch.operation,
            decision=patch.admission.decision,
            reason_code=patch.admission.reason_code,
            result_memory_id=result.id if result is not None else None,
        )

    def search_context(
        self,
        *,
        owner_id: str,
        query: str,
        purpose: MemoryQueryPurpose,
        limit: int = 8,
        explicit_personal_recall: bool = False,
        broad_recall: bool = False,
    ) -> MemoryContextBundle:
        tokens = _lexical_tokens(query)
        query_cjk = "".join(re.findall(r"[\u4e00-\u9fff]", query))
        query_bigrams = {query_cjk[index : index + 2] for index in range(len(query_cjk) - 1)}
        active = self.store.list_active_memories(
            owner_id, limit=self._candidate_pool_limit
        )
        vectors = self.store.get_embeddings(owner_id, tuple(item.id for item in active))
        query_vector = self._embed_query(query) if vectors else None
        ranked: list[tuple[float, MemoryRecord]] = []
        for record in active:
            if record.sensitivity is MemorySensitivity.SENSITIVE and (
                not explicit_personal_recall or purpose is MemoryQueryPurpose.ACTION_PREVIEW
            ):
                continue
            content = record.content.casefold()
            content_tokens = _lexical_tokens(content)
            overlap = len(set(tokens) & set(content_tokens))
            score = float(overlap * 3)
            content_cjk = "".join(re.findall(r"[\u4e00-\u9fff]", content))
            content_bigrams = {
                content_cjk[index : index + 2] for index in range(len(content_cjk) - 1)
            }
            bigram_overlap = len(query_bigrams & content_bigrams)
            score += min(8, bigram_overlap) * 1.25
            dense_score = _cosine(query_vector, vectors.get(record.id))
            if dense_score is not None:
                score += max(0.0, dense_score) * 8
            lexical_match = overlap > 0 or bigram_overlap > 0 or query.casefold() in content
            semantic_match = dense_score is not None and dense_score >= 0.35
            if query.strip() and not broad_recall and not (
                lexical_match or semantic_match
            ):
                continue
            score += record.importance * 0.7
            score += {MemoryConfidence.HIGH: 1.5, MemoryConfidence.MEDIUM: 0.75}.get(
                record.confidence, 0
            )
            score += _purpose_weight(purpose, record.type)
            score += _recency_weight(record.updated_at)
            ranked.append((score, record))
        ranked.sort(key=lambda item: (item[0], item[1].updated_at), reverse=True)
        selected = ranked[: max(1, min(limit, 20))]
        return MemoryContextBundle(
            tuple(record for _, record in selected),
            {record.id: round(score, 4) for score, record in selected},
        )

    def record_context_usage(
        self,
        owner_id: str,
        records: tuple[MemoryRecord, ...],
        *,
        turn_id: str,
        purpose: MemoryQueryPurpose,
    ) -> None:
        usage_type = (
            MemoryUsageType.ACTION_PREVIEW
            if purpose is MemoryQueryPurpose.ACTION_PREVIEW
            else MemoryUsageType.ANSWER_CONTEXT
        )
        for record in records:
            self.store.record_usage(
                owner_id,
                record.id,
                turn_id=turn_id,
                usage_type=usage_type,
                result_reference="completed_run",
            )

    def record_context_usage_by_ids(
        self,
        owner_id: str,
        memory_ids: tuple[str, ...],
        *,
        turn_id: str,
        purpose: MemoryQueryPurpose,
    ) -> None:
        records: list[MemoryRecord] = []
        for memory_id in dict.fromkeys(memory_ids):
            try:
                records.append(self.get(owner_id, memory_id))
            except Exception:
                continue
        self.record_context_usage(
            owner_id,
            tuple(records),
            turn_id=turn_id,
            purpose=purpose,
        )

    def _find_duplicate(
        self, owner_id: str, memory_type: MemoryType, content: str
    ) -> MemoryRecord | None:
        normalized = " ".join(content.split()).casefold()
        for record in self.store.list_memories(owner_id, types=(memory_type,), limit=200):
            if record.content.casefold() == normalized:
                return record
        return None

    def _create_sensitive_replacement(
        self,
        current: MemoryRecord,
        *,
        owner_id: str,
        memory_type: object,
        content: str,
        confidence: object,
        importance: int,
        metadata: object,
    ) -> MemoryRecord:
        replacement_metadata = (
            dict(metadata) if isinstance(metadata, dict) else dict(current.metadata)
        )
        replacement_metadata["replaces_version"] = current.version
        with self.store.transaction():
            record = self.store.create_memory(
                owner_id=owner_id,
                memory_type=MemoryType(memory_type),
                content=content,
                status=MemoryStatus.CANDIDATE,
                sensitivity=MemorySensitivity.SENSITIVE,
                origin=MemoryOrigin.USER_EXPLICIT,
                source_type=current.source_type,
                source_reference=current.source_reference,
                confidence=MemoryConfidence(confidence),
                importance=importance,
                metadata=replacement_metadata,
                actor_kind="user",
            )
            self._add_statement_evidence(record, current.source_reference, content)
            self.store.add_relation(owner_id, record.id, current.id, "supersedes")
            self._index(record)
        return record

    def _add_statement_evidence(
        self, record: MemoryRecord, source_reference: str | None, content: str
    ) -> None:
        self.store.add_evidence(
            record.owner_id,
            record.id,
            kind="user_statement",
            source_reference=source_reference,
            excerpt=content,
        )

    def _index(self, record: MemoryRecord) -> None:
        if self._embedder is None:
            return
        try:
            vectors = self._embedder.embed_documents([record.content])
            if vectors and vectors[0]:
                self.store.upsert_embedding(record.owner_id, record.id, vectors[0])
        except Exception:
            # Dense recall is optional. Lexical recall must remain available when the
            # embedding provider is temporarily unavailable.
            return

    def _embed_query(self, query: str) -> tuple[float, ...] | None:
        if self._embedder is None:
            return None
        try:
            vector = self._embedder.embed_query(query)
            return tuple(vector) if vector else None
        except Exception:
            return None


def _lexical_tokens(text: str) -> tuple[str, ...]:
    latin = tuple(re.findall(r"[a-z0-9_+#.-]+", text.casefold()))
    cjk = "".join(re.findall(r"[\u4e00-\u9fff]", text))
    cjk_bigrams = tuple(cjk[index : index + 2] for index in range(len(cjk) - 1))
    return tuple(dict.fromkeys((*latin, *cjk_bigrams)))


def _is_specific_correction(new_content: str, old_content: str) -> bool:
    new_subject = _memory_subject(new_content)
    old_subject = _memory_subject(old_content)
    if len(new_subject) < 3 or len(old_subject) < 3:
        return False
    if new_subject in old_subject or old_subject in new_subject:
        return True
    return False


def _memory_subject(content: str) -> str:
    normalized = content.casefold()
    for marker in (
        "更正一下",
        "之前说错了",
        "现在改为",
        "不再",
        "以前",
        "更新我的偏好",
        "修改我的偏好",
        "我更喜欢",
        "我喜欢",
        "更喜欢",
        "喜欢",
        "我更看重",
        "更看重",
        "我不能接受",
        "不能接受",
    ):
        normalized = normalized.replace(marker, "")
    return "".join(re.findall(r"[a-z0-9_+#.-]+|[\u4e00-\u9fff]", normalized))


def _cosine(
    left: tuple[float, ...] | None, right: tuple[float, ...] | None
) -> float | None:
    if left is None or right is None or len(left) != len(right) or not left:
        return None
    left_norm = sqrt(sum(value * value for value in left))
    right_norm = sqrt(sum(value * value for value in right))
    if left_norm == 0 or right_norm == 0:
        return None
    return sum(a * b for a, b in zip(left, right, strict=True)) / (left_norm * right_norm)


def _purpose_weight(purpose: MemoryQueryPurpose, memory_type: MemoryType) -> float:
    preferred = {
        MemoryQueryPurpose.COMPANION: {
            MemoryType.PREFERENCE,
            MemoryType.FACT,
            MemoryType.EXPERIENCE,
        },
        MemoryQueryPurpose.PLANNING: {
            MemoryType.GOAL,
            MemoryType.CONSTRAINT,
            MemoryType.DECISION,
            MemoryType.PREFERENCE,
        },
        MemoryQueryPurpose.REVIEW: {
            MemoryType.EXPERIENCE,
            MemoryType.DECISION,
            MemoryType.GOAL,
        },
        MemoryQueryPurpose.ACTION_PREVIEW: {
            MemoryType.CONSTRAINT,
            MemoryType.DECISION,
            MemoryType.PREFERENCE,
        },
    }
    return 1.5 if memory_type in preferred[purpose] else 0.0


def _recency_weight(updated_at: datetime) -> float:
    age_days = max(0, (datetime.now(UTC) - updated_at.astimezone(UTC)).days)
    if age_days <= 30:
        return 1.0
    if age_days <= 180:
        return 0.4
    return 0.0
