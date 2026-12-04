import type { FormField } from '../../shared/types'

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

export function fieldsToFdf(fields: FormField[], pdfName = 'document.pdf'): string {
  const lines = [
    '%FDF-1.2',
    '1 0 obj',
    '<<',
    '/FDF <<',
    `/F (${esc(pdfName)})`,
    '/Fields [',
  ]
  for (const f of fields) {
    if (f.type === 'checkbox' || f.type === 'radio') {
      const v = f.checked ? f.exportValue || 'Yes' : 'Off'
      lines.push(`<< /T (${esc(f.type === 'radio' ? f.radioGroup || f.name : f.name)}) /V /${esc(v)} >>`)
    } else if (f.type !== 'signature' && f.type !== 'button') {
      lines.push(`<< /T (${esc(f.name)}) /V (${esc(f.value)}) >>`)
    }
  }
  lines.push(
    ']',
    '>>',
    '>>',
    'endobj',
    'trailer',
    '<< /Root 1 0 R >>',
    '%%EOF',
  )
  return lines.join('\n')
}

export function fieldsToXfdf(fields: FormField[], pdfName = 'document.pdf'): string {
  const body = fields
    .map((f) => {
      const name = f.type === 'radio' ? f.radioGroup || f.name : f.name
      if (f.type === 'checkbox' || f.type === 'radio') {
        const v = f.checked ? f.exportValue || 'Yes' : 'Off'
        return `  <field name="${xmlEsc(name)}"><value>${xmlEsc(v)}</value></field>`
      }
      if (f.type === 'signature' || f.type === 'button') return ''
      return `  <field name="${xmlEsc(f.name)}"><value>${xmlEsc(f.value)}</value></field>`
    })
    .filter(Boolean)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">\n<f href="${xmlEsc(pdfName)}"/>\n<fields>\n${body}\n</fields>\n</xfdf>\n`
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Read a PDF literal string `(...)` with escape support; returns end index after `)`. */
function readPdfLiteral(
  raw: string,
  openParenIndex: number,
): { value: string; end: number } | null {
  if (raw[openParenIndex] !== '(') return null
  let i = openParenIndex + 1
  let out = ''
  while (i < raw.length) {
    const ch = raw[i]
    if (ch === '\\' && i + 1 < raw.length) {
      out += raw[i + 1]
      i += 2
      continue
    }
    if (ch === ')') return { value: out, end: i + 1 }
    out += ch
    i += 1
  }
  return null
}

/** Best-effort parse of simple FDF/XFDF into name→value map. */
export function parseFieldValues(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (raw.includes('<xfdf') || raw.includes('<fields')) {
    const re = /<field\s+name="([^"]+)"[^>]*>\s*<value>([^<]*)<\/value>/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(raw))) out[m[1]] = decodeXml(m[2])
    return out
  }

  let i = 0
  while (i < raw.length) {
    const tIdx = raw.indexOf('/T', i)
    if (tIdx < 0) break
    const nameOpen = raw.indexOf('(', tIdx)
    if (nameOpen < 0) break
    const nameLit = readPdfLiteral(raw, nameOpen)
    if (!nameLit) {
      i = tIdx + 2
      continue
    }
    const vIdx = raw.indexOf('/V', nameLit.end)
    if (vIdx < 0 || vIdx > nameLit.end + 80) {
      i = nameLit.end
      continue
    }
    let j = vIdx + 2
    while (j < raw.length && /\s/.test(raw[j]!)) j += 1
    if (raw[j] === '/') {
      let k = j + 1
      while (k < raw.length && /[^\s/>]/.test(raw[k]!)) k += 1
      out[nameLit.value] = raw.slice(j + 1, k)
      i = k
      continue
    }
    if (raw[j] === '(') {
      const valLit = readPdfLiteral(raw, j)
      if (valLit) {
        out[nameLit.value] = valLit.value
        i = valLit.end
        continue
      }
    }
    i = nameLit.end
  }
  return out
}

function decodeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
}

export function applyValuesToFields(
  fields: FormField[],
  values: Record<string, string>,
): FormField[] {
  return fields.map((f) => {
    const key = f.type === 'radio' ? f.radioGroup || f.name : f.name
    if (!(key in values) && !(f.name in values)) return f
    const v = values[key] ?? values[f.name]
    if (f.type === 'checkbox') {
      return { ...f, checked: v !== 'Off' && v !== '' && v !== 'No' }
    }
    if (f.type === 'radio') {
      return { ...f, checked: v === f.exportValue || v === f.name }
    }
    return { ...f, value: v }
  })
}
