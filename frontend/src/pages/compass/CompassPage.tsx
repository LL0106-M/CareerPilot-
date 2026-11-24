import { ArrowRight, Check, Compass, Lightbulb, Path } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { api } from '../../data/api'
import { useDashboard } from '../../hooks/useDashboard'

export function CompassPage() {
  const { data, error, loading, reload } = useDashboard()
  const [mutation, setMutation] = useState('')
  const [hookState, setHookState] = useState<'idle' | 'saving' | 'error'>('idle')
  const directions = data?.directions || []
  const hypotheses = data?.hypotheses || []
  const ideas = data?.ideas || []
  const current = directions[0]
  const candidate = !current ? hypotheses[0] : undefined
  const branches = useMemo(
    () => (data?.direction_branches || []).filter((branch) => branch.direction_id === current?.id && branch.status !== 'archived'),
    [current?.id, data?.direction_branches],
  )
  const summary = (data?.direction_summaries || []).find((item) => item.direction_id === current?.id)
  const currentExploration = current
    ? (data?.exploration_views || []).find((view) => view.thread.source_direction_id === current.id)
    : undefined
  const explorationContext = currentExploration?.nodes
    .filter((node) => ['organization_context', 'organization', 'business_context', 'location_context'].includes(node.node_type))
    .map((node) => node.raw_label)
    .join(' · ') || ''
  const explorationEvidence = currentExploration
    ? [
        ...currentExploration.supporting_evidence,
        ...currentExploration.counter_evidence,
        ...currentExploration.unknowns,
      ]
    : []

  async function decide(decision: 'confirm' | 'uncertain') {
    if (!candidate) return
    setMutation('saving')
    try {
      await api.decideHypothesis(candidate.id, decision)
      await reload()
      setMutation('saved')
    } catch {
      setMutation('error')
    }
  }

  async function dismissHook() {
    const hook = currentExploration?.active_hook
    if (!hook) return
    setHookState('saving')
    try {
      await api.updateOpenLoop(hook.id, 'dismissed')
      await reload()
      setHookState('idle')
    } catch {
      setHookState('error')
    }
  }

  return (
    <div className="compass-experience compass-home">
      <section className="compass-home-hero">
        <div className="compass-home-copy">
          <p className="eyebrow">罗盘 · COMPASS</p>
          <h1>你正在靠近的方向</h1>
          {loading && <h2 className="compass-direction-title">泊泊正在整理最近的线索……</h2>}
          {error && !current && !candidate && <div className="compass-inline-error"><span>{error}</span><button type="button" onClick={() => void reload()}>重试</button></div>}

          {!loading && !error && !current && !candidate && <>
            <h2 className="compass-direction-title">方向还没有形成，也没关系。</h2>
            <p className="compass-home-lede">可以先从一个专业、一次经历，或者一个最近反复出现的念头开始。</p>
            <div className="compass-hero-actions">
              <Link to="/chat" state={{ draft: '我想从自己的专业开始梳理职业方向' }} className="primary-button">说说我的专业 <ArrowRight /></Link>
              <Link to="/chat" state={{ draft: '我想从一次经历开始梳理职业方向' }} className="secondary-button light">从一次经历开始</Link>
              <a href="#idea-field" className="secondary-button light">记录一个小想法</a>
            </div>
          </>}

          {current && <>
            <h2 className="compass-direction-title">{current.label}</h2>
            <p className="compass-home-lede">{summary?.reason || '从已经确认的表达出发，继续看清这个方向的真实工作方式。'}</p>
            <div className="compass-hero-actions">
              <Link className="primary-button" to={`/compass/directions/${current.id}`}>继续了解这个方向 <ArrowRight /></Link>
              <a className="secondary-button light" href="#focus-question">回答当前问题</a>
              <a className="secondary-button light" href="#idea-field">记录一个小想法</a>
            </div>
            <div className="compass-progress">
              <span><Path /> 已了解 <strong>{branches.length}</strong> 个岗位分支</span>
              <span><Compass /> 还有 <strong>{summary?.unknown_question ? 1 : hypotheses.length}</strong> 个问题需要验证</span>
            </div>
          </>}

          {candidate && <>
            <h2 className="compass-direction-title">{candidate.statement || candidate.content}</h2>
            <p className="compass-home-lede">这是对话里浮现出的一个可能方向，还需要你决定要不要把它放进罗盘继续了解。</p>
            <div className="compass-hero-actions">
              <button type="button" className="primary-button" onClick={() => void decide('confirm')}><Check /> 加入罗盘</button>
              <button type="button" className="secondary-button light" onClick={() => void decide('uncertain')}>先继续观察</button>
            </div>
            <p className="mutation-note" aria-live="polite">{mutation === 'saving' ? '正在更新……' : mutation === 'saved' ? '已写入你的罗盘。' : mutation === 'error' ? '没有更新成功，请重试。' : ''}</p>
          </>}
        </div>
      </section>

      <div className="compass-home-surface">
        <section className="compass-focus-question" id="focus-question">
          <p className="section-kicker"><Compass /> 当前最重要的问题</p>
          <h2>{currentExploration?.thread.working_question || summary?.unknown_question || (current ? `你想先了解“${current.label}”的哪一种真实工作方式？` : '哪段经历最能说明你在意怎样的工作？')}</h2>
          <p>先弄清一个真正影响判断的问题，不需要一次把所有方向想明白。</p>
          <div className="quiet-actions">
            {current && <Link to={`/compass/directions/${current.id}`}>看看真实工作是什么 <ArrowRight /></Link>}
            <Link to="/chat" state={{ draft: currentExploration?.thread.working_question || summary?.unknown_question }}>和泊泊继续聊</Link>
            <button type="button">暂时不回答</button>
          </div>
        </section>

        {currentExploration && <section className="compass-exploration-context">
          <div className="direction-context-grid">
            {currentExploration.supporting_evidence[0] && <div><span>已经知道</span><strong>{currentExploration.supporting_evidence[0].excerpt}</strong></div>}
            {explorationContext && <div><span>现实语境</span><strong>{explorationContext}</strong></div>}
            {currentExploration.unknowns[0] && <div className="next-validation"><span>还需要弄清</span><strong>{currentExploration.unknowns[0].excerpt}</strong></div>}
          </div>
          {currentExploration.active_hook && <div className="exploration-hook">
            <div><span>下次可以从这里继续</span><strong>{currentExploration.active_hook.user_need}</strong>{currentExploration.bobo_commitment && <small>泊泊会：{currentExploration.bobo_commitment.description}</small>}</div>
            <div><Link className="soft-link dark" to="/chat" state={{ draft: currentExploration.active_hook.trigger_condition || currentExploration.active_hook.user_need }}>继续探索</Link><button type="button" className="text-button" disabled={hookState === 'saving'} onClick={() => void dismissHook()}>{hookState === 'saving' ? '正在关闭…' : '暂不再提醒'}</button></div>
            {hookState === 'error' && <small role="alert">没有关闭成功，请重试。</small>}
          </div>}
          {explorationEvidence.length > 0 && <details className="evidence-drawer"><summary>查看证据与未知项</summary><div>{explorationEvidence.map((item) => <article key={item.id}><span>{item.kind === 'support' ? '支持证据' : item.kind === 'counter' ? '反对证据' : '仍未知'}</span><strong>{item.excerpt}</strong><small>{item.confirmation_status === 'confirmed' ? '已确认来源' : '等待确认'}</small></article>)}</div></details>}
        </section>}

        <section className="compass-directions-section">
          <header><div><p className="section-kicker"><Path /> 我的方向</p><h2>{current ? '不是给方向打分，而是逐渐看清它。' : '方向会从真实线索里慢慢形成。'}</h2></div><Link to="/compass/manage">管理这些方向 <ArrowRight /></Link></header>
          {directions.length === 0 ? <div className="direction-empty-row">还没有确认的职业方向。你可以从专业、经历或一个小想法开始。</div> : (
            <div className="direction-editorial-list">
              {directions.map((direction, index) => {
                const directionSummary = (data?.direction_summaries || []).find((item) => item.direction_id === direction.id)
                const directionBranches = (data?.direction_branches || []).filter((branch) => branch.direction_id === direction.id && branch.status !== 'archived')
                return <article key={direction.id} className={index === 0 ? 'primary' : ''}>
                  <div><small>{index === 0 ? '主要方向' : direction.status === 'paused' ? '暂时保留' : '备选方向'}</small><h3>{direction.label}</h3></div>
                  <p>{directionSummary?.recent_change || direction.reason || '正在积累对这个方向的理解。'}</p>
                  <span>{directionBranches.length ? `已了解 ${directionBranches.length} 个岗位分支` : '岗位分支还在整理'}</span>
                  <Link to={`/compass/directions/${direction.id}`} aria-label={`查看${direction.label}详情`}><ArrowRight /></Link>
                </article>
              })}
            </div>
          )}
        </section>

        <section className="compass-idea-box" id="idea-field">
          <header><div><p className="section-kicker"><Lightbulb /> 小想法</p><h2>先放在这里，不急着得出结论。</h2></div><Link to="/chat" state={{ draft: '我有一个还不成熟的小想法：' }}>查看全部</Link></header>
          <Link className="idea-write-row" to="/chat" state={{ draft: '我有一个还不成熟的小想法：' }}>写下一个暂时还不成熟的念头…… <ArrowRight /></Link>
          <div className="idea-editorial-list">
            {ideas.length === 0 ? <p>还没有记录。一个模糊念头也可以先放在这里。</p> : ideas.slice(0, 3).map((idea) => <Link key={idea.id} to="/chat" state={{ draft: idea.raw_text || idea.content || idea.title }} aria-label={`展开“${idea.title}”`}>“{idea.title}”</Link>)}
          </div>
        </section>

        {(data?.career_profile || []).length > 0 && <section className="career-profile-strip">
          <div><p className="section-kicker">职业选择依据</p><h2>罗盘也在理解你如何工作。</h2></div>
          <div>{(data?.career_profile || []).slice(0, 4).map((item) => <span key={item.id}><small>{item.category}</small><strong>{item.value}</strong></span>)}</div>
        </section>}
      </div>
    </div>
  )
}
