import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, type CompassEntry, type EntryKind } from '../../data/api'
import { QuestionActionDraft } from './QuestionActionDraft'

const kinds: Record<EntryKind, string> = { interest: '兴趣', question: '疑问', concern: '顾虑', experience: '相关经历', constraint: '现实条件' }
const resolutions = { open: '待了解', referenced: '已有参考', resolved: '已想清楚' }

function EntryCard({ item, readonly, onChange, onTry, onResearch }: { item: CompassEntry; readonly: boolean; onChange: () => void; onTry?: () => void; onResearch?: () => void }) {
  const [editing, setEditing] = useState(false)
  const [content, setContent] = useState(item.content)
  const [version, setVersion] = useState(item.version)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!editing) setVersion(item.version) }, [item.version, editing])
  async function update(changes: Partial<Pick<CompassEntry, 'content' | 'resolution' | 'state' | 'confirmation'>>) {
    setBusy(true); setError('')
    try { const next = await api.updateCompassEntry(item.direction_id, item.id, { ...changes, expected_version: version }); setVersion(next.version); setEditing(false); onChange(); editButton.current?.focus() }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败。'); setConflict(e instanceof ApiError && e.status === 409) }
    finally { setBusy(false) }
  }
  async function latest() {
    setBusy(true)
    try { const data = await api.getCompassWorkspace(item.direction_id); const current = data.entries.items.find(e => e.id === item.id); if (!current) throw Error(); setVersion(current.version); setConflict(false); setError(`最新内容：${current.content}。你的输入未改变，请核对后保存。`) }
    catch { setError('读取最新版本失败，请重试。') }
    finally { setBusy(false) }
  }
  return <article id={`question-${item.id}`} className={`cw-entry ${item.resolution === 'resolved' ? 'cw-resolved' : ''}`}>
    <div className="cw-meta"><span>{kinds[item.kind]}</span>{item.resolution && <span className="cw-badge">{resolutions[item.resolution]}</span>}{item.confirmation === 'pending' && <span>待你确认</span>}{item.state !== 'active' && <span>{item.state === 'paused' ? '暂放' : '已归档'}</span>}</div>
    {editing ? <form onSubmit={e => { e.preventDefault(); void update({ content }) }} onKeyDown={e => { if (e.key === 'Escape' && !busy) { setEditing(false); editButton.current?.focus() } }}>
      <label>修改内容<textarea disabled={busy} autoFocus required maxLength={4000} rows={3} value={content} onChange={e => setContent(e.target.value)} /></label>
      <div className="cw-actions"><button className="cw-primary" disabled={busy || conflict || !content.trim()}>保存修改</button><button type="button" disabled={busy} onClick={() => { setEditing(false); editButton.current?.focus() }}>取消</button></div>
    </form> : <p>{item.content}</p>}
    {error && <p role="alert" className="cw-error">{error}</p>}
    {conflict && <button type="button" disabled={busy} onClick={() => void latest()}>读取最新版本</button>}
    <small className="cw-source">{item.source.kind === 'manual' ? '自己补充' : '来自之前的探索 · 待核对'} · {new Date(item.updated_at).toLocaleDateString('zh-CN')}</small>
    {!readonly && !editing && <div className="cw-entry-actions">
      <button ref={editButton} disabled={busy} onClick={() => { setContent(item.content); setVersion(item.version); setConflict(false); setError(''); setEditing(true) }} aria-label="编辑这条内容">编辑</button>
      {item.confirmation === 'pending' && <button disabled={busy} onClick={() => void update({ confirmation: 'confirmed' })}>确认是我的想法</button>}
      {item.resolution && <button disabled={busy} onClick={() => void update({ resolution: item.resolution === 'resolved' ? 'open' : 'resolved' })}>{item.resolution === 'resolved' ? '重新打开' : '已想清楚'}</button>}
      {item.resolution === 'open' && <button disabled={busy} onClick={() => void update({ resolution: 'referenced' })}>已有参考</button>}
      <button disabled={busy} onClick={() => void update({ state: item.state === 'active' ? 'paused' : 'active' })}>{item.state === 'active' ? '先放一放' : '恢复'}</button>
      <Link to="/chat" state={{ draft: `关于这个方向，我想继续梳理：${item.content}` }}>继续聊</Link>
      {item.resolution && item.state === 'active' && <><button onClick={onResearch}>查相关信息</button><button onClick={onTry}>安排一次尝试</button></>}
    </div>}
  </article>
}

export function PersonalEntries({ directionId, entries, readonly, onChange, onResearch }: { directionId: string; entries: CompassEntry[]; readonly: boolean; onChange: () => void; onResearch?: (id: string) => void }) {
  const [trying, setTrying] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState<EntryKind>('question')
  const [content, setContent] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const addButton = useRef<HTMLButtonElement>(null)
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try { await api.createCompassEntry(directionId, { kind, content: content.trim(), request_id: requestId }); setAdding(false); setContent(''); setRequestId(crypto.randomUUID()); onChange(); addButton.current?.focus() }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败。') }
    finally { setBusy(false) }
  }
  const active = entries.filter(e => e.state === 'active')
  const paused = entries.filter(e => e.state !== 'active')
  return <>
    <header className="cw-panel-heading"><div><span className="cw-kicker">关于我</span><h3>我在这个方向上的问题</h3></div>{!readonly && <button ref={addButton} className="cw-text-button" onClick={() => setAdding(!adding)} aria-expanded={adding}>＋ 补充</button>}</header>
    <p className="cw-muted">兴趣、困惑和经历都可以留下，不急着得出结论。</p>
    {adding && <form className="cw-editor" onSubmit={event => void save(event)}>
      <label>内容类型<select disabled={busy} value={kind} onChange={e => { setKind(e.target.value as EntryKind); setRequestId(crypto.randomUUID()) }}>{Object.entries(kinds).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
      <label>补充内容<textarea disabled={busy} autoFocus required maxLength={4000} rows={3} value={content} onChange={e => { setContent(e.target.value); setRequestId(crypto.randomUUID()) }} placeholder="写下你在这个方向上想弄清楚的事" /></label>
      {error && <p role="alert" className="cw-error">{error}</p>}
      <div className="cw-actions"><button className="cw-primary" disabled={busy || !content.trim()}>保存内容</button><button type="button" disabled={busy} onClick={() => { setAdding(false); addButton.current?.focus() }}>取消</button></div>
    </form>}
    {!active.length && !adding && <div className="cw-empty"><strong>从你真正关心的一件事开始</strong><p>它吸引你的地方、你还不清楚的事，或你已有的经历。</p></div>}
    {active.map(item => <EntryCard key={item.id} item={item} readonly={readonly} onChange={onChange} onTry={() => setTrying(item.id)} onResearch={() => onResearch?.(item.id)} />)}
    {!readonly && trying && entries.find(e => e.id === trying) && <QuestionActionDraft key={trying} directionId={directionId} question={entries.find(e => e.id === trying)!} onCreated={onChange} onClose={() => setTrying(undefined)} />}
    {!!paused.length && <details className="cw-paused"><summary>暂放与归档 · {paused.length}</summary>{paused.map(item => <EntryCard key={item.id} item={item} readonly={readonly} onChange={onChange} />)}</details>}
  </>
}
