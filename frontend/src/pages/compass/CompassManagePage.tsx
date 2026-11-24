import { ArrowLeft, ArrowRight, Check } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useDashboard } from '../../hooks/useDashboard'

export function CompassManagePage() {
  const { data, error, loading } = useDashboard()
  const [compareMode, setCompareMode] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const directions = data?.directions || []

  function toggle(id: string) {
    setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : items.length < 2 ? [...items, id] : [items[1], id])
  }

  return <div className="compass-manage-page">
    <header><Link to="/compass"><ArrowLeft /> 返回罗盘</Link><p className="eyebrow">方向管理</p><h1>我的方向</h1><p>调整正在靠近的方向。比较只在你主动选择两个方向之后出现。</p></header>
    {loading && <div className="state-panel">正在整理方向……</div>}
    {error && <div className="state-panel">{error}</div>}
    {!loading && !error && <div className="manage-direction-list">
      {directions.map((direction, index) => <article key={direction.id}>
        {compareMode && <button type="button" className={`direction-select${selected.includes(direction.id) ? ' selected' : ''}`} aria-label={`选择${direction.label}`} onClick={() => toggle(direction.id)}>{selected.includes(direction.id) && <Check />}</button>}
        <div><small>{index === 0 ? '主要方向' : direction.status === 'paused' ? '暂时保留' : '备选方向'}</small><h2>{direction.label}</h2><p>{direction.reason || '继续积累对这个方向的理解。'}</p></div>
        <span>{direction.status === 'paused' ? '暂未继续' : '正在了解'}</span>
        <Link to={`/compass/directions/${direction.id}`} aria-label={`打开${direction.label}`}><ArrowRight /></Link>
      </article>)}
      {directions.length === 0 && <div className="direction-empty-row">还没有可以管理的方向。</div>}
    </div>}
    <footer className="manage-actions"><button type="button">调整优先级</button><button type="button">合并重复方向</button><button type="button" className={compareMode ? 'active' : ''} onClick={() => { setCompareMode((value) => !value); setSelected([]) }}>比较两个方向</button></footer>
    {compareMode && selected.length === 2 && <section className="direction-comparison-summary"><p className="eyebrow">比较已经准备好</p><h2>{directions.find((item) => item.id === selected[0])?.label} / {directions.find((item) => item.id === selected[1])?.label}</h2><p>比较它们的工作日常、已经掌握的信息与仍然未知的部分。</p></section>}
  </div>
}
