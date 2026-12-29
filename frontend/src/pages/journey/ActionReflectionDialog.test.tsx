import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ActionReflectionDialog } from './ActionReflectionDialog'

describe('action reflection dialog', () => {
  it('keeps keyboard focus inside, closes on Escape and restores focus', async () => {
    const user = userEvent.setup()
    const close = vi.fn()
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const view = render(<ActionReflectionDialog title="访谈从业者" value="" saving={false} error={false} onChange={vi.fn()} onClose={close} onSave={vi.fn()} />)
    expect(screen.getByRole('textbox')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: '直接完成' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('textbox')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(close).toHaveBeenCalledOnce()
    view.unmount()
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).not.toBe('hidden')
    trigger.remove()
  })

  it('retains the entered reflection on failure and blocks duplicate submission while saving', async () => {
    const user = userEvent.setup()
    const close = vi.fn()
    const save = vi.fn()
    const props = { title: '访谈从业者', value: '喜欢沟通，想继续了解', error: true, onChange: vi.fn(), onClose: close, onSave: save }
    const view = render(<ActionReflectionDialog {...props} saving={false} />)
    expect(screen.getByRole('alert')).toHaveTextContent('你的文字还在')
    expect(screen.getByRole('textbox')).toHaveValue(props.value)
    await user.click(screen.getByRole('button', { name: '保存感受并完成' }))
    expect(save).toHaveBeenCalledOnce()
    view.rerender(<ActionReflectionDialog {...props} saving />)
    expect(screen.getByRole('button', { name: '正在保存…' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(close).not.toHaveBeenCalled()
  })
})
