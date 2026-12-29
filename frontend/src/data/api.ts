import type { JobRecord, JourneyItem, PersonalDocument } from './types'
import { announceAuthExpired } from '../auth/auth-events'

export interface Account {
  id: string
  username: string
  email: string
}

export interface ChatRequest {
  message: string
  conversation_id?: string
  support_mode?: 'listen' | 'organize' | 'explore' | 'act'
  page_context?: {
    page: string
    label: string
    path: string
    entity_id?: string
    selected_content?: string
  }
}

export interface ChatResponse {
  conversation_id: string
  run_id: string
  result_status: 'completed' | 'partial' | 'blocked' | 'failed' | 'cancelled'
  reply: string
  support_mode: string
  primary_intent: string
  retrieval_sources: string[]
  memory_read_status: string
  memory_write_status: string
  memory_provider_status: string
  dreaming_status: string
  memory_ids: string[]
  citation_ids: string[]
  citation_warnings: string[]
  direction_signal?: DirectionSignal
  compass_update_batch?: CompassUpdateBatch
  compass_record?: CompassRecord
}

export interface CompassRecord {
  id: string
  direction_id?: string | null
  direction_label?: string | null
  conversation_id: string
  source_turn_id: string
  kind: 'concern' | 'research' | 'decision' | 'note'
  content: string
  assistant_context: string
  created_at: string
}

export interface CompassUpdateItem {
  id: string
  kind: 'direction' | 'company' | 'business' | 'role' | 'location' | 'constraint' | 'profile' | 'evidence'
  value: string
  explicitness: 'explicit' | 'implicit'
  status: 'applied' | 'pending' | 'undone'
  source_quote: string
}

export interface CompassUpdateBatch {
  id: string
  run_id: string
  conversation_id: string
  direction_id?: string | null
  branch_id?: string | null
  source_quote: string
  status: 'committed' | 'undone'
  created_at: string
  items: CompassUpdateItem[]
}

export interface DirectionSignal {
  id: string
  label: string
  explicitness: 'implicit' | 'explicit'
  source_quote: string
  reason: string
  confidence: number
  suggested_action: 'ask_to_add' | 'add_to_compass'
  status: 'pending' | 'accepted'
}

export interface DashboardDirection {
  id: string
  label: string
  status: 'confirmed' | 'paused' | 'archived'
  source_signal_id: string
  source_kind: 'conversation' | 'idea' | 'manual'
  source_quote: string
  reason: string
  confidence: number
}

export interface DirectionBranch {
  id: string
  direction_id: string
  company: string
  business: string
  role: string
  location: string
  status: 'active' | 'paused' | 'archived'
}

export interface JourneyBranch {
  id: string
  journey_id: string
  compass_branch_id?: string | null
  kind: 'common' | 'target'
  title: string
  status: 'draft' | 'active' | 'paused' | 'completed' | 'archived'
  rationale: string
  company?: string
  business?: string
  role?: string
  location?: string
}

export interface DirectionSummary {
  direction_id: string
  reason: string
  unknown_question: string
  recent_change: string
  next_validation: string
  updated_at: string
}

export interface ExplorationThread {
  id: string
  seed_text: string
  working_question: string
  status: 'active' | 'paused' | 'resolved' | 'archived'
  focus_node_id?: string | null
  source_direction_id?: string | null
}

export interface CareerNode {
  id: string
  thread_id: string
  node_type: 'domain' | 'role_family' | 'role' | 'organization_context' | 'organization' | 'business_context' | 'location_context' | 'target'
  raw_label: string
  canonical_label: string
  status: string
  source_reference?: string | null
}

export interface CareerEdge {
  id: string
  thread_id: string
  from_node_id: string
  to_node_id: string
  relation_type: string
  status: string
}

export interface CareerEvidence {
  id: string
  thread_id: string
  node_id?: string | null
  kind: 'support' | 'counter' | 'unknown'
  source_type: string
  source_reference: string
  excerpt: string
  confidence: number
  confirmation_status: string
  status: string
}

export interface ExplorationView {
  thread: ExplorationThread
  focus?: CareerNode | null
  nodes: CareerNode[]
  edges: CareerEdge[]
  supporting_evidence: CareerEvidence[]
  counter_evidence: CareerEvidence[]
  unknowns: CareerEvidence[]
  active_hook?: OpenLoop | null
  bobo_commitment?: AgentCommitment | null
}

export interface OpenLoop {
  id: string
  thread_id?: string | null
  episode_id?: string | null
  kind: string
  initiator: string
  user_need: string
  agent_need: string
  trigger_condition: string
  status: 'active' | 'resolved' | 'dismissed'
}

