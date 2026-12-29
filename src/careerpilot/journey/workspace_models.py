from pydantic import Field

from careerpilot.compass_research_models import StrictModel


class WorkspaceReply(StrictModel):
    reply: str = Field(min_length=1, max_length=6000)
    daily_life: list[str] = Field(default_factory=list, max_length=6)
    tradeoffs: list[str] = Field(default_factory=list, max_length=6)
    unknowns: list[str] = Field(default_factory=list, max_length=6)
    source_refs: list[str] = Field(default_factory=list, max_length=12)


def clean_fields(values, allowed, limit=4000):
    if not isinstance(values, dict) or not set(values) <= set(allowed):
        raise ValueError('不支持的字段。')
    if any(not isinstance(v, str) or len(v) > limit for v in values.values()):
        raise ValueError('填写内容过长。')
    return {k: v.strip() for k, v in values.items()}


ASSUMPTIONS = ('horizon', 'city', 'organization', 'lifestyle')
NOTES = ('draft', 'blocker', 'budget', 'support', 'waiting')
