import * as pdfjs from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker

/** Shared pdf.js open options. Node/vitest has no Worker, so the worker stays off there. */
export function pdfjsDocumentParams(data: ArrayBuffer | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  return {
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
    disableWorker: typeof Worker === 'undefined',
  } as Parameters<typeof pdfjs.getDocument>[0]
}

export function canvasOutputScale(): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  return Math.min(Math.max(dpr, 1), 3)
}
