import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, type IdeaFilter, type WorkspaceDirection, type WorkspaceIdea } from '../../data/api'
import { IdeaSuggestions } from './IdeaSuggestions'

function IdeaCard({ idea, directions, refresh }: { idea: WorkspaceIdea; directions: WorkspaceDirection[]; refresh: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const requests = useRef(new Map<string, string>())
  async function toggle(direction: WorkspaceDirection) {
    const current = idea.links.find(l => l.direction_id === direction.id)
    const remove = current?.state === 'active'
    const key = `${direction.id}:${current?.version || 0}:${remove}`
    if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID())
    const body = { expected_version: current?.version || 0, request_id: requests.current.get(key)! }
    setBusy(true); setError('')
    try {
      if (remove) await api.unlinkIdeaDirection(idea.id, direction.id, body)
      else await api.linkIdeaDirection(idea.id, direction.id, body)
      refresh()
    } catch (e) { setError(e instanceof Error ? e.message : '关联失败。') }
    finally { setBusy(false) }
  }
  async function archive() {
    setBusy(true); setError('')
    try { await api.archiveWorkspaceIdea(idea.id, idea.version); refresh() }
    catch (e) { setError(e instanceof Error ? e.message : '归档失败。') }
    finally { setBusy(false) }
  }
  return <article className="cw-idea-card">
    <small>{new Date(idea.created_at).toLocaleDateString('zh-CN')} · 原始记录</small><p>{idea.raw_text}</p>
    <div className="cw-tags">{idea.links.filter(l => l.state === 'active').map(l => <span key={l.direction_id}>{l.direction_label}{l.direction_status === 'archived' ? ' · 已归档' : ''}</span>)}</div>
    {idea.memory_status === 'candidate' ? <p className="cw-muted">这条记录待确认，暂不关联方向。<Link to="/memory">查看记忆</Link></p> : <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded} disabled={busy}>关联方向</button>}
    {expanded && <div className="cw-link-options"><p>可以关联多个方向；解除关联不删除原文。</p>{directions.filter(d => d.status !== 'archived').map(d => {
      const linked = idea.links.some(l => l.direction_id === d.id && l.state === 'active')
      return <button key={d.id} disabled={busy} aria-pressed={linked} aria-label={`${linked ? '解除与' : '关联到'}${d.label}${linked ? '的关联' : ''}`} onClick={() => void toggle(d)}>{linked ? '✓ ' : '＋ '}{d.label}</button>
    })}{!directions.some(d => d.status !== 'archived') && <p>可以先留着，添加方向后再关联。</p>}</div>}
    {idea.stage !== 'archived' && <button className="cw-quiet" disabled={busy} onClick={() => void archive()}>收进归档</button>}
    {error && <div role="alert" className="cw-error">{error}<button onClick={refresh}>刷新记录</button></div>}
  </article>
}

export function IdeaInbox({ directions, onChange, onClose }: { directions: WorkspaceDirection[]; onChange: () => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [filter, setFilter] = useState<IdeaFilter>('unlinked')
  const [page, setPage] = useState(0)
  const [next, setNext] = useState<number | null>(null)
  const [items, setItems] = useState<WorkspaceIdea[]>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  function refresh() { setRevision(n => n + 1); onChange() }
  useEffect(() => {
    let live = true
    setError(''); setItems(undefined)
    api.getCompassIdeas(filter, page).then(data => { if (live) { setItems(data.items); setNext(data.next_offset) } }).catch(() => { if (live) setError('想法暂时无法读取，请重试。') })
    return () => { live = false }
  }, [filter, page, revision])
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setSaveError(''); setMessage('')
    try { await api.createIdea(text.trim(), requestId); setText(''); setRequestId(crypto.randomUUID()); setMessage('已记下，可以先不归类。'); setFilter('unlinked'); setPage(0); refresh() }
    catch (e) { setSaveError(e instanceof Error ? e.message : '保存失败，请重试。') }
    finally { setBusy(false) }
  }
  return <section className="cw-inbox" aria-label="小想法收纳">
    <header className="cw-panel-heading"><div><span className="cw-kicker">随手留住</span><h2>小想法，先放在这里</h2></div><button onClick={onClose} disabled={busy}>收起</button></header>
    <form onSubmit={event => void save(event)}><label>记录想法<textarea disabled={busy} autoFocus required maxLength={4000} rows={2} placeholder="还没想清楚也没关系。先写下来，以后再关联方向。" value={text} onChange={e => { setText(e.target.value); setRequestId(crypto.randomUUID()); setMessage('') }} /></label><button className="cw-primary" disabled={busy || !text.trim()}>{busy ? '保存中…' : '保存想法'}</button></form>
    {saveError && <p role="alert" className="cw-error">{saveError}</p>}<p role="status" className="cw-muted">{message}</p>
    <div className="cw-filter" aria-label="筛选想法">{([['unlinked', '尚未关联'], ['linked', '已关联'], ['archived', '已归档']] as const).map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(0) }}>{label}</button>)}</div>
    {filter !== 'archived' && <IdeaSuggestions ideaIds={(items || []).filter(i => i.memory_status === 'active').map(i => i.id)} directions={directions.filter(d => d.status !== 'archived')} onApplied={refresh} />}
    {error ? <div role="alert">{error}<button onClick={() => setRevision(n => n + 1)}>重试读取想法</button></div> : !items ? <p role="status">正在读取想法…</p> : <>
      {!items.length && <p className="cw-muted">这里还没有记录。想法不需要马上变成行动。</p>}
      <div className="cw-idea-grid">{items.map(idea => <IdeaCard key={idea.id} idea={idea} directions={directions} refresh={refresh} />)}</div>
      <div className="cw-actions">{page > 0 && <button onClick={() => setPage(Math.max(0, page - 20))}>上一页</button>}{next !== null && <button onClick={() => setPage(next)}>下一页</button>}</div>
    </>}
  </section>
}
