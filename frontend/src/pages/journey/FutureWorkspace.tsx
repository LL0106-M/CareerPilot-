import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowBendUpRight, Plus, Sparkle } from '@phosphor-icons/react'
import { useAuth } from '../../auth/AuthProvider'
import { workspaceApi, workspaceError, type JourneyWorkspace, type DirectionOption } from '../../data/journey-workspace-api'
import { useWorkspaceDraft, workspaceRequestId } from '../../data/workspace-drafts'
import { Facets, WorkspaceConversation } from './WorkspaceConversation'
import './journey-workspace.css'

export function FutureWorkspace() {
  const { account } = useAuth()
  const owner = account?.id || ''
  const [params, setParams] = useSearchParams()
  const selected = params.get('future') || ''
  const [items, setItems] = useState<JourneyWorkspace[]>([])
  const [directions, setDirections] = useState<DirectionOption[]>([])
  const [workspace, setWorkspace] = useState<JourneyWorkspace>()
  const [form, setForm] = useState<{ parent?: JourneyWorkspace }>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [compare, setCompare] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    void Promise.all([workspaceApi.futures(), workspaceApi.directions()]).then(([futures, index]) => {
      if (active) { setItems(futures); setDirections(index.directions); setLoading(false) }
    }).catch(reason => { if (active) { setError(workspaceError(reason)); setLoading(false) } })
    return () => { active = false }
  }, [revision, owner])
  useEffect(() => {
    let active = true
    setWorkspace(undefined); setCompare(false)
    if (selected) void workspaceApi.get(selected).then(value => { if (active) setWorkspace(value) }).catch(reason => { if (active) setError(workspaceError(reason)) })
    return () => { active = false }
  }, [selected, revision, owner])
  function choose(id: string) {
    setForm(undefined); setError('')
    setParams(previous => { const next = new URLSearchParams(previous); next.set('future', id); next.set('mode', 'future'); return next })
  }
  function created(value: JourneyWorkspace, foreground: boolean) {
    setItems(old => [value, ...old.filter(item => item.id !== value.id)])
    if (foreground) choose(value.id)
  }
  return <div className="jw-shell">
    <header className="jw-intro"><div><p className="jw-kicker"><Sparkle /> POSSIBLE FUTURES</p><h2>未来不止一条，先去聊聊。</h2><p>把一种选择放进生活里看看。可以探索，也可以暂时不行动。</p></div><button className="jw-primary" type="button" onClick={() => setForm({})}><Plus />新建一种未来</button></header>
    {error && <p role="alert" className="jw-error">{error}<button type="button" onClick={() => setRevision(value => value + 1)}>重新读取</button></p>}
    {loading && <p role="status">正在找回你的未来路径……</p>}
    <div className="jw-layout">
      <aside className="jw-paths"><p className="jw-kicker">我的可能路径 <span>{items.length}</span></p><nav aria-label="选择未来路径">{items.map(item => <button type="button" aria-label={item.title} aria-pressed={selected === item.id} key={item.id} onClick={() => choose(item.id)}><span>{item.title}</span><small>{[item.assumptions.horizon, item.assumptions.city].filter(Boolean).join(' · ') || '条件可以慢慢补充'}{item.parent_id && ' · 分支'}</small></button>)}</nav><p className="jw-muted">每条路径分别保存条件与对话。换个条件，会另开分支，旧的不会被覆盖。</p></aside>
      <main className="jw-main">
        {form ? <FutureForm key={form.parent?.id || 'new'} owner={owner} parent={form.parent} directions={directions} onCreated={created} onCancel={() => setForm(undefined)} /> : workspace ? <>
          <header className="jw-workspace-heading"><div><span className="jw-badge">假设探索 · 不预测结果</span><h3>{workspace.title}</h3><p>{workspace.prompt}</p><div className="jw-assumptions">{Object.entries(workspace.assumptions).filter(([, value]) => value).map(([key, value]) => <span key={key}>{conditionLabels[key] || key} · {value}</span>)}</div></div><div className="jw-inline-actions"><button type="button" onClick={() => setForm({ parent: workspace })}><ArrowBendUpRight />换个条件，另开一条路</button>{items.length > 1 && <button type="button" aria-expanded={compare} onClick={() => setCompare(!compare)}>并排看看两条路</button>}</div></header>
          {compare && <Comparison current={workspace} items={items} />}
          <WorkspaceConversation key={workspace.id} owner={owner} workspace={workspace} onChange={setWorkspace} directions={directions} />
        </> : !loading && <section className="jw-welcome jw-panel"><div className="jw-orbit" aria-hidden="true">✦</div><p className="jw-kicker">给选择一点空间</p><h3>{selected ? '正在展开这条路径' : '不需要先确定方向，也不需要先有任务。'}</h3><p>从一个想了解的问题开始，设定你在意的时间、城市或生活条件。泊泊会陪你讨论这种未来的日常、取舍与未知。</p><p className="jw-muted">所有情境都是假设。你确认留下的发现，才会进入罗盘或行动草案。</p>{!selected && <button className="jw-primary" type="button" onClick={() => setForm({})}>开始探索第一条路</button>}</section>}
      </main>
    </div>
  </div>
}

