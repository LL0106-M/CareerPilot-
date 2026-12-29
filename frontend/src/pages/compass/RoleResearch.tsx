import { useEffect, useRef, useState } from 'react'
import { api, type RoleResearchResult } from '../../data/api'

const themes: Record<string, string> = { work: '实际做什么', output: '交付什么', style: '工作方式', requirements: '能力要求', entry_path: '如何进入', context_difference: '组织与产业差异' }
export function RoleResearch({ directionId, directionVersion, questionId, readonly = false }: { directionId: string; directionVersion: number; questionId?: string; readonly?: boolean }) {
  const [data, setData] = useState<RoleResearchResult>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const live = useRef(true)
  const request = useRef(crypto.randomUUID())
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const result = await api.getRoleResearch(directionId)
        if (!active) return
        setData(result)
        if (['queued', 'collecting'].includes(result.job?.status || '')) timer = setTimeout(() => void read(), 2500)
      } catch { if (active) setError('岗位情况暂时无法读取。已保存内容不会被清空。') }
    }
    void read()
    return () => { active = false; clearTimeout(timer) }
  }, [directionId, revision])
  async function research() {
    setBusy(true); setError('')
    try {
      const result = await api.researchRole(directionId, { expected_version: directionVersion, request_id: request.current, question_id: questionId })
      if (!live.current) return
      setData(result); request.current = crypto.randomUUID(); setRevision(n => n + 1)
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : '研究失败，请重试。') }
    finally { if (live.current) setBusy(false) }
  }
  const running = busy || ['queued', 'collecting'].includes(data?.job?.status || '')
  const content = data?.snapshot?.content
  return <div className="cw-research">
    {!readonly && <button className="cw-primary" disabled={running} onClick={() => void research()}>{running ? '正在查找并整理…' : questionId ? '查相关信息' : '更新岗位情况'}</button>}
    {questionId && <p className="cw-muted">针对左侧选中的问题整理；公共搜索仅使用方向与行业范围，不发送问题原文。</p>}
    {error && <p role="alert" className="cw-error">{error}<button onClick={() => { setError(''); setRevision(n => n + 1) }}>重新读取</button></p>}
    {data?.job?.status === 'failed' && <p role="alert" className="cw-error">本次整理未完成（{data.job.last_error}）。可以稍后重试；上次内容仍可查看。</p>}
    {data?.job?.status === 'partial' && <p className="cw-scope-note">只取得部分资料，尚未完整核实。{!content?.fragments.length && '以下仅为来源摘要，不是整理结论。'}</p>}
    {!content && !running && <div className="cw-empty"><strong>尚未整理岗位情况</strong><p>不必先上传 JD。点击更新，围绕这个方向查找有来源的岗位信息。</p></div>}
    {content?.source_removed && <p className="cw-muted">部分原资料已移除，依赖它的归纳已隐藏。</p>}
    {content?.fragments.map(f => <article className="cw-role-fragment" key={f.id}>
      <small>{themes[f.theme] || f.theme} · 模型归纳</small><p>{f.content}</p><small>适用范围：{f.scope}</small>
      {f.conflict_group && <p className="cw-scope-note">资料存在差异：{f.conflict_group}</p>}
      {f.needs_verification && <span className="cw-badge">仍需核实</span>}
      <small className="cw-source">引用来源：{f.source_refs.join('、')}</small>
      {!!f.question_ids.length && <p className="cw-muted">与选中的问题有关；是否已想清楚仍由你决定。</p>}
    </article>)}
    {!!content?.sources.length && <details className="cw-research-sources"><summary>查看来源 · {content.sources.length}</summary>{content.sources.map(s => <article key={s.id}>
      {s.availability === 'removed' ? <p>原资料已移除</p> : <><strong>{s.id} · {s.title}</strong><small> · {s.source_kind === 'official' ? '官方材料' : s.source_kind === 'experience' ? '个人经验' : '来源类型待核实'} · {s.access_level === 'page_excerpt' ? '已读取网页正文摘录' : '搜索或资料摘要'}</small><p>{s.excerpt || '未取得正文摘要，不能据此作结论。'}</p>{s.url && <a href={s.url} target="_blank" rel="noreferrer">查看原始来源 ↗</a>}</>}
    </article>)}</details>}
    {data?.snapshot && <small className="cw-source">整理于 {new Date(data.snapshot.created_at).toLocaleString('zh-CN')} · 具体样本不能代表整个职业</small>}
  </div>
}
