import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { CompassPage } from './CompassPage'

const direction = (id = 'a', label = '产品') => ({ id, label, status: 'confirmed', reason: '了解真实日常', context: {}, version: 1, source_kind: 'manual', source_quote: label, source_signal_id: '', confidence: 1, created_at: '2026-12-29', updated_at: '2026-12-29' })
const entry = { id: 'e', direction_id: 'a', kind: 'question', content: '工作日常是什么？', confirmation: 'confirmed', resolution: 'open', state: 'active', version: 1, source: { kind: 'manual', reference: null }, created_at: '2026-12-29', updated_at: '2026-12-29' }
const workspace = (d = direction(), items = [entry]) => ({ direction: d, entries: { status: 'ready', items }, linked_ideas: { status: 'ready', items: [] }, role_info: { status: 'ready', items: [] }, section_errors: {} })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
function mount(handler?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined, directions = [direction()]) {
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const result = handler?.(url, init)
    if (result) return Promise.resolve(result)
    if (url === '/v1/me/compass/workspace') return Promise.resolve(json({ directions }))
    if (url.endsWith('/research')) return Promise.resolve(json({ job: null, snapshot: null }))
    if (url.startsWith('/v1/me/compass/ideas')) return Promise.resolve(json({ items: [], next_offset: null }))
    if (url.endsWith('/workspace')) return Promise.resolve(json(workspace(directions.find(d => url.includes(`/directions/${d.id}/`)))))
    return Promise.resolve(json({ detail: `Unhandled ${url}` }, 500))
  }))
  render(<MemoryRouter initialEntries={['/compass']}><CompassPage /></MemoryRouter>)
}
afterEach(() => vi.unstubAllGlobals())

it('shows personal questions and honest role information without requiring a JD', async () => {
  mount()
  expect(await screen.findByRole('heading', { name: '我在这个方向上的问题' }, { timeout: 5000 })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '这个岗位的情况' })).toBeInTheDocument()
  expect(screen.getByText('工作日常是什么？')).toBeInTheDocument()
  expect(screen.getByText(/尚未整理岗位情况/)).toBeInTheDocument()
  expect(screen.queryByText('主要方向')).not.toBeInTheDocument()
})

it('creates a direction from the empty state without company or JD', async () => {
  const user = userEvent.setup()
  mount((url, init) => {
    if (url === '/v1/me/compass/directions' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      return json(direction('new', body.label), 201)
    }
    if (url.includes('/directions/new/workspace')) return json(workspace(direction('new', '产品'), []))
  }, [])
  await user.click(await screen.findByRole('button', { name: '添加方向' }))
  await user.type(screen.getByRole('textbox', { name: '想了解的方向' }), '产品')
  await user.click(screen.getByRole('button', { name: '保存方向' }))
  expect(await screen.findByRole('heading', { name: '产品' })).toBeInTheDocument()
  expect(screen.queryByText(/必须.*JD/)).not.toBeInTheDocument()
})

