import { ArrowLeft, ArrowRight, ArrowSquareOut, CheckCircle, Clock, Compass, Path, X } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'

import { api, type CompassDirectionDetail, type DirectionJourneyDraft } from '../../data/api'
import { TargetDossier } from './TargetDossier'

export function CompassDetailPage() {
  const { directionId = '' } = useParams()
  const [data, setData] = useState<CompassDirectionDetail>()
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [draft, setDraft] = useState<DirectionJourneyDraft>()
  const [dialogState, setDialogState] = useState<'idle' | 'loading' | 'saving' | 'error'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    api.getCompassDirection(directionId).then((value) => live && setData(value)).catch(() => live && setError('没有加载到这个方向。'))
    return () => { live = false }
  }, [directionId])

  const branch = useMemo(() => data?.branches.find((item) => item.id === selectedBranchId) || data?.branches[0], [data, selectedBranchId])
  async function openDraft(requirement?: string) {
    setDialogState('loading')
    try {
      const value = await api.createDirectionJourneyDraft(directionId)
      setDraft(requirement ? { ...value, question: `我能否满足：${requirement}？`, action: `针对“${requirement}”，整理一段相关经历或完成一个小验证。`, completion_criteria: ['记录具体过程和结果', '与岗位原文对照', '更新罗盘中的经历判断'] } : value)
      setDialogState('idle')
    } catch { setDialogState('error') }
  }
  async function confirmDraft() {
    if (!draft) return
    setDialogState('saving')
    try {
      const result = await api.startDirectionJourney(directionId, draft)
      setData((current) => current ? { ...current, recent_journey: result.journey } : current)
      setDraft(undefined)
      setDialogState('idle')
    } catch { setDialogState('error') }
  }

  if (!data && !error) return <div className="compass-state">正在读取方向…</div>
  if (!data) return <div className="compass-state"><p>{error}</p><Link to="/compass">返回罗盘</Link></div>
  const evidence = data.evidence.filter((item) => !branch || !item.branch_id || item.branch_id === branch.id)
  const verifiedEvidence = evidence.filter((item) => item.status !== 'unknown')
  const unknowns = evidence.filter((item) => item.status === 'unknown')
  const sources = data.job_sources.filter((item) => !branch || (item.target_ids ? item.target_ids.includes(branch.id) : !item.branch_id || item.branch_id === branch.id))
  const dossier = data.dossiers?.find((item) => item.target_id === branch?.id)

  return <div className="compass-detail-v2">
    <header className="compass-detail-head glass-panel">
      <Link to="/compass"><ArrowLeft /> 返回罗盘</Link>
      <div><p className="eyebrow"><Compass /> 方向详情</p><h1>{data.direction.label}</h1><p>{branch ? [branch.company, branch.business, branch.role].filter(Boolean).join(' · ') : `来源：“${data.source.quote}”`}</p></div>
      <div className="detail-score"><strong>{data.branches.length}</strong><span>业务目标</span><strong>{dossier?.documents.length || 0}</strong><span>关联 JD</span></div>
    </header>

    <main className="compass-detail-grid">
      <section className="detail-targets glass-panel">
        <header><p className="section-kicker">目标岗位</p><span>{data.branches.length} 个</span></header>
        <div className="target-tabs">{data.branches.map((item) => <button key={item.id} className={branch?.id === item.id ? 'active' : ''} onClick={() => setSelectedBranchId(item.id)}>{[item.company, item.business].filter(Boolean).join(' · ') || item.role}</button>)}</div>
        {branch ? <motion.div key={branch.id} className="target-brief" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <div className="target-meta"><span>{branch.company}</span><span>{branch.business}</span><span>{branch.location || '地点待确认'}</span></div>
          <TargetDossier key={`${directionId}:${branch.id}`} directionId={directionId} targetId={branch.id} targetLabel={[branch.company, branch.business, branch.role].filter(Boolean).join(' · ')} dossier={dossier} records={data.records} onReload={async () => { setData(await api.getCompassDirection(directionId)) }} onValidate={(requirement) => void openDraft(requirement)} />
        </motion.div> : <p className="compass-empty-copy">还没有具体目标。先添加公司、业务或岗位，再做验证。</p>}
      </section>

      <section className="detail-records glass-panel">
        <header><p className="section-kicker">你在对话里提到的</p><span>{data.records.length} 条</span></header>
        {data.records.slice(0, 5).map((record) => <article key={record.id}><span>{record.kind === 'concern' ? '顾虑' : record.kind === 'research' ? '资料需求' : '决定'}</span><p>{record.content}</p></article>)}
        {!data.records.length && <p className="compass-empty-copy">后续关于这个岗位的顾虑、问题和决定会继续沉淀到这里。</p>}
      </section>

      <section className="detail-sources glass-panel">
        <header><p className="section-kicker">参考资料 · 尚未关联到目标</p><span>{sources.length} 条</span></header>
        {sources.map((source) => <article key={source.id}><div><strong>{source.title}</strong><small>{source.match_type === 'same_company' ? '同公司参考 · 不代表当前业务' : '搜索线索 · 岗位归属待核实'} · {source.publisher}</small><p>{source.excerpt}</p></div><a href={source.url} target="_blank" rel="noreferrer" aria-label={`打开来源 ${source.title}`}><ArrowSquareOut /></a></article>)}
        {!sources.length && <p className="compass-empty-copy">暂无参考资料。可先补充你已找到的 JD。</p>}
      </section>

      <section className="detail-evidence glass-panel">
        <header><p className="section-kicker"><CheckCircle /> 你的匹配证据</p><span>{verifiedEvidence.length} 条</span></header>
        {verifiedEvidence.map((item) => <article key={item.id}><i className={item.status} /><div><strong>{item.content}</strong><small>{item.source_quote || '已有记录，需结合具体岗位要求核对'}</small></div></article>)}
        {!verifiedEvidence.length && <p className="compass-empty-copy">还没有可证明匹配度的经历证据。可以从对话记录中补一段最相关的项目经历。</p>}
      </section>

      <section className="detail-questions glass-panel">
        <p className="section-kicker">待验证缺口</p>
        <h2>{unknowns[0]?.content || data.open_questions[0]}</h2>
        {data.recent_journey ? <Link className="primary-button" to="/journey"><Path /> 查看航程</Link> : <button className="primary-button" onClick={() => void openDraft()} disabled={dialogState === 'loading'}><Path /> {dialogState === 'loading' ? '生成中…' : '验证这个方向'}</button>}
        {dialogState === 'error' && !draft && <p role="alert">未能生成验证行动，请重试。</p>}
      </section>
    </main>

    {createPortal(<AnimatePresence>{draft && <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><motion.div className="journey-draft-sheet" role="dialog" aria-modal="true" aria-label="编辑验证行动" initial={{ y: 30 }} animate={{ y: 0 }}>
      <button className="sheet-close" aria-label="关闭" onClick={() => setDraft(undefined)}><X /></button>
      <p className="eyebrow">验证草案</p><h2>{draft.question}</h2>
      <label>验证行动<textarea aria-label="验证行动" value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })} /></label>
      <label className="time-budget"><Clock /> 时间<input aria-label="时间预算" type="number" min="10" max="240" value={draft.time_budget_minutes} onChange={(event) => setDraft({ ...draft, time_budget_minutes: Number(event.target.value) })} />分钟</label>
      <div className="criteria-list">{draft.completion_criteria.map((item) => <span key={item}><CheckCircle /> {item}</span>)}</div>
      {dialogState === 'error' && <p role="alert">操作失败，请重试。</p>}
      <footer><button className="primary-button" onClick={() => void confirmDraft()} disabled={dialogState === 'saving'}>{dialogState === 'saving' ? '正在加入…' : <>加入航程 <ArrowRight /></>}</button></footer>
    </motion.div></motion.div>}</AnimatePresence>, document.body)}
  </div>
}
