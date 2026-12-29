import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../../data/api'
import { useAuth } from '../../auth/AuthProvider'
import { actionDraftKey, readActionDraft, saveActionDraft, removeActionDraft, type ActionDraftState } from '../../data/action-drafts'

export function QuestionActionDraft({ directionId, question, onCreated, onClose }: { directionId: string; question: { id: string; content: string; version: number }; onCreated: () => void; onClose: () => void }) {
  const { account } = useAuth()
  const key = actionDraftKey(account?.id || '', directionId, question.id)
  const [draft, setDraft] = useState<ActionDraftState>(() => readActionDraft(key) || { action: '', minutes: 30, criteria: '', version: question.version, requestId: crypto.randomUUID() })
  const [status, setStatus] = useState(readActionDraft(key) ? 'restored' : 'loading')
  const [error, setError] = useState('')
  const live = useRef(true)
  useEffect(() => {
    let active = true
    live.current = true
    const focus = document.activeElement as HTMLElement | null
    const saved = readActionDraft(key)
    if (saved) { setDraft(saved); setStatus('restored') }
    else {
      setStatus('loading')
      api.draftQuestionAction(directionId, question.id).then(d => {
        if (!active) return
        const value = { action: d.action, minutes: d.time_budget_minutes, criteria: d.completion_criteria.join('\n'), version: d.question_version, requestId: crypto.randomUUID() }
        setDraft(value); saveActionDraft(key, value); setStatus(d.model_status)
      }).catch(e => {
        if (!active) return
        if (e instanceof ApiError && [404, 409, 422].includes(e.status)) { setStatus('stale'); setError('方向或问题已有变化，请重新读取。') }
        else setStatus('unavailable')
      })
    }
    return () => { active = false; live.current = false; focus?.focus() }
  }, [key, directionId, question.id])
  function change(values: Partial<ActionDraftState>) {
    const next = { ...draft, ...values, requestId: crypto.randomUUID() }
    setDraft(next); saveActionDraft(key, next)
  }
  async function save() {
    setStatus('saving'); setError('')
    try {
      await api.confirmQuestionAction(directionId, question.id, { action: draft.action, time_budget_minutes: draft.minutes, completion_criteria: draft.criteria.split('\n').filter(c => c.trim()), expected_question_version: draft.version, request_id: draft.requestId })
      removeActionDraft(key)
      if (live.current) { setStatus('done'); onCreated() }
    } catch (e) { if (live.current) { setError(e instanceof Error ? e.message : '没有创建成功，你的输入已保留。'); setStatus('error') } }
  }
  if (status === 'done') return <div className="cw-editor" role="status">已加入航程 · <Link to="/journey">查看这次尝试 →</Link><button onClick={onClose}>收起</button></div>
  const changedQuestion = draft.version !== question.version
  const blocked = status === 'loading' || status === 'saving' || status === 'stale' || changedQuestion
  return <form className="cw-editor" aria-label="安排一次尝试" onSubmit={e => { e.preventDefault(); if (!blocked) void save() }}>
    <h4>用一次尝试了解这个问题</h4><p>{question.content}</p>
    {status === 'loading' && <p role="status">正在准备行动草案…</p>}
    {status === 'unavailable' && <p>AI 草案暂时不可用，可以直接填写，不影响保存。</p>}
    {status === 'restored' && <p>已恢复未提交草稿。切换方向时保留，刷新或退出登录后清空。</p>}
    {changedQuestion && <p role="alert">问题已修改，草稿仍保留。请核对上方当前问题。<button type="button" onClick={() => change({ version: question.version })}>已核对，保留草稿</button></p>}
    <fieldset disabled={blocked}>
      <label>准备做什么<textarea autoFocus value={draft.action} maxLength={500} required onChange={e => change({ action: e.target.value })} /></label>
      <label>时间预算（分钟）<input type="number" min={10} max={240} value={draft.minutes} onChange={e => change({ minutes: Number(e.target.value) })} /></label>
      <label>想观察到什么（每行一项）<textarea value={draft.criteria} required onChange={e => change({ criteria: e.target.value })} /></label>
    </fieldset>
    {error && <p role="alert" className="cw-error">{error}</p>}
    {status === 'stale' && <button type="button" onClick={() => { onCreated(); onClose() }}>重新读取问题</button>}
    <div className="cw-actions"><button className="cw-primary" disabled={blocked || !draft.action.trim() || !draft.criteria.trim()}>确认加入航程</button><button type="button" disabled={status === 'saving'} onClick={onClose}>收起并保留草稿</button></div>
  </form>
}
