import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { JourneyPage } from './JourneyPage'

afterEach(() => vi.unstubAllGlobals())
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ account: { id: 'alice' } }) }))
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
it('reopens saved work from completed footprints instead of losing it when focus advances', async () => {
  vi.stubGlobal('fetch', vi.fn(async url => {
    if (String(url).includes('/actions/old')) return json({ id: 'w', kind: 'action', title: '已完成任务', version: 1, notes: { draft: '当时准备的材料' }, turns: [] })
    return json({ journey: [{ id: 'old', title: '已完成任务', state: '已完成', related: '产品' }, { id: 'next', title: '下一步', state: '进行中', related: '产品' }] })
  }))
  render(<MemoryRouter><JourneyPage /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '足迹' }))
  await userEvent.click(screen.getByRole('button', { name: '回看工作区 · 已完成任务' }))
  expect(await screen.findByLabelText('材料与草稿')).toHaveValue('当时准备的材料')
})
function mockAction(status: string) {
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const path = String(url)
    if (path.endsWith('/preview')) return json({ action_id: 'a', preview_hash: 'hash', provider_id: 'feishu', capability: 'calendar.create', payload: { summary: '实际选中的任务', start: '2026-12-30T10:00:00+08:00', end: '2026-12-30T11:00:00+08:00' } })
    if (path.endsWith('/confirm')) return json({ confirmation_token: 'token', preview_hash: 'hash' })
    if (path.endsWith('/apply')) return json({ status, observations: [], retryable: false })
    return json({ journey: [{ id: 'first', title: '旧任务', state: '已完成', related: '产品' }, { id: 'next', title: '实际选中的任务', state: '进行中', related: '产品' }], hypotheses: [], ideas: [], memories: [], dreaming: [] })
  }))
}

it.each(['failed', 'unknown'])('does not label a %s external receipt successful or allow a second write', async status => {
  mockAction(status)
  render(<MemoryRouter><JourneyPage /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: /调用其他 App|同步到飞书日历/ }))
  await userEvent.click(screen.getByRole('button', { name: '生成预览' }))
  await userEvent.click(await screen.findByRole('button', { name: '确认并创建日程' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(status === 'failed' ? '未完成' : '尚无法确认')
  expect(screen.queryByText('已交给飞书日历。')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '确认并创建日程' })).not.toBeInTheDocument()
})

it('shows the backend preview payload and actual time instead of the first task', async () => {
  mockAction('completed')
  render(<MemoryRouter><JourneyPage /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: /调用其他 App|同步到飞书日历/ }))
  await userEvent.click(screen.getByRole('button', { name: '生成预览' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(await dialog.findByText('实际选中的任务')).toBeInTheDocument()
  expect(dialog.queryByText('旧任务')).not.toBeInTheDocument()
  expect(dialog.getByText(/2026-12-30T10:00/)).toBeInTheDocument()
})
