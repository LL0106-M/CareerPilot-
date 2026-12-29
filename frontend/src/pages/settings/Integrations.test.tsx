import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ account: { id: 'alice' } }) }))
afterEach(() => vi.unstubAllGlobals())
it('loads integration state, grants only after confirmation and supports revoke', async () => {
  let granted = false
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const path = String(url)
    if (path.endsWith('/grants') && init?.method === 'POST') {
      expect(JSON.parse(init.body).capabilities).toEqual(['calendar.create'])
      granted = true
      return new Response(JSON.stringify({ grant_id: 'g' }))
    }
    if (init?.method === 'DELETE') granted = false
    return new Response(JSON.stringify(path.endsWith('/integrations') ? { items: [{ provider_id: 'feishu', capability: 'calendar.create', configured: true, connection_state: 'ready', grant_state: granted ? 'granted' : 'not_granted', grant_id: granted ? 'g' : null }] } : { dimensions: [] }))
  }))
  render(<MemoryRouter><SettingsPage /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '授权飞书日历' }))
  expect(granted).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: '确认授权创建日程' }))
  await userEvent.click(await screen.findByRole('button', { name: '撤销授权' }))
  expect(await screen.findByRole('button', { name: '授权飞书日历' })).toBeInTheDocument()
})
