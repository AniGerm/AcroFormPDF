import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { BookmarkItem } from '../../shared/types'

/** Extract outline/bookmarks from an opened pdf.js document (best-effort). */
export async function extractBookmarks(
  pdf: PDFDocumentProxy,
  limit = 40,
): Promise<BookmarkItem[]> {
  const outlines: BookmarkItem[] = []
  try {
    const outline = await pdf.getOutline()
    if (!outline) return []
    for (const item of outline.slice(0, limit)) {
      let pageIndex = 0
      try {
        if (item.dest) {
          const dest =
            typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest
          if (dest) {
            const ref = dest[0]
            pageIndex = await pdf.getPageIndex(ref)
          }
        }
      } catch {
        pageIndex = 0
      }
      outlines.push({ title: item.title || 'Lesezeichen', pageIndex })
    }
  } catch {
    return []
  }
  return outlines
}
