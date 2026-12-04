/** Decode a browser data-URL (PNG/JPEG) to raw bytes for export. */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const match = /^data:image\/\w+;base64,(.+)$/s.exec(dataUrl.trim())
  if (!match) throw new Error('Ungültige Bild-Data-URL')
  const b64 = match[1]!
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function isJpegDataUrl(dataUrl: string): boolean {
  return dataUrl.trimStart().startsWith('data:image/jpeg')
}
