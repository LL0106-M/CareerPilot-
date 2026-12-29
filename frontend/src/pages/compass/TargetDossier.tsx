import { useState, type FormEvent } from 'react'
import { ArrowSquareOut, Plus } from '@phosphor-icons/react'
import { api, type CompassDossier, type CompassRecord, type CompassRequirement, type RequirementStatus } from '../../data/api'
import './compass-dossier.css'

const statusLabels: Record<RequirementStatus, string> = {
  unprovided: '尚未提供经历', supported: '有直接经历', related: '有相关经历', conflict: '存在明确差距',
}

function RequirementRow({ item, directionId, targetId, records, onValidate }: {
  item: CompassRequirement; directionId: string; targetId: string; records: CompassRecord[]
  onValidate: (requirement: string) => void
}) {
  const [status, setStatus] = useState(item.assessment.status)
  const [evidence, setEvidence] = useState(item.assessment.evidence)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  async function save(event: FormEvent) {
    event.preventDefault()
    setState('saving')
    try {
      await api.saveCompassRequirement(directionId, targetId, item.id, { document_id: item.document_id, status, evidence })
      setState('saved')
    } catch { setState('error') }
  }
  return <fieldset className="dossier-requirement" aria-label={item.text}>
    <legend>{item.text}</legend>
    <form onSubmit={(event) => void save(event)}>
      <label>我的判断<select aria-label="我的判断" value={status} disabled={state === 'saving'} onChange={(event) => { setStatus(event.target.value as RequirementStatus); setState('idle') }}>
        {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>经历或差距说明<textarea aria-label="经历或差距说明" maxLength={4000} rows={2} required={status !== 'unprovided'} disabled={state === 'saving'} value={evidence} placeholder="具体做过什么、结果如何；还缺哪部分？" onChange={(event) => { setEvidence(event.target.value); setState('idle') }} /></label>
      {records.length > 0 && <details className="dossier-record-picker"><summary>引用对话记录</summary>
        {records.map((record) => <button type="button" key={record.id} disabled={state === 'saving'} onClick={() => { setEvidence((value) => [value, `对话记录：${record.content}`].filter(Boolean).join('\n').slice(0, 4000)); setState('idle') }}>{record.content}</button>)}
      </details>}
      <div className="dossier-actions"><button className="dossier-button" disabled={state === 'saving'}>{state === 'saving' ? '保存中…' : '保存对照'}</button>
        <button className="dossier-text-button" type="button" onClick={() => onValidate(item.text)}>去验证这条要求 →</button>
        {state === 'saved' && <small role="status">已保存</small>}
        {state === 'error' && <small role="alert">未保存，请重试。</small>}
      </div>
    </form>
  </fieldset>
}

export function TargetDossier({ directionId, targetId, targetLabel, dossier, records, onReload, onValidate }: {
  directionId: string; targetId: string; targetLabel: string; dossier?: CompassDossier; records: CompassRecord[]
  onReload: () => Promise<void>; onValidate: (requirement: string) => void
}) {
  const [showImport, setShowImport] = useState(false)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [selectedDocument, setSelectedDocument] = useState('')
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle')
  const [researching, setResearching] = useState(false)
  const [researchMessage, setResearchMessage] = useState('')
  const document = dossier?.documents.find((item) => item.id === selectedDocument) || dossier?.documents[0]
  const requirements = dossier?.requirements.filter((item) => item.document_id === document?.id) || []

  async function research() {
    setResearching(true)
    setResearchMessage('')
    try {
      const result = await api.researchCompassTarget(directionId, targetId)
      await onReload()
      setResearchMessage(result.job.last_error === 'search_not_configured' ? '尚未配置在线搜索，可以先粘贴 JD。'
        : result.job.status === 'failed' ? '本次搜索失败，可以重试或粘贴 JD。'
        : result.saved ? `找到 ${result.saved} 条线索，见下方参考资料；请先核实部门与岗位。`
        : result.job.status === 'collecting' ? '该目标已有搜索任务运行中，稍后刷新查看。'
        : '本次没有找到岗位来源，可以补充已有 JD。')
    } catch { setResearchMessage('搜索或刷新失败，请稍后重试。') }
    finally { setResearching(false) }
  }

  async function importDocument(event: FormEvent) {
    event.preventDefault()
    setState('saving')
    try {
      const saved = await api.addCompassDocument(directionId, targetId, { title, url, text })
      await onReload()
      setSelectedDocument(saved.id)
      setShowImport(false)
      setTitle(''); setUrl(''); setText(''); setState('idle')
    } catch { setState('error') }
  }

  return <div className="target-dossier">
    <div className="dossier-toolbar"><h3>岗位档案</h3><div className="dossier-actions"><button className="dossier-text-button" disabled={researching} onClick={() => void research()}>{researching ? '查找中…' : '查找岗位资料'}</button><button className="dossier-button" onClick={() => setShowImport((value) => !value)} aria-expanded={showImport}><Plus /> 补充岗位 JD</button></div></div>
    {researchMessage && <p className="dossier-muted" role="status">{researchMessage}</p>}
    {showImport && <form className="dossier-import" onSubmit={(event) => void importDocument(event)}>
      <p>关联到：{targetLabel}</p>
      <label>资料标题<input aria-label="资料标题" required maxLength={240} value={title} disabled={state === 'saving'} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>来源链接（可选）<input aria-label="来源链接" type="url" maxLength={2000} placeholder="https://…" value={url} disabled={state === 'saving'} onChange={(event) => setUrl(event.target.value)} /></label>
      <label>JD 原文<textarea aria-label="JD 原文" required maxLength={30000} rows={7} placeholder={'粘贴招聘原文，保留“岗位职责”“任职要求”等标题。'} value={text} disabled={state === 'saving'} onChange={(event) => setText(event.target.value)} /></label>
      <small>保存表示你将这份资料关联到当前目标；系统不会替你确认招聘真实性。</small>
      <div className="dossier-actions"><button className="dossier-button" disabled={state === 'saving'}>{state === 'saving' ? '保存中…' : '保存岗位资料'}</button><button type="button" className="dossier-text-button" disabled={state === 'saving'} onClick={() => setShowImport(false)}>取消</button></div>
      {state === 'error' && <p role="alert">保存或刷新失败，原文已保留，可以重试。</p>}
    </form>}
    {!document ? <p className="dossier-muted">还没有关联的 JD。粘贴原文后，可查看具体职责并逐条对照经历。</p> : <>
      {(dossier?.documents.length || 0) > 1 && <label className="dossier-document-select">资料版本<select aria-label="资料版本" value={document.id} onChange={(event) => setSelectedDocument(event.target.value)}>{dossier?.documents.map((item) => <option value={item.id} key={item.id}>{item.title} · {new Date(item.created_at).toLocaleDateString('zh-CN')}</option>)}</select></label>}
      <div className="dossier-source"><strong>{document.title}</strong><small>你提供的原文 · 保存于 {new Date(document.created_at).toLocaleDateString('zh-CN')} · 招聘有效性待核实</small>{document.url && <a href={document.url} target="_blank" rel="noreferrer">查看来源 <ArrowSquareOut /></a>}</div>
      <dl className="dossier-facts">{[['地点', document.location], ['经验', document.experience], ['部门', document.department], ['薪资', document.salary]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {document.business_summary && <div className="dossier-section"><h3>业务背景</h3><p>{document.business_summary}</p></div>}
      {document.summary && <p>{document.summary}</p>}
      <div className="dossier-section"><h3>核心职责</h3>{document.responsibilities.length ? <ul>{document.responsibilities.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="dossier-muted">未识别到职责段落，可在原文中核对。</p>}</div>
      <div className="dossier-section"><h3>岗位要求 · 经历对照</h3><p className="dossier-muted">由你确认；没有提供经历，不代表能力不足。</p>
        {requirements.map((item) => <RequirementRow key={item.id} item={item} directionId={directionId} targetId={targetId} records={records} onValidate={onValidate} />)}
        {!requirements.length && <p className="dossier-muted">未识别到要求。可补充带“任职要求”标题的原文，旧版本会保留。</p>}
      </div>
      <details className="dossier-original"><summary>核对完整原文</summary><pre>{document.text}</pre></details>
    </>}
  </div>
}
