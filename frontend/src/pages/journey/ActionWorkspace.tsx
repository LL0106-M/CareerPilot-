import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { workspaceApi, workspaceError, type JourneyWorkspace, type DirectionOption } from '../../data/journey-workspace-api'
import { useWorkspaceDraft } from '../../data/workspace-drafts'
import { WorkspaceConversation } from './WorkspaceConversation'
import './journey-workspace.css'

export function ActionWorkspace({ taskId }: { taskId: string }) {
  const { account } = useAuth()
  const [workspace, setWorkspace] = useState<JourneyWorkspace>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setWorkspace(undefined); setError('')
    void workspaceApi.action(taskId).then(value => { if (active) setWorkspace(value) }).catch(reason => { if (active) setError(workspaceError(reason)) })
    return () => { active = false }
  }, [taskId, revision])
  return <section className="jw-shell jw-action-workspace" aria-label="行动工作区">{workspace ? <ActionEditor key={workspace.id} owner={account?.id || ''} workspace={workspace} onChange={setWorkspace} /> : <p>{error || '正在打开工作区……'}{error && <button type="button" onClick={() => setRevision(v => v + 1)}>重试</button>}</p>}</section>
}

function ActionEditor({ owner, workspace, onChange }: { owner: string; workspace: JourneyWorkspace; onChange: (value: JourneyWorkspace) => void }) {
  const [directions, setDirections] = useState<DirectionOption[]>([])
  useEffect(() => {
    let active = true
    void workspaceApi.directions().then(value => { if (active) setDirections(value.directions || []) }).catch(() => { if (active) setError('方向列表暂时无法读取，请重新打开工作区后重试。') })
    return () => { active = false }
  }, [workspace.id])
  const [draft, setDraft] = useWorkspaceDraft(owner, `notes:${workspace.id}`, { notes: workspace.notes, baseNotes: workspace.notes, version: workspace.version })
  const edited = JSON.stringify(draft.notes) !== JSON.stringify(draft.baseNotes)
  // Clean cached copies follow the server; edited copies keep their original CAS version.
  const notes = edited ? draft.notes : workspace.notes
  function setNotes(next: Record<string, string>) {
    setDraft({ notes: next, baseNotes: edited ? draft.baseNotes : workspace.notes, version: edited ? draft.version : workspace.version })
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [latest, setLatest] = useState(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const dirty = JSON.stringify(notes) !== JSON.stringify(workspace.notes)
  async function save() {
    setBusy(true); setError(''); setSaved(false)
    try {
      const updated = await workspaceApi.notes(workspace.id, notes, edited ? draft.version : workspace.version)
      if (!live.current) return
      setDraft({ notes: updated.notes, baseNotes: updated.notes, version: updated.version })
      onChange(updated); setSaved(true); setLatest(false)
    }
    catch (reason) { if (live.current) setError(workspaceError(reason)) }
    finally { if (live.current) setBusy(false) }
  }
  async function refresh() {
    try {
      const updated = await workspaceApi.get(workspace.id)
      if (!live.current) return
      setDraft({ notes, baseNotes: updated.notes, version: updated.version })
      onChange(updated); setLatest(true); setError('')
    }
    catch (reason) { if (live.current) setError(workspaceError(reason)) }
  }
  return <><header className="jw-intro"><div><p className="jw-kicker">WORKING TOGETHER</p><h2>把这一步，做得更轻一点。</h2><p>先保存自己的材料和卡点，再让泊泊帮忙。建议不会自动改变目标或任务。</p></div></header><div className="jw-action-layout"><form className="jw-panel" onSubmit={e => { e.preventDefault(); void save() }}><fieldset disabled={busy}>
    <label>材料与草稿<textarea rows={6} maxLength={4000} value={notes.draft || ''} onChange={e => { setNotes({ ...notes, draft: e.target.value }); setSaved(false) }} /></label>
    <label>现在卡在哪里<textarea rows={2} maxLength={4000} value={notes.blocker || ''} onChange={e => setNotes({ ...notes, blocker: e.target.value })} placeholder="缺信息、不知道怎么开始，或是兴趣发生了变化……" /></label>
    <div className="jw-form-grid"><label>这次能投入的时间<input maxLength={4000} value={notes.budget || ''} onChange={e => setNotes({ ...notes, budget: e.target.value })} /></label><label>希望怎样支持你<input maxLength={4000} value={notes.support || ''} onChange={e => setNotes({ ...notes, support: e.target.value })} placeholder="陪我理清楚 / 帮我准备材料" /></label></div>
    <label>正在等什么<input maxLength={4000} value={notes.waiting || ''} onChange={e => setNotes({ ...notes, waiting: e.target.value })} /></label><small className="jw-muted">等待事项只作记录，不会自动催促他人或发送提醒。</small><div className="jw-inline-actions"><button className="jw-primary" type="submit">{busy ? '正在保存…' : '保存工作区'}</button><span className="jw-muted">{dirty ? '有未保存修改' : '已与服务器同步'}</span></div></fieldset>
    {saved && !dirty && <p role="status">工作区已保存。</p>}{error && <p role="alert" className="jw-error">{error}<button type="button" onClick={() => void refresh()}>读取最新版本（保留我的编辑）</button></p>}{latest && <details open><summary>服务器中的最新记录 · 请核对后再保存</summary><pre>{JSON.stringify(workspace.notes, null, 2)}</pre></details>}
  </form><WorkspaceConversation owner={owner} workspace={workspace} onChange={onChange} directions={directions} blocked={dirty || busy} /></div></>
}
