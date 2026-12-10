import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FavoriteField } from '../../shared/types'
import {
  aliasFieldNameFromPlaceholder,
  suggestPlaceholders,
  type PlaceholderSuggestion,
} from '../lib/t2Catalog'

export interface PlaceholderChangeMeta {
  fieldName?: string
}

interface Props {
  value: string
  favorites: FavoriteField[]
  placeholder?: string
  onChange: (value: string, meta?: PlaceholderChangeMeta) => void
}

export default function PlaceholderSuggestInput({
  value,
  favorites,
  placeholder = '${Patient.nachname}',
  onChange,
}: Props) {
  const listId = useId()
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const suggestions = useMemo(
    () => suggestPlaceholders(value, favorites, { limit: 10 }),
    [value, favorites],
  )

  useEffect(() => {
    setActive(0)
  }, [value, open])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  function apply(s: PlaceholderSuggestion) {
    onChange(s.placeholder, { fieldName: s.fieldName || s.label })
    setOpen(false)
  }

  function commitKnownAlias(raw: string) {
    const alias = aliasFieldNameFromPlaceholder(raw, favorites)
    if (alias) onChange(raw, { fieldName: alias })
  }

  return (
    <div className="placeholder-suggest" ref={wrapRef}>
      <input
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open && suggestions.length > 0}
        aria-controls={listId}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        onBlur={() => commitKnownAlias(value)}
        onKeyDown={(e) => {
          if (!open || !suggestions.length) {
            if (e.key === 'ArrowDown' && suggestions.length) {
              e.preventDefault()
              setOpen(true)
            }
            if (e.key === 'Enter') commitKnownAlias(value)
            return
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((i) => (i + 1) % suggestions.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((i) => (i - 1 + suggestions.length) % suggestions.length)
          } else if (e.key === 'Enter') {
            const hit = suggestions[active]
            if (hit) {
              e.preventDefault()
              apply(hit)
            }
          } else if (e.key === 'Escape') {
            e.preventDefault()
            setOpen(false)
          }
        }}
      />
      {open && suggestions.length > 0 && (
        <ul id={listId} className="placeholder-suggest-list" role="listbox">
          {suggestions.map((s, i) => (
            <li key={`${s.source}-${s.placeholder}`}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  apply(s)
                }}
              >
                <span className="ps-label">{s.label}</span>
                <span className="ps-tech">{s.placeholder}</span>
                <span className={`ps-badge ${s.source}`}>
                  {s.source === 'favorite' ? 'Favorit' : 'Katalog'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
