import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  title: string
  value: string
  saving: boolean
  error: boolean
  onChange: (value: string) => void
  onClose: () => void
  onSave: () => void
  stance?: 'continue' | 'concern' | 'undecided'
  onStanceChange?: (value: 'continue' | 'concern' | 'undecided') => void
}

export function ActionReflectionDialog({ title, value, saving, error, onChange, onClose, onSave, stance, onStanceChange }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector('textarea')?.focus()
    return () => { document.body.style.overflow = previousOverflow; previousFocus?.focus() }
  }, [])

  return createPortal(<div className="modal-backdrop action-reflection-overlay"><div ref={panelRef} className="modal-panel action-reflection-panel" role="dialog" aria-modal="true" aria-labelledby="reflection-heading" tabIndex={-1} onKeyDown={(event) => {
    if (event.key === 'Escape' && !saving) { event.stopPropagation(); onClose() }
    if (event.key !== 'Tab') return
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-dialog-control]:not([disabled])'))
    const first = controls[0]
    const last = controls.at(-1)
    if (!first) { event.preventDefault(); return }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }}><form className="reflection-form" onSubmit={(event) => { event.preventDefault(); onSave() }}>
    <div><p className="eyebrow">ONE SMALL STEP</p><h2 id="reflection-heading">留下这一步的感受</h2><p>做过之后，感觉怎么样？</p><strong>{title}</strong></div>
    <label htmlFor="action-reflection">留下收获、顾虑，或新的发现（选填）</label>
    <textarea data-dialog-control id="action-reflection" value={value} disabled={saving} onChange={(event) => onChange(event.target.value)} placeholder="不必写成总结，一两句话就好。" />
    <p>会和这次行动一起保存，供之后回顾。也可以直接完成。</p>
    {onStanceChange && <><label htmlFor="action-stance">这次尝试之后</label><select id="action-stance" data-dialog-control disabled={saving} value={stance || 'undecided'} onChange={e => onStanceChange(e.target.value as 'continue' | 'concern' | 'undecided')}><option value="undecided">尚无法判断</option><option value="continue">更想继续了解</option><option value="concern">有了新的顾虑</option></select><small>只记录你的感受，不会自动把原问题标记为已解决。</small></>}
    {error && <p role="alert">没有保存成功，请重试。你的文字还在。</p>}
    <div className="modal-actions"><button data-dialog-control type="button" className="text-button" disabled={saving} onClick={onClose}>暂不完成</button><button data-dialog-control type="submit" className="primary-button" disabled={saving}>{saving ? '正在保存…' : value.trim() ? '保存感受并完成' : '直接完成'}</button></div>
  </form></div></div>, document.body)
}
