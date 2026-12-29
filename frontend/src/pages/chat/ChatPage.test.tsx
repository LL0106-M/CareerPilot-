import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../../data/api'
import { ChatPage } from './ChatPage'

vi.mock('../../data/api', () => ({ api: {
  chat: vi.fn(), chatStream: vi.fn(), getConversations: vi.fn(), getConversation: vi.fn(),
  getDashboard: vi.fn(), uploadDocument: vi.fn(), acceptDirectionSignal: vi.fn(),
  undoCompassUpdate: vi.fn(), getRun: vi.fn(), cancelRun: vi.fn(),
} }))

describe('chat page', () => {
  afterEach(() => vi.unstubAllGlobals())
  beforeEach(() => {
    vi.mocked(api.chat).mockReset()
    vi.mocked(api.chatStream).mockReset()
    vi.mocked(api.getConversations).mockReset().mockResolvedValue({ items: [] })
    vi.mocked(api.getConversation).mockReset()
    vi.mocked(api.getDashboard).mockReset().mockResolvedValue({
      hypotheses: [], journey: [], ideas: [], dreaming: [], memories: [],
    })
    vi.mocked(api.uploadDocument).mockReset()
    vi.mocked(api.acceptDirectionSignal).mockReset()
    vi.mocked(api.undoCompassUpdate).mockReset()
    vi.mocked(api.getRun).mockReset().mockResolvedValue({ stage: 'execute', step: 2, cancellation_requested: false } as Awaited<ReturnType<typeof api.getRun>>)
    vi.mocked(api.cancelRun).mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof api.cancelRun>>)
  })

  it('shows the started run and requests cancellation without claiming immediate stop', async () => {
    let finish!: () => void
    const gate = new Promise<void>(resolve => { finish = resolve })
    vi.mocked(api.chatStream).mockImplementation(async (_body, _delta, onStarted) => {
      onStarted?.('running-1')
      await gate
      return { conversation_id: 'c1', run_id: 'running-1', reply: '本轮已结束。' } as Awaited<ReturnType<typeof api.chatStream>>
    })
    render(<MemoryRouter><ChatPage /></MemoryRouter>)
    await userEvent.type(screen.getByLabelText('给泊泊发送消息'), '帮我准备')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('正在准备回复 · 第 2 步')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '请求停止' }))
    expect(api.cancelRun).toHaveBeenCalledWith('running-1')
    expect(await screen.findByText('已请求停止，正在等待安全退出…')).toBeInTheDocument()
    await act(async () => { finish(); await gate })
    expect(await screen.findByText('本轮已结束。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '请求停止' })).not.toBeInTheDocument()
  })

  it('lets the agent choose support mode and renders the real reply', async () => {
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('我们先从最小的一步开始。')
      return {
      conversation_id: 'c1', run_id: 'r1', result_status: 'completed', reply: '我们先从最小的一步开始。',
      support_mode: 'organize', primary_intent: 'planning', retrieval_sources: [], memory_read_status: 'ok',
      memory_write_status: 'skipped', memory_provider_status: 'skipped', dreaming_status: 'queued', memory_ids: [], citation_ids: [], citation_warnings: [],
      }
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: '倾听' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('给泊泊发送消息'), '我不知道先做什么')
    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('我们先从最小的一步开始。')).toBeInTheDocument()
    expect(api.chatStream).toHaveBeenCalledWith({ message: '我不知道先做什么' }, expect.any(Function), expect.any(Function))
  })

  it('opens the conversation handed off by the page companion', async () => {
    vi.mocked(api.getConversation).mockResolvedValue({
      id: 'companion-1', title: '罗盘里的对话', updated_at: '2026-11-14T10:00:00Z',
      messages: [{ role: 'user', content: '我为什么还在犹豫？' }, { role: 'agent', content: '先看看你最在意的未知。' }],
    })

    render(<MemoryRouter initialEntries={[{ pathname: '/chat', state: { conversationId: 'companion-1' } }]}><ChatPage /></MemoryRouter>)

    expect(await screen.findByText('我为什么还在犹豫？')).toBeInTheDocument()
    expect(screen.getByText('先看看你最在意的未知。')).toBeInTheDocument()
    expect(api.getConversation).toHaveBeenCalledWith('companion-1')
  })

  it('passes the selected support mode from home to the real chat request', async () => {
    vi.mocked(api.chatStream).mockRejectedValue(new Error('预期的离线测试'))
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={[{ pathname: '/chat', state: { draft: '今天只想说说', supportMode: 'listen' } }]}><ChatPage /></MemoryRouter>)
    expect(screen.getByRole('button', { name: '先听我说' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(api.chatStream).toHaveBeenCalledWith({ message: '今天只想说说', support_mode: 'listen' }, expect.any(Function), expect.any(Function))
    expect(await screen.findByRole('alert')).toHaveTextContent('预期的离线测试')
    expect(screen.getByLabelText('给泊泊发送消息')).toHaveValue('今天只想说说')
    expect(screen.queryByText('今天只想说说', { selector: '.chat-message p' })).not.toBeInTheDocument()
  })

  it('does not submit while a Chinese input method is composing', () => {
    render(<MemoryRouter><ChatPage /></MemoryRouter>)
    const input = screen.getByLabelText('给泊泊发送消息')
    fireEvent.change(input, { target: { value: '想聊一聊' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(api.chatStream).not.toHaveBeenCalled()
  })

  it('asks before adding an implicit direction and persists acceptance', async () => {
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('这可能是一条值得留意的线索。')
      return {
        conversation_id: 'c1', run_id: 'r1', result_status: 'completed', reply: '这可能是一条值得留意的线索。',
        support_mode: 'organize', primary_intent: 'career_direction', retrieval_sources: [], memory_read_status: 'ok',
        memory_write_status: 'skipped', memory_provider_status: 'skipped', dreaming_status: 'skipped', memory_ids: [], citation_ids: [], citation_warnings: [],
        direction_signal: {
          id: 'signal-1', label: '平台型产品工作', explicitness: 'implicit',
          source_quote: '最近总是在关注平台型产品', reason: '持续关注但没有确认选择', confidence: 0.76,
          suggested_action: 'ask_to_add', status: 'pending',
        },
      }
    })
    vi.mocked(api.acceptDirectionSignal).mockResolvedValue({
      id: 'direction-1', label: '平台型产品工作', status: 'confirmed', source_signal_id: 'signal-1',
      source_kind: 'conversation', source_quote: '最近总是在关注平台型产品',
      reason: '持续关注但没有确认选择', confidence: 0.76,
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    await user.type(screen.getByLabelText('给泊泊发送消息'), '最近总是在关注平台型产品')
    await user.click(screen.getByRole('button', { name: '发送' }))

    expect(await screen.findByText('要把“平台型产品工作”加入罗盘吗？')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '加入罗盘' }))
    expect(api.acceptDirectionSignal).toHaveBeenCalledWith('signal-1')
    expect(await screen.findByText(/已经加入罗盘/)).toBeInTheDocument()
  })

  it('acknowledges an explicit direction without asking again', async () => {
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('我们可以继续梳理。')
      return {
        conversation_id: 'c1', run_id: 'r1', result_status: 'completed', reply: '我们可以继续梳理。',
        support_mode: 'organize', primary_intent: 'career_direction', retrieval_sources: [], memory_read_status: 'ok',
        memory_write_status: 'skipped', memory_provider_status: 'skipped', dreaming_status: 'skipped', memory_ids: [], citation_ids: [], citation_warnings: [],
        direction_signal: {
          id: 'signal-2', label: '用户明确表达的方向', explicitness: 'explicit',
          source_quote: '我确定要推进这个方向', reason: '用户明确表达', confidence: 0.99,
          suggested_action: 'add_to_compass', status: 'accepted',
        },
        compass_record: {
          id: 'record-1', direction_id: 'direction-1', conversation_id: 'c1',
          source_turn_id: 'r1', kind: 'decision', content: '我确定要推进这个方向',
          assistant_context: '我们可以继续梳理。', created_at: '2026-11-25T00:00:00Z',
        },
      }
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    await user.type(screen.getByLabelText('给泊泊发送消息'), '我确定要推进这个方向')
    await user.click(screen.getByRole('button', { name: '发送' }))

    expect(await screen.findByText('“用户明确表达的方向”已经加入罗盘。')).toBeInTheDocument()
    expect(screen.getByText('这轮对话已进入罗盘')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '加入罗盘' })).not.toBeInTheDocument()
  })

  it('shows this-turn Compass updates in the right rail and can undo them', async () => {
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('已经帮你整理到罗盘。')
      return {
        conversation_id: 'c1', run_id: 'r-branch', result_status: 'completed', reply: '已经帮你整理到罗盘。',
        support_mode: 'organize', primary_intent: 'career_direction', retrieval_sources: [], memory_read_status: 'ok',
        memory_write_status: 'accepted', memory_provider_status: 'skipped', dreaming_status: 'skipped', memory_ids: [], citation_ids: [], citation_warnings: [],
        direction_signal: {
          id: 's1', label: 'AI 产品经理', explicitness: 'explicit', source_quote: '我想看腾讯混元的 AI 产品经理',
          reason: '明确方向和目标', confidence: .98, suggested_action: 'add_to_compass', status: 'accepted',
        },
        compass_update_batch: {
          id: 'batch-1', run_id: 'r-branch', conversation_id: 'c1', direction_id: 'd1', branch_id: 'b1',
          source_quote: '我想看腾讯混元的 AI 产品经理', status: 'committed', created_at: '2026-11-05T00:00:00Z',
          items: [
            { id: 'i1', kind: 'direction', value: 'AI 产品经理', explicitness: 'explicit', status: 'applied', source_quote: '我想看腾讯混元的 AI 产品经理' },
            { id: 'i2', kind: 'company', value: '腾讯', explicitness: 'explicit', status: 'applied', source_quote: '我想看腾讯混元的 AI 产品经理' },
            { id: 'i3', kind: 'business', value: '混元', explicitness: 'explicit', status: 'applied', source_quote: '我想看腾讯混元的 AI 产品经理' },
          ],
        },
      }
    })
    vi.mocked(api.undoCompassUpdate).mockResolvedValue({ status: 'undone' })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    await user.type(screen.getByLabelText('给泊泊发送消息'), '我想看腾讯混元的 AI 产品经理')
    await user.click(screen.getByRole('button', { name: '发送' }))

    expect(await screen.findByText('本轮刚刚理解')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '查看、纠正或撤销' }))
    expect(screen.getByText('AI 产品经理')).toBeInTheDocument()
    expect(screen.getByText('腾讯')).toBeInTheDocument()
    expect(screen.getByText('混元')).toBeInTheDocument()
    expect(screen.getByText('“我想看腾讯混元的 AI 产品经理”')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '去罗盘查看' })).toHaveAttribute('href', '/compass')
    await user.click(screen.getByRole('button', { name: '撤销本轮更新' }))
    expect(api.undoCompassUpdate).toHaveBeenCalledWith('batch-1')
  })

  it('uploads selected files before sending their context to chat', async () => {
    vi.mocked(api.uploadDocument).mockResolvedValue({
      id: 'doc-1', title: 'resume.pdf', category: '其他资料', file_format: 'PDF', size_text: '3 B',
      uploaded_at: 'now', status: '解析中', retrieval_enabled: false,
    })
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('我会结合这份资料来看。')
      return {
      conversation_id: 'c1', run_id: 'r1', result_status: 'completed', reply: '我会结合这份资料来看。',
      support_mode: 'organize', primary_intent: 'planning', retrieval_sources: [], memory_read_status: 'ok',
      memory_write_status: 'skipped', memory_provider_status: 'skipped', dreaming_status: 'queued', memory_ids: [], citation_ids: [], citation_warnings: [],
      }
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)
    const file = new File(['pdf'], 'resume.pdf', { type: 'application/pdf' })

    await user.upload(screen.getByLabelText('附件'), file)
    await user.type(screen.getByLabelText('给泊泊发送消息'), '帮我看看简历')
    await user.click(screen.getByRole('button', { name: '发送' }))

    expect(api.uploadDocument).toHaveBeenCalledWith(file, '其他资料')
    expect(api.chatStream).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('resume.pdf') }), expect.any(Function), expect.any(Function))
    expect(await screen.findByText('我会结合这份资料来看。')).toBeInTheDocument()
  })

  it('starts side panels collapsed on a narrow screen and lets users reopen them', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: '展开历史对话' }))
    expect(screen.getByLabelText('历史对话').closest('.chat-workspace')).not.toHaveClass('history-closed')
    await user.click(screen.getByRole('button', { name: '展开关联内容' }))
    expect(screen.getByLabelText('关联内容').closest('.chat-workspace')).not.toHaveClass('context-closed')
  })

  it('loads real conversations and reopens the selected message history', async () => {
    vi.mocked(api.getConversations).mockResolvedValue({ items: [{
      id: 'c1', title: '真实保存的会话', updated_at: '2026-10-28T08:00:00Z', message_count: 2,
    }] })
    vi.mocked(api.getConversation).mockResolvedValue({
      id: 'c1', title: '真实保存的会话', updated_at: '2026-10-28T08:00:00Z',
      messages: [{ role: 'user', content: '这是旧问题' }, { role: 'agent', content: '这是旧回复' }],
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: '展开历史对话' }))
    await user.click(await screen.findByRole('button', { name: /真实保存的会话/ }))

    expect(await screen.findByText('这是旧问题')).toBeInTheDocument()
    expect(screen.getByText('这是旧回复')).toBeInTheDocument()
    expect(screen.queryByText('作品集怎么讲更清楚')).not.toBeInTheDocument()
  })

  it('renders dashboard-derived context instead of demo copy', async () => {
    vi.mocked(api.getDashboard).mockResolvedValue({
      hypotheses: [{ id: 'h1', statement: '我可能更适合稳定节奏', status: '继续观察' }],
      journey: [], ideas: [], memories: [],
      dreaming: [{ id: 'd1', title: '稳定不是停滞', summary: '最近的选择都在寻找可预期感。' }],
    })

    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    expect(await screen.findByText('稳定不是停滞')).toBeInTheDocument()
    expect(screen.getByText('我可能更适合稳定节奏')).toBeInTheDocument()
    expect(screen.queryByText('稳定与创造，也许不是二选一')).not.toBeInTheDocument()
  })

  it('keeps a completed reply when refreshing the history list fails', async () => {
    vi.mocked(api.getConversations)
      .mockResolvedValueOnce({ items: [] })
      .mockRejectedValueOnce(new Error('history unavailable'))
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('已经收到回复。')
      return {
        conversation_id: 'c1', run_id: 'r1', result_status: 'completed', reply: '已经收到回复。',
        support_mode: 'listen', primary_intent: 'general_question', retrieval_sources: [], memory_read_status: 'ok',
        memory_write_status: 'skipped', memory_provider_status: 'skipped', dreaming_status: 'skipped', memory_ids: [], citation_ids: [], citation_warnings: [],
      }
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    await user.type(screen.getByLabelText('给泊泊发送消息'), '测试刷新失败')
    await user.click(screen.getByRole('button', { name: '发送' }))

    expect(await screen.findByText('已经收到回复。')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not let a stale conversation load overwrite a newly sent turn', async () => {
    vi.mocked(api.getConversations).mockResolvedValue({ items: [{
      id: 'old', title: '较慢的旧会话', updated_at: '2026-10-28T08:00:00Z', message_count: 2,
    }] })
    let resolveDetail!: (value: Awaited<ReturnType<typeof api.getConversation>>) => void
    vi.mocked(api.getConversation).mockReturnValue(new Promise((resolve) => { resolveDetail = resolve }))
    vi.mocked(api.chatStream).mockImplementation(async (_body, onDelta) => {
      onDelta('新的流式回复')
      return {
        conversation_id: 'new', run_id: 'r1', result_status: 'completed', reply: '新的流式回复',
        support_mode: 'listen', primary_intent: 'general_question', retrieval_sources: [], memory_read_status: 'ok',
        memory_write_status: 'skipped', memory_provider_status: 'skipped', dreaming_status: 'skipped', memory_ids: [], citation_ids: [], citation_warnings: [],
      }
    })
    const user = userEvent.setup()
    render(<MemoryRouter><ChatPage /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: '展开历史对话' }))
    await user.click(await screen.findByRole('button', { name: /较慢的旧会话/ }))
    await user.type(screen.getByLabelText('给泊泊发送消息'), '开始新问题')
    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('新的流式回复')).toBeInTheDocument()

    await act(async () => resolveDetail({
      id: 'old', title: '较慢的旧会话', updated_at: '2026-10-28T08:00:00Z',
      messages: [{ role: 'user', content: '旧问题' }, { role: 'agent', content: '旧回复' }],
    }))

    expect(screen.getByText('新的流式回复')).toBeInTheDocument()
    expect(screen.queryByText('旧回复')).not.toBeInTheDocument()
  })

  it('distinguishes rail loading failures from honest empty states', async () => {
    vi.mocked(api.getConversations).mockRejectedValue(new Error('history unavailable'))
    vi.mocked(api.getDashboard).mockRejectedValue(new Error('dashboard unavailable'))

    render(<MemoryRouter><ChatPage /></MemoryRouter>)

    expect(await screen.findByText('历史对话加载失败')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重新加载历史对话' })).toBeInTheDocument()
    expect(screen.getByText('关联内容加载失败')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重新加载关联内容' })).toBeInTheDocument()
    expect(screen.queryByText('还没有保存的对话')).not.toBeInTheDocument()
    expect(screen.queryByText('还没有形成关联线索')).not.toBeInTheDocument()
  })
})
