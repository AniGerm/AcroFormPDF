import { useMemo, useState } from 'react'
import type { BookmarkItem, SearchHit } from '../../shared/types'
import { fuzzyScore } from '../lib/t2Catalog'
import CollapsibleSection from './CollapsibleSection'

export interface ViewportSlice {
  pageIndex: number
  /** 0 = top of page, 1 = bottom of page (CSS/screen orientation). */
  topRatio: number
  bottomRatio: number
}

interface Props {
  open: boolean
  onToggle: () => void
  pageCount: number
  currentPage: number
  thumbnails: (string | null)[]
  bookmarks: BookmarkItem[]
  searchQuery: string
  searchHits: SearchHit[]
  activeSearchIndex: number
  viewportSlices?: ViewportSlice[]
  onSearchQuery: (q: string) => void
  onSearch: () => void
  onSearchNext: () => void
  onSearchPrev: () => void
  onGotoHit: (index: number) => void
  onGotoPage: (pageIndex: number) => void
}

export default function NavPanel({
  open,
  onToggle,
  pageCount,
  currentPage,
  thumbnails,
  bookmarks,
  searchQuery,
  searchHits,
  activeSearchIndex,
  viewportSlices = [],
  onSearchQuery,
  onSearch,
  onSearchNext,
  onSearchPrev,
  onGotoHit,
  onGotoPage,
}: Props) {
  const [bookmarkQuery, setBookmarkQuery] = useState('')
  const [bookmarksOpen, setBookmarksOpen] = useState(false)

  const filteredBookmarks = useMemo(() => {
    const q = bookmarkQuery.trim()
    if (!q) return bookmarks
    return bookmarks
      .map((b, i) => ({
        b,
        i,
        s: fuzzyScore(q, b.title, `Seite ${b.pageIndex + 1}`, String(b.pageIndex + 1)),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((x) => x.b)
  }, [bookmarks, bookmarkQuery])

  const sliceByPage = useMemo(() => {
    const map = new Map<number, ViewportSlice>()
    for (const s of viewportSlices) map.set(s.pageIndex, s)
    return map
  }, [viewportSlices])

  if (!open) {
    return (
      <aside className="nav-panel collapsed" aria-label="Seitenvorschau eingeklappt">
        <button
          type="button"
          className="panel-rail-btn"
          onClick={onToggle}
          title="Seitenvorschau ausklappen"
        >
          Seiten
        </button>
        {pageCount > 0 && (
          <div className="nav-rail-pages">
            {Array.from({ length: pageCount }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`nav-rail-page${currentPage === i ? ' current' : ''}`}
                onClick={() => onGotoPage(i)}
                title={`Seite ${i + 1}`}
              >
                {i + 1}
              </button>
            ))}
          </div>
        )}
      </aside>
    )
  }
  return (
    <aside className="nav-panel">
      <div className="panel-head">
        <h3 className="panel-title">Suche</h3>
        <button type="button" className="panel-rail-btn compact" onClick={onToggle} title="Seitenvorschau einklappen">
          «
        </button>
      </div>
      <div className="form-row" style={{ marginBottom: 10 }}>
        <input
          value={searchQuery}
          onChange={(e) => onSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'F3') {
              e.preventDefault()
              if (e.shiftKey) onSearchPrev()
              else onSearchNext()
            }
          }}
          placeholder="Text suchen…"
        />
        <div className="search-actions">
          <button type="button" className="btn" onClick={onSearch}>
            Suchen
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={onSearchPrev}
            disabled={searchHits.length === 0}
            title="Vorheriger Treffer (Shift+Enter)"
          >
            ↑
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={onSearchNext}
            disabled={searchHits.length === 0}
            title="Nächster Treffer (Enter)"
          >
            ↓
          </button>
        </div>
        {searchHits.length > 0 && (
          <div className="search-status">
            Treffer {Math.min(activeSearchIndex + 1, searchHits.length)} von {searchHits.length}
          </div>
        )}
      </div>
      {searchHits.length > 0 && (
        <div className="field-list" style={{ marginBottom: 12 }}>
          {searchHits.map((h, i) => (
            <button
              key={`${h.pageIndex}-${i}`}
              type="button"
              className={`field-list-item${i === activeSearchIndex ? ' active' : ''}`}
              onClick={() => onGotoHit(i)}
            >
              <span className="meta">
                <div className="name">
                  {i + 1}. Seite {h.pageIndex + 1}
                </div>
                <div className="sub">{h.text}</div>
              </span>
            </button>
          ))}
        </div>
      )}

      <CollapsibleSection
        title="Lesezeichen"
        count={bookmarks.length}
        open={bookmarksOpen}
        onOpenChange={setBookmarksOpen}
        searchValue={bookmarkQuery}
        onSearchChange={bookmarks.length > 0 ? setBookmarkQuery : undefined}
        searchPlaceholder="Lesezeichen suchen…"
        empty={
          bookmarks.length === 0 ? <p className="muted">Keine Lesezeichen in diesem PDF.</p> : undefined
        }
      >
        <div className="field-list" style={{ marginBottom: 0 }}>
          {filteredBookmarks.map((b, i) => (
            <button
              key={`${b.title}-${i}`}
              type="button"
              className={`field-list-item${b.pageIndex === currentPage ? ' selected' : ''}`}
              onClick={() => onGotoPage(b.pageIndex)}
            >
              <span className="meta">
                <div className="name">{b.title}</div>
                <div className="sub">Seite {b.pageIndex + 1}</div>
              </span>
            </button>
          ))}
          {filteredBookmarks.length === 0 && bookmarkQuery.trim() && (
            <p className="muted">Keine Treffer für „{bookmarkQuery.trim()}“.</p>
          )}
        </div>
      </CollapsibleSection>

      <h3 className="panel-title">Seiten ({pageCount})</h3>
      <div className="thumbs">
        {Array.from({ length: pageCount }, (_, i) => {
          const slice = sliceByPage.get(i)
          const topPct = slice ? Math.max(0, Math.min(100, slice.topRatio * 100)) : 0
          const bottomPct = slice ? Math.max(0, Math.min(100, slice.bottomRatio * 100)) : 0
          const heightPct = slice ? Math.max(2, bottomPct - topPct) : 0
          return (
            <button
              key={i}
              type="button"
              className={`thumb${currentPage === i ? ' current' : ''}${slice ? ' in-view' : ''}`}
              onClick={() => onGotoPage(i)}
            >
              <span className="thumb-frame">
                {thumbnails[i] ? (
                  <img src={thumbnails[i]!} alt={`Seite ${i + 1}`} />
                ) : (
                  <div className="thumb-placeholder">{i + 1}</div>
                )}
                {slice && (
                  <span
                    className="thumb-viewport"
                    style={{ top: `${topPct}%`, height: `${heightPct}%` }}
                    aria-hidden
                  />
                )}
              </span>
              <span>{i + 1}</span>
            </button>
          )
        })}
      </div>
    </aside>
  )
}
