import { PDFDocument, degrees, rgb, StandardFonts } from 'pdf-lib'
import type { DocumentMeta, PageSize } from '../../shared/types'

export async function getPageCount(bytes: ArrayBuffer): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  return doc.getPageCount()
}

export async function rotatePages(
  bytes: ArrayBuffer,
  pageIndexes: number[],
  angle: 90 | 180 | 270,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const pages = doc.getPages()
  for (const i of pageIndexes) {
    const page = pages[i]
    if (!page) continue
    const current = page.getRotation().angle
    page.setRotation(degrees((current + angle) % 360))
  }
  return doc.save()
}

export async function deletePages(
  bytes: ArrayBuffer,
  pageIndexes: number[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const sorted = [...pageIndexes].sort((a, b) => b - a)
  for (const i of sorted) {
    if (i >= 0 && i < doc.getPageCount() && doc.getPageCount() > 1) {
      doc.removePage(i)
    }
  }
  return doc.save()
}

export async function insertBlankPage(
  bytes: ArrayBuffer,
  atIndex: number,
  size?: PageSize,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const pages = doc.getPages()
  const ref = pages[Math.min(atIndex, pages.length - 1)] ?? pages[0]
  const { width, height } = size ?? ref?.getSize() ?? { width: 595, height: 842 }
  const page = doc.insertPage(Math.max(0, Math.min(atIndex, doc.getPageCount())), [
    width,
    height,
  ])
  page.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    color: rgb(1, 1, 1),
  })
  return doc.save()
}

export async function extractPages(
  bytes: ArrayBuffer,
  pageIndexes: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const out = await PDFDocument.create()
  const copied = await out.copyPages(src, pageIndexes)
  for (const p of copied) out.addPage(p)
  return out.save()
}

export async function mergePdfs(parts: ArrayBuffer[]): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  for (const part of parts) {
    const src = await PDFDocument.load(part, { ignoreEncryption: true })
    const pages = await out.copyPages(src, src.getPageIndices())
    for (const p of pages) out.addPage(p)
  }
  return out.save()
}

export async function applyChrome(
  bytes: ArrayBuffer,
  meta: DocumentMeta,
): Promise<Uint8Array> {
  if (!meta.headerText && !meta.footerText && !meta.watermarkText) {
    return new Uint8Array(bytes)
  }
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize()
    if (meta.headerText) {
      page.drawText(meta.headerText, {
        x: 36,
        y: height - 28,
        size: 9,
        font,
        color: rgb(0.35, 0.35, 0.38),
      })
    }
    if (meta.footerText) {
      page.drawText(meta.footerText, {
        x: 36,
        y: 18,
        size: 9,
        font,
        color: rgb(0.35, 0.35, 0.38),
      })
    }
    if (meta.watermarkText) {
      page.drawText(meta.watermarkText, {
        x: width * 0.18,
        y: height * 0.45,
        size: 48,
        font,
        color: rgb(0.7, 0.7, 0.72),
        opacity: meta.watermarkOpacity || 0.18,
        rotate: degrees(32),
      })
    }
  }
  return doc.save()
}

/** Flatten AcroForm appearances into page content and remove fields. */
export async function flattenForm(bytes: ArrayBuffer): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const form = doc.getForm()
  try {
    form.flatten()
  } catch {
    // Word widgets without /AP/N make removeField throw — drop annots manually.
    for (const field of [...form.getFields()]) {
      try {
        for (const widget of field.acroField.getWidgets()) {
          const ref = doc.context.getObjectRef(widget.dict) ?? field.ref
          for (const page of doc.getPages()) {
            try {
              page.node.removeAnnot(ref)
            } catch {
              /* ignore */
            }
          }
        }
        try {
          form.acroForm.removeField(field.acroField)
        } catch {
          /* ignore */
        }
        try {
          doc.context.delete(field.ref)
        } catch {
          /* ignore */
        }
      } catch {
        /* ignore */
      }
    }
  }
  return doc.save()
}

/** PDF/A-light: flatten forms best-effort and tag metadata. Not a certified PDF/A. */
export async function exportPdfALight(bytes: ArrayBuffer): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  try {
    const form = doc.getForm()
    form.flatten()
  } catch {
    /* ignore */
  }
  // pdf-lib overwrites Producer on save — mark via Title/Subject/Creator instead.
  doc.setTitle(doc.getTitle() || 'AcroForm PDF')
  doc.setSubject('PDF/A-light (AcroForm PDF)')
  doc.setCreator('AcroForm PDF (PDF/A-light)')
  doc.setProducer('AcroForm PDF (PDF/A-light)')
  return doc.save()
}
