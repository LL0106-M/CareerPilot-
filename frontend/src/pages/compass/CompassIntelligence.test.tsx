import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { RoleResearch } from './RoleResearch'
import { QuestionActionDraft } from './QuestionActionDraft'
import { IdeaSuggestions } from './IdeaSuggestions'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const auth = vi.hoisted(() => ({ id: 'alice' }))
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ account: { id: auth.id } }) }))
afterEach(() => vi.unstubAllGlobals())

it('idea suggestions do not mutate links until confirmed', async () => {
  let decisions = 0
  const batch = { id: 'b', version: 1, status: 'ready', suggestions: [{ id: 's', title: '产品方向', reason: '关注工作方式', idea_ids: ['i'], direction_ids: ['a'], question: '日常是什么', decision: null }] }
  vi.stubGlobal('fetch', vi.fn((url) => {
    if (String(url).endsWith('/decision')) { decisions++; return Promise.resolve(json({ ...batch, version: 2, suggestions: [{ ...batch.suggestions[0], decision: 'link' }] })) }
    return Promise.resolve(json(batch))
  }))
  render(<IdeaSuggestions ideaIds={['i']} directions={[{ id: 'a', label: '产品' }]} onApplied={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: '帮我整理' }))
  expect(await screen.findByText('关注工作方式')).toBeInTheDocument()
  expect(decisions).toBe(0)
  await userEvent.click(screen.getByRole('button', { name: '确认关联方向' }))
  expect(await screen.findByText('已确认关联')).toBeInTheDocument()
  expect(decisions).toBe(1)
})

it('research is explicit and failed refresh preserves the existing snapshot', async () => {
  let posts = 0
  const snapshot = { id: 's', created_at: '2026-12-29', content: { sources: [{ id: 's1', title: '岗位说明', url: 'https://example.org', excerpt: '原摘要', access_level: 'snippet', source_kind: 'unknown' }], fragments: [{ id: 'f', content: '分析需求', theme: 'work', scope: '能源产业样本', source_refs: ['s1'], question_ids: [], needs_verification: true }] } }
  vi.stubGlobal('fetch', vi.fn((_url, init) => {
    if (init?.method === 'POST') { posts++; return Promise.resolve(json({ detail: '研究服务暂时不可用' }, 503)) }
    return Promise.resolve(json({ job: null, snapshot }))
  }))
  render(<RoleResearch directionId="a" directionVersion={1} />)
  expect(await screen.findByText('分析需求')).toBeInTheDocument()
  expect(posts).toBe(0)
  await userEvent.click(screen.getByRole('button', { name: '更新岗位情况' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('研究服务暂时不可用')
  expect(screen.getByText('分析需求')).toBeInTheDocument()
  expect(posts).toBe(1)
  await userEvent.click(screen.getByText('查看来源 · 1'))
  expect(screen.getByText(/搜索或资料摘要/)).toBeInTheDocument()
})

it('manual question action only creates a task after explicit confirmation', async () => {
  let created = 0
  vi.stubGlobal('fetch', vi.fn((url, init) => {
    if (String(url).endsWith('/action-draft')) return Promise.resolve(json({ action: '', time_budget_minutes: 30, completion_criteria: [], question_version: 1, model_status: 'unavailable' }))
    if (String(url).endsWith('/actions') && init?.method === 'POST') {
      const body = JSON.parse(init.body)
      expect(body.action).toBe('访谈从业者')
      expect(body.expected_question_version).toBe(1)
      created++
      return Promise.resolve(json({ id: 'task' }, 201))
    }
    return Promise.resolve(json({}, 404))
  }))
  const q = { id: 'q', content: '工作日常是什么', version: 1 }
  render(<MemoryRouter><QuestionActionDraft directionId="a" question={q} onCreated={() => {}} onClose={() => {}} /></MemoryRouter>)
  expect(await screen.findByText(/可以直接填写/)).toBeInTheDocument()
  expect(created).toBe(0)
  await userEvent.type(screen.getByLabelText('准备做什么'), '访谈从业者')
  await userEvent.type(screen.getByLabelText('想观察到什么（每行一项）'), '记录日常工作')
  await userEvent.click(screen.getByRole('button', { name: '确认加入航程' }))
  expect(await screen.findByRole('status')).toHaveTextContent('已加入航程')
  expect(created).toBe(1)
})

it('keeps an unsubmitted draft when returning to a direction, isolated by account', async () => {
  let generated = 0
  vi.stubGlobal('fetch', vi.fn(() => {
    generated++
    return Promise.resolve(json({ action: '', time_budget_minutes: 30, completion_criteria: [], question_version: 1, model_status: 'unavailable' }))
  }))
  const q = { id: 'retained-q', content: '了解工作', version: 1 }
  const view = () => <MemoryRouter><QuestionActionDraft directionId="retained-d" question={q} onCreated={() => {}} onClose={() => {}} /></MemoryRouter>
  const first = render(view())
  await screen.findByText(/可以直接填写/)
  await userEvent.type(screen.getByLabelText('准备做什么'), '保留我的编辑')
  await userEvent.type(screen.getByLabelText('想观察到什么（每行一项）'), '保留观察标准')
  first.unmount()
  const returned = render(view())
  await waitFor(() => expect(screen.getByLabelText('准备做什么')).toHaveValue('保留我的编辑'))
  expect(screen.getByLabelText('想观察到什么（每行一项）')).toHaveValue('保留观察标准')
  expect(generated).toBe(1)
  returned.unmount()
  auth.id = 'bob'
  render(view())
  await screen.findByText(/可以直接填写/)
  expect(screen.getByLabelText('准备做什么')).toHaveValue('')
  expect(generated).toBe(2)
  auth.id = 'alice'
})

it('does not replace a new proposal with a late restore response', async () => {
  let restore!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn((_url, init) => init?.method === 'POST'
    ? Promise.resolve(json({ id: 'new', version: 1, status: 'ready', suggestions: [{ id: 'new-s', title: '新的建议', reason: '最新输入', idea_ids: ['i'], direction_ids: [], question: '新问题' }] }))
    : new Promise<Response>(resolve => { restore = resolve })))
  render(<IdeaSuggestions ideaIds={['i']} directions={[]} onApplied={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: '帮我整理' }))
  await screen.findByText('新的建议')
  await act(async () => restore(json({ id: 'old', version: 1, status: 'failed', suggestions: [] })))
  expect(screen.getByText('新的建议')).toBeInTheDocument()
})

it('polls interrupted generation and uses a new request id to retry', async () => {
  const ids: string[] = []
  vi.stubGlobal('fetch', vi.fn((url, init) => {
    if (init?.method === 'POST') {
      ids.push(JSON.parse(init.body).request_id)
      return Promise.resolve(json({ id: 'retry-b', version: 1, status: ids.length === 1 ? 'generating' : 'ready', suggestions: [] }))
    }
    return Promise.resolve(json(String(url).endsWith('/retry-b') ? { id: 'retry-b', version: 2, status: 'failed', suggestions: [] } : null))
  }))
  render(<IdeaSuggestions ideaIds={['retry-i']} directions={[]} onApplied={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: '帮我整理' }))
  await screen.findByText(/这批建议未能完成/, {}, { timeout: 5000 })
  await userEvent.click(screen.getByRole('button', { name: '帮我整理' }))
  await screen.findByText(/暂时没有新的整理建议/)
  expect(ids).toHaveLength(2)
  expect(ids[0]).not.toBe(ids[1])
})
