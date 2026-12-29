import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CompassDetailPage } from './CompassDetailPage'

afterEach(() => vi.unstubAllGlobals())

const detail = {
  dossiers: [{ target_id: 'b1', documents: [{ id: 'jd1', title: '零售 AI 招聘 JD', url: 'https://example.com/jd', text: '岗位职责：拆解业务需求并定义产品方案', origin: 'user_provided', created_at: '2026-12-27T00:00:00Z', responsibilities: ['拆解业务需求并定义产品方案'], requirements: ['有 AI 项目落地经历'], location: '北京' }], requirements: [{ id: 'req1', document_id: 'jd1', text: '有 AI 项目落地经历', assessment: { status: 'unprovided', evidence: '', source: 'user_assessment' } }], assessment_summary: { supported: 0, related: 0, unprovided: 1, conflict: 0 } }],
  direction: { id: 'd1', label: 'AI 产品经理', status: 'confirmed', reason: '明确方向', source_quote: '我想投递京东 AI 产品经理' },
  branches: [{ id: 'b1', direction_id: 'd1', company: '京东', business: '零售 AI', role: 'AI 产品经理', location: '北京', status: 'active' }],
  evidence: [{ id: 'e1', direction_id: 'd1', kind: 'supporting', content: '做过 RAG 项目', status: 'supporting', source_kind: 'conversation' }],
  evidence_summary: { supporting: 1, counter: 0, unknown: 1 }, open_questions: ['还缺哪类业务证据？'], collection_jobs: [], recent_journey: null,
  source: { kind: 'conversation', quote: '我想投递京东 AI 产品经理', reason: '明确方向' },
  records: [{ id: 'r1', direction_id: 'd1', conversation_id: 'c1', source_turn_id: 't1', kind: 'concern', content: '主要是经历不匹配', assistant_context: '', created_at: '2026-11-25T00:00:00Z' }],
  job_sources: [{ id: 's1', branch_id: 'b1', title: '京东零售 AI 产品经理招聘', publisher: '京东招聘', url: 'https://example.com/job', excerpt: '负责 AI 产品规划、需求拆解与跨团队落地。', summary: '负责面向零售业务的 AI 产品规划。', responsibilities: ['拆解业务需求并定义产品方案', '协同算法与研发推动上线'], requirements: ['3 年以上产品经验', '有 AI 项目落地经历'], location: '北京', experience: '3年以上', updated_at: '2026-11-25', match_type: 'exact_target' }],
}

