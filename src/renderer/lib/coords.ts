import type { PdfRect } from '../../shared/types'

/** Convert PDF user-space rect (origin bottom-left) to screen CSS rect (origin top-left). */
export function pdfRectToScreen(
  rect: PdfRect,
  pageHeight: number,
  scale: number,
): { left: number; top: number; width: number; height: number } {
  return {
    left: rect.x * scale,
    top: (pageHeight - rect.y - rect.height) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  }
}

/** Convert screen CSS rect back to PDF user-space. */
export function screenRectToPdf(
  screen: { left: number; top: number; width: number; height: number },
  pageHeight: number,
  scale: number,
): PdfRect {
  const width = screen.width / scale
  const height = screen.height / scale
  const x = screen.left / scale
  const y = pageHeight - screen.top / scale - height
  return { x, y, width, height }
}
