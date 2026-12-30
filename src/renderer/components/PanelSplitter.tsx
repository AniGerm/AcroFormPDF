import { useRef } from 'react'

interface Props {
  /** left = drag changes the left panel; right = drag changes the right panel. */
  side: 'left' | 'right'
  width: number
  min: number
  max: number
  onWidth: (width: number) => void
}

export default function PanelSplitter({ side, width, min, max, onWidth }: Props) {
  const start = useRef({ x: 0, width: 0 })

  return (
    <div
      className={`panel-splitter ${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      title="Breite ziehen"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, width }
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const dx = e.clientX - start.current.x
        const next = side === 'left' ? start.current.width + dx : start.current.width - dx
        onWidth(Math.min(max, Math.max(min, Math.round(next))))
      }}
    />
  )
}
