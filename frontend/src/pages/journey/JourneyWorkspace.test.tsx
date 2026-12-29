import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FutureWorkspace } from './FutureWorkspace'
import { ActionWorkspace } from './ActionWorkspace'
import { JourneyDrafts } from './JourneyDrafts'
import { clearWorkspaceDrafts } from '../../data/workspace-drafts'

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ account: { id: 'alice' } }) }))
const branch = (id = 'f1') => ({ id, kind: 'future', title: id === 'f1' ? '产品的一种未来' : '另一条路', prompt: '了解工作节奏', assumptions: { city: '上海' }, notes: {}, version: 1, turns: [] })
const ready = () => ({ ...branch(), version: 2, turns: [{ id: 't1', request_id: 'send', text: '聊聊日常', status: 'ready', use_sources: 0, sources: [], response: { reply: '这是一种假设中的日常', daily_life: ['团队协作'], tradeoffs: ['自由时间'], unknowns: ['实际团队'], source_refs: [] } }] })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
beforeEach(() => clearWorkspaceDrafts())
afterEach(() => vi.unstubAllGlobals())

it('offers action takeaways with actual directions and explicit personal context permission', async () => {
  vi.stubGlobal('fetch', vi.fn(async url => json(String(url).endsWith('/compass/workspace')
    ? { directions: [{ id: 'd', label: '产品', status: 'confirmed' }] }
    : { ...ready(), kind: 'action', direction_id: 'd' })))
  render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '留下这一点' }))
  expect(await screen.findByRole('option', { name: '产品' })).toBeInTheDocument()
  expect(screen.getByLabelText('参考我的相关记忆与罗盘条目')).not.toBeChecked()
})

it('creates a future without a task and does not automatically call the model', async () => {
  const fetchMock = vi.fn(async (url, init) => {
    if (String(url).endsWith('/compass/workspace')) return json({ directions: [] })
    if (String(url).endsWith('/futures')) return json(init?.method === 'POST' ? branch() : [])
    return json(branch())
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><FutureWorkspace /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '新建一种未来' }))
  await userEvent.type(screen.getByLabelText('路径名称'), '产品的一种未来')
  await userEvent.type(screen.getByLabelText('你想了解什么'), '了解工作节奏')
  await userEvent.click(screen.getByRole('button', { name: '保存并进入对话' }))
  expect(await screen.findByLabelText('和未来聊聊')).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/turns'))).toBe(false)
})

it('preserves branch-specific unsent drafts and forks without changing the old branch', async () => {
  const fetchMock = vi.fn(async (url, init) => {
    if (String(url).endsWith('/compass/workspace')) return json({ directions: [] })
    if (String(url).endsWith('/futures')) return json(init?.method === 'POST' ? branch('f3') : [branch(), branch('f2')])
    return json(branch(String(url).endsWith('/f2') ? 'f2' : 'f1'))
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><FutureWorkspace /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '产品的一种未来' }))
  await userEvent.type(await screen.findByLabelText('和未来聊聊'), '未发送的思考')
  await userEvent.click(screen.getByRole('button', { name: '另一条路' }))
  await waitFor(() => expect(screen.getByLabelText('和未来聊聊')).toHaveValue(''))
  await userEvent.click(screen.getByRole('button', { name: '产品的一种未来' }))
  await waitFor(() => expect(screen.getByLabelText('和未来聊聊')).toHaveValue('未发送的思考'))
  await userEvent.click(screen.getByRole('button', { name: '换个条件，另开一条路' }))
  await userEvent.clear(screen.getByLabelText('城市'))
  await userEvent.type(screen.getByLabelText('城市'), '杭州')
  await userEvent.click(screen.getByRole('button', { name: '保存并进入对话' }))
  const sent = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(sent![1].body)).toMatchObject({ parent_id: 'f1', assumptions: { city: '杭州' } })
})

