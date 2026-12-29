import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { LivingWorldBackground } from './LivingWorldBackground'

describe('LivingWorldBackground', () => {
  it('mounts the exact local living-green world as a decorative background', () => {
    render(<LivingWorldBackground />)

    const frame = screen.getByTitle('CareerPilot Living World background')
    expect(frame).toHaveAttribute('src', '/landing-pages/inner-green-3d.html')
    expect(frame).toHaveAttribute('aria-hidden', 'true')
    expect(frame).toHaveAttribute('tabindex', '-1')
    expect(frame.closest('.living-world-background')).toBeInTheDocument()
  })

  it('uses a light mountain atmosphere without hiding the animated 3D world', () => {
    render(<LivingWorldBackground />)

    const frame = screen.getByTitle('CareerPilot Living World background')
    const background = frame.closest('.living-world-background')
    expect(getComputedStyle(background!).backgroundColor).toBe('rgb(227, 233, 229)')
    expect(getComputedStyle(frame).opacity).toBe('0.76')
  })
})
