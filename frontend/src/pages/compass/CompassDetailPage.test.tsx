import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CompassDetailPage } from './CompassDetailPage'

afterEach(() => vi.unstubAllGlobals())

describe('Compass direction detail', () => {
  it('explains role branches and asks before creating a journey', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      hypotheses: [], journey: [], journeys: [], ideas: [], dreaming: [], memories: [],
      directions: [{ id: 'd1', label: '食品相关岗位', status: 'confirmed', source_signal_id: 's1', source_kind: 'conversation', source_quote: '我是食品专业的', reason: '从食品专业出发', confidence: .96 }],
      direction_branches: [
        { id: 'b1', direction_id: 'd1', company: '', business: '', role: '食品研发', location: '实验室与工厂试产', status: 'active' },
        { id: 'b2', direction_id: 'd1', company: '', business: '', role: '质量与食品安全', location: '实验室与生产现场', status: 'active' },
      ],
      direction_summaries: [{ direction_id: 'd1', reason: '从专业背景出发继续看清工作方式', unknown_question: '是否喜欢反复实验和记录？', recent_change: '开始关注真实工作环境', next_validation: '完成一次小型配方实验', updated_at: '2026-11-17T00:00:00Z' }],
      direction_evidence: [{ id: 'e1', direction_id: 'd1', branch_id: 'b1', kind: 'support', content: '你有食品专业背景', source_kind: 'conversation', source_quote: '我是食品专业的' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/compass/directions/d1']}><Routes><Route path="/compass/directions/:directionId" element={<CompassDetailPage />} /></Routes></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: '食品相关岗位' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '食品研发' })).toBeInTheDocument()
    expect(screen.getByText('这份工作日常在做什么')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /用一次行动验证/ }))
    expect(screen.getByRole('dialog', { name: '确认验证行动' })).toHaveTextContent('是否喜欢反复实验和记录？')
  })

  it('links to an existing journey instead of offering a duplicate start action', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      hypotheses: [], journey: [], ideas: [], dreaming: [], memories: [],
      journeys: [{ id: 'j1', direction_id: 'd1', title: '新能源产品经理', status: 'active', why: '从确认方向开始' }],
      directions: [{ id: 'd1', label: '新能源产品经理', status: 'confirmed', source_signal_id: 's1', source_kind: 'conversation', source_quote: '我想申请新能源产品经理', reason: '明确申请意图', confidence: .98 }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    render(<MemoryRouter initialEntries={['/compass/directions/d1']}><Routes><Route path="/compass/directions/:directionId" element={<CompassDetailPage />} /></Routes></MemoryRouter>)

    expect(await screen.findByRole('link', { name: /查看正在进行的航程/ })).toHaveAttribute('href', '/journey')
    expect(screen.queryByRole('button', { name: /用一次行动验证/ })).not.toBeInTheDocument()
  })
})