export interface AgentCommitment {
  id: string
  thread_id?: string | null
  open_loop_id?: string | null
  description: string
  executor_kind: string
  status: 'queued' | 'running' | 'completed' | 'failed'
  result_reference?: string | null
}

export interface RelationshipDimension {
  dimension: 'pace' | 'structure' | 'challenge' | 'initiative' | 'tone' | 'detail'
  value: string
  source: string
  confidence: number
  status: 'candidate' | 'confirmed'
  signal_count: number
}

export interface RelationshipProfile {
  core: { version: string; principles: string[] }
  dimensions: RelationshipDimension[]
}

export interface DashboardJourney {
  id: string
  direction_id: string
  title: string
  status: 'active' | 'paused' | 'completed'
  why: string
  created_at?: string
  updated_at?: string
}

export interface KnowledgeCollectionJob {
  id: string
  direction_id: string
  journey_id?: string | null
  purpose: 'job_opportunity' | 'interview_archive' | 'learning_resource'
  query: string
  status: 'queued' | 'collecting' | 'completed' | 'partial' | 'failed'
  attempts: number
  last_error?: string | null
}

export interface DirectionJourneyStart {
  journey: DashboardJourney
  tasks: JourneyItem[]
  branches?: JourneyBranch[]
  collection_jobs: KnowledgeCollectionJob[]
}

export interface CompassDirection extends DashboardDirection {
  branch_count: number
  support_count: number
  counter_count: number
  unknown_count: number
  summary: Partial<DirectionSummary>
  branches: DirectionBranch[]
}

export interface CompassHomeResponse {
  mode: 'empty' | 'single_direction' | 'multiple_directions'
  directions: CompassDirection[]
  focus_question: string
  recent_ideas: DashboardIdea[]
  pending_return_count: number
  records: CompassRecord[]
}

export interface WorkspaceDirection extends DashboardDirection {
  version: number
  context: { organization_type?: string; industry?: string; business_line?: string }
  created_at: string
  updated_at: string
}
export type EntryKind = 'interest' | 'question' | 'concern' | 'experience' | 'constraint'
export interface CompassEntry {
  id: string; direction_id: string; kind: EntryKind; content: string
  confirmation: 'confirmed' | 'pending'; resolution: 'open' | 'referenced' | 'resolved' | null
  state: 'active' | 'paused' | 'archived'; version: number
  source: { kind: 'manual' | 'exploration'; reference: string | null }
  created_at: string; updated_at: string
}
export interface IdeaDirectionLink {
  direction_id: string; direction_label: string; direction_status: WorkspaceDirection['status']
  state: 'active' | 'removed'; version: number
}
export interface WorkspaceIdea {
  id: string; title: string; raw_text: string; stage: string; authorization: string
  memory_status: string; version: number; created_at: string; updated_at: string
  links: IdeaDirectionLink[]
}
export type IdeaFilter = 'unlinked' | 'linked' | 'archived'
export interface RoleTarget {
  target_id: string; company: string; business: string; role: string; location: string; document_count: number
}
export interface CompassWorkspace {
  direction: WorkspaceDirection
  entries: { status: 'ready' | 'error'; items: CompassEntry[] }
  linked_ideas: { status: 'ready' | 'error'; items: (WorkspaceIdea | { id: string; availability: 'removed' })[] }
  role_info: { status: 'ready' | 'error'; items: RoleTarget[] }
  section_errors: Record<string, string>
  role_research?: RoleResearchResult
  action_facts?: { status: 'ready' | 'error'; items: ActionFact[] }
}
export interface RoleSource { id: string; title?: string; url?: string; excerpt?: string; source_kind?: string; access_level?: string; availability?: string }
export interface RoleFragment { id: string; theme: string; content: string; scope: string; source_refs: string[]; question_ids: string[]; needs_verification: boolean; conflict_group?: string | null }
export interface RoleResearchResult {
  job: { status: 'queued' | 'collecting' | 'completed' | 'partial' | 'failed'; last_error?: string | null } | null
  snapshot: { id: string; created_at: string; content: { sources: RoleSource[]; fragments: RoleFragment[]; source_removed?: boolean } } | null
}
export interface IdeaSuggestion { id: string; title: string; reason: string; idea_ids: string[]; direction_ids: string[]; question: string; decision: string | null }
export interface SuggestionBatch { id: string; version: number; status: string; suggestions: IdeaSuggestion[] }
export interface QuestionDraft { action: string; time_budget_minutes: number; completion_criteria: string[]; question_version: number; model_status: string }
export interface ActionFact { id: string; content: string; question_id?: string; question?: string; stance: 'continue' | 'concern' | 'undecided'; source_reference: string }
export interface DirectionInput { label: string; reason: string; context: WorkspaceDirection['context'] }