it('preserves user input on a conflict and requires an explicit resubmit', async () => {
  const user = userEvent.setup()
  mount((url, init) => url.endsWith('/entries/e') && init?.method === 'PATCH' ? json({ detail: '内容已有更新' }, 409) : undefined)
  await user.click(await screen.findByRole('button', { name: '编辑这条内容' }))
  const input = screen.getByRole('textbox', { name: '修改内容' })
  await user.clear(input)
  await user.type(input, '我想保留的修订')
  await user.click(screen.getByRole('button', { name: '保存修改' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('内容已有更新')
  expect(input).toHaveValue('我想保留的修订')
  expect(screen.getByRole('button', { name: '读取最新版本' })).toBeInTheDocument()
})

it('ignores a late response from a previously selected direction', async () => {
  const user = userEvent.setup()
  let resolveA!: (value: Response) => void
  const delayed = new Promise<Response>(resolve => { resolveA = resolve })
  mount(url => url.includes('/directions/a/workspace') ? delayed : undefined, [direction(), direction('b', '设计')])
  await user.click(await screen.findByRole('button', { name: '设计' }))
  expect(await screen.findByRole('heading', { name: '设计' })).toBeInTheDocument()
  await act(async () => resolveA(json(workspace())))
  expect(screen.getByRole('heading', { name: '设计' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: '产品' })).not.toBeInTheDocument()
})

it('captures an independent idea and offers manual direction association', async () => {
  const user = userEvent.setup()
  let saved = false
  const idea = { id: 'idea', title: '想做一个小工具', raw_text: '想做一个小工具', stage: 'captured', authorization: 'granted', memory_status: 'active', version: 1, links: [], created_at: '2026-12-29', updated_at: '2026-12-29' }
  mount((url, init) => {
    if (url === '/v1/me/ideas' && init?.method === 'POST') { saved = true; return json(idea, 201) }
    if (url.startsWith('/v1/me/compass/ideas')) return json({ items: saved ? [idea] : [], next_offset: null })
  })
  await user.click(await screen.findByRole('button', { name: '记个想法' }))
  await user.type(screen.getByRole('textbox', { name: '记录想法' }), idea.raw_text)
  await user.click(screen.getByRole('button', { name: '保存想法' }))
  expect(await screen.findByText('想做一个小工具')).toBeInTheDocument()
  expect(screen.getByText('已记下，可以先不归类。')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '关联方向' }))
  expect(screen.getByRole('button', { name: '关联到产品' })).toBeInTheDocument()
})

it('does not show resolution actions for experiences', async () => {
  mount(url => url.includes('/directions/a/workspace') ? json(workspace(direction(), [{ ...entry, kind: 'experience', content: '做过一次项目', resolution: null } as unknown as typeof entry])) : undefined)
  const card = (await screen.findByText('做过一次项目')).closest('article')!
  expect(within(card).queryByRole('button', { name: '已想清楚' })).not.toBeInTheDocument()
})

it('removes the direction editor on Escape and reopens exactly one form', async () => {
  const user = userEvent.setup()
  mount()
  await user.click(await screen.findByRole('button', { name: '编辑方向' }))
  expect(screen.getAllByRole('textbox', { name: '想了解的方向' })).toHaveLength(1)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('textbox', { name: '想了解的方向' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '编辑方向' }))
  expect(screen.getAllByRole('textbox', { name: '想了解的方向' })).toHaveLength(1)
})

it('does not switch back when a previous direction edit finishes late', async () => {
  const user = userEvent.setup()
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  mount((url, init) => url.endsWith('/directions/a') && init?.method === 'PATCH' ? pending : undefined, [direction(), direction('b', '设计')])
  await user.click(await screen.findByRole('button', { name: '编辑方向' }))
  await user.click(screen.getByRole('button', { name: '保存方向' }))
  await user.click(screen.getByRole('button', { name: '设计' }))
  expect(await screen.findByRole('heading', { name: '设计' })).toBeInTheDocument()
  await act(async () => finish(json({ ...direction(), version: 2 })))
  expect(screen.getByRole('heading', { name: '设计' })).toBeInTheDocument()
})

it('recovers a non-editor status change after loading the latest version', async () => {
  const user = userEvent.setup()
  let requested = false
  let resolved = false
  mount((url, init) => {
    if (url.endsWith('/entries/e') && init?.method === 'PATCH') {
      requested = true
      if (JSON.parse(String(init.body)).expected_version !== 2) return json({ detail: '版本冲突' }, 409)
      resolved = true
      return json({ ...entry, resolution: 'resolved', version: 3 })
    }
    if (url.endsWith('/directions/a/workspace')) return json(workspace(direction(), [{ ...entry, version: requested ? 2 : 1, resolution: resolved ? 'resolved' : 'open' }]))
  })
  await user.click(await screen.findByRole('button', { name: '已想清楚' }))
  await user.click(await screen.findByRole('button', { name: '读取最新版本' }))
  await user.click(screen.getByRole('button', { name: '已想清楚' }))
  expect(await screen.findByRole('button', { name: '重新打开' })).toBeInTheDocument()
})

it('protects a pending idea submission from accidental draft loss', async () => {
  const user = userEvent.setup()
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  mount((url, init) => url === '/v1/me/ideas' && init?.method === 'POST' ? pending : undefined)
  await user.click(await screen.findByRole('button', { name: '记个想法' }))
  const input = screen.getByRole('textbox', { name: '记录想法' })
  await user.type(input, '原始想法')
  await user.click(screen.getByRole('button', { name: '保存想法' }))
  expect(input).toBeDisabled()
  await act(async () => finish(json({ id: 'idea', title: '原始想法', stage: 'captured' })))
})

it('links candidate ideas to the existing memory confirmation page', async () => {
  const user = userEvent.setup()
  mount(url => url.startsWith('/v1/me/compass/ideas') ? json({ items: [{ id: 'candidate', raw_text: '待确认内容', title: '待确认内容', stage: 'captured', authorization: 'granted', memory_status: 'candidate', version: 1, links: [], created_at: '2026-12-29', updated_at: '2026-12-29' }], next_offset: null }) : undefined)
  await user.click(await screen.findByRole('button', { name: '记个想法' }))
  expect(await screen.findByRole('link', { name: '查看记忆' })).toHaveAttribute('href', '/memory')
})
