import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CompassManagePage } from './CompassManagePage'

afterEach(() => vi.unstubAllGlobals())

describe('Compass direction management', () => {
  it('pauses a direction through the backend and compares evidence counts', async () => {
    const home = { mode: 'multiple_directions', focus_question: '下一步验证什么？', pending_return_count: 0, recent_ideas: [], directions: [
      { id: 'd1', label: 'AI 产品经理', status: 'confirmed', reason: '主要方向', branch_count: 2, support_count: 3, counter_count: 1, unknown_count: 2, summary: {} },
      { id: 'd2', label: '增长产品', status: 'paused', reason: '备选方向', branch_count: 1, support_count: 1, counter_count: 0, unknown_count: 4, summary: {} },
    ] }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(home), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...home.directions[0], status: 'paused' }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<MemoryRouter><CompassManagePage /></MemoryRouter>)

    expect(await screen.findByText('AI 产品经理')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '暂停 AI 产品经理' }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/v1/me/compass/directions/d1', expect.objectContaining({ method: 'PATCH' }))
    await user.click(screen.getByRole('button', { name: '比较方向' }))
    await user.click(screen.getByRole('checkbox', { name: '选择 AI 产品经理' }))
    await user.click(screen.getByRole('checkbox', { name: '选择 增长产品' }))
    expect(screen.getByText('支持证据')).toBeInTheDocument()
    expect(screen.getByText('待验证')).toBeInTheDocument()
  })
})