export interface CompassEvidence {
  id: string
  direction_id: string
  branch_id?: string | null
  kind: string
  content: string
  status: 'supporting' | 'counter' | 'unknown'
  source_kind: string
  source_quote?: string | null
}

export type RequirementStatus = 'supported' | 'related' | 'unprovided' | 'conflict'

export interface CompassJobDocument {
  id: string
  title: string
  url: string
  text: string
  created_at: string
  origin: 'user_provided'
  summary?: string
  business_summary?: string
  responsibilities: string[]
  requirements: string[]
  location?: string
  experience?: string
  department?: string
  salary?: string
}

export interface CompassRequirement {
  id: string
  document_id: string
  text: string
  assessment: { status: RequirementStatus; evidence: string; source: 'user_assessment'; updated_at?: string | null }
}

export interface CompassDossier {
  target_id: string
  documents: CompassJobDocument[]
  requirements: CompassRequirement[]
  assessment_summary: Record<RequirementStatus, number>
}

export interface CompassDirectionDetail {
  direction: DashboardDirection
  branches: DirectionBranch[]
  evidence: CompassEvidence[]
  evidence_summary: { supporting: number; counter: number; unknown: number }
  open_questions: string[]
  collection_jobs: KnowledgeCollectionJob[]
  recent_journey?: DashboardJourney | null
  source: { kind: string; quote: string; reason: string }
  records: CompassRecord[]
  dossiers?: CompassDossier[]
  job_sources: Array<{
    id: string
    branch_id?: string | null
    target_ids?: string[]
    title: string
    publisher: string
    url: string
    excerpt: string
    summary?: string
    responsibilities?: string[]
    requirements?: string[]
    location?: string
    experience?: string
    department?: string
    updated_at: string
    match_type: 'exact_target' | 'same_company' | 'candidate_target'
  }>
}

export interface DirectionJourneyDraft {
  question: string
  action: string
  time_budget_minutes: number
  completion_criteria: string[]
}

export interface FuturePath {
  kind: 'continue' | 'adjacent' | 'unexpected'
  label: string
  title: string
  summary: string
  signals: string[]
  tension: string
  question: string
}

export interface FutureLetter {
  id: string
  journey_id: string
  message: string
  paths: FuturePath[]
  created_at: string
  takeaway?: { path_kind: FuturePath['kind']; question: string; created_at: string } | null
}

export interface ConversationSummary {
  id: string
  title: string
  updated_at: string
  message_count: number
}

export interface ConversationDetail {
  id: string
  title: string
  updated_at: string
  messages: Array<{ role: 'user' | 'agent'; content: string }>
}

export interface DashboardHypothesis {
  id: string
  content?: string
  statement?: string
  confidence?: string
  status: string
  section?: string
  evidence?: string[]
}

export interface DashboardIdea {
  id: string
  title: string
  raw_text?: string
  content?: string
  stage: string
  version?: number
  created_at?: string
}

export interface DreamingReview {
  id?: string
  local_date?: string
  date?: string
  summary?: string
  title?: string
  observations?: unknown[]
}

export interface DashboardResponse {
  hypotheses: DashboardHypothesis[]
  journey: JourneyItem[]
  ideas: DashboardIdea[]
  dreaming: DreamingReview[]
  memories: unknown[]
  directions?: DashboardDirection[]
  direction_signals?: DirectionSignal[]
  journeys?: DashboardJourney[]
  collection_jobs?: KnowledgeCollectionJob[]
  compass_update_batches?: CompassUpdateBatch[]
  direction_branches?: DirectionBranch[]
  journey_branches?: JourneyBranch[]
  direction_summaries?: DirectionSummary[]
  exploration_views?: ExplorationView[]
  career_profile?: Array<{ id: string; category: string; value: string; status: string }>
  direction_evidence?: Array<{ id: string; direction_id: string; branch_id?: string | null; kind: string; content: string; source_quote?: string | null; source_kind: string }>
}

export type CanonicalMemoryType = 'fact' | 'preference' | 'goal' | 'constraint' | 'idea' | 'experience' | 'decision' | 'hypothesis'
export type CanonicalMemoryStatus = 'candidate' | 'active' | 'paused' | 'superseded' | 'deleted'

export interface CanonicalMemory {
  id: string
  type: CanonicalMemoryType
  content: string
  status: CanonicalMemoryStatus
  sensitivity: 'normal' | 'private' | 'sensitive'
  origin: 'user_explicit' | 'agent_extracted' | 'dreaming' | 'imported'
  source_type: 'conversation' | 'manual' | 'integration' | 'dreaming' | 'migration'
  source_reference: string | null
  confidence: 'low' | 'medium' | 'high'
  importance: number
  version: number
  created_at: string
  updated_at: string
  last_used_at: string | null
  expires_at: string | null
  deleted_at: string | null
  metadata: Record<string, unknown>
}

