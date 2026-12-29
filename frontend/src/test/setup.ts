import '@testing-library/jest-dom/vitest'
import React from 'react'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Windows cold module loading can exceed the default one-second DOM wait.
// Keep assertions unchanged, but allow bounded asynchronous rendering to finish.
configure({ asyncUtilTimeout: 5000 })

afterEach(cleanup)

vi.mock('framer-motion', () => {
  const createComponent = (tag: string) => React.forwardRef<HTMLElement, Record<string, unknown>>(
    ({ initial: _initial, exit: _exit, layout: _layout, animate: _animate, transition: _transition, whileHover: _whileHover, whileTap: _whileTap, ...props }, ref) =>
      React.createElement(tag, { ...props, ref }),
  )
  const components = new Map<string, ReturnType<typeof createComponent>>()
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    motion: new Proxy({}, {
      get: (_target, tag: string) => {
        if (!components.has(tag)) components.set(tag, createComponent(tag))
        return components.get(tag)
      },
    }),
    useReducedMotion: () => true,
  }
})

// jsdom exposes scrollTo but throws "not implemented" when route transitions
// reset the viewport. Keep the browser behavior covered by ScrollDirector's
// focused test while giving page-level tests a stable DOM implementation.
Object.defineProperty(window, 'scrollTo', {
  configurable: true,
  writable: true,
  value: vi.fn(),
})
