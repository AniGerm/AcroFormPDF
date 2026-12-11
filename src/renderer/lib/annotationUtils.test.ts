import { describe, expect, it } from 'vitest'
import { createAnnotationId, type Annotation } from '../../shared/types'
import {
  arrowHeadPoints,
  stampDisplayLabel,
  withAnnotationDefaults,
} from './annotationUtils'
import { extractFields, writeDocument } from './formIo'
import { blankPdf } from './testPdf'

describe('annotationUtils', () => {
  it('stampDisplayLabel maps kinds and custom text', () => {
    expect(stampDisplayLabel({ stampKind: 'approved', text: '' })).toBe('GENEHMIGT')
    expect(stampDisplayLabel({ stampKind: 'custom', text: '  PRÜFEN  ' })).toBe('PRÜFEN')
    expect(stampDisplayLabel({ stampKind: 'custom', text: '' })).toBe('STEMPEL')
  })

  it('withAnnotationDefaults fills new fields', () => {
    const base = {
      id: createAnnotationId(),
      type: 'rect',
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 10, height: 10 },
      color: '#111',
      text: '',
      author: '',
      createdAt: '',
      points: [],
      strokeWidth: 3,
      stampKind: 'custom',
    } as unknown as Annotation
    const ann = withAnnotationDefaults(base)
    expect(ann.fillOpacity).toBe(0.15)
    expect(ann.arrowHead).toBe('triangle')
  })

  it('arrowHeadPoints places tip at end and shortens shaft at base', () => {
    const h = arrowHeadPoints(0, 10, 100, 0, 12)
    expect(h.tip).toEqual({ x: 100, y: 0 })
    expect(h.shaftEnd.x).toBeLessThan(100)
    expect(h.shaftEnd.y).toBeGreaterThan(0)
    const distShaft = Math.hypot(h.shaftEnd.x - 0, h.shaftEnd.y - 10)
    const distTip = Math.hypot(100 - 0, 0 - 10)
    expect(distShaft).toBeLessThan(distTip - 1)
  })
})

describe('drawAnnotation export', () => {
  it('writes arrow and stamp with stroke and labels', async () => {
    const pdf = await blankPdf()
    const fields = await extractFields(pdf)
    const annotations: Annotation[] = [
      {
        id: createAnnotationId(),
        type: 'arrow',
        pageIndex: 0,
        rect: { x: 72, y: 500, width: 120, height: 80 },
        color: '#c92a2a',
        text: '',
        author: 'T',
        createdAt: new Date().toISOString(),
        points: [],
        strokeWidth: 4,
        stampKind: 'custom',
        fillOpacity: 0,
        arrowHead: 'triangle',
      },
      {
        id: createAnnotationId(),
        type: 'stamp',
        pageIndex: 0,
        rect: { x: 72, y: 400, width: 120, height: 32 },
        color: '#2f9e44',
        text: 'MEIN STEMPEL',
        author: 'T',
        createdAt: new Date().toISOString(),
        points: [],
        strokeWidth: 2,
        stampKind: 'custom',
        fillOpacity: 0.15,
        arrowHead: 'triangle',
      },
    ]
    const out = await writeDocument(pdf, fields, annotations)
    expect(out.byteLength).toBeGreaterThan(0)
  })
})