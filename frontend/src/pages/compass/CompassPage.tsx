import { Compass, Lightbulb, Plus } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, type CompassWorkspace, type WorkspaceDirection } from '../../data/api'
import { DirectionEditor } from './DirectionEditor'
import { IdeaInbox } from './IdeaInbox'
import { PersonalEntries } from './PersonalEntries'
import { RoleInformation } from './RoleInformation'
import './compass-workspace.css'

export function CompassPage() {
  const [params, setParams] = useSearchParams()
  const [directions, setDirections] = useState<WorkspaceDirection[]>()
  const [indexError, setIndexError] = useState('')
  const [indexRevision, setIndexRevision] = useState(0)
  const [workspace, setWorkspace] = useState<CompassWorkspace>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [editor, setEditor] = useState<'new' | 'edit' | null>(null)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [mutationError, setMutationError] = useState('')
  const [busy, setBusy] = useState(false)
  const ideaButton = useRef<HTMLButtonElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const selected = directions?.find(d => d.id === params.get('direction')) || directions?.find(d => d.status === 'confirmed') || directions?.find(d => d.status === 'paused')
  const selectedId = selected?.id
  const activeId = useRef(selectedId)
  activeId.current = selectedId
  useEffect(() => {
    let live = true
    setIndexError('')
    api.getCompassWorkspaceIndex().then(data => { if (live) setDirections(data.directions) }).catch(() => { if (live) setIndexError('方向暂时无法读取，请重试。') })
    return () => { live = false }
  }, [indexRevision])
  useEffect(() => {
    let live = true
    setError(''); setMutationError('')
    if (!selectedId) { setWorkspace(undefined); return }
    api.getCompassWorkspace(selectedId).then(data => { if (live) setWorkspace(data) }).catch(() => { if (live) setError('这个方向暂时无法读取，已保存的内容不会丢失。') })
    return () => { live = false }
  }, [selectedId, revision])
  function select(id: string) { setParams(current => { const next = new URLSearchParams(current); next.set('direction', id); return next }); setEditor(null); setMutationError('') }
  function saved(value: WorkspaceDirection) {
    setDirections(current => [value, ...(current || []).filter(d => d.id !== value.id)])
    if (activeId.current !== selectedId) return
    select(value.id); setRevision(n => n + 1); addButton.current?.focus()
  }
  function refresh(id = selectedId) { if (activeId.current === id) setRevision(n => n + 1) }
  async function status(value: WorkspaceDirection['status']) {
    if (!selected) return
    const id = selected.id
    setBusy(true); setMutationError('')
    try { const updated = await api.editWorkspaceDirection(id, { status: value, expected_version: selected.version }); setDirections(current => current?.map(d => d.id === id ? updated : d)); refresh(id) }
    catch (e) { if (activeId.current === id) setMutationError(e instanceof Error ? e.message : '更新失败，请重试。') }
    finally { setBusy(false) }
  }
  const current = workspace?.direction.id === selectedId ? workspace : undefined
  const archived = selected?.status === 'archived'
  return <div className="compass-workspace">
    <header className="cw-header"><div><p className="cw-kicker"><Compass size={16} /> 找到自己的方向</p><h1>罗盘</h1><p>围绕一个方向，整理自己的问题和岗位情况。</p></div><button ref={ideaButton} className="cw-idea-trigger" onClick={() => setInboxOpen(!inboxOpen)} aria-expanded={inboxOpen}><Lightbulb size={20} />记个想法</button></header>
    {inboxOpen && <IdeaInbox directions={directions || []} onChange={() => { refresh(); setIndexRevision(n => n + 1) }} onClose={() => { setInboxOpen(false); ideaButton.current?.focus() }} />}
    {indexError ? <div className="cw-error" role="alert">{indexError}<button onClick={() => setIndexRevision(n => n + 1)}>重试方向列表</button></div> : !directions ? <p role="status">正在读取方向…</p> : <>
      <nav className="cw-directions" aria-label="选择方向">{directions.filter(d => d.status !== 'archived').map(d => <button key={d.id} aria-pressed={d.id === selectedId} onClick={() => select(d.id)}>{d.label}{d.status === 'paused' && <small>暂放</small>}</button>)}<button ref={addButton} className="cw-add" onClick={() => setEditor(editor === 'new' ? null : 'new')}><Plus />添加方向</button></nav>
      {directions.some(d => d.status === 'archived') && <details className="cw-archived"><summary>已归档的方向</summary>{directions.filter(d => d.status === 'archived').map(d => <button key={d.id} aria-pressed={d.id === selectedId} onClick={() => select(d.id)}>{d.label}</button>)}</details>}
      {editor === 'new' && <DirectionEditor onSaved={saved} onCancel={() => { setEditor(null); addButton.current?.focus() }} />}
      {!selected && editor !== 'new' && <section className="cw-empty cw-start"><Compass size={40} weight="duotone" /><h2>从一个想了解的方向开始</h2><p>只写方向就可以。公司、行业和业务线，都可以以后再补。</p><p>还没有方向？也可以先记一个小想法。</p></section>}
      {selected && <>
        <section className="cw-direction-intro"><div><span className="cw-kicker">{archived ? '已归档 · 历史记录' : selected.status === 'paused' ? '暂放的方向' : '正在了解'}</span><h2>{selected.label}</h2><p>{selected.reason || '这个方向为什么吸引你？可以随时补充。'}</p><div className="cw-tags">{Object.entries(selected.context || {}).filter(([, value]) => value).map(([key, value]) => <span key={key}>{value}</span>)}</div></div><div className="cw-actions">{!archived && <button onClick={() => setEditor(editor === 'edit' ? null : 'edit')}>编辑方向</button>}<button disabled={busy} onClick={() => void status(selected.status === 'confirmed' ? 'paused' : 'confirmed')}>{selected.status === 'confirmed' ? '暂放' : '恢复方向'}</button>{!archived && <button disabled={busy} onClick={() => void status('archived')}>归档</button>}</div></section>
        {mutationError && <p className="cw-error" role="alert">{mutationError}<button onClick={() => { setIndexRevision(n => n + 1); refresh() }}>读取最新方向</button></p>}
        {editor === 'edit' && !archived && <DirectionEditor key={`editor-${selected.id}`} direction={selected} onSaved={saved} onCancel={() => setEditor(null)} />}
        {error && <div className="cw-error" role="alert">{error}<button onClick={() => refresh()}>重新读取这个方向</button></div>}
        {!current && !error && <p role="status">正在整理这个方向的内容…</p>}
        {current && <div className="cw-columns" key={`workspace-${selected.id}`}>
          <section className="cw-panel">{current.entries.status === 'error' ? <div role="alert">个人问题读取失败。<button onClick={() => refresh()}>重新读取问题</button></div> : <PersonalEntries directionId={selected.id} entries={current.entries.items} readonly={archived} onChange={() => refresh(selected.id)} onResearch={id => { setParams(p => { const next = new URLSearchParams(p); next.set('question', id); return next }); document.getElementById('role-information')?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }) }} />}
            {!!current.action_facts?.items.length && <section className="cw-action-facts"><h4>尝试之后的发现</h4>{current.action_facts.items.map(f => <article key={f.id}><small>来自航程 · {f.stance === 'continue' ? '更想继续' : f.stance === 'concern' ? '有新顾虑' : '尚未判断'}</small><p>{f.content}</p>{f.question_id && <small>原问题：{f.question || '已移除'}</small>}</article>)}</section>}
            <details className="cw-related"><summary>关联的小想法 · {current.linked_ideas.items.length}</summary>{current.linked_ideas.status === 'error' ? <p role="alert">关联想法读取失败。<button onClick={() => refresh()}>重试</button></p> : current.linked_ideas.items.length ? current.linked_ideas.items.map(idea => <p key={idea.id}>{'availability' in idea ? '原记录已移除或不可访问' : idea.raw_text}</p>) : <p>在“记个想法”里，可以把已有记录关联到这个方向。</p>}</details>
          </section>
          <section id="role-information" className="cw-panel cw-role-panel">{current.role_info.status === 'error' ? <div role="alert">岗位目标读取失败。<button onClick={() => refresh()}>重新读取岗位目标</button></div> : <RoleInformation direction={selected} targets={current.role_info.items} questionId={current.entries.items.some(e => e.id === params.get('question')) ? params.get('question')! : undefined} />}</section>
        </div>}
      </>}
    </>}
  </div>
}
