import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { placeHelpTip } from '../lib/helpTip'

interface Props {
  label: string
  help: string
  as?: 'label' | 'h3' | 'h4' | 'span'
  className?: string
  htmlFor?: string
}

/** Label/heading with hover info box. The bubble is portaled so sidebar overflow cannot clip it. */
export default function FieldHelpLabel({
  label,
  help,
  as = 'label',
  className,
  htmlFor,
}: Props) {
  const markRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const tipId = useId()

  const place = useCallback(() => {
    const mark = markRef.current
    const tip = tipRef.current
    if (!mark || !tip) return
    const anchor = mark.getBoundingClientRect()
    const host = mark.closest('.sidebar, .modal')
    const hostRect = host?.getBoundingClientRect()
    const bounds = hostRect
      ? {
          left: hostRect.left,
          top: hostRect.top,
          right: hostRect.right,
          bottom: hostRect.bottom,
        }
      : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    setPos(
      placeHelpTip({
        anchor: {
          left: anchor.left,
          top: anchor.top,
          right: anchor.right,
          bottom: anchor.bottom,
        },
        tip: { width: tip.offsetWidth, height: tip.offsetHeight },
        bounds,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }),
    )
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    const onMove = () => place()
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open, place, help])

  const mark = (
    <span
      ref={markRef}
      className="help-label-mark"
      aria-label={help}
      aria-describedby={open ? tipId : undefined}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      ?
    </span>
  )
  const bubble: ReactNode =
    open &&
    createPortal(
      <span
        ref={tipRef}
        id={tipId}
        className="help-label-tip"
        role="tooltip"
        style={{
          left: pos?.left ?? 0,
          top: pos?.top ?? 0,
          visibility: pos ? 'visible' : 'hidden',
        }}
      >
        {help}
      </span>,
      document.body,
    )
  const cls = `help-label${className ? ` ${className}` : ''}`
  const children = (
    <>
      <span className="help-label-text">{label}</span>
      {mark}
      {bubble}
    </>
  )
  if (as === 'h3') {
    return (
      <h3 className={`${cls} panel-title`}>
        {children}
      </h3>
    )
  }
  if (as === 'h4') {
    return <h4 className={cls}>{children}</h4>
  }
  if (as === 'span') {
    return <span className={cls}>{children}</span>
  }
  return (
    <label className={cls} htmlFor={htmlFor}>
      {children}
    </label>
  )
}
