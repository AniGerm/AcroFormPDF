import { useEffect, useRef, useState } from 'react'
import type { SaveExportMode } from '../lib/t2Mapping'

interface Props {
  open: boolean
  hasPlaceholders: boolean
  onCancel: () => void
  onConfirm: (mode: SaveExportMode) => void
}

const OPTIONS: { mode: SaveExportMode; title: string; hint: string; needsMeta: boolean }[] = [
  {
    mode: 'pdf',
    title: 'Nur PDF',
    hint: 'Speichert nur die Formulardatei.',
    needsMeta: false,
  },
  {
    mode: 'meta-subdir',
    title: 'PDF + Metadaten im Unterordner',
    hint: 'Zusätzlich Formular/Formular_meta.json — JSON bleibt übersichtlich gebündelt.',
    needsMeta: true,
  },
  {
    mode: 'zip',
    title: 'ZIP wie T2med-Export',
    hint: 'Flache ZIP mit Formular.pdf und Formular_meta.json (1:1 wie T2med).',
    needsMeta: true,
  },
]

export default function SaveOptionsModal({ open, hasPlaceholders, onCancel, onConfirm }: Props) {
  const [mode, setMode] = useState<SaveExportMode>('pdf')
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!open) return
    setMode('pdf')
    const t = window.setTimeout(() => {
      formRef.current?.querySelector<HTMLInputElement>('input[value="pdf"]')?.focus()
    }, 0)
    return () => window.clearTimeout(t)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h2>Speichern</h2>
        <p>Wie soll gespeichert werden? Enter bestätigt die Auswahl (Standard: nur PDF).</p>
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault()
            onConfirm(mode)
          }}
        >
          <div className="save-options" role="radiogroup" aria-label="Speicherart">
            {OPTIONS.map((opt) => {
              const disabled = opt.needsMeta && !hasPlaceholders
              return (
                <label
                  key={opt.mode}
                  className={`save-option${mode === opt.mode ? ' selected' : ''}${
                    disabled ? ' disabled' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="save-mode"
                    value={opt.mode}
                    checked={mode === opt.mode}
                    disabled={disabled}
                    onChange={() => setMode(opt.mode)}
                  />
                  <span>
                    <strong>{opt.title}</strong>
                    <small>
                      {disabled
                        ? 'Keine Platzhalter gesetzt — Option nicht verfügbar.'
                        : opt.hint}
                    </small>
                  </span>
                </label>
              )
            })}
          </div>
          <div className="btn-row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onCancel}>
              Abbrechen
            </button>
            <button type="submit" className="btn primary">
              Speichern
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
