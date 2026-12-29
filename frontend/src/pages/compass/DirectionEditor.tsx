import { useState, type FormEvent } from 'react'
import { api, ApiError, type WorkspaceDirection } from '../../data/api'

export function DirectionEditor({ direction, onSaved, onCancel }: {
  direction?: WorkspaceDirection; onSaved: (value: WorkspaceDirection) => void; onCancel: () => void
}) {
  const [label, setLabel] = useState(direction?.label || '')
  const [reason, setReason] = useState(direction?.reason || '')
  const [context, setContext] = useState(direction?.context || {})
  const [version, setVersion] = useState(direction?.version || 1)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  function changed() { setRequestId(crypto.randomUUID()); setError('') }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const body = { label: label.trim(), reason, context }
      const result = direction ? await api.editWorkspaceDirection(direction.id, { ...body, expected_version: version }) : await api.createCompassDirection({ ...body, request_id: requestId })
      onSaved(result)
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。'); setConflict(e instanceof ApiError && e.status === 409) }
    finally { setBusy(false) }
  }
  async function latest() {
    if (!direction) return
    setBusy(true)
    try { const data = await api.getCompassWorkspace(direction.id); setVersion(data.direction.version); setConflict(false); setError(`最新名称：${data.direction.label}。你的输入已保留，确认后可再次保存。`) }
    catch { setError('读取失败，你的输入仍保留。') }
    finally { setBusy(false) }
  }
  return <form className="cw-editor" onSubmit={event => void submit(event)} onKeyDown={e => { if (e.key === 'Escape' && !busy) onCancel() }}>
    <label>想了解的方向<input disabled={busy} autoFocus required maxLength={120} value={label} onChange={e => { setLabel(e.target.value); changed() }} placeholder="例如：产品经理" /></label>
    <label>为什么在考虑它 <span>选填</span><textarea disabled={busy} rows={2} maxLength={2000} value={reason} onChange={e => { setReason(e.target.value); changed() }} placeholder="吸引你的地方，或者现在想弄明白的事" /></label>
    <details><summary>补充范围 · 不需要先有公司或 JD</summary><div className="cw-context-fields">{([['organization_type', '组织类型'], ['industry', '行业 / 产业'], ['business_line', '业务线']] as const).map(([key, title]) => <label key={key}>{title}<input disabled={busy} maxLength={120} value={context[key] || ''} onChange={e => { setContext({ ...context, [key]: e.target.value }); changed() }} /></label>)}</div></details>
    {error && <p role="alert" className="cw-error">{error}</p>}
    <div className="cw-actions"><button className="cw-primary" disabled={busy || !label.trim() || conflict}>{busy ? '保存中…' : '保存方向'}</button><button type="button" onClick={onCancel} disabled={busy}>取消</button>{conflict && <button type="button" onClick={() => void latest()} disabled={busy}>读取最新版本</button>}</div>
  </form>
}
