import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { SettingsPage } from './SettingsPage'

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ account: { username: '测试用户', email: 'user@example.com' } }),
}))

afterEach(() => vi.unstubAllGlobals())

it('configures situational Bobo preferences without personality labels', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const payload = String(input) === '/v1/me/integrations' ? { items: [] }
      : init?.method === 'PUT' ? { dimension:'challenge',value:'direct',status:'confirmed' }
      : init?.method === 'DELETE' ? { status:'reset' }
      : { core:{version:'bobo-core-v1',principles:[]},dimensions:[] }
    return new Response(JSON.stringify(payload), { status:200,headers:{'Content-Type':'application/json'} })
  })
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<MemoryRouter><SettingsPage /></MemoryRouter>)

  expect(await screen.findByText('你卡住时，希望我怎么做？')).toBeInTheDocument()
  expect(screen.queryByText(/MBTI|INTJ/)).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: '查看、暂停或删除个人记忆' })).toHaveAttribute('href', '/memory')
  await user.click(screen.getByRole('button', { name:'可以直接指出' }))
  expect(fetchMock).toHaveBeenCalledWith('/v1/me/relationship-profile/challenge', expect.objectContaining({ method:'PUT' }))
  await user.click(screen.getByRole('button', { name:'恢复默认' }))
  expect(fetchMock).toHaveBeenCalledWith('/v1/me/relationship-profile', expect.objectContaining({ method:'DELETE' }))
})