export interface DreamingHypothesis {
  statement: string
  confidence_band: 'low' | 'medium' | 'high'
  supporting_evidence_ids: string[]
  open_questions: string[]
}

export interface DreamingResult {
  id: string
  local_date: string
  version: number
  updated_at: string
  summary: string
  wins: string[]
  ideas: string[]
  blockers: string[]
  open_loops: string[]
  tomorrow_step: string | null
  hypotheses: DreamingHypothesis[]
}

export interface DreamingJob {
  job_id: string
  status: 'queued' | 'processing' | 'completed' | 'failed'
  local_date: string
  error?: string | null
  result?: DreamingResult | null
}

export interface ApiJob {
  id: string
  company_type?: string
  company?: string
  company_name?: string
  role?: string
  job_title?: string
  role_type?: string
  job_type?: string
  role_family?: string
  location?: string
  posted_at?: string
  deadline?: string
  deadline_status?: string
  source?: string
  source_url?: string
  updated_at?: string
  description?: string
  requirements?: string[]
}

export interface ApiDocument {
  id: string
  title: string
  category: string
  file_format: string
  size_text: string
  uploaded_at: string
  status: string
  retrieval_enabled: boolean
}

export interface PreparationResource {
  id: string
  title: string
  publisher: string
  category: string
  format: string
  url: string
  description: string
  updated_at: string
  source_type: string
}

export interface InterviewArchiveResource {
  id: string
  title: string
  publisher: string
  year?: string | null
  round?: string | null
  trust: 'official' | 'first_party' | 'experience' | 'unverified'
  url: string
  excerpt: string
  updated_at: string
  source_type: string
}

export interface ActionPreview {
  action_id: string
  provider_id: string
  capability: string
  payload: Record<string, unknown>
  preview_hash: string
  requires_confirmation: boolean
}

export interface CollectedJobSource {
  id: string
  title: string
  publisher: string
  url: string
  description: string
  updated_at: string
  source_type: string
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function responseError(response: Response, path: string): Promise<ApiError> {
  let message = `请求失败（${response.status}）`
  try {
    const body = await response.json() as { detail?: unknown }
    if (typeof body.detail === 'string') message = body.detail
    else if (Array.isArray(body.detail)) message = '请检查填写内容后重试。'
  } catch {
    // Keep the status-based message when a proxy returns a non-JSON body.
  }
  if (response.status === 401 && path !== '/v1/auth/me' && path !== '/v1/auth/login') announceAuthExpired()
  return new ApiError(response.status, message)
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch(path, { ...init, headers, credentials: 'include' })
  } catch {
    throw new ApiError(0, '暂时无法连接 CareerPilot 服务，请稍后重试。')
  }
  if (!response.ok) {
    throw await responseError(response, path)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function streamChat(
  body: ChatRequest,
  onDelta: (text: string) => void,
  onStarted?: (runId: string) => void,
): Promise<ChatResponse> {
  let response: Response
  try {
    response = await fetch('/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      credentials: 'include',
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, '暂时无法连接 CareerPilot 服务，请稍后重试。')
  }
  if (!response.ok) {
    throw await responseError(response, '/v1/chat/stream')
  }
  if (!response.body) throw new ApiError(0, '服务没有返回可读取的回复。')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed: ChatResponse | undefined

  const consumeFrame = (frame: string) => {
    let eventName = 'message'
    const dataLines: string[] = []
    frame.split(/\r?\n/).forEach((line) => {
      if (line.startsWith('event:')) eventName = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    })
    if (dataLines.length === 0) return
    const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>
    if (eventName === 'started' && typeof payload.run_id === 'string') onStarted?.(payload.run_id)
    if (eventName === 'delta' && typeof payload.text === 'string') onDelta(payload.text)
    if (eventName === 'completed') completed = payload as unknown as ChatResponse
    if (eventName === 'error') {
      throw new ApiError(0, typeof payload.message === 'string' ? payload.message : '回复中断，请重试。')
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    let boundary = buffer.search(/\r?\n\r?\n/)
    while (boundary >= 0) {
      const frame = buffer.slice(0, boundary)
      const separator = buffer.slice(boundary).match(/^\r?\n\r?\n/)?.[0] || '\n\n'
      buffer = buffer.slice(boundary + separator.length)
      if (frame.trim()) consumeFrame(frame)
      boundary = buffer.search(/\r?\n\r?\n/)
    }
    if (done) break
  }
  if (buffer.trim()) consumeFrame(buffer)
  if (!completed) throw new ApiError(0, '回复在完成前中断，请重试。')
  return completed
}

function toQuery(params: Record<string, string | undefined>) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value && value !== '全部') search.set(key, value)
  })
  const query = search.toString()
  return query ? `?${query}` : ''
}

