import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export async function blankPdf(pages = 1, size: [number, number] = [595.28, 841.89]): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage(size)
  return toArrayBuffer(await doc.save())
}

export async function pdfWithText(
  lines: { text: string; pageIndex?: number; x?: number; y?: number }[],
  pages = 1,
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([595.28, 841.89])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pageList = doc.getPages()
  for (const line of lines) {
    const page = pageList[line.pageIndex ?? 0]
    if (!page) continue
    page.drawText(line.text, {
      x: line.x ?? 72,
      y: line.y ?? 700,
      size: 14,
      font,
      color: rgb(0.1, 0.1, 0.1),
    })
  }
  return toArrayBuffer(await doc.save())
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}
