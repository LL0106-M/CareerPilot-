import { ArrowUpRight, Books, CaretDown, ChatCircleDots, Compass, GearSix, House, Path, SignOut } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { ReminderInbox } from './ReminderInbox'
import { Link, NavLink } from 'react-router-dom'

import { useAuth } from '../../auth/AuthProvider'
import { LivingWorldBackground } from '../ambient/LivingWorldBackground'
import { CompanionBobo } from '../bobo/CompanionBobo'
import './app-shell.css'
import '../../styles/workspace.css'

const navigation = [
  { to: '/', label: '今天', icon: House, end: true },
  { to: '/chat', label: '和泊泊聊', icon: ChatCircleDots },
  { to: '/compass', label: '探索方向', icon: Compass },
  { to: '/journey', label: '我的行动', icon: Path },
  { to: '/knowledge', label: '资料库', icon: Books },
]

export function AppShell({ children }: { children: ReactNode }) {
  const { account, logout } = useAuth()
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)

  return (
    <div className="app-shell studio-shell living-ui-shell">
      <LivingWorldBackground />
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      <header className="topbar">
        <NavLink className="brand-lockup" to="/" aria-label="返回首页">
          <img src="/assets/careerpilot-wordmark-v1.webp" alt="CareerPilot" />
        </NavLink>
        <p className="rail-caption">留一点空间，慢慢找到方向。</p>

        <nav className="main-nav glass-strong" aria-label="主导航">
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
            >
              <Icon size={21} weight="regular" aria-hidden="true" /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <Link className="rail-review" to="/dreaming">最近的变化 <ArrowUpRight size={17} /></Link>
        {account && <ReminderInbox key={account.id} />}
        <div className="rail-note"><small>YOUR OWN PACE</small><p>方向可以改变，<br />走过的路都会留下。</p></div>

        <div className="topbar-actions account-menu-wrap">
          <button
            className="profile-button"
            type="button"
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
            aria-label={`${account?.username ?? '用户'}的账户菜单`}
            onClick={() => setAccountMenuOpen((open) => !open)}
          >
            <img src="/assets/bobo-idle-v1.webp" alt="" />
            <span>{account?.username}</span>
            <CaretDown size={15} weight="bold" aria-hidden="true" />
          </button>
          {accountMenuOpen && account ? (
            <div className="account-menu glass-strong" role="menu">
              <div className="account-summary">
                <strong>{account.username}</strong>
                <span>{account.email}</span>
              </div>
              <Link to="/settings" role="menuitem" onClick={() => setAccountMenuOpen(false)}>
                <GearSix size={18} weight="duotone" aria-hidden="true" />
                设置
              </Link>
              <button type="button" role="menuitem" onClick={() => void logout()}>
                <SignOut size={18} weight="duotone" aria-hidden="true" />
                退出登录
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <main className="app-content" id="main-content" tabIndex={-1}>{children}</main>
      <CompanionBobo />
    </div>
  )
}
