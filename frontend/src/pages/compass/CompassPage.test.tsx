import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CompassPage } from './CompassPage'

afterEach(() => vi.unstubAllGlobals())
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } })
describe('Compass', () => {
  it('keeps existing specific targets accessible without treating them as career-wide facts', async () => {
    const direction = { id: 'd1', label: 'AI 产品经理', status: 'confirmed', reason: '用户明确表达', context: {}, version: 1 }
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => Promise.resolve(String(input) === '/v1/me/compass/workspace'
      ? json({ directions: [direction] })
      : json({ direction, entries: { status: 'ready', items: [{ id: 'e1', direction_id: 'd1', kind: 'question', content: '平台能力还是场景落地？', confirmation: 'confirmed', resolution: 'open', state: 'active', version: 1, source: { kind: 'manual' }, updated_at: '2026-12-29' }] },
        linked_ideas: { status: 'ready', items: [] }, role_info: { status: 'ready', items: [{ target_id: 'b1', company: '京东', business: '变色龙', role: 'AI 产品经理', location: '', document_count: 1 }] }, section_errors: {} }))))
    render(<MemoryRouter><CompassPage /></MemoryRouter>)
    expect(await screen.findByText('平台能力还是场景落地？')).toBeInTheDocument()
    expect(screen.getByText('京东 · 变色龙')).toBeInTheDocument()
    expect(screen.getByText(/不能代表整个职业/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /查看已有目标与材料/ })).toHaveAttribute('href', '/compass/directions/d1')
  })

  it('captures an idea inline without sending the user to chat', async () => {
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => Promise.resolve(
      String(input) === '/v1/me/compass/workspace' ? json({ directions: [] })
        : String(input) === '/v1/me/ideas' ? json({ id: 'idea-1', title: '做一个面试复盘工具', stage: 'captured' })
        : json({ items: [], next_offset: null }))))
    const user = userEvent.setup()
    render(<MemoryRouter><CompassPage /></MemoryRouter>)
    await user.click(await screen.findByRole('button', { name: '记个想法' }))
    await user.type(screen.getByRole('textbox', { name: '记录想法' }), '做一个面试复盘工具')
    await user.click(screen.getByRole('button', { name: '保存想法' }))
    expect(await screen.findByText('已记下，可以先不归类。')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '罗盘' })).toBeInTheDocument()
  })
})
