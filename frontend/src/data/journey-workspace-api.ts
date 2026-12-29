import { request } from './api'

export interface WorkspaceReply {
  reply: string
  daily_life: string[]
  tradeoffs: string[]
  unknowns: string[]
  source_refs: string[]
}
export interface WorkspaceTurn {
  id: string
  request_id: string
  text: string
  status: 'pending' | 'ready' | 'failed' | 'source_removed'
  use_sources: number
  use_personal_context?: number
  response: Partial<WorkspaceReply>
  sources: Array<{ id: string; title?: string; url?: string; private?: boolean }>
  error?: string
}
export interface JourneyWorkspace {
  id: string
  kind: 'future' | 'action'
  title: string
  prompt: string
  assumptions: Record<string, string>
  notes: Record<string, string>
  direction_id?: string | null
  parent_id?: string | null
  task_id?: string | null
  version: number
  turns?: WorkspaceTurn[]
}
export interface FutureInput {
  title: string; prompt: string; assumptions: Record<string, string>
  direction_id?: string | null; parent_id?: string | null; request_id: string
}
export interface TakeawayInput {
  turn_id: string; kind: 'question' | 'interest' | 'action'; content: string
  direction_id: string; expected_version: number; request_id: string
}
export interface JourneyActionDraft {
  id: string; content: string; question: string; workspace_title: string; version: number
}
export interface DirectionOption { id: string; label: string; status: string }
const root = '/v1/me/journey-workspaces'
const post = <T,>(path: string, body?: unknown) => request<T>(root + path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
export const workspaceApi = {
  futures: () => request<JourneyWorkspace[]>(root + '/futures'),
  create: (input: FutureInput) => post<JourneyWorkspace>('/futures', input),
  get: (id: string) => request<JourneyWorkspace>(`${root}/${encodeURIComponent(id)}`),
  action: (task: string) => post<JourneyWorkspace>(`/actions/${encodeURIComponent(task)}`),
  notes: (id: string, notes: Record<string, string>, version: number) => request<JourneyWorkspace>(`${root}/${encodeURIComponent(id)}/notes`, { method: 'PATCH', body: JSON.stringify({ notes, expected_version: version }) }),
  send: (id: string, input: { text: string; expected_version: number; request_id: string; use_sources: boolean; use_personal_context?: boolean }) => post<JourneyWorkspace>(`/${encodeURIComponent(id)}/turns`, input),
  takeaway: (id: string, input: TakeawayInput) => post<{ id: string; kind: string }>(`/${encodeURIComponent(id)}/takeaways`, input),
  drafts: () => request<JourneyActionDraft[]>(root + '/drafts'),
  confirm: (id: string, input: { action: string; question: string; time_budget_minutes: number; completion_criteria: string[]; expected_version: number; request_id: string }) => post<{ id: string }>(`/drafts/${encodeURIComponent(id)}/confirm`, input),
  directions: () => request<{ directions: DirectionOption[] }>('/v1/me/compass/workspace'),
}
export const workspaceError = (error: unknown) => error instanceof Error ? error.message : '暂时没有连接成功，请重试。'
