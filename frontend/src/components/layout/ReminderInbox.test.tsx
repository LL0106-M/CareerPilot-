import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { ReminderInbox } from './ReminderInbox'
afterEach(() => vi.unstubAllGlobals())
it('loads persisted reminders and acknowledges without creating an external action', async () => {
  let read = false
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init?.method === 'POST') read = true
    return new Response(JSON.stringify({ items: [{ id: 'r', task_id: 't', title: '访谈', start_at: '2026-12-30T10:00:00Z', read }] }))
  }))
  render(<MemoryRouter><ReminderInbox /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '站内提醒 · 1 条未读' }))
  expect(screen.getByRole('link', { name: '访谈' })).toHaveAttribute('href', '/journey?task=t')
  await userEvent.click(screen.getByRole('button', { name: '标记已读' }))
  expect(await screen.findByRole('button', { name: '站内提醒 · 0 条未读' })).toBeInTheDocument()
})