it('retains text after network failure and reuses the request identity on retry', async () => {
  let failed = true
  const sends: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (String(url).endsWith('/compass/workspace')) return json({ directions: [] })
    if (String(url).endsWith('/futures')) return json([branch()])
    if (String(url).endsWith('/turns')) {
      sends.push(JSON.parse(init.body).request_id)
      if (failed) { failed = false; throw new Error('offline') }
      return json(ready())
    }
    return json(branch())
  }))
  render(<MemoryRouter><FutureWorkspace /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '产品的一种未来' }))
  await userEvent.type(await screen.findByLabelText('和未来聊聊'), '聊聊日常')
  await userEvent.click(screen.getByRole('button', { name: '发送' }))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.getByLabelText('和未来聊聊')).toHaveValue('聊聊日常')
  await userEvent.click(screen.getByRole('button', { name: '发送' }))
  expect(await screen.findByText('这是一种假设中的日常')).toBeInTheDocument()
  expect(sends[0]).toBe(sends[1])
})

it('requires edited takeaway confirmation and never creates a task through that button', async () => {
  const fetchMock = vi.fn(async (url, init) => {
    if (String(url).endsWith('/compass/workspace')) return json({ directions: [{ id: 'd', label: '产品', status: 'active' }] })
    if (String(url).endsWith('/futures')) return json([branch()])
    if (String(url).endsWith('/takeaways')) return json({ id: 'draft', kind: 'action' })
    return json(ready())
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><FutureWorkspace /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '产品的一种未来' }))
  await userEvent.click(await screen.findByRole('button', { name: '留下这一点' }))
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  await userEvent.selectOptions(screen.getByLabelText('保留为'), 'action')
  await userEvent.selectOptions(screen.getByLabelText('关联方向'), 'd')
  await userEvent.type(screen.getByLabelText('我想保留的内容'), '访谈一位同学')
  await userEvent.click(screen.getByRole('button', { name: '确认保留' }))
  expect(await screen.findByRole('status')).toHaveTextContent('行动草案')
  const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
  expect(posts).toHaveLength(1)
  expect(String(posts[0][0])).toMatch(/\/takeaways$/)
})

it('keeps local notes when another edit causes a version conflict', async () => {
  const workspace = { ...branch(), kind: 'action', notes: { draft: '已存材料' } }
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => init?.method === 'PATCH' ? json({ detail: '版本冲突，请核对' }, 409) : json(workspace)))
  render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  await userEvent.type(await screen.findByLabelText('材料与草稿'), '本地补充')
  await userEvent.click(screen.getByRole('button', { name: '保存工作区' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('版本冲突')
  expect(screen.getByLabelText('材料与草稿')).toHaveValue('已存材料本地补充')
})

it('only creates a real action after separately confirming an editable draft', async () => {
  const draft = { id: 'draft', content: '访谈', question: '工作如何协作', version: 1, workspace_title: '一种未来' }
  const fetchMock = vi.fn(async (_url, init) => json(init?.method === 'POST' ? { id: 'task' } : [draft]))
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><JourneyDrafts onConfirmed={vi.fn()} /></MemoryRouter>)
  expect(await screen.findByLabelText('具体行动')).toHaveValue('访谈')
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  await userEvent.type(screen.getByLabelText('怎样算完成'), '记下两条真实反馈')
  await userEvent.click(screen.getByRole('button', { name: '确认加入航程' }))
  expect(await screen.findByRole('status')).toHaveTextContent('已加入航程')
})

it('does not let a late reply from one path replace the selected path', async () => {
  let finish!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).endsWith('/compass/workspace')) return json({ directions: [] })
    if (String(url).endsWith('/futures')) return json([branch(), branch('f2')])
    if (String(url).endsWith('/turns')) return new Promise<Response>(resolve => { finish = resolve })
    return json(branch(String(url).endsWith('/f2') ? 'f2' : 'f1'))
  }))
  render(<MemoryRouter><FutureWorkspace /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '产品的一种未来' }))
  await userEvent.type(await screen.findByLabelText('和未来聊聊'), '聊聊日常')
  await userEvent.click(screen.getByRole('button', { name: '发送' }))
  await userEvent.click(screen.getByRole('button', { name: '另一条路' }))
  await screen.findByRole('heading', { name: '另一条路' })
  finish(json(ready()))
  await waitFor(() => expect(screen.queryByText('这是一种假设中的日常')).not.toBeInTheDocument())
  expect(screen.getByRole('heading', { name: '另一条路' })).toBeInTheDocument()
})

