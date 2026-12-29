import { Archive, ArrowLeft, ArrowRight, Check, Pause, Play } from '@phosphor-icons/react'
import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, type CompassHomeResponse } from '../../data/api'

export function CompassManagePage() {
  const [data, setData] = useState<CompassHomeResponse>()
  const [compare, setCompare] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  useEffect(() => { void api.getCompass().then(setData) }, [])

  async function changeStatus(id: string, status: 'confirmed' | 'paused' | 'archived') {
    setBusy(id)
    try {
      const updated = await api.updateCompassDirection(id, { status })
      setData((current) => current ? { ...current, directions: status === 'archived' ? current.directions.filter((item) => item.id !== id) : current.directions.map((item) => item.id === id ? { ...item, status: updated.status } : item) } : current)
    } finally { setBusy('') }
  }
  function toggle(id: string) { setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : items.length < 2 ? [...items, id] : [items[1], id]) }

  if (!data) return <div className="compass-state">正在读取方向…</div>
  const compared = data.directions.filter((item) => selected.includes(item.id))
  return <div className="compass-manage-v2">
    <header><Link to="/compass"><ArrowLeft /> 返回罗盘</Link><p className="eyebrow">方向管理</p><h1>我的方向</h1><button className={compare ? 'active' : ''} onClick={() => { setCompare((value) => !value); setSelected([]) }}>比较方向</button></header>
    <section className="manage-v2-list">{data.directions.map((direction, index) => <motion.article key={direction.id} layout className="glass-panel">
      {compare && <input type="checkbox" aria-label={`选择 ${direction.label}`} checked={selected.includes(direction.id)} onChange={() => toggle(direction.id)} />}
      <span className="direction-rank">0{index + 1}</span>
      <div><h2>{direction.label}</h2><p>{direction.branch_count} 个目标 · {direction.support_count} 条支持 · {direction.unknown_count} 项待验证</p></div>
      <div className="manage-row-actions">
        <button aria-label={`${direction.status === 'paused' ? '恢复' : '暂停'} ${direction.label}`} disabled={busy === direction.id} onClick={() => void changeStatus(direction.id, direction.status === 'paused' ? 'confirmed' : 'paused')}>{direction.status === 'paused' ? <Play /> : <Pause />}</button>
        <button aria-label={`归档 ${direction.label}`} disabled={busy === direction.id} onClick={() => void changeStatus(direction.id, 'archived')}><Archive /></button>
        <Link aria-label={`打开 ${direction.label}`} to={`/compass/directions/${direction.id}`}><ArrowRight /></Link>
      </div>
    </motion.article>)}</section>
    {compare && compared.length === 2 && <motion.section className="comparison-v2 glass-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="comparison-head"><span>指标</span>{compared.map((item) => <strong key={item.id}><Check /> {item.label}</strong>)}</div>
      <div><span>目标岗位</span>{compared.map((item) => <strong key={item.id}>{item.branch_count}</strong>)}</div>
      <div><span>支持证据</span>{compared.map((item) => <strong key={item.id}>{item.support_count}</strong>)}</div>
      <div><span>待验证</span>{compared.map((item) => <strong key={item.id}>{item.unknown_count}</strong>)}</div>
    </motion.section>}
  </div>
}