const conditionLabels: Record<string, string> = { horizon: '多久以后', city: '城市', organization: '组织与产业', lifestyle: '在意的生活条件' }
function FutureForm({ owner, parent, directions, onCreated, onCancel }: { owner: string; parent?: JourneyWorkspace; directions: DirectionOption[]; onCreated: (workspace: JourneyWorkspace, foreground: boolean) => void; onCancel: () => void }) {
  const [value, setValue] = useWorkspaceDraft(owner, `future-form:${parent?.id || 'new'}`, { title: parent ? `${parent.title} · 另一种可能` : '', prompt: parent?.prompt || '', direction: parent?.direction_id || '', assumptions: parent?.assumptions || {} as Record<string, string> })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  async function create() {
    setBusy(true); setError('')
    const input = { title: value.title.trim(), prompt: value.prompt.trim(), assumptions: value.assumptions, direction_id: value.direction || null, parent_id: parent?.id || null }
    try {
      const created = await workspaceApi.create({ ...input, request_id: workspaceRequestId(owner, 'future', input) })
      if (live.current) setValue({ title: '', prompt: '', direction: '', assumptions: {} })
      onCreated(created, live.current)
    } catch (reason) { if (live.current) setError(workspaceError(reason)) }
    finally { if (live.current) setBusy(false) }
  }
  return <section className="jw-panel"><header className="jw-panel-header"><h3>{parent ? '改一个条件，看看另一种可能' : '留下一种你想探索的未来'}</h3></header><p className="jw-muted">这一步只保存条件，不调用 AI。{parent && '原路径和对话会完整保留。'}</p>
    <form onSubmit={e => { e.preventDefault(); void create() }}><fieldset disabled={busy}><label>路径名称<input required maxLength={120} value={value.title} onChange={e => setValue({ ...value, title: e.target.value })} /></label><label>你想了解什么<textarea required maxLength={2000} rows={3} value={value.prompt} onChange={e => setValue({ ...value, prompt: e.target.value })} /></label>
      <div className="jw-form-grid">{Object.entries(conditionLabels).map(([key, label]) => <label key={key}>{label}<input maxLength={300} value={value.assumptions[key] || ''} onChange={e => setValue({ ...value, assumptions: { ...value.assumptions, [key]: e.target.value } })} /></label>)}</div>
      <label>关联方向（选填）<select value={value.direction} onChange={e => setValue({ ...value, direction: e.target.value })}><option value="">先独立聊聊</option>{directions.filter(d => d.status !== 'archived').map(d => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
      <div className="jw-inline-actions"><button type="submit" className="jw-primary">{busy ? '正在保存…' : '保存并进入对话'}</button><button type="button" onClick={onCancel}>取消</button></div></fieldset>{error && <p role="alert" className="jw-error">{error}</p>}</form>
  </section>
}

function Comparison({ current, items }: { current: JourneyWorkspace; items: JourneyWorkspace[] }) {
  const [id, setId] = useState(items.find(item => item.id !== current.id)?.id || '')
  const [other, setOther] = useState<JourneyWorkspace>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setOther(undefined); setError('')
    if (id) void workspaceApi.get(id).then(value => { if (active) setOther(value) }).catch(reason => { if (active) setError(workspaceError(reason)) })
    return () => { active = false }
  }, [id])
  return <section className="jw-panel jw-comparison"><label>对照的路径<select value={id} onChange={e => setId(e.target.value)}>{items.filter(item => item.id !== current.id).map(item => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><p className="jw-muted">比较的是最近一次对话中的假设，不是对职业好坏的评分。</p><div className="jw-form-grid">{[current, other].map((item, i) => <div key={item?.id || i}><h3>{item?.title || '正在读取…'}</h3><Facets turn={item?.turns?.filter(turn => turn.status === 'ready').at(-1)} /></div>)}</div>{error && <p role="alert">{error}</p>}</section>
}
