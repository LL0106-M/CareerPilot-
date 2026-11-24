import { useCallback, useEffect, useRef } from 'react'

import './living-world-background.css'

const BACKGROUND_ONLY_CSS = `
  .dock-wrap, .guides, .ghost, .card, .knob-float, .headline, .lede,
  .pill-clip, .play-wrap, .stat, .scroll { display: none !important; }
  html, body, .hero { width: 100% !important; height: 100% !important; min-height: 100% !important; overflow: hidden !important; }
  #scene { width: 100% !important; height: 100% !important; }
  html, body { background: transparent !important; }
  .hero {
    background: transparent !important;
  }
  .hero::after {
    display: none !important;
  }
`

export function LivingWorldBackground() {
  const frameRef = useRef<HTMLIFrameElement>(null)

  const prepareFrame = useCallback((frame: HTMLIFrameElement) => {
    const document = frame.contentDocument
    if (!document || document.head.querySelector('[data-careerpilot-background]')) return

    const style = document.createElement('style')
    style.dataset.careerpilotBackground = 'true'
    style.textContent = BACKGROUND_ONLY_CSS
    document.head.append(style)
    document.documentElement.setAttribute('data-careerpilot-background', 'true')
  }, [])

  useEffect(() => {
    const relayPointer = (event: PointerEvent) => {
      const frameWindow = frameRef.current?.contentWindow
      if (!frameWindow) return
      const relayedEvent = frameWindow.document.createEvent('MouseEvent')
      relayedEvent.initMouseEvent('pointermove', true, false, frameWindow, 0, 0, 0, event.clientX, event.clientY, false, false, false, false, 0, null)
      frameWindow.dispatchEvent(relayedEvent)
    }
    window.addEventListener('pointermove', relayPointer, { passive: true })
    return () => window.removeEventListener('pointermove', relayPointer)
  }, [])

  return (
    <div className="living-world-background" aria-hidden="true">
      <iframe
        ref={frameRef}
        src="/landing-pages/inner-green-3d.html"
        title="CareerPilot Living World background"
        tabIndex={-1}
        aria-hidden="true"
        onLoad={(event) => prepareFrame(event.currentTarget)}
      />
      <div className="living-world-vignette" />
    </div>
  )
}
