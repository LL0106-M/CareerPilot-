import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../../data/api'
import { TodayPage } from './TodayPage'

vi.mock('../../data/api', () => ({ api: { createIdea: vi.fn(), getDashboard: vi.fn(), getConversations: vi.fn() } }))

describe('homepage', () => {
  beforeEach(() => {
    vi.mocked(api.createIdea).mockReset()
    vi.mocked(api.getDashboard).mockReset().mockResolvedValue({ hypotheses: [], journey: [], ideas: [], dreaming: [], memories: [] })
    vi.mocked(api.getConversations).mockReset().mockResolvedValue({ items: [] })
  })

  it('saves a quick thought only after an explicit click', async () => {
    vi.mocked(api.createIdea).mockResolvedValue({ id: 'idea-1', title: '想试试 AI 产品', stage: 'captured' })
    const user = userEvent.setup()
    render(<MemoryRouter><TodayPage /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: /随手记一个想法/ }))
    await user.type(screen.getByLabelText('记录一个小想法'), '想试试 AI 产品')
    expect(api.createIdea).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '收下这个想法' }))
    expect(api.createIdea).toHaveBeenCalledWith('想试试 AI 产品')
    expect(await screen.findByText('已经替你收好了。')).toBeInTheDocument()
  })

  it('shows saved conversation and next action instead of invented personal history', async () => {
    vi.mocked(api.getConversations).mockResolvedValue({ items: [{ id: 'c1', title: '我的真实困惑', updated_at: '2026-12-29', message_count: 2 }] })
    vi.mocked(api.getDashboard).mockResolvedValue({ hypotheses: [], journey: [{ id: 't1', title: '访谈一位从业者', state: '进行中', due: '本周', related: '探索', why: '了解真实工作' }], ideas: [], dreaming: [], memories: [] })
    render(<MemoryRouter><TodayPage /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: '我的真实困惑' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '访谈一位从业者' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /继续这段对话/ })).toHaveAttribute('href', '/chat')
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
  })

  it('keeps chat available when personal progress fails to load', async () => {
    vi.mocked(api.getDashboard).mockRejectedValue(new Error('offline'))
    render(<MemoryRouter><TodayPage /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('暂时没能找回近况')
    expect(screen.getByRole('button', { name: '进入对话' })).toBeEnabled()
  })
})
