import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { workspaceApi, workspaceError, type JourneyActionDraft } from '../../data/journey-workspace-api'
import { useWorkspaceDraft, workspaceRequestId } from '../../data/workspace-drafts'
import './journey-workspace.css'

export function JourneyDrafts({ onConfirmed }: { onConfirmed: () => void }) {
  const { account } = useAuth()
  const [drafts, setDrafts] = useState<JourneyActionDraft[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setError(''); setLoading(true)
    void workspaceApi.drafts().then(value => { if (active) setDrafts(value) }).catch(reason => { if (active) setError(workspaceError(reason)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])
  return <section className="jw-shell jw-drafts"><h2>还没有变成待办的想法</h2><p className="jw-muted">这些是你从未来对话中留下的草案。核对一次小尝试，再决定要不要开始。</p>{loading && <p>正在读取草案……</p>}{error && <p role="alert">{error}<button type="button" onClick={() => setRevision(v => v + 1)}>重试</button></p>}{!loading && !error && drafts.length === 0 && <p>暂时没有行动草案。在「和未来聊聊」中，可以把想试试的一点留在这里。</p>}{drafts.map(draft => <DraftForm key={draft.id} owner={account?.id || ''} draft={draft} onConfirmed={onConfirmed} />)}</section>
}

function DraftForm({ owner, draft, onConfirmed }: { owner: string; draft: JourneyActionDraft; onConfirmed: () => void }) {
  const [value, setValue] = useWorkspaceDraft(owner, `action-draft:${draft.id}`, { action: draft.content, question: draft.question, minutes: 30, criteria: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  async function confirm() {
    const input = { action: value.action.trim(), question: value.question.trim(), time_budget_minutes: value.minutes, completion_criteria: value.criteria.split('\n').map(line => line.trim()).filter(Boolean), expected_version: draft.version }
    setBusy(true); setError('')
    try { await workspaceApi.confirm(draft.id, { ...input, request_id: workspaceRequestId(owner, 'confirm-draft', [draft.id, input]) }); setDone(true); onConfirmed() }
    catch (reason) { setError(workspaceError(reason)) }
    finally { setBusy(false) }
  }
  return <article className="jw-panel"><p className="jw-kicker">来自 · {draft.workspace_title}</p>{done ? <p role="status">已加入航程，可以在航线中打开这一步的工作区。</p> : <form onSubmit={e => { e.preventDefault(); void confirm() }}><fieldset disabled={busy}><label>这次想了解的问题<textarea required maxLength={2000} value={value.question} onChange={e => setValue({ ...value, question: e.target.value })} /></label><label>具体行动<input required maxLength={500} value={value.action} onChange={e => setValue({ ...value, action: e.target.value })} /></label><label>投入时间（分钟）<input required type="number" min={10} max={240} value={value.minutes} onChange={e => setValue({ ...value, minutes: Number(e.target.value) })} /></label><label>怎样算完成<textarea required maxLength={3000} placeholder="每行一条可观察的结果，最多 6 条" value={value.criteria} onChange={e => setValue({ ...value, criteria: e.target.value })} /></label><p className="jw-muted">确认后会在罗盘留下这个问题，并在航程创建一个与它关联的行动。不发送外部通知。</p><button className="jw-primary">{busy ? '正在加入…' : '确认加入航程'}</button></fieldset>{error && <p role="alert" className="jw-error">{error}</p>}</form>}</article>
}
