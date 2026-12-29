import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { workspaceApi, workspaceError, type JourneyWorkspace, type WorkspaceTurn, type DirectionOption, type TakeawayInput } from '../../data/journey-workspace-api'
import { useWorkspaceDraft, workspaceRequestId } from '../../data/workspace-drafts'

export function WorkspaceConversation({ workspace, owner, onChange, directions = [], blocked = false }: {
  workspace: JourneyWorkspace; owner: string; onChange: (value: JourneyWorkspace) => void
  directions?: DirectionOption[]; blocked?: boolean
}) {
  const [draft, setDraft] = useWorkspaceDraft(owner, `message:${workspace.id}`, { text: '', sources: false, personal: false, requestId: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [extract, setExtract] = useState<WorkspaceTurn>()
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const pending = workspace.turns?.some(t => t.status === 'pending')
  useEffect(() => {
    if (!pending) return
    let active = true
    const timer = window.setInterval(() => {
      void workspaceApi.get(workspace.id).then(value => { if (active) onChange(value) }).catch(reason => { if (active) setError(workspaceError(reason)) })
    }, 3000)
    return () => { active = false; window.clearInterval(timer) }
  }, [pending, workspace.id, onChange])

  async function send(retry?: WorkspaceTurn) {
    if (busy || pending || blocked) return
    const text = retry?.text || draft.text.trim()
    if (!text) return
    const useSources = retry ? Boolean(retry.use_sources) : draft.sources
    const requestId = retry?.request_id || draft.requestId || crypto.randomUUID()
    if (!retry) setDraft({ ...draft, requestId })
    setBusy(true); setError('')
    try {
      const updated = await workspaceApi.send(workspace.id, { text, use_sources: useSources, use_personal_context: retry ? Boolean(retry.use_personal_context) : Boolean(draft.personal), expected_version: workspace.version, request_id: requestId })
      if (!live.current) return
      onChange(updated)
      const turn = updated.turns?.find(t => t.request_id === requestId)
      if (turn?.status === 'ready' || turn?.status === 'pending') {
        if (!retry || draft.text.trim() === text) setDraft({ text: '', sources: draft.sources, personal: draft.personal, requestId: '' })
      } else setError('回复未完成，你的问题已保留，可以重试。')
    } catch (reason) { if (live.current) setError(workspaceError(reason)) }
    finally { if (live.current) setBusy(false) }
  }

  async function refresh() {
    try { const updated = await workspaceApi.get(workspace.id); if (live.current) { onChange(updated); setError('') } }
    catch (reason) { if (live.current) setError(workspaceError(reason)) }
  }
  return <section className="jw-conversation" aria-label="持续对话">
    <div className="jw-dialogue">
      {!workspace.turns?.length && <div className="jw-dialogue-empty"><span className="jw-orbit" aria-hidden="true">✦</span><h3>{workspace.kind === 'future' ? '先从你真正想知道的事聊起' : '这一步，我们一起做'}</h3><p>{workspace.kind === 'future' ? '日常怎样过、有什么取舍、还不确定什么。这里不需要立刻做决定。' : '把材料存好，再让泊泊帮你准备、整理或拆小眼前的困难。'}</p></div>}
      {workspace.turns?.map(turn => <article className="jw-turn" key={turn.id}>
        <p className="jw-user-message"><small>你</small>{turn.text}</p>
        {turn.status === 'ready' && <div className="jw-reply"><small>{workspace.kind === 'future' ? '假设情境中的未来自己 · AI 生成' : '泊泊 · 准备建议，尚未执行'}</small><p>{turn.response.reply}</p>
          {workspace.kind === 'future' && <Facets turn={turn} />}
          {!!turn.sources.length && <details><summary>本轮参考的资料（{turn.sources.length}）</summary>{turn.sources.map(source => <p className="jw-source" key={source.id}>{source.title || '已授权资料'}{source.private ? ' · 私有资料' : ' · 岗位资料'}{source.url && /^https?:\/\//i.test(source.url) && <a href={source.url} target="_blank" rel="noreferrer">查看来源</a>}</p>)}</details>}
          <button type="button" className="jw-text-button" onClick={() => setExtract(turn)}>留下这一点</button>
        </div>}
        {turn.status === 'pending' && <p role="status">正在整理回复……离开后仍可回来查看。</p>}
        {turn.status === 'source_removed' && <p>引用资料已撤回，这段回复不再展示或进入后续上下文。</p>}
        {turn.status === 'failed' && <p className="jw-error">{turn.error === 'source_removed' ? '资料已撤回，这次回复未发布；重试时仅使用仍有权限的资料。' : turn.error === 'inputs_changed' ? '条件已更新，这次回复未发布。' : '这次没有生成成功，问题仍在。'}<button type="button" disabled={busy || pending || blocked} onClick={() => void send(turn)}>重试这条消息</button></p>}
      </article>)}
    </div>
    <form className="jw-composer" onSubmit={event => { event.preventDefault(); void send() }}>
      <label>{workspace.kind === 'future' ? '和未来聊聊' : '请泊泊帮我'}<textarea rows={3} maxLength={4000} disabled={busy || pending} value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value, requestId: '' })} placeholder={workspace.kind === 'future' ? '在这样的生活里，我最想了解……' : '我希望你根据已保存的材料帮我……'} /></label>
      {workspace.direction_id && <label className="jw-checkbox"><input type="checkbox" disabled={busy || pending} checked={draft.sources} onChange={e => setDraft({ ...draft, sources: e.target.checked, requestId: '' })} />参考已授权岗位资料（已有快照，不会自动联网刷新）</label>}
      <label className="jw-checkbox"><input type="checkbox" disabled={busy || pending} checked={Boolean(draft.personal)} onChange={e => setDraft({ ...draft, personal: e.target.checked, requestId: '' })} />参考我的相关记忆与罗盘条目</label>
      {draft.personal && <small>本轮会将相关个人背景提供给配置的 AI 服务；不会把未来想象写入真实记忆。</small>}
      <div className="jw-composer-footer"><small>发送后，本段对话{draft.sources ? '和已授权资料' : ''}会交给配置的 AI 服务。不会自动创建任务或执行外部操作。</small><button type="submit" className="jw-primary" disabled={busy || pending || blocked || !draft.text.trim()}>{busy || pending ? '正在回复…' : '发送'}</button></div>
      {blocked && <p className="jw-muted">工作区有未保存的修改，请先保存，再让泊泊参考。</p>}
      {error && <div role="alert" className="jw-error">{error}<button type="button" onClick={() => void refresh()}>读取最新对话（保留输入）</button></div>}
    </form>
    {extract && <TakeawayForm key={extract.id} owner={owner} workspace={workspace} turn={extract} directions={directions} onClose={() => setExtract(undefined)} />}
  </section>
}

export function Facets({ turn }: { turn?: WorkspaceTurn }) {
  if (!turn || turn.status !== 'ready') return <p className="jw-muted">还没有可比较的对话内容。</p>
  return <div className="jw-facets">{([['daily_life', '可能的日常'], ['tradeoffs', '需要取舍'], ['unknowns', '仍然未知']] as const).map(([key, label]) => <section key={key}><h4>{label}</h4>{turn.response[key]?.length ? <ul>{turn.response[key]?.map((text, i) => <li key={i}>{text}</li>)}</ul> : <p>这次还没有展开。</p>}</section>)}</div>
}

function TakeawayForm({ owner, workspace, turn, directions, onClose }: { owner: string; workspace: JourneyWorkspace; turn: WorkspaceTurn; directions: DirectionOption[]; onClose: () => void }) {
  const [value, setValue] = useWorkspaceDraft(owner, `takeaway:${turn.id}`, { kind: 'question' as TakeawayInput['kind'], content: '', direction: workspace.direction_id || '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  async function save() {
    const input = { turn_id: turn.id, kind: value.kind, content: value.content.trim(), direction_id: value.direction, expected_version: workspace.version }
    setBusy(true); setError('')
    try {
      await workspaceApi.takeaway(workspace.id, { ...input, request_id: workspaceRequestId(owner, 'takeaway', input) })
      setSaved(value.kind === 'action' ? '已保存为行动草案，尚未创建任务。去「一起推进 → 行动草案」核对后加入。' : '已带回罗盘，保留为你确认的问题或兴趣，不是已发生的经历。')
    } catch (reason) { setError(workspaceError(reason)) }
    finally { setBusy(false) }
  }
  return <section className="jw-extract jw-panel" aria-label="确认保留发现">
    <header className="jw-panel-header"><h3>把有用的一点带回现在</h3><button type="button" onClick={onClose} disabled={busy}>关闭</button></header>
    {saved ? <><p role="status">{saved}</p>{value.kind !== 'action' && <Link to={`/compass?direction=${encodeURIComponent(value.direction)}`}>去罗盘查看</Link>}</> : <form onSubmit={e => { e.preventDefault(); void save() }}>
      <p className="jw-muted">用自己的话确认，未来的想象不会被保存成真实经历。</p>
      <div className="jw-form-grid"><label>保留为<select value={value.kind} onChange={e => setValue({ ...value, kind: e.target.value as TakeawayInput['kind'] })}><option value="question">待了解的问题</option><option value="interest">值得保留的兴趣</option><option value="action">行动草案（不创建任务）</option></select></label><label>关联方向<select required value={value.direction} onChange={e => setValue({ ...value, direction: e.target.value })}><option value="">请选择</option>{directions.filter(d => d.status !== 'archived').map(d => <option value={d.id} key={d.id}>{d.label}</option>)}</select></label></div>
      {!directions.length && <p>还没有方向，可以先<Link to="/compass">去罗盘建立方向</Link>；这段对话会保留。</p>}
      <label>我想保留的内容<textarea required maxLength={2000} value={value.content} onChange={e => setValue({ ...value, content: e.target.value })} /></label>
      <button className="jw-primary" disabled={busy || !value.direction || !value.content.trim()}>确认保留</button>
      {error && <p role="alert" className="jw-error">{error}</p>}
    </form>}
  </section>
}
