import { StandardFonts } from 'pdf-lib'

export type FontBase = 'Helvetica' | 'Times' | 'Courier'

export interface TextStyleFlags {
  fontFamily: string
  fontBold: boolean
  fontItalic: boolean
  fontUnderline: boolean
  fontSize: number
}

/** Normalize legacy `Helvetica-Bold` family names into base + flags. */
export function normalizeTextStyle(partial: {
  fontFamily?: string
  fontBold?: boolean
  fontItalic?: boolean
  fontUnderline?: boolean
  fontSize?: number
}): TextStyleFlags {
  let family = (partial.fontFamily || 'Helvetica').trim()
  let bold = !!partial.fontBold
  let italic = !!partial.fontItalic
  const lower = family.toLowerCase()
  if (lower.includes('bold')) bold = true
  if (lower.includes('oblique') || lower.includes('italic')) italic = true
  if (lower.startsWith('times')) family = 'Times'
  else if (lower.startsWith('courier')) family = 'Courier'
  else family = 'Helvetica'
  return {
    fontFamily: family,
    fontBold: bold,
    fontItalic: italic,
    fontUnderline: !!partial.fontUnderline,
    fontSize: Math.max(4, Math.min(96, partial.fontSize || 11)),
  }
}

export function resolveStandardFont(style: TextStyleFlags): StandardFonts {
  const base = style.fontFamily as FontBase
  if (base === 'Times') {
    if (style.fontBold && style.fontItalic) return StandardFonts.TimesRomanBoldItalic
    if (style.fontBold) return StandardFonts.TimesRomanBold
    if (style.fontItalic) return StandardFonts.TimesRomanItalic
    return StandardFonts.TimesRoman
  }
  if (base === 'Courier') {
    if (style.fontBold && style.fontItalic) return StandardFonts.CourierBoldOblique
    if (style.fontBold) return StandardFonts.CourierBold
    if (style.fontItalic) return StandardFonts.CourierOblique
    return StandardFonts.Courier
  }
  if (style.fontBold && style.fontItalic) return StandardFonts.HelveticaBoldOblique
  if (style.fontBold) return StandardFonts.HelveticaBold
  if (style.fontItalic) return StandardFonts.HelveticaOblique
  return StandardFonts.Helvetica
}

/** CSS font-family stack for editor overlays. */
export function cssFontFamily(family: string): string {
  const base = normalizeTextStyle({ fontFamily: family }).fontFamily
  if (base === 'Times') return '"Times New Roman", Times, serif'
  if (base === 'Courier') return '"Courier New", Courier, monospace'
  return 'Helvetica, Arial, sans-serif'
}

export function cssFontWeight(bold: boolean): string {
  return bold ? '700' : '400'
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\u00a0/g, ' ')
}

/** Strip tags to plain text for AcroForm / T2med. */
export function htmlToPlain(html: string): string {
  if (!html) return ''
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n+$/g, '')
    .replace(/^\n+/g, '')
}

/** Escape plain text into a single HTML div. */
export function plainToHtml(text: string): string {
  const esc = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return esc.replace(/\n/g, '<br>')
}

export type RichRun = {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  fontSize?: number
}

type StyleState = {
  bold: boolean
  italic: boolean
  underline: boolean
  fontSize: number
}

/** Very small HTML subset → runs (b/i/u/span style font-size). Node-safe, no DOM. */
export function htmlToRuns(html: string, fallbackSize: number): RichRun[] {
  if (!html?.trim()) return []
  const runs: RichRun[] = []
  const stack: StyleState[] = [
    { bold: false, italic: false, underline: false, fontSize: fallbackSize },
  ]
  const re = /<(\/)?([a-z0-9]+)([^>]*)>|([^<]+)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const state = stack[stack.length - 1]!
    if (m[4] != null) {
      const text = decodeEntities(m[4])
      if (!text) continue
      runs.push({
        text,
        bold: state.bold || undefined,
        italic: state.italic || undefined,
        underline: state.underline || undefined,
        fontSize: state.fontSize !== fallbackSize ? state.fontSize : undefined,
      })
      continue
    }
    const closing = !!m[1]
    const tag = (m[2] || '').toLowerCase()
    const attrs = m[3] || ''
    if (tag === 'br') {
      runs.push({
        text: '\n',
        fontSize: state.fontSize !== fallbackSize ? state.fontSize : undefined,
      })
      continue
    }
    if (closing) {
      if (stack.length > 1) stack.pop()
      continue
    }
    const next = { ...state }
    if (tag === 'b' || tag === 'strong') next.bold = true
    if (tag === 'i' || tag === 'em') next.italic = true
    if (tag === 'u') next.underline = true
    const fsMatch = attrs.match(/font-size\s*:\s*([\d.]+)px/i)
    if (fsMatch) {
      const n = Number.parseFloat(fsMatch[1]!)
      if (Number.isFinite(n) && n > 0) next.fontSize = n
    }
    stack.push(next)
  }
  return runs.filter((r) => r.text.length > 0)
}
