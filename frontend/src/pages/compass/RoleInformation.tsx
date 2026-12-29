import { ArrowUpRight, Buildings } from '@phosphor-icons/react'
import { Link } from 'react-router-dom'
import type { RoleTarget, WorkspaceDirection } from '../../data/api'
import { RoleResearch } from './RoleResearch'

export function RoleInformation({ direction, targets, questionId }: { direction: WorkspaceDirection; targets: RoleTarget[]; questionId?: string }) {
  return <>
    <header className="cw-panel-heading"><div><span className="cw-kicker">关于岗位</span><h3>这个岗位的情况</h3></div><Buildings size={24} /></header>
    <p className="cw-muted">工作日常、进入要求，以及不同组织与业务里的差别。</p>
    <RoleResearch key={direction.id} directionId={direction.id} directionVersion={direction.version} questionId={questionId} readonly={direction.status === 'archived'} />
    {targets.length ? <>
      <p className="cw-scope-note">以下是你已有的具体目标，不能代表整个职业。</p>
      {targets.map(target => <Link className="cw-target" key={target.target_id} to={`/compass/directions/${direction.id}`}><span>{target.company || '公司未补充'}{target.business ? ` · ${target.business}` : ''}</span><strong>{target.role || direction.label}</strong><small>{target.location || '地点未补充'} · {target.document_count} 份岗位材料</small><ArrowUpRight /></Link>)}
      <Link className="cw-detail-link" to={`/compass/directions/${direction.id}`}>查看已有目标与材料 <ArrowUpRight /></Link>
    </> : null}
    <div className="cw-role-outline"><span>后续需要了解</span><p>实际做什么 · 需要哪些能力 · 如何进入</p><p>国央企与其他组织 · 不同产业、业务线的差别</p></div>
  </>
}
