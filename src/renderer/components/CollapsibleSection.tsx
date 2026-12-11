import { useState, type ReactNode } from 'react'

interface Props {
  title: string
  count?: number
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  searchValue?: string
  onSearchChange?: (q: string) => void
  searchPlaceholder?: string
  empty?: ReactNode
  titleHelp?: string
  children: ReactNode
}

export default function CollapsibleSection({
  title,
  count,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Suchen…',
  empty,
  titleHelp,
  children,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const open = openProp ?? internalOpen
  const setOpen = (next: boolean) => {
    onOpenChange?.(next)
    if (openProp === undefined) setInternalOpen(next)
  }

  return (
    <div className="form-list-panel">
      <button
        type="button"
        className={`form-list-toggle${open ? ' open' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={titleHelp ?? `${title} ein- oder ausklappen`}
      >
        <span className="form-list-chevron" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        <span className="form-list-title">{title}</span>
        {count != null && <span className="form-list-count">{count}</span>}
      </button>
      {open && (
        <div className="form-list-body">
          {empty != null ? (
            empty
          ) : (
            <>
              {onSearchChange && (
                <input
                  className="form-list-search"
                  value={searchValue ?? ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                />
              )}
              {children}
            </>
          )}
        </div>
      )}
    </div>
  )
}
