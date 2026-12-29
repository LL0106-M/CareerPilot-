import { useEffect, useRef, useState } from 'react'
import { api, type IdeaSuggestion, type SuggestionBatch } from '../../data/api'

const decisions: Record<string, string> = { link: '已确认关联', question: '已保存为问题', new_direction: '已创建方向', keep: '先留着', reject: '已忽略' }
function SuggestionCard({ item, directions, disabled, onDecide }: { item: IdeaSuggestion; directions: { id: string; label: string }[]; disabled: boolean; onDecide: (decision: string, direction: string, content?: string) => void }) {
  const [direction, setDirection] = useState(item.direction_ids[0] || directions[0]?.id || '')
  const [mode, setMode] = useState<'link' | 'question' | 'new_direction'>('link')
  const [content, setContent] = useState(item.question)
  return <article className="cw-idea-card"><h4>{item.title}</h4><p>{item.reason}</p><small>来自 {item.idea_ids.length} 条原始记录 · 仅为建议</small>
    {item.decision ? <p role="status">{decisions[item.decision]}</p> : <>
      <label>整理方式<select disabled={disabled} value={mode} onChange={e => { const next = e.target.value as typeof mode; setMode(next); setContent(next === 'new_direction' ? item.title : item.question) }}><option value="link">关联已有方向</option><option value="question">作为方向内的问题</option><option value="new_direction">形成新方向</option></select></label>
      {mode !== 'new_direction' && <label>选择方向<select disabled={disabled} value={direction} onChange={e => setDirection(e.target.value)}><option value="">请选择</option>{directions.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>}
      {mode !== 'link' && <label>{mode === 'question' ? '问题内容' : '新方向名称'}<input disabled={disabled} maxLength={mode === 'question' ? 2000 : 120} value={content} onChange={e => setContent(e.target.value)} /></label>}
      <div className="cw-actions"><button className="cw-primary" disabled={disabled || (mode !== 'new_direction' && !direction) || (mode !== 'link' && !content.trim())} onClick={() => onDecide(mode, direction, mode === 'link' ? undefined : content)}>{mode === 'link' ? '确认关联方向' : mode === 'question' ? '确认保存问题' : '确认创建方向'}</button><button disabled={disabled} onClick={() => onDecide('keep', '')}>先留着</button><button disabled={disabled} onClick={() => onDecide('reject', '')}>忽略建议</button></div>
    </>}
  </article>
}

export function IdeaSuggestions({ ideaIds, directions, onApplied }: { ideaIds: string[]; directions: { id: string; label: string }[]; onApplied: () => void }) {
  const [batch, setBatch] = useState<SuggestionBatch>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const live = useRef(true)
  const epoch = useRef(0)
  const requests = useRef(new Map<string, string>())
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => { let active = true; const started = epoch.current; api.getIdeaSuggestions().then(b => { if (active && started === epoch.current && b?.suggestions) setBatch(b) }).catch(() => { /* Manual association is independent of saved AI suggestions. */ }); return () => { active = false } }, [])
  useEffect(() => {
    if (batch?.status !== 'generating') return
    let active = true
    const timer = window.setInterval(() => {
      api.getIdeaSuggestionBatch(batch.id).then(result => {
        if (!active) return
        setBatch(result)
        if (result.status === 'failed' || result.status === 'stale') { requests.current.clear(); setError('这批建议未能完成，请重新整理。手动关联仍然可用。') }
      }).catch(() => { if (active) setError('暂时无法读取整理进度，正在重试。') })
    }, 2500)
    return () => { active = false; window.clearInterval(timer) }
  }, [batch?.id, batch?.status])
  function requestId(key: string) { if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID()); return requests.current.get(key)! }
  async function propose() {
    epoch.current++
    setBusy(true); setError('')
    try { const result = await api.suggestIdeas(ideaIds.slice(0, 20), requestId(`propose:${ideaIds.join(',')}`)); if (live.current) { setBatch(result); if (result.status !== 'generating') requests.current.delete(`propose:${ideaIds.join(',')}`); if (result.status === 'failed' || result.status === 'stale') { setError('这批建议未能完成，请重新整理。手动关联仍然可用。') } } }
    catch (e) { if (live.current) setError(e instanceof Error ? e.message : '整理失败，请重试。') }
    finally { if (live.current) setBusy(false) }
  }
  async function decide(item: IdeaSuggestion, decision: string, direction: string, content?: string) {
    if (!batch) return
    epoch.current++
    setBusy(true); setError('')
    try {
      const result = await api.decideIdea(batch.id, item.id, { decision, direction_id: direction || undefined, content, expected_version: batch.version, request_id: requestId(JSON.stringify([batch.id, item.id, decision, direction, content, batch.version])) })
      if (live.current) { setBatch(result); onApplied() }
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : '没有保存成功。') }
    finally { if (live.current) setBusy(false) }
  }
  const generating = batch?.status === 'generating'
  return <div className="cw-suggestions"><button disabled={busy || generating || !ideaIds.length} onClick={() => void propose()}>{busy || generating ? '正在整理…' : '帮我整理'}</button><span className="cw-muted"> 先生成建议，你确认后才归类。</span>
    {generating && <p role="status">正在读取整理进度；若服务中断，约两分钟后可重新整理。</p>}
    {batch?.status === 'failed' && !error && <p>上次整理未完成，可以重新整理，原始想法没有变化。</p>}
    {error && <p role="alert" className="cw-error">{error}</p>}
    {batch?.status === 'stale' && <p>原记录已有变化，这批建议已隐藏，请重新整理。</p>}
    {batch?.status === 'ready' && !batch.suggestions.length && <p>这批想法暂时没有新的整理建议，可以先留着。</p>}
    {batch?.suggestions.map(s => <SuggestionCard key={s.id} item={s} directions={directions} disabled={busy} onDecide={(decision, direction, content) => void decide(s, decision, direction, content)} />)}
  </div>
}
