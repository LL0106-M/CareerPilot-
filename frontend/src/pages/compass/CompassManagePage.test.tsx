import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CompassManagePage } from './CompassManagePage'

afterEach(() => vi.unstubAllGlobals())

describe('Compass direction management', () => {
  it('lists directions calmly without forcing a comparison', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      hypotheses: [], journey: [], journeys: [], ideas: [], dreaming: [], memories: [],
      directions: [
        { id: 'd1', label: '食品相关岗位', status: 'confirmed', source_signal_id: 's1', source_kind: 'conversation', source_quote: '食品专业', reason: '主要方向', confidence: .96 },
        { id: 'd2', label: '快消产品策划', status: 'paused', source_signal_id: 's2', source_kind: 'idea', source_quote: '也想看看快消', reason: '备选方向', confidence: .72 },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    render(<MemoryRouter><CompassManagePage /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: '我的方向' })).toBeInTheDocument()
    expect(screen.getByText('食品相关岗位')).toBeInTheDocument()
    expect(screen.getByText('快消产品策划')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '比较两个方向' })).toBeInTheDocument()
  })
})
