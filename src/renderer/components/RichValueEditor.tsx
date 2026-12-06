import { useEffect, useRef } from 'react'
import { htmlToPlain, plainToHtml } from '../lib/textStyle'

interface Props {
  value: string
  richValue?: string
  fontSize: number
  fontFamily: string
  fontBold: boolean
  fontItalic: boolean
  fontUnderline: boolean
  multiline?: boolean
  onChange: (plain: string, richHtml: string) => void
  onStyleChange: (patch: {
    fontSize?: number
    fontBold?: boolean
    fontItalic?: boolean
    fontUnderline?: boolean
  }) => void
}

function selectionIsCollapsed(): boolean {
  const sel = window.getSelection()
  return !sel || sel.rangeCount === 0 || sel.getRangeAt(0).collapsed
}

function selectionInside(el: HTMLElement): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const node = sel.anchorNode
  return !!node && el.contains(node)
}

export default function RichValueEditor({
  value,
  richValue,
  fontSize,
  fontFamily,
  fontBold,
  fontItalic,
  fontUnderline,
  multiline,
  onChange,
  onStyleChange,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const skipSync = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el || skipSync.current) {
      skipSync.current = false
      return
    }
    const html = richValue?.trim() ? richValue : plainToHtml(value || '')
    if (el.innerHTML !== html) el.innerHTML = html || ''
  }, [value, richValue])

  const emit = () => {
    const el = ref.current
    if (!el) return
    skipSync.current = true
    const html = el.innerHTML
    onChange(htmlToPlain(html), html)
  }

  const applyCommand = (command: string, commandValue?: string) => {
    const el = ref.current
    if (!el) return
    el.focus()
    const whole = !selectionInside(el) || selectionIsCollapsed()
    if (whole) {
      // No selection → style the whole field (Word-like).
      document.execCommand('selectAll', false)
    }
    document.execCommand(command, false, commandValue)
    if (whole) {
      const patch: {
        fontBold?: boolean
        fontItalic?: boolean
        fontUnderline?: boolean
        fontSize?: number
      } = {}
      if (command === 'bold') patch.fontBold = !fontBold
      if (command === 'italic') patch.fontItalic = !fontItalic
      if (command === 'underline') patch.fontUnderline = !fontUnderline
      if (command === 'fontSize' && commandValue) {
        // execCommand fontSize uses 1–7; we set px via style instead below.
      }
      if (Object.keys(patch).length) onStyleChange(patch)
      window.getSelection()?.removeAllRanges()
    }
    emit()
  }

  const applyFontSize = (size: number) => {
    const el = ref.current
    if (!el) return
    const next = Math.max(6, Math.min(72, size || 11))
    el.focus()
    const whole = !selectionInside(el) || selectionIsCollapsed()
    if (whole) {
      onStyleChange({ fontSize: next })
      emit()
      return
    }
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && !sel.getRangeAt(0).collapsed) {
      const range = sel.getRangeAt(0)
      const span = document.createElement('span')
      span.style.fontSize = `${next}px`
      try {
        range.surroundContents(span)
      } catch {
        onStyleChange({ fontSize: next })
      }
    }
    emit()
  }

  return (
    <div className="rich-editor">
      <div className="rich-toolbar" role="toolbar" aria-label="Textformat">
        <button
          type="button"
          className={`rich-btn${fontBold ? ' active' : ''}`}
          title="Fett"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand('bold')}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={`rich-btn${fontItalic ? ' active' : ''}`}
          title="Kursiv"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand('italic')}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={`rich-btn${fontUnderline ? ' active' : ''}`}
          title="Unterstrichen"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand('underline')}
        >
          <span style={{ textDecoration: 'underline' }}>U</span>
        </button>
        <label className="rich-size">
          <span>pt</span>
          <input
            type="number"
            min={6}
            max={72}
            value={fontSize}
            onChange={(e) => applyFontSize(Number(e.target.value) || 11)}
          />
        </label>
      </div>
      <div
        ref={ref}
        className={`rich-surface${multiline ? ' multiline' : ''}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline={multiline || false}
        style={{
          fontFamily,
          fontSize: `${fontSize}px`,
          fontWeight: fontBold ? 700 : 400,
          fontStyle: fontItalic ? 'italic' : 'normal',
          textDecoration: fontUnderline ? 'underline' : 'none',
        }}
        onInput={emit}
        onBlur={emit}
      />
    </div>
  )
}
