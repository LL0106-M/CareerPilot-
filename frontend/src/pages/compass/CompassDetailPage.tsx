import { ArrowLeft, ArrowRight, CheckCircle, Compass, Path, PencilSimple, X } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { api } from '../../data/api'
import { useDashboard } from '../../hooks/useDashboard'

const roleProfiles: Record<string, { daily: string; scene: string; appeal: string; cost: string }> = {
  '食品研发': { daily: '配方测试、样品评价、数据记录、原料调整和试产跟进。', scene: '实验室、打样间与工厂试产现场，需要在细节和协作之间来回切换。', appeal: '能看到原料和配方逐步变成具体产品。', cost: '前期会有较多重复实验、记录和失败后的重新调整。' },
  '质量与食品安全': { daily: '制定与执行质量标准、检查生产过程、处理异常并整理合规记录。', scene: '实验室、生产现场和办公室之间切换，强调规范、证据与责任边界。', appeal: '工作目标清楚，能够直接守住产品安全底线。', cost: '需要持续关注细节，也可能面对突发异常和较强责任压力。' },
  '生产工艺': { daily: '优化生产流程、跟进设备参数、处理现场问题并推动稳定量产。', scene: '主要在工厂和生产线，与研发、设备和质量团队密切协作。', appeal: '问题具体，改善结果能直接反映在效率和产品稳定性上。', cost: '现场节奏快，可能需要适应轮班或临时问题。' },
}

export function CompassDetailPage() {
  const { directionId } = useParams()
  const { data, error, loading, reload } = useDashboard()
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [journeyOpen, setJourneyOpen] = useState(false)
  const [journeyState, setJourneyState] = useState<'idle' | 'saving' | 'error'>('idle')
  const direction = (data?.directions || []).find((item) => item.id === directionId)
  const branches = useMemo(() => (data?.direction_branches || []).filter((item) => item.direction_id === directionId && item.status !== 'archived'), [data?.direction_branches, directionId])
  const selectedBranch = branches.find((item) => item.id === selectedBranchId) || branches[0]
  const summary = (data?.direction_summaries || []).find((item) => item.direction_id === directionId)
  const currentJourney = (data?.journeys || []).find((item) => item.direction_id === directionId)
  const evidence = (data?.direction_evidence || []).filter((item) => item.direction_id === directionId && (!selectedBranch || !item.branch_id || item.branch_id === selectedBranch.id))
  const profile = roleProfiles[selectedBranch?.role || ''] || {
    daily: '理解真实需求、完成核心工作，并和相关团队持续协作推进。',
    scene: selectedBranch?.location || '具体工作现场还需要继续了解。',
    appeal: '可以把已有的专业能力转化成更具体的工作成果。',
    cost: '真实节奏、协作方式和重复性仍然需要亲自验证。',
  }

  async function startJourney() {
    if (!direction) return
    setJourneyState('saving')
    try {
      await api.startDirectionJourney(direction.id)
      await reload()
      setJourneyOpen(false)
      setJourneyState('idle')
    } catch {
      setJourneyState('error')
    }
  }

  if (loading) return <div className="compass-document state-panel">正在整理方向档案……</div>
  if (error && !data) return <div className="compass-document state-panel"><p>{error}</p><button type="button" onClick={() => void reload()}>重试</button></div>
  if (!direction) return <div className="compass-document state-panel"><h1>没有找到这个方向</h1><Link to="/compass">返回罗盘</Link></div>

  return <div className="compass-document">
    <header className="direction-document-head">
      <Link to="/compass"><ArrowLeft /> 返回罗盘</Link>
      <p className="eyebrow">罗盘 / {direction.label}</p>
      <h1>{direction.label}</h1>
      <p>{summary?.reason || '从你已经确认的线索出发，看看这个方向包含哪些不同的工作现场。'}</p>
      <div className="branch-tabs" aria-label="岗位分支">
        {branches.length ? branches.map((branch) => <button type="button" className={selectedBranch?.id === branch.id ? 'active' : ''} key={branch.id} onClick={() => setSelectedBranchId(branch.id)}>{branch.role || [branch.company, branch.business].filter(Boolean).join('｜')}</button>) : <span>岗位分支正在整理</span>}
      </div>
    </header>

    <main className="direction-document-body">
      <article className="role-editorial">
        <p className="section-kicker">{selectedBranch?.role || direction.label}</p>
        <h2>这份工作日常在做什么</h2>
        <p className="role-lede">{profile.daily}</p>
        <div className="role-facts">
          <section><small>工作现场</small><h3>真实环境与协作</h3><p>{profile.scene}</p></section>
          <section><small>可能喜欢的部分</small><h3>能获得什么</h3><p>{profile.appeal}</p></section>
          <section><small>可能消耗人的部分</small><h3>需要提前知道</h3><p>{profile.cost}</p></section>
        </div>
      </article>

      <aside className="direction-relation">
        <p className="section-kicker"><Compass /> 你与这个岗位的关系</p>
        <h2>为什么它可能适合你</h2>
        <div className="evidence-list">
          {evidence.filter((item) => item.kind === 'support').map((item) => <div key={item.id}><CheckCircle /><p><strong>{item.content}</strong><small>{item.source_kind === 'system' ? '系统理解，待确认' : '来自你的明确表达'}</small></p></div>)}
          {!evidence.some((item) => item.kind === 'support') && <div><CheckCircle /><p><strong>{direction.reason}</strong><small>来自你的明确表达</small></p></div>}
        </div>
        <h3>还不能确定</h3>
        <ul>{evidence.filter((item) => item.kind === 'unknown').map((item) => <li key={item.id}>{item.content}</li>)}<li>{summary?.unknown_question || '是否喜欢这份工作的真实日常与协作方式'}</li></ul>
        <div className="direction-detail-actions">
          {currentJourney
            ? <Link className="primary-button" to="/journey"><Path /> 查看正在进行的航程</Link>
            : <button type="button" className="primary-button" onClick={() => setJourneyOpen(true)}><Path /> 用一次行动验证</button>}
          <Link to="/chat" state={{ draft: `我想修正罗盘对“${direction.label}”的理解：` }}><PencilSimple /> 修正系统的理解</Link>
        </div>
      </aside>
    </main>

    {journeyOpen && <div className="modal-backdrop"><div className="journey-confirm-sheet" role="dialog" aria-modal="true" aria-label="确认验证行动">
      <button className="sheet-close" type="button" aria-label="关闭" onClick={() => setJourneyOpen(false)}><X /></button>
      <p className="eyebrow">这次想回答的问题</p><h2>{summary?.unknown_question || `我是否喜欢“${direction.label}”的真实工作方式？`}</h2>
      <div><small>建议的第一次行动</small><p>{summary?.next_validation || `找一位从业者或一份真实岗位材料，完成一次针对“${selectedBranch?.role || direction.label}”的工作拆解。`}</p></div>
      <div><small>做到这里就够了</small><p>写下一个喜欢的部分、一个消耗的部分和一个意外发现。</p></div>
      {journeyState === 'error' && <p role="alert">航程没有创建成功，请重试。</p>}
      <footer><Link to="/chat" state={{ draft: `我想修改“${direction.label}”的验证行动：` }}>修改行动</Link><button type="button" className="primary-button" onClick={() => void startJourney()} disabled={journeyState === 'saving'}>{journeyState === 'saving' ? '正在开始…' : <>开始这段航程 <ArrowRight /></>}</button></footer>
    </div></div>}
  </div>
}
