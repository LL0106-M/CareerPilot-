import { useEffect, useState } from 'react'
import { api } from '../../data/api'

type Integration = Awaited<ReturnType<typeof api.getIntegrations>>['items'][number]
export function IntegrationSettings() {
  const [items, setItems] = useState<Integration[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  async function load() {
    setLoading(true)
    try { setItems((await api.getIntegrations()).items || []); setError('') }
    catch { setError('无法读取应用连接，请重试。') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function change(grant?: string) {
    setBusy(true); setError('')
    try {
      if (grant) await api.revokeIntegration('feishu', grant)
      else await api.grantCalendar()
      setConfirm(false); await load()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '授权没有更新，请重试。') }
    finally { setBusy(false) }
  }
  const calendar = items.find(item => item.provider_id === 'feishu' && item.capability === 'calendar.create')
  return <section className="glass-card settings-card" aria-label="应用连接"><h2 className="card-title">飞书日历</h2><p>仅在你预览并确认后创建日程。授权不会自动同步，也不会开启其他应用权限。</p>
    {loading ? <p>正在读取连接状态…</p> : <>
      <p>{calendar?.configured ? '服务端已配置' : '服务端尚未配置，请先由部署者配置飞书连接。'} · {calendar?.grant_id ? '已授权' : '未授权'}</p>
      {calendar?.configured && <small>连接检查：{calendar.connection_state}。服务端配置不代表日程一定执行成功。</small>}
      {calendar?.grant_id ? <button className="secondary-button" disabled={busy} onClick={() => void change(calendar.grant_id!)}>撤销授权</button> : <button className="secondary-button" disabled={busy || !calendar?.configured} onClick={() => setConfirm(true)}>授权飞书日历</button>}
    </>}
    {confirm && <div className="jw-panel" role="group" aria-label="确认日历权限"><p>允许 CareerPilot 在你逐次确认后，向已配置的飞书日历创建日程？你可以随时撤销。</p><button className="primary-button" disabled={busy} onClick={() => void change()}>确认授权创建日程</button><button className="text-button" disabled={busy} onClick={() => setConfirm(false)}>取消</button></div>}
    {error && <p role="alert">{error}<button onClick={() => void load()} disabled={busy}>重新读取</button></p>}
  </section>
}
