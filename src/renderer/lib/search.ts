import * as pdfjs from 'pdfjs-dist'
import type { PdfRect, SearchHit } from '../../shared/types'

interface TextRun {
  str: string
  x: number
  y: number
  w: number
  h: number
  start: number
  end: number
}

function unionRect(runs: TextRun[]): PdfRect | null {
  if (!runs.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of runs) {
    minX = Math.min(minX, r.x)
    minY = Math.min(minY, r.y)
    maxX = Math.max(maxX, r.x + r.w)
    maxY = Math.max(maxY, r.y + r.h)
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(4, maxX - minX),
    height: Math.max(8, maxY - minY),
  }
}

/** Find every case-insensitive occurrence of `query` in page text runs. */
export function findTextHitsOnPage(
  runs: Omit<TextRun, 'start' | 'end'>[],
  query: string,
  pageIndex: number,
): SearchHit[] {
  const q = query.trim().toLowerCase()
  if (!q || !runs.length) return []

  let raw = ''
  const indexed: TextRun[] = []
  for (const run of runs) {
    const start = raw.length
    raw += run.str
    indexed.push({ ...run, start, end: raw.length })
  }

  const lower = raw.toLowerCase()
  const hits: SearchHit[] = []
  let from = 0
  while (from <= lower.length - q.length) {
    const idx = lower.indexOf(q, from)
    if (idx < 0) break
    const end = idx + q.length
    const covering = indexed.filter((it) => it.end > idx && it.start < end)
    const snippetStart = Math.max(0, idx - 24)
    const snippetEnd = Math.min(raw.length, end + 40)
    hits.push({
      pageIndex,
      text: raw.slice(snippetStart, snippetEnd).trim(),
      rect: unionRect(covering),
    })
    from = idx + Math.max(1, q.length)
  }
  return hits
}

export async function searchPdf(
  data: ArrayBuffer,
  query: string,
): Promise<SearchHit[]> {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(data.slice(0)),
    useSystemFonts: true,
    isEvalSupported: false,
    // Node/vitest has no Worker; Electron uses the pdf.js worker.
    disableWorker: typeof Worker === 'undefined',
  } as Parameters<typeof pdfjs.getDocument>[0]).promise

  const hits: SearchHit[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const runs: Omit<TextRun, 'start' | 'end'>[] = []
    for (const item of content.items) {
      if (!('str' in item)) continue
      const t = item as {
        str: string
        transform: number[]
        width: number
        height: number
      }
      if (!t.str) continue
      const fontSize = Math.max(6, Math.abs(t.transform[0] || t.transform[3] || 10))
      const h = Math.max(t.height || 0, fontSize * 0.9, 8)
      const y = (t.transform[5] ?? 0) - h * 0.15
      runs.push({
        str: t.str,
        x: t.transform[4] ?? 0,
        y,
        w: Math.max(t.width || 0, fontSize * 0.35 * t.str.length),
        h,
      })
    }
    hits.push(...findTextHitsOnPage(runs, q, i - 1))
  }
  return hits
}
