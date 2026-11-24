import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CompassPage } from './CompassPage'

afterEach(() => vi.unstubAllGlobals())

describe('Compass', () => {
  it('leads with the concrete direction heading and an idea entry point', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ hypotheses:[], journey:[], ideas:[], dreaming:[], memories:[] }), { status:200,headers:{'Content-Type':'application/json'} })))
    render(<MemoryRouter><CompassPage /></MemoryRouter>)

    expect(screen.getByRole('heading', { name: '你正在靠近的方向' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /记录一个小想法/ })).toHaveAttribute('href', '#idea-field')
  })

  it('loads one direction at a time and confirms explicitly', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ hypotheses:[{id:'h1',content:'适合有边界但能创造的环境',status:'candidate'}],journey:[],ideas:[],dreaming:[],memories:[] }), { status:200,headers:{'Content-Type':'application/json'} }))
      .mockResolvedValueOnce(new Response(JSON.stringify({status:'ok'}), { status:200,headers:{'Content-Type':'application/json'} }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ hypotheses:[{id:'h1',content:'适合有边界但能创造的环境',status:'已确认'}],journey:[],ideas:[],dreaming:[],memories:[] }), { status:200,headers:{'Content-Type':'application/json'} }))
    vi.stubGlobal('fetch',fetchMock)
    const user = userEvent.setup()
    render(<MemoryRouter><CompassPage /></MemoryRouter>)
    expect(await screen.findByText('适合有边界但能创造的环境')).toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:/加入罗盘/}))
    expect(fetchMock).toHaveBeenNthCalledWith(2,'/v1/me/hypotheses/h1/decision',expect.objectContaining({method:'POST'}))
  })

  it('keeps a captured idea as a fragment and continues it in chat', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ hypotheses:[],journey:[],ideas:[{id:'i1',memory_id:'i1',title:'做一个面试复盘工具',raw_text:'做一个面试复盘工具',stage:'captured'}],dreaming:[],memories:[] }), { status:200,headers:{'Content-Type':'application/json'} }))
    vi.stubGlobal('fetch', fetchMock)
    render(<MemoryRouter><CompassPage /></MemoryRouter>)

    const link = await screen.findByRole('link',{name:'展开“做一个面试复盘工具”'})
    expect(link).toHaveAttribute('href','/chat')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('projects confirmed directions returned by the backend', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      hypotheses:[], journey:[], ideas:[], dreaming:[], memories:[], direction_signals:[],
      directions:[{id:'d1',label:'用户确认的方向',status:'confirmed',source_signal_id:'s1',source_kind:'conversation',source_quote:'我确定要推进这个方向',reason:'用户明确表达',confidence:0.99}],
    }), { status:200,headers:{'Content-Type':'application/json'} }))
    vi.stubGlobal('fetch',fetchMock)

    render(<MemoryRouter><CompassPage /></MemoryRouter>)

    expect(await screen.findByRole('heading', { level: 2, name: '用户确认的方向' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /继续了解这个方向/ })).toHaveAttribute('href', '/compass/directions/d1')
    expect(screen.getByRole('link', { name: /管理这些方向/ })).toHaveAttribute('href', '/compass/manage')
    expect(screen.queryByRole('button', { name: '下一个方向' })).not.toBeInTheDocument()
  })

  it('keeps the homepage focused on one question and routes deeper work to the detail page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      hypotheses: [], journey: [], journeys: [], collection_jobs: [], ideas: [], dreaming: [], memories: [],
      directions: [{ id:'d1',label:'AI 产品经理',status:'confirmed',source_signal_id:'s1',source_kind:'conversation',source_quote:'我想做 AI 产品经理',reason:'用户明确表达',confidence:.98 }],
      direction_branches: [
        { id:'b1',direction_id:'d1',company:'腾讯',business:'混元',role:'AI 产品经理',location:'深圳',status:'active' },
        { id:'b2',direction_id:'d1',company:'美团',business:'Agent',role:'AI 产品经理',location:'',status:'active' },
      ],
      direction_summaries: [{ direction_id:'d1',reason:'你明确想探索 AI 产品岗位',unknown_question:'更喜欢平台能力还是场景落地？',recent_change:'新增腾讯混元与美团 Agent',next_validation:'各拆解一份真实 JD',updated_at:'2026-11-05T00:00:00Z' }],
      direction_evidence: [{ id:'e1',direction_id:'d1',branch_id:'b1',kind:'support',content:'有 AI 项目经验',source_kind:'conversation',source_quote:'我做过一个 RAG 项目' }],
    }), { status:200,headers:{'Content-Type':'application/json'} })))
    render(<MemoryRouter><CompassPage /></MemoryRouter>)

    expect(await screen.findByRole('heading', { level: 2, name: 'AI 产品经理' })).toBeInTheDocument()
    expect(screen.getByText('更喜欢平台能力还是场景落地？')).toBeInTheDocument()
    expect(screen.getAllByText(/已了解/).some((element) => element.textContent?.includes('2 个岗位分支'))).toBe(true)
    expect(screen.queryByText('有 AI 项目经验')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '对比目标' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /继续了解这个方向/ })).toHaveAttribute('href', '/compass/directions/d1')
  })

  it('surfaces exploration evidence, an active hook and Bobo commitment without restoring the old carousel', async () => {
    const dashboard = {
      hypotheses: [], journey: [], journeys: [], collection_jobs: [], ideas: [], dreaming: [], memories: [],
      directions: [{ id:'d1',label:'AI 产品经理',status:'confirmed',source_signal_id:'s1',source_kind:'conversation',source_quote:'我想做 AI 产品经理',reason:'用户明确表达',confidence:.98 }],
      direction_branches: [{ id:'b1',direction_id:'d1',company:'腾讯',business:'混元',role:'AI 产品经理',location:'深圳',status:'active' }],
      exploration_views: [{
        thread: { id:'t1',seed_text:'AI 产品经理',working_question:'平台能力和场景落地，哪一种工作更适合你？',status:'active',focus_node_id:'n2',source_direction_id:'d1' },
        focus: { id:'n2',thread_id:'t1',node_type:'role',raw_label:'AI 产品经理',canonical_label:'AI 产品经理',status:'active' },
        nodes: [
          { id:'n1',thread_id:'t1',node_type:'organization',raw_label:'腾讯',canonical_label:'腾讯',status:'active' },
          { id:'n2',thread_id:'t1',node_type:'role',raw_label:'AI 产品经理',canonical_label:'AI 产品经理',status:'active' },
          { id:'n3',thread_id:'t1',node_type:'business_context',raw_label:'混元',canonical_label:'混元',status:'active' },
        ],
        edges: [],
        supporting_evidence: [{ id:'ce1',thread_id:'t1',node_id:'n2',kind:'support',source_type:'user_turn',source_reference:'turn:r1',excerpt:'我做过一个 RAG 项目',confidence:1,confirmation_status:'confirmed',status:'active' }],
        counter_evidence: [],
        unknowns: [{ id:'ce2',thread_id:'t1',node_id:'n2',kind:'unknown',source_type:'user_constraint',source_reference:'turn:r2',excerpt:'还不了解日常协作方式',confidence:1,confirmation_status:'confirmed',status:'active' }],
        active_hook: { id:'loop-1',thread_id:'t1',kind:'evidence_gap',initiator:'shared',user_need:'完成一次真实 JD 拆解',agent_need:'整理拆解步骤',trigger_condition:'继续探索 AI 产品',status:'active' },
        bobo_commitment: { id:'commitment-1',thread_id:'t1',open_loop_id:'loop-1',description:'整理拆解步骤',executor_kind:'knowledge_collection',status:'queued' },
      }],
      career_profile: [{ id:'p1',category:'environment',value:'希望工作节奏可预期',status:'active' }],
    }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(dashboard), { status:200,headers:{'Content-Type':'application/json'} }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<MemoryRouter><CompassPage /></MemoryRouter>)

    expect(await screen.findByText('平台能力和场景落地，哪一种工作更适合你？')).toBeInTheDocument()
    expect(screen.getAllByText('我做过一个 RAG 项目').length).toBeGreaterThan(0)
    expect(screen.getByText('腾讯 · 混元')).toBeInTheDocument()
    expect(screen.getByText('完成一次真实 JD 拆解')).toBeInTheDocument()
    expect(screen.getByText('泊泊会：整理拆解步骤')).toBeInTheDocument()
    expect(screen.getByText('希望工作节奏可预期')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '下一个方向' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '暂不再提醒' }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/v1/me/open-loops/loop-1', expect.objectContaining({ method:'PATCH' }))
  })
})
