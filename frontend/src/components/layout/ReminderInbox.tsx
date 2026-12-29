import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../../data/api'
import './reminder-inbox.css'

interface Reminder { id: string; task_id: string; title: string; start_at: string; read: boolean }
export function ReminderInbox() {
  const [items, setItems] = useState<Reminder[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string>()
  useEffect(() => {
    let active = true
    const load = () => void request<{ items: Reminder[] }>('/v1/me/reminders').then(result => {
      if (active) { setItems(result.items || []); setError('') }
    }).catch(() => { if (active) setError('提醒暂时无法读取，下次刷新会重试。') })
    load()
    const timer = window.setInterval(load, 30000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])
  async function read(id: string) {
    setBusy(id)
    try {
      await request(`/v1/me/reminders/${encodeURIComponent(id)}/read`, { method: 'POST' })
      setItems(old => old.map(item => item.id === id ? { ...item, read: true } : item)); setError('')
    } catch { setError('没有保存已读状态，请重试。') }
    finally { setBusy(undefined) }
  }
  const unread = items.filter(item => !item.read).length
  return <div className="reminder-inbox"><button className="text-button" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>站内提醒 · {unread} 条未读</button>
    {open && <section className="reminder-panel glass-strong" aria-label="站内提醒"><h2>日程提醒</h2><p>服务端保存到期提醒。关闭浏览器后的系统推送尚未接入。</p>
      {error && <p role="alert">{error}</p>}
      {!items.length && !error && <p>暂时没有到期提醒。</p>}
      {items.map(item => <article key={item.id}><Link to={`/journey?task=${encodeURIComponent(item.task_id)}`} onClick={() => setOpen(false)}>{item.title}</Link><small>{new Date(item.start_at).toLocaleString('zh-CN')}</small>{item.read ? <span>已读</span> : <button className="text-button" disabled={Boolean(busy)} onClick={() => void read(item.id)}>标记已读</button>}</article>)}
    </section>}
  </div>
}
