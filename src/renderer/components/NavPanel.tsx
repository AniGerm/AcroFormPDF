import type { BookmarkItem, SearchHit } from '../../shared/types'

interface Props {
  open: boolean
  pageCount: number
  currentPage: number
  thumbnails: (string | null)[]
  bookmarks: BookmarkItem[]
  searchQuery: string
  searchHits: SearchHit[]
  onSearchQuery: (q: string) => void
  onSearch: () => void
  onGotoPage: (pageIndex: number) => void
}

export default function NavPanel({
  open,
  pageCount,
  currentPage,
  thumbnails,
  bookmarks,
  searchQuery,
  searchHits,
  onSearchQuery,
  onSearch,
  onGotoPage,
}: Props) {
  if (!open) return null
  return (
    <aside className="nav-panel">
      <h3 className="panel-title">Suche</h3>
      <div className="form-row" style={{ marginBottom: 10 }}>
        <input
          value={searchQuery}
          onChange={(e) => onSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSearch()
          }}
          placeholder="Text suchen…"
        />
        <button type="button" className="btn" style={{ marginTop: 6 }} onClick={onSearch}>
          Suchen
        </button>
      </div>
      {searchHits.length > 0 && (
        <div className="field-list" style={{ marginBottom: 12 }}>
          {searchHits.map((h, i) => (
            <button
              key={`${h.pageIndex}-${i}`}
              type="button"
              className="field-list-item"
              onClick={() => onGotoPage(h.pageIndex)}
            >
              <span className="meta">
                <div className="name">Seite {h.pageIndex + 1}</div>
                <div className="sub">{h.text}</div>
              </span>
            </button>
          ))}
        </div>
      )}

      {bookmarks.length > 0 && (
        <>
          <h3 className="panel-title">Lesezeichen</h3>
          <div className="field-list" style={{ marginBottom: 12 }}>
            {bookmarks.map((b, i) => (
              <button
                key={`${b.title}-${i}`}
                type="button"
                className="field-list-item"
                onClick={() => onGotoPage(b.pageIndex)}
              >
                <span className="meta">
                  <div className="name">{b.title}</div>
                  <div className="sub">Seite {b.pageIndex + 1}</div>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <h3 className="panel-title">Seiten ({pageCount})</h3>
      <div className="thumbs">
        {Array.from({ length: pageCount }, (_, i) => (
          <button
            key={i}
            type="button"
            className={`thumb${currentPage === i ? ' active' : ''}`}
            onClick={() => onGotoPage(i)}
          >
            {thumbnails[i] ? (
              <img src={thumbnails[i]!} alt={`Seite ${i + 1}`} />
            ) : (
              <div className="thumb-placeholder">{i + 1}</div>
            )}
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
    </aside>
  )
}
