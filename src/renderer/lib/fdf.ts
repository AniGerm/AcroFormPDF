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

/** Best-effort parse of simple FDF/XFDF into name→value map. */
export function parseFieldValues(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (raw.includes('<xfdf') || raw.includes('<fields')) {
    const re = /<field\s+name="([^"]+)"[^>]*>\s*<value>([^<]*)<\/value>/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(raw))) out[m[1]] = decodeXml(m[2])
    return out
  }
  const re = /\/T\s*\(([^)]*)\)\s*\/V\s*(?:\/([^\s/>]+)|\(([^)]*)\))/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    out[unescapePdf(m[1])] = m[2] ? m[2] : unescapePdf(m[3] || '')
  }
  return out
}

function unescapePdf(s: string): string {
  return s.replace(/\\([\\()])/g, '$1')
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