export const api = {
  getIntegrations() {
    return request<{ items: Array<{ provider_id: string; capability: string; configured: boolean; connection_state: string; grant_state: string; grant_id: string | null }> }>('/v1/me/integrations')
  },
  grantCalendar() {
    return request('/v1/me/integrations/feishu/grants', { method: 'POST', body: JSON.stringify({ capabilities: ['calendar.create'], purpose: '用户确认后同步航程日程', scope_snapshot: ['calendar.create'] }) })
  },
  revokeIntegration(provider: string, grant: string) {
    return request(`/v1/me/integrations/${encodeURIComponent(provider)}/grants/${encodeURIComponent(grant)}`, { method: 'DELETE' })
  },
  getCurrentAccount() {
    return request<Account>('/v1/auth/me')
  },
  requestVerificationCode(email: string) {
    return request<{ status: string; expires_at: string; retry_after_seconds: number }>('/v1/auth/verification-codes', {
      method: 'POST', body: JSON.stringify({ email }),
    })
  },
  register(input: { username: string; email: string; verificationCode: string; password: string }) {
    return request<Account>('/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: input.username, email: input.email, verification_code: input.verificationCode, password: input.password }),
    })
  },
  login(identifier: string, password: string, rememberMe: boolean) {
    return request<Account>('/v1/auth/login', {
      method: 'POST', body: JSON.stringify({ identifier, password, remember_me: rememberMe }),
    })
  },
  logout() {
    return request<{ status: string }>('/v1/auth/logout', { method: 'POST' })
  },
  chat(body: ChatRequest) {
    return request<ChatResponse>('/v1/chat', { method: 'POST', body: JSON.stringify(body) })
  },
  chatStream(body: ChatRequest, onDelta: (text: string) => void, onStarted?: (runId: string) => void) {
    return streamChat(body, onDelta, onStarted)
  },
  getRun(id: string) { return request<{ status: string; stage: string; step: number; cancellation_requested: boolean }>(`/v1/runs/${encodeURIComponent(id)}`) },
  cancelRun(id: string) { return request(`/v1/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }) },
  getConversations() {
    return request<{ items: ConversationSummary[] }>('/v1/me/conversations')
  },
  getConversation(id: string) {
    return request<ConversationDetail>(`/v1/me/conversations/${encodeURIComponent(id)}`)
  },
  getDashboard() {
    return request<DashboardResponse>('/v1/me/dashboard')
  },
  getCompass() {
    return request<CompassHomeResponse>('/v1/me/compass')
  },
  getCompassWorkspaceIndex() { return request<{ directions: WorkspaceDirection[] }>('/v1/me/compass/workspace') },
  getRoleResearch(id: string) { return request<RoleResearchResult>(`/v1/me/compass/directions/${encodeURIComponent(id)}/research`) },
  researchRole(id: string, input: { expected_version: number; request_id: string; question_id?: string }) { return request<RoleResearchResult>(`/v1/me/compass/directions/${encodeURIComponent(id)}/research`, { method: 'POST', body: JSON.stringify(input) }) },
  suggestIdeas(idea_ids: string[], request_id: string) { return request<SuggestionBatch>('/v1/me/compass/idea-suggestions', { method: 'POST', body: JSON.stringify({ idea_ids, request_id }) }) },
  getIdeaSuggestions() { return request<SuggestionBatch | null>('/v1/me/compass/idea-suggestions') },
  getIdeaSuggestionBatch(batchId: string) { return request<SuggestionBatch>(`/v1/me/compass/idea-suggestions/${encodeURIComponent(batchId)}`) },
  decideIdea(batchId: string, suggestionId: string, input: { decision: string; expected_version: number; request_id: string; direction_id?: string; content?: string }) { return request<SuggestionBatch>(`/v1/me/compass/idea-suggestions/${encodeURIComponent(batchId)}/${encodeURIComponent(suggestionId)}/decision`, { method: 'POST', body: JSON.stringify(input) }) },
  draftQuestionAction(id: string, questionId: string) { return request<QuestionDraft>(`/v1/me/compass/directions/${encodeURIComponent(id)}/entries/${encodeURIComponent(questionId)}/action-draft`, { method: 'POST' }) },
  confirmQuestionAction(id: string, questionId: string, input: { action: string; time_budget_minutes: number; completion_criteria: string[]; expected_question_version: number; request_id: string }) { return request<JourneyItem>(`/v1/me/compass/directions/${encodeURIComponent(id)}/entries/${encodeURIComponent(questionId)}/actions`, { method: 'POST', body: JSON.stringify(input) }) },
  updateQuestionAction(task: JourneyItem, state: JourneyItem['state'], reflection: string | undefined, stance: string, request_id: string) { return request<JourneyItem>(`/v1/me/compass/actions/${encodeURIComponent(task.id)}`, { method: 'PATCH', body: JSON.stringify({ state, reflection, stance, expected_version: task.version, request_id }) }) },
  getCompassWorkspace(id: string) { return request<CompassWorkspace>(`/v1/me/compass/directions/${encodeURIComponent(id)}/workspace`) },
  createCompassDirection(input: DirectionInput & { request_id: string }) {
    return request<WorkspaceDirection>('/v1/me/compass/directions', { method: 'POST', body: JSON.stringify(input) })
  },
  editWorkspaceDirection(id: string, input: Partial<DirectionInput> & { status?: WorkspaceDirection['status']; expected_version: number }) {
    return request<WorkspaceDirection>(`/v1/me/compass/directions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) })
  },
  createCompassEntry(id: string, input: { kind: EntryKind; content: string; request_id: string }) {
    return request<CompassEntry>(`/v1/me/compass/directions/${encodeURIComponent(id)}/entries`, { method: 'POST', body: JSON.stringify(input) })
  },
  updateCompassEntry(id: string, entryId: string, input: Partial<Pick<CompassEntry, 'content' | 'state' | 'resolution' | 'confirmation'>> & { expected_version: number }) {
    return request<CompassEntry>(`/v1/me/compass/directions/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', body: JSON.stringify(input) })
  },
  getCompassIdeas(filter: IdeaFilter, offset = 0) {
    return request<{ items: WorkspaceIdea[]; next_offset: number | null }>(`/v1/me/compass/ideas?filter=${filter}&offset=${offset}`)
  },
  linkIdeaDirection(ideaId: string, directionId: string, input: { expected_version: number; request_id: string }) {
    return request<IdeaDirectionLink>(`/v1/me/ideas/${encodeURIComponent(ideaId)}/directions/${encodeURIComponent(directionId)}`, { method: 'PUT', body: JSON.stringify(input) })
  },
  unlinkIdeaDirection(ideaId: string, directionId: string, input: { expected_version: number; request_id: string }) {
    return request<IdeaDirectionLink>(`/v1/me/ideas/${encodeURIComponent(ideaId)}/directions/${encodeURIComponent(directionId)}?${new URLSearchParams({ expected_version: String(input.expected_version), request_id: input.request_id })}`, { method: 'DELETE' })
  },
  archiveWorkspaceIdea(id: string, version: number) {
    return request<DashboardIdea>(`/v1/me/ideas/${encodeURIComponent(id)}/stage`, { method: 'POST', body: JSON.stringify({ expected_version: version, stage: 'archived' }) })
  },
  getCompassDirection(id: string) {
    return request<CompassDirectionDetail>(`/v1/me/compass/directions/${encodeURIComponent(id)}`)
  },
  addCompassDocument(directionId: string, targetId: string, body: { title: string; url: string; text: string }) {
    return request<{ id: string }>(`/v1/me/compass/directions/${encodeURIComponent(directionId)}/targets/${encodeURIComponent(targetId)}/documents`, {
      method: 'POST', body: JSON.stringify(body),
    })
  },
  researchCompassTarget(directionId: string, targetId: string) {
    return request<{ processed: number; saved: number; job: KnowledgeCollectionJob }>(`/v1/me/compass/directions/${encodeURIComponent(directionId)}/targets/${encodeURIComponent(targetId)}/research`, { method: 'POST' })
  },
  saveCompassRequirement(directionId: string, targetId: string, requirementId: string, body: { document_id: string; status: RequirementStatus; evidence: string }) {
    return request<CompassRequirement['assessment']>(`/v1/me/compass/directions/${encodeURIComponent(directionId)}/targets/${encodeURIComponent(targetId)}/requirements/${encodeURIComponent(requirementId)}`, {
      method: 'PUT', body: JSON.stringify(body),
    })
  },
  updateCompassDirection(id: string, change: { label?: string; status?: DashboardDirection['status'] }) {
    return request<DashboardDirection>(`/v1/me/compass/directions/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: JSON.stringify(change),
    })
  },
  createDirectionJourneyDraft(id: string) {
    return request<DirectionJourneyDraft>(`/v1/me/compass/directions/${encodeURIComponent(id)}/journey-draft`, { method: 'POST' })
  },
  acceptDirectionSignal(id: string) {
    return request<DashboardDirection>(`/v1/me/direction-signals/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
    })
  },
  undoCompassUpdate(id: string) {
    return request<{ status: 'undone' }>(`/v1/me/compass-updates/${encodeURIComponent(id)}/undo`, {
      method: 'POST',
    })
  },
  correctCompassUpdateItem(batchId: string, itemId: string, value: string) {
    return request<CompassUpdateBatch>(
      `/v1/me/compass-updates/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'PATCH', body: JSON.stringify({ value }) },
    )
  },
  updateOpenLoop(id: string, status: 'active' | 'resolved' | 'dismissed') {
    return request<OpenLoop>(`/v1/me/open-loops/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: JSON.stringify({ status }),
    })
  },
  getRelationshipProfile() {
    return request<RelationshipProfile>('/v1/me/relationship-profile')
  },
  updateRelationshipPreference(dimension: RelationshipDimension['dimension'], value: string) {
    return request<RelationshipDimension>(`/v1/me/relationship-profile/${encodeURIComponent(dimension)}`, {
      method: 'PUT', body: JSON.stringify({ value }),
    })
  },
  resetRelationshipProfile() {
    return request<{ status: 'reset' }>('/v1/me/relationship-profile', { method: 'DELETE' })
  },
  startDirectionJourney(id: string, draft?: DirectionJourneyDraft) {
    return request<DirectionJourneyStart>(`/v1/me/directions/${encodeURIComponent(id)}/journey`, {
      method: 'POST', body: draft ? JSON.stringify(draft) : undefined,
    })
  },
  activateJourneyBranch(journeyId: string, branchId: string) {
    return request<DirectionJourneyStart>(
      `/v1/me/journeys/${encodeURIComponent(journeyId)}/branches/${encodeURIComponent(branchId)}/activate`,
      { method: 'POST' },
    )
  },
  getMemories() {
    return request<{ items: CanonicalMemory[] }>('/v1/me/memories')
  },
  updateMemory(id: string, expectedVersion: number, content: string) {
    return request<CanonicalMemory>(`/v1/me/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ expected_version: expectedVersion, content }),
    })
  },
  transitionMemory(id: string, operation: 'confirm' | 'pause' | 'resume', expectedVersion: number) {
    return request<CanonicalMemory>(`/v1/me/memories/${encodeURIComponent(id)}/${operation}`, {
      method: 'POST',
      body: JSON.stringify({ expected_version: expectedVersion }),
    })
  },
  deleteMemory(id: string, expectedVersion: number) {
    return request<CanonicalMemory>(`/v1/me/memories/${encodeURIComponent(id)}?expected_version=${expectedVersion}`, {
      method: 'DELETE',
    })
  },
  createIdea(text: string, requestId?: string) {
    const title = text.length > 200 ? `${text.slice(0, 197)}…` : text
    return request<DashboardIdea>('/v1/me/ideas', {
      method: 'POST',
      body: JSON.stringify({
        raw_text: text,
        title,
        authorization: 'granted',
        sensitivity: 'normal',
        ...(requestId ? { request_id: requestId } : {}),
      }),
    })
  },
  startDreaming() {
    return request<DreamingJob>('/v1/me/dreaming', { method: 'POST' })
  },
  getDreamingToday() {
    return request<DreamingResult>('/v1/me/dreaming/today')
  },
  getDreamingJob(jobId: string) {
    return request<DreamingJob>(`/v1/me/dreaming/jobs/${encodeURIComponent(jobId)}`)
  },
  confirmDreamingHypothesis(resultId: string, index: number) {
    return request<{ memory_id: string; status: string }>(`/v1/me/dreaming/results/${encodeURIComponent(resultId)}/hypotheses/${index}/confirm`, { method: 'POST' })
  },
  decideHypothesis(id: string, decision: 'confirm' | 'uncertain') {
    return request<{ status: string }>(`/v1/me/hypotheses/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    })
  },
  createJourneyEvent(input: {
    title: string
    start_at: string
    end_at?: string
    reminder_minutes?: number
    meeting_url?: string
    notes?: string
  }) {
    return request<JourneyItem>('/v1/me/journey', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  updateJourneyTask(id: string, state: JourneyItem['state'], reflection?: string) {
    return request<{ status: string }>(`/v1/me/journey/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ state, reflection: reflection || null }),
    })
  },
  generateFutureLetter(journeyId: string, message = '两年后的我会怎样？') {
    return request<FutureLetter>(`/v1/me/journeys/${encodeURIComponent(journeyId)}/future-letter`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    })
  },
  async getFutureLetter(journeyId: string) {
    try {
      return await request<FutureLetter>(`/v1/me/journeys/${encodeURIComponent(journeyId)}/future-letter`)
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 404) return undefined
      throw reason
    }
  },
  confirmFutureTakeaway(journeyId: string, letterId: string, path: FuturePath) {
    return request<{ path_kind: FuturePath['kind']; question: string; created_at: string }>(
      `/v1/me/journeys/${encodeURIComponent(journeyId)}/future-letter/takeaway`,
      { method: 'POST', body: JSON.stringify({ letter_id: letterId, path_kind: path.kind, question: path.question }) },
    )
  },
  getJobs(filters: { companyType?: string; company?: string } = {}) {
    const query = toQuery({ company_type: filters.companyType, company: filters.company })
    return request<{ items: ApiJob[]; collected_sources?: CollectedJobSource[] }>(`/v1/knowledge/jobs${query}`)
  },
  getPreparation() {
    return request<{ items: PreparationResource[] }>('/v1/knowledge/preparation')
  },
  refreshJobs() {
    return request<{ processed: number; saved: number; collection_jobs: KnowledgeCollectionJob[] }>(
      '/v1/knowledge/jobs/refresh', { method: 'POST' },
    )
  },
  getLearningResources() {
    return request<{ items: PreparationResource[] }>('/v1/knowledge/learning')
  },
  refreshLearningResources() {
    return request<{ processed: number; saved: number; collection_jobs: KnowledgeCollectionJob[] }>(
      '/v1/knowledge/learning/refresh', { method: 'POST' },
    )
  },
  getInterviewArchive() {
    return request<{ items: InterviewArchiveResource[] }>('/v1/knowledge/interview-archive')
  },
  refreshInterviewArchive() {
    return request<{ processed: number; saved: number; collection_jobs: KnowledgeCollectionJob[] }>(
      '/v1/knowledge/interview-archive/refresh', { method: 'POST' },
    )
  },
  getDocuments() {
    return request<{ items: ApiDocument[] }>('/v1/me/documents')
  },
  deleteDocument(id: string) {
    return request<{ status: string }>(`/v1/me/documents/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },
  uploadDocument(file: File, category: PersonalDocument['category']) {
    const format = file.name.split('.').pop()?.toUpperCase() || ''
    const params = new URLSearchParams({ title: file.name, category, file_format: format })
    return request<ApiDocument>(`/v1/me/documents?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    })
  },
  previewAction(providerId: string, capability: string, payload: Record<string, unknown>) {
    return request<ActionPreview>('/v1/me/actions/preview', {
      method: 'POST',
      body: JSON.stringify({ provider_id: providerId, capability, payload }),
    })
  },
  confirmAction(actionId: string, previewHash: string) {
    return request<{ action_id: string; confirmation_token: string; preview_hash: string }>(`/v1/me/actions/${encodeURIComponent(actionId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ preview_hash: previewHash }),
    })
  },
  applyAction(actionId: string, confirmationToken: string, previewHash: string, idempotencyKey: string) {
    return request<{ status: 'completed' | 'failed' | 'unknown'; external_reference?: string; observations: string[]; retryable: boolean }>(`/v1/me/actions/${encodeURIComponent(actionId)}/apply`, {
      method: 'POST',
      body: JSON.stringify({ confirmation_token: confirmationToken, preview_hash: previewHash, idempotency_key: idempotencyKey }),
    })
  },
}

export function mapApiJob(job: ApiJob): JobRecord {
  return {
    id: job.id,
    companyType: (job.company_type || '未知') as JobRecord['companyType'],
    company: job.company || job.company_name || '未命名企业',
    role: job.role || job.job_title || '未命名岗位',
    roleType: (job.role_type || job.job_type || job.role_family || '其他') as JobRecord['roleType'],
    location: job.location || '未公开',
    postedAt: job.posted_at || '未公开',
    deadline: job.deadline || '未公开',
    deadlineStatus: (job.deadline_status || '时间未知') as JobRecord['deadlineStatus'],
    source: job.source || '来源网页',
    sourceUrl: job.source_url || '',
    updatedAt: job.updated_at || '',
    description: job.description || '',
    requirements: job.requirements || [],
  }
}

export function mapApiDocument(doc: ApiDocument): PersonalDocument {
  return {
    id: doc.id,
    title: doc.title,
    category: doc.category as PersonalDocument['category'],
    format: doc.file_format.toUpperCase() as PersonalDocument['format'],
    size: doc.size_text,
    uploadedAt: doc.uploaded_at,
    status: doc.status as PersonalDocument['status'],
    retrievalEnabled: doc.retrieval_enabled,
  }
}