it('keeps the original base version when restoring edited notes after another tab changes them', async () => {
  let current = { ...branch(), kind: 'action', notes: { draft: '原始材料' } }
  let submittedVersion: number | undefined
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init?.method === 'PATCH') { submittedVersion = JSON.parse(init.body).expected_version; return json({ detail: '版本冲突，请核对' }, 409) }
    return json(current)
  }))
  const first = render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  await userEvent.type(await screen.findByLabelText('材料与草稿'), '本地改动')
  first.unmount()
  current = { ...current, version: 4, notes: { draft: '另一处的新材料' } }
  render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  expect(await screen.findByLabelText('材料与草稿')).toHaveValue('原始材料本地改动')
  await userEvent.click(screen.getByRole('button', { name: '保存工作区' }))
  expect(submittedVersion).toBe(1)
  expect(await screen.findByRole('alert')).toHaveTextContent('版本冲突')
})

it('does not let a background creation navigate away or clear a newer future draft', async () => {
  let finish!: (response: Response) => void
  const created = { ...branch('created'), title: '后台创建的路径' }
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (String(url).endsWith('/compass/workspace')) return json({ directions: [] })
    if (String(url).endsWith('/futures')) return init?.method === 'POST' ? new Promise<Response>(resolve => { finish = resolve }) : json([branch()])
    return json(String(url).endsWith('/created') ? created : branch())
  }))
  render(<MemoryRouter><FutureWorkspace /></MemoryRouter>)
  await screen.findByRole('button', { name: '产品的一种未来' })
  await userEvent.click(screen.getByRole('button', { name: '新建一种未来' }))
  await userEvent.type(screen.getByLabelText('路径名称'), '第一次创建')
  await userEvent.type(screen.getByLabelText('你想了解什么'), '工作节奏')
  await userEvent.click(screen.getByRole('button', { name: '保存并进入对话' }))
  await userEvent.click(screen.getByRole('button', { name: '产品的一种未来' }))
  await screen.findByLabelText('和未来聊聊')
  await userEvent.click(screen.getByRole('button', { name: '新建一种未来' }))
  await userEvent.clear(screen.getByLabelText('路径名称'))
  await userEvent.type(screen.getByLabelText('路径名称'), '新的未发送想法')
  await act(async () => { finish(json(created)) })
  await screen.findByRole('button', { name: '后台创建的路径' })
  expect(screen.getByLabelText('路径名称')).toHaveValue('新的未发送想法')
  await userEvent.click(screen.getByRole('button', { name: '产品的一种未来' }))
  await userEvent.click(screen.getByRole('button', { name: '新建一种未来' }))
  expect(screen.getByLabelText('路径名称')).toHaveValue('新的未发送想法')
})

it('does not clear newer cached notes when an earlier save finishes after leaving', async () => {
  let current = { ...branch(), kind: 'action', notes: { draft: '材料' } }
  let finish!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => init?.method === 'PATCH' ? new Promise<Response>(resolve => { finish = resolve }) : json(current)))
  const first = render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  await userEvent.type(await screen.findByLabelText('材料与草稿'), '第一次修改')
  await userEvent.click(screen.getByRole('button', { name: '保存工作区' }))
  first.unmount()
  const second = render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  await userEvent.type(await screen.findByLabelText('材料与草稿'), '新的补充')
  current = { ...current, version: 2, notes: { draft: '材料第一次修改' } }
  await act(async () => { finish(json(current)) })
  second.unmount()
  render(<MemoryRouter><ActionWorkspace taskId="task" /></MemoryRouter>)
  expect(await screen.findByLabelText('材料与草稿')).toHaveValue('材料第一次修改新的补充')
})