describe('Compass direction detail', () => {
  it('shows sourced facts and creates an editable validation action', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(detail), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ question: '还缺哪类业务证据？', action: '拆解一份京东 JD', time_budget_minutes: 30, completion_criteria: ['找到真实 JD', '标出三条要求', '记录一个问题'] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ journey: { id: 'j1' }, tasks: [], collection_jobs: [] }), { status: 201, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/compass/directions/d1']}><Routes><Route path="/compass/directions/:directionId" element={<CompassDetailPage />} /></Routes></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'AI 产品经理' })).toBeInTheDocument()
    expect(screen.getAllByText('京东').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /京东 · 零售 AI/ })).toBeInTheDocument()
    expect(screen.getByText('做过 RAG 项目')).toBeInTheDocument()
    expect(screen.getByText('负责 AI 产品规划、需求拆解与跨团队落地。')).toBeInTheDocument()
    expect(screen.getByText('核心职责')).toBeInTheDocument()
    expect(screen.getByText('拆解业务需求并定义产品方案')).toBeInTheDocument()
    expect(screen.getByText('岗位要求 · 经历对照')).toBeInTheDocument()
    expect(screen.getByText('有 AI 项目落地经历')).toBeInTheDocument()
    expect(screen.getByText('主要是经历不匹配', { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByText('这份工作日常在做什么')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /验证这个方向/ }))
    const action = await screen.findByRole('textbox', { name: '验证行动' })
    fireEvent.change(action, { target: { value: '访谈一位京东 AI 产品经理' } })
    expect(action).toHaveValue('访谈一位京东 AI 产品经理')
    await user.click(screen.getByRole('button', { name: '加入航程' }))
    expect(fetchMock).toHaveBeenNthCalledWith(3, '/v1/me/directions/d1/journey', expect.objectContaining({ method: 'POST', body: expect.stringContaining('访谈一位京东 AI 产品经理') }))
  })

  it('imports a JD, saves a requirement assessment and preserves it on reload', async () => {
    let hasDocument = false
    let assessment = { status: 'unprovided', evidence: '', source: 'user_assessment' }
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/targets/b1/documents') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        expect(body.text).toContain('任职要求')
        hasDocument = true
        return Response.json({ id: 'jd1' }, { status: 201 })
      }
      if (url.endsWith('/targets/b1/requirements/req1') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        expect(body.document_id).toBe('jd1')
        assessment = { ...assessment, status: body.status, evidence: body.evidence }
        return Response.json(assessment)
      }
      return Response.json({ ...detail, dossiers: hasDocument ? [{ ...detail.dossiers[0], requirements: [{ ...detail.dossiers[0].requirements[0], assessment }] }] : [] })
    }))
    const user = userEvent.setup()
    const mount = () => render(<MemoryRouter initialEntries={['/compass/directions/d1']}><Routes><Route path="/compass/directions/:directionId" element={<CompassDetailPage />} /></Routes></MemoryRouter>)
    const view = mount()
    await user.click(await screen.findByRole('button', { name: '补充岗位 JD' }))
    await user.type(screen.getByLabelText('资料标题'), '零售 AI 招聘 JD')
    await user.type(screen.getByLabelText('JD 原文'), '任职要求：\n有 AI 项目落地经历')
    await user.click(screen.getByRole('button', { name: '保存岗位资料' }))
    const row = await screen.findByRole('group', { name: '有 AI 项目落地经历' })
    await user.selectOptions(within(row).getByLabelText('我的判断'), 'related')
    await user.type(within(row).getByLabelText('经历或差距说明'), '做过课程 RAG 项目，尚未上线。')
    await user.click(within(row).getByRole('button', { name: '保存对照' }))
    expect(await within(row).findByText('已保存')).toBeInTheDocument()
    view.unmount()
    mount()
    const restored = await screen.findByRole('group', { name: '有 AI 项目落地经历' })
    expect(within(restored).getByLabelText('我的判断')).toHaveValue('related')
    expect(within(restored).getByLabelText('经历或差距说明')).toHaveValue('做过课程 RAG 项目，尚未上线。')
  })

  it('never promotes related-company sources into the selected target dossier', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...detail, dossiers: [], job_sources: [{ ...detail.job_sources[0], branch_id: null, target_ids: ['b1'], match_type: 'same_company', responsibilities: ['其他部门专属职责'], location: '上海' }] })))
    render(<MemoryRouter initialEntries={['/compass/directions/d1']}><Routes><Route path="/compass/directions/:directionId" element={<CompassDetailPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('button', { name: '补充岗位 JD' })).toBeInTheDocument()
    expect(screen.queryByText('其他部门专属职责')).not.toBeInTheDocument()
    expect(screen.queryByText('上海')).not.toBeInTheDocument()
    expect(screen.getByText(/同公司参考/)).toBeInTheDocument()
  })

  it('reports unconfigured search instead of claiming research is in progress', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/targets/b1/research') && init?.method === 'POST') return Response.json({ processed: 1, saved: 0, job: { status: 'failed', last_error: 'search_not_configured' } })
      return Response.json(detail)
    }))
    render(<MemoryRouter initialEntries={['/compass/directions/d1']}><Routes><Route path="/compass/directions/:directionId" element={<CompassDetailPage />} /></Routes></MemoryRouter>)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '查找岗位资料' }))
    expect(await screen.findByText('尚未配置在线搜索，可以先粘贴 JD。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查找岗位资料' })).toBeEnabled()
  })
})
