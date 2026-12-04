import * as pdfjs from 'pdfjs-dist'
import type { SearchHit } from '../../shared/types'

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
    // Node/vitest: avoid worker threads; Electron/Vite still works with this flag.
    disableWorker: true,
  } as Parameters<typeof pdfjs.getDocument>[0]).promise
  const hits: SearchHit[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const viewport = page.getViewport({ scale: 1 })
    let buffer = ''
    const items: { str: string; x: number; y: number; w: number; h: number }[] = []
    for (const item of content.items) {
      if (!('str' in item)) continue
      const t = item as {
        str: string
        transform: number[]
        width: number
        height: number
      }
      const x = t.transform[4]
      const y = t.transform[5]
      items.push({
        str: t.str,
        x,
        y,
        w: t.width,
        h: t.height || 10,
      })
      buffer += `${t.str} `
    }
    if (!buffer.toLowerCase().includes(q)) continue
    const matchItem = items.find((it) => it.str.toLowerCase().includes(q))
    hits.push({
      pageIndex: i - 1,
      text: buffer.trim().slice(0, 160),
      rect: matchItem
        ? {
            x: matchItem.x,
            y: matchItem.y,
            width: Math.max(matchItem.w, 40),
            height: Math.max(matchItem.h, 12),
          }
        : {
            x: 40,
            y: viewport.height - 80,
            width: 120,
            height: 16,
          },
    })
  }
  return hits
}
