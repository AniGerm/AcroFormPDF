import type { Annotation, AnnotationType } from '../../shared/types'

export type StampKind = Annotation['stampKind']

export const STAMP_KIND_OPTIONS: { value: StampKind; label: string }[] = [
  { value: 'approved', label: 'Genehmigt' },
  { value: 'draft', label: 'Entwurf' },
  { value: 'confidential', label: 'Vertraulich' },
  { value: 'sign', label: 'Unterschrift' },
  { value: 'custom', label: 'Eigener Text' },
]

const STAMP_LABEL: Record<Exclude<StampKind, 'custom'>, string> = {
  approved: 'GENEHMIGT',
  draft: 'ENTWURF',
  confidential: 'VERTRAULICH',
  sign: 'UNTERSCHRIFT',
}

export function stampDisplayLabel(ann: Pick<Annotation, 'stampKind' | 'text'>): string {
  if (ann.stampKind === 'custom') return ann.text.trim() || 'STEMPEL'
  return STAMP_LABEL[ann.stampKind]
}

export function defaultFillOpacity(type: AnnotationType): number {
  if (type === 'highlight') return 0.38
  if (type === 'rect' || type === 'ellipse') return 0.15
  return 0
}

export const NOTE_BOX_COLOR = '#fff3bf'
export const NOTE_FLAG_COLOR = '#f76707'

export type NoteStyle = 'box' | 'flag'

export function noteStyleOf(ann: Pick<Annotation, 'type' | 'noteStyle'>): NoteStyle {
  return ann.type === 'note' && ann.noteStyle === 'flag' ? 'flag' : 'box'
}

export function annotationKindLabel(ann: Pick<Annotation, 'type' | 'noteStyle'>): string {
  if (ann.type === 'note') return noteStyleOf(ann) === 'flag' ? 'Fahne' : 'Notiz'
  const labels: Partial<Record<AnnotationType, string>> = {
    highlight: 'Markierung',
    underline: 'Unterstrichen',
    strike: 'Durchgestrichen',
    ink: 'Stift',
    rect: 'Rechteck',
    ellipse: 'Ellipse',
    arrow: 'Pfeil',
    stamp: 'Stempel',
    textbox: 'Textbox',
    redact: 'Schwärzung',
  }
  return labels[ann.type] ?? ann.type
}

export function annotationListTitle(ann: Annotation): string {
  if (ann.type === 'stamp') return stampDisplayLabel(ann)
  const text = ann.text.trim()
  if (text) return text
  return annotationKindLabel(ann)
}

/** Merge defaults for older annotations missing new fields. */
export function withAnnotationDefaults(ann: Annotation): Annotation {
  return {
    ...ann,
    strokeWidth: ann.strokeWidth > 0 ? ann.strokeWidth : 2,
    fillOpacity:
      ann.fillOpacity !== undefined && !Number.isNaN(ann.fillOpacity)
        ? ann.fillOpacity
        : defaultFillOpacity(ann.type),
    arrowHead: ann.arrowHead ?? 'triangle',
    noteStyle: ann.type === 'note' ? (ann.noteStyle === 'flag' ? 'flag' : 'box') : ann.noteStyle,
  }
}

export type ArrowHeadStyle = 'triangle' | 'none'

/** Screen-local arrow from bottom-left to top-right of annotation box. */
export function arrowLineInBox(boxW: number, boxH: number) {
  return { x1: 0, y1: boxH, x2: boxW, y2: 0 }
}

export function arrowHeadPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  headLength: number,
): {
  tip: { x: number; y: number }
  left: { x: number; y: number }
  right: { x: number; y: number }
  /** End of shaft at the triangle base so thick strokes do not poke past the tip. */
  shaftEnd: { x: number; y: number }
} {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const wing = Math.PI / 7
  const left = {
    x: x2 - headLength * Math.cos(angle - wing),
    y: y2 - headLength * Math.sin(angle - wing),
  }
  const right = {
    x: x2 - headLength * Math.cos(angle + wing),
    y: y2 - headLength * Math.sin(angle + wing),
  }
  return {
    tip: { x: x2, y: y2 },
    left,
    right,
    shaftEnd: { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 },
  }
}