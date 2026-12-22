/**
 * Decrypt Standard-security PDFs so pdf-lib can rewrite them.
 * pdf-lib cannot decrypt; ignoreEncryption leaves ciphertext as field names
 * and page streams, which then get saved as a mixed broken file.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  type PDFObject,
} from 'pdf-lib'

const PAD = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
])

export class PdfPasswordError extends Error {
  constructor(message = 'PDF ist passwortgeschützt.') {
    super(message)
    this.name = 'PdfPasswordError'
  }
}

export class PdfEncryptionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PdfEncryptionError'
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = ''
  for (let i = 0; i < bytes.length; i++) hex += bytes[i]!.toString(16).padStart(2, '0')
  return hex
}

function asCryptoBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes)
}

function padPassword(password: string): Uint8Array {
  const src = new Uint8Array(password.length)
  for (let i = 0; i < password.length; i++) src[i] = password.charCodeAt(i) & 0xff
  const out = new Uint8Array(32)
  const n = Math.min(32, src.length)
  out.set(src.subarray(0, n), 0)
  if (n < 32) out.set(PAD.subarray(0, 32 - n), n)
  return out
}

function md5(bytes: Uint8Array): Uint8Array {
  const n = bytes.length
  const bitLen = n * 8
  const withPad = (n + 9 + 63) & ~63
  const buf = new Uint8Array(withPad)
  buf.set(bytes)
  buf[n] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(withPad - 8, bitLen >>> 0, true)
  view.setUint32(withPad - 4, Math.floor(bitLen / 0x100000000), true)

  let a = 0x67452301
  let b = 0xefcdab89
  let c = 0x98badcfe
  let d = 0x10325476
  const rot = (x: number, k: number) => (x << k) | (x >>> (32 - k))
  const K = new Int32Array(64)
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0

  for (let off = 0; off < withPad; off += 64) {
    const w = new Int32Array(16)
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(off + i * 4, true)
    let aa = a
    let bb = b
    let cc = c
    let dd = d
    for (let i = 0; i < 64; i++) {
      let f: number
      let g: number
      if (i < 16) {
        f = (bb & cc) | (~bb & dd)
        g = i
      } else if (i < 32) {
        f = (dd & bb) | (~dd & cc)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        f = bb ^ cc ^ dd
        g = (3 * i + 5) % 16
      } else {
        f = cc ^ (bb | ~dd)
        g = (7 * i) % 16
      }
      const sum = (aa + f + K[i]! + w[g]!) | 0
      aa = dd
      dd = cc
      cc = bb
      const s = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21][
        (i >> 4) * 4 + (i % 4)
      ]!
      bb = (bb + rot(sum, s)) | 0
    }
    a = (a + aa) | 0
    b = (b + bb) | 0
    c = (c + cc) | 0
    d = (d + dd) | 0
  }
  const out = new Uint8Array(16)
  const ov = new DataView(out.buffer)
  ov.setInt32(0, a, true)
  ov.setInt32(4, b, true)
  ov.setInt32(8, c, true)
  ov.setInt32(12, d, true)
  return out
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256)
  for (let i = 0; i < 256; i++) s[i] = i
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255
    const tmp = s[i]!
    s[i] = s[j]!
    s[j] = tmp
  }
  const out = new Uint8Array(data.length)
  let i = 0
  j = 0
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255
    j = (j + s[i]!) & 255
    const tmp = s[i]!
    s[i] = s[j]!
    s[j] = tmp
    out[k] = data[k]! ^ s[(s[i]! + s[j]!) & 255]!
  }
  return out
}

async function aesCbcDecrypt(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (data.length < 32 || (data.length - 16) % 16 !== 0) {
    throw new PdfEncryptionError('AES-Datenstrom ist ungültig.')
  }
  const iv = asCryptoBytes(data.subarray(0, 16))
  const payload = asCryptoBytes(data.subarray(16))
  const cryptoKey = await crypto.subtle.importKey('raw', asCryptoBytes(key), 'AES-CBC', false, ['decrypt'])
  const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, cryptoKey, payload)
  return new Uint8Array(plain)
}

async function sha(bits: 256 | 384 | 512, data: Uint8Array): Promise<Uint8Array> {
  const name = bits === 256 ? 'SHA-256' : bits === 384 ? 'SHA-384' : 'SHA-512'
  return new Uint8Array(await crypto.subtle.digest(name, asCryptoBytes(data)))
}

async function aesCbcDecryptNoPad(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  return aesCbcDecryptNoPadSync(key, iv, data)
}

/** Minimal AES-256 inverse cipher for no-padding CBC (R5/R6 UE/OE/Perms). */
function aesCbcDecryptNoPadSync(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  if (key.length !== 16 && key.length !== 24 && key.length !== 32) {
    throw new PdfEncryptionError('AES-Schlüsselänge ungültig.')
  }
  if (data.length % 16 !== 0) throw new PdfEncryptionError('AES-Blocklänge ungültig.')
  const roundKeys = aesExpandKey(key)
  const out = new Uint8Array(data.length)
  let prev = iv
  for (let off = 0; off < data.length; off += 16) {
    const block = data.subarray(off, off + 16)
    const dec = aesDecryptBlock(block, roundKeys)
    for (let i = 0; i < 16; i++) out[off + i] = dec[i]! ^ prev[i]!
    prev = block
  }
  return out
}

function aesEncryptBlock(block: Uint8Array, roundKeys: Uint8Array[]): Uint8Array {
  const s = new Uint8Array(block)
  addRoundKey(s, roundKeys[0]!)
  const rounds = roundKeys.length - 1
  for (let r = 1; r < rounds; r++) {
    subBytes(s)
    shiftRows(s)
    mixColumns(s)
    addRoundKey(s, roundKeys[r]!)
  }
  subBytes(s)
  shiftRows(s)
  addRoundKey(s, roundKeys[rounds]!)
  return s
}

function aesDecryptBlock(block: Uint8Array, roundKeys: Uint8Array[]): Uint8Array {
  const s = new Uint8Array(block)
  const rounds = roundKeys.length - 1
  addRoundKey(s, roundKeys[rounds]!)
  for (let r = rounds - 1; r >= 1; r--) {
    invShiftRows(s)
    invSubBytes(s)
    addRoundKey(s, roundKeys[r]!)
    invMixColumns(s)
  }
  invShiftRows(s)
  invSubBytes(s)
  addRoundKey(s, roundKeys[0]!)
  return s
}

const SBOX = Uint8Array.from([
  99, 124, 119, 123, 242, 107, 111, 197, 48, 1, 103, 43, 254, 215, 171, 118, 202, 130, 201, 125, 250,
  89, 71, 240, 173, 212, 162, 175, 156, 164, 114, 192, 183, 253, 147, 38, 54, 63, 247, 204, 52, 165,
  229, 241, 113, 216, 49, 21, 4, 199, 35, 195, 24, 150, 5, 154, 7, 18, 128, 226, 235, 39, 178, 117, 9,
  131, 44, 26, 27, 110, 90, 160, 82, 59, 214, 179, 41, 227, 47, 132, 83, 209, 0, 237, 32, 252, 177, 91,
  106, 203, 190, 57, 74, 76, 88, 207, 208, 239, 170, 251, 67, 77, 51, 133, 69, 249, 2, 127, 80, 60,
  159, 168, 81, 163, 64, 143, 146, 157, 56, 245, 188, 182, 218, 33, 16, 255, 243, 210, 205, 12, 19,
  236, 95, 151, 68, 23, 196, 167, 126, 61, 100, 93, 25, 115, 96, 129, 79, 220, 34, 42, 144, 136, 70,
  238, 184, 20, 222, 94, 11, 219, 224, 50, 58, 10, 73, 6, 36, 92, 194, 211, 172, 98, 145, 149, 228,
  121, 231, 200, 55, 109, 141, 213, 78, 169, 108, 86, 244, 234, 101, 122, 174, 8, 186, 120, 37, 46, 28,
  166, 180, 198, 232, 221, 116, 31, 75, 189, 139, 138, 112, 62, 181, 102, 72, 3, 246, 14, 97, 53, 87,
  185, 134, 193, 29, 158, 225, 248, 152, 17, 105, 217, 142, 148, 155, 30, 135, 233, 206, 85, 40, 223,
  140, 161, 137, 13, 191, 230, 66, 104, 65, 153, 45, 15, 176, 84, 187, 22,
])
const INV_SBOX = (() => {
  const inv = new Uint8Array(256)
  for (let i = 0; i < 256; i++) inv[SBOX[i]!] = i
  return inv
})()

function xtime(a: number): number {
  return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 255
}
function mul(a: number, b: number): number {
  let r = 0
  let x = a
  let y = b
  for (let i = 0; i < 8; i++) {
    if (y & 1) r ^= x
    x = xtime(x)
    y >>= 1
  }
  return r
}
function addRoundKey(s: Uint8Array, rk: Uint8Array): void {
  for (let i = 0; i < 16; i++) s[i] ^= rk[i]!
}
function subBytes(s: Uint8Array): void {
  for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]!]!
}
function invSubBytes(s: Uint8Array): void {
  for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]!]!
}
function shiftRows(s: Uint8Array): void {
  const t = s[1]!
  s[1] = s[5]!
  s[5] = s[9]!
  s[9] = s[13]!
  s[13] = t
  let t2 = s[2]!
  s[2] = s[10]!
  s[10] = t2
  t2 = s[6]!
  s[6] = s[14]!
  s[14] = t2
  const t3 = s[15]!
  s[15] = s[11]!
  s[11] = s[7]!
  s[7] = s[3]!
  s[3] = t3
}
function invShiftRows(s: Uint8Array): void {
  const t = s[13]!
  s[13] = s[9]!
  s[9] = s[5]!
  s[5] = s[1]!
  s[1] = t
  let t2 = s[2]!
  s[2] = s[10]!
  s[10] = t2
  t2 = s[6]!
  s[6] = s[14]!
  s[14] = t2
  const t3 = s[3]!
  s[3] = s[7]!
  s[7] = s[11]!
  s[11] = s[15]!
  s[15] = t3
}
function mixColumns(s: Uint8Array): void {
  for (let c = 0; c < 4; c++) {
    const i = c * 4
    const a0 = s[i]!
    const a1 = s[i + 1]!
    const a2 = s[i + 2]!
    const a3 = s[i + 3]!
    s[i] = xtime(a0) ^ xtime(a1) ^ a1 ^ a2 ^ a3
    s[i + 1] = a0 ^ xtime(a1) ^ xtime(a2) ^ a2 ^ a3
    s[i + 2] = a0 ^ a1 ^ xtime(a2) ^ xtime(a3) ^ a3
    s[i + 3] = xtime(a0) ^ a0 ^ a1 ^ a2 ^ xtime(a3)
  }
}
function invMixColumns(s: Uint8Array): void {
  for (let c = 0; c < 4; c++) {
    const i = c * 4
    const a0 = s[i]!
    const a1 = s[i + 1]!
    const a2 = s[i + 2]!
    const a3 = s[i + 3]!
    s[i] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9)
    s[i + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13)
    s[i + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11)
    s[i + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14)
  }
}
function aesExpandKey(key: Uint8Array): Uint8Array[] {
  const nk = key.length / 4
  const nr = nk + 6
  const w: number[] = []
  for (let i = 0; i < key.length; i++) w.push(key[i]!)
  const rcon = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54]
  let rconI = 1
  while (w.length < (nr + 1) * 16) {
    const t = w.slice(w.length - 4)
    if (w.length / 4 % nk === 0) {
      const tmp = t[0]!
      t[0] = SBOX[t[1]!]!
      t[1] = SBOX[t[2]!]!
      t[2] = SBOX[t[3]!]!
      t[3] = SBOX[tmp]!
      t[0] ^= rcon[rconI++]!
    } else if (nk > 6 && w.length / 4 % nk === 4) {
      t[0] = SBOX[t[0]!]!
      t[1] = SBOX[t[1]!]!
      t[2] = SBOX[t[2]!]!
      t[3] = SBOX[t[3]!]!
    }
    for (let i = 0; i < 4; i++) w.push(w[w.length - nk * 4]! ^ t[i]!)
  }
  const keys: Uint8Array[] = []
  for (let r = 0; r <= nr; r++) keys.push(Uint8Array.from(w.slice(r * 16, r * 16 + 16)))
  return keys
}

function looksLikeZlib(bytes: Uint8Array): boolean {
  if (bytes.length < 2 || bytes[0] !== 0x78) return false
  const b = bytes[1]!
  return b === 0x01 || b === 0x5e || b === 0x9c || b === 0xda
}

function looksLikePlainPdfString(bytes: Uint8Array): boolean {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff && bytes.length % 2 === 0) {
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i]! << 8) | bytes[i + 1]!
      if (code < 0x09) return false
    }
    return true
  }
  if (!bytes.length) return true
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i]!
    if (c === 0x09 || c === 0x0a || c === 0x0d) continue
    if (c < 0x20) return false
  }
  return true
}

function asByteString(obj: PDFObject | undefined): Uint8Array | null {
  if (obj instanceof PDFHexString || obj instanceof PDFString) return obj.asBytes()
  return null
}

function asNumber(obj: PDFObject | undefined, fallback: number): number {
  return obj instanceof PDFNumber ? obj.asNumber() : fallback
}

function asName(obj: PDFObject | undefined): string {
  return obj instanceof PDFName ? obj.decodeText() : ''
}

type CryptMethod = 'none' | 'rc4' | 'aesv2' | 'aesv3'

interface CryptFilters {
  stm: CryptMethod
  str: CryptMethod
  encryptMetadata: boolean
  keyLen: number
  v: number
  r: number
}

function cryptMethodFromCfm(cfm: string, v: number): CryptMethod {
  if (cfm === 'None' || cfm === 'Identity') return 'none'
  if (cfm === 'AESV2') return 'aesv2'
  if (cfm === 'AESV3') return 'aesv3'
  if (cfm === 'V2' || cfm === '') return v >= 4 ? 'aesv2' : 'rc4'
  return v >= 5 ? 'aesv3' : v >= 4 ? 'aesv2' : 'rc4'
}

function readCryptFilters(encrypt: PDFDict): CryptFilters {
  const v = asNumber(encrypt.lookup(PDFName.of('V')), 0)
  const r = asNumber(encrypt.lookup(PDFName.of('R')), 0)
  const lengthBits = asNumber(encrypt.lookup(PDFName.of('Length')), v === 1 ? 40 : 128)
  const keyLen = v >= 5 ? 32 : Math.max(5, Math.min(16, Math.floor(lengthBits / 8) || 5))
  const encryptMetadataObj = encrypt.lookup(PDFName.of('EncryptMetadata'))
  const encryptMetadata = !(encryptMetadataObj instanceof PDFBool && encryptMetadataObj.asBoolean() === false)

  let stm: CryptMethod = v >= 5 ? 'aesv3' : v >= 4 ? 'rc4' : 'rc4'
  let str: CryptMethod = stm
  if (v >= 4) {
    const stmF = asName(encrypt.lookup(PDFName.of('StmF'))) || 'Identity'
    const strF = asName(encrypt.lookup(PDFName.of('StrF'))) || 'Identity'
    const cf = encrypt.lookup(PDFName.of('CF'))
    const methodOf = (filterName: string): CryptMethod => {
      if (!filterName || filterName === 'Identity') return 'none'
      if (cf instanceof PDFDict) {
        const entry = cf.lookup(PDFName.of(filterName))
        if (entry instanceof PDFDict) {
          return cryptMethodFromCfm(asName(entry.lookup(PDFName.of('CFM'))), v)
        }
      }
      return cryptMethodFromCfm('', v)
    }
    stm = methodOf(stmF)
    str = methodOf(strF)
  }
  return { stm, str, encryptMetadata, keyLen, v, r }
}

function computeFileKeyR2R4(
  password: string,
  o: Uint8Array,
  p: number,
  id0: Uint8Array,
  r: number,
  keyLen: number,
  encryptMetadata: boolean,
): Uint8Array {
  const pBuf = new Uint8Array(4)
  new DataView(pBuf.buffer).setInt32(0, p, true)
  const parts = [padPassword(password), o, pBuf, id0]
  if (r >= 4 && !encryptMetadata) parts.push(Uint8Array.from([0xff, 0xff, 0xff, 0xff]))
  let hash = md5(concatBytes(...parts))
  if (r >= 3) {
    for (let i = 0; i < 50; i++) hash = md5(hash.subarray(0, keyLen))
  }
  return hash.subarray(0, keyLen)
}

function authenticateUserR2R4(
  fileKey: Uint8Array,
  u: Uint8Array,
  id0: Uint8Array,
  r: number,
): boolean {
  if (r === 2) {
    const enc = rc4(fileKey, PAD)
    return enc.length === u.length && enc.every((b, i) => b === u[i])
  }
  let digest = md5(concatBytes(PAD, id0))
  digest = rc4(fileKey, digest)
  for (let i = 1; i <= 19; i++) {
    const k = fileKey.map((b) => b ^ i)
    digest = rc4(k, digest)
  }
  for (let i = 0; i < 16; i++) if (digest[i] !== u[i]) return false
  return true
}

function userPasswordFromOwnerR2R4(
  ownerPassword: string,
  o: Uint8Array,
  r: number,
  keyLen: number,
): Uint8Array {
  let hash = md5(padPassword(ownerPassword))
  if (r >= 3) {
    for (let i = 0; i < 50; i++) hash = md5(hash)
  }
  const rc4Key = hash.subarray(0, keyLen)
  let userPad = o
  if (r === 2) userPad = rc4(rc4Key, o)
  else {
    userPad = o
    for (let i = 19; i >= 0; i--) {
      const k = rc4Key.map((b) => b ^ i)
      userPad = rc4(k, userPad)
    }
  }
  return userPad
}

function latin1FromPad(pad: Uint8Array): string {
  let rawEnd = 32
  for (let i = 0; i < 32; i++) {
    let padded = true
    for (let j = i; j < 32; j++) {
      if (pad[j] !== PAD[j - i]) {
        padded = false
        break
      }
    }
    if (padded) {
      rawEnd = i
      break
    }
  }
  let s = ''
  for (let i = 0; i < rawEnd; i++) s += String.fromCharCode(pad[i]!)
  return s
}

function objectKey(
  fileKey: Uint8Array,
  objNum: number,
  gen: number,
  aes: boolean,
): Uint8Array {
  const extra = new Uint8Array(aes ? 9 : 5)
  extra[0] = objNum & 255
  extra[1] = (objNum >> 8) & 255
  extra[2] = (objNum >> 16) & 255
  extra[3] = gen & 255
  extra[4] = (gen >> 8) & 255
  if (aes) {
    extra[5] = 0x73
    extra[6] = 0x41
    extra[7] = 0x6c
    extra[8] = 0x54
  }
  const h = md5(concatBytes(fileKey, extra))
  return h.subarray(0, Math.min(fileKey.length + 5, 16))
}

async function decryptBytes(
  data: Uint8Array,
  fileKey: Uint8Array,
  ref: PDFRef,
  method: CryptMethod,
): Promise<Uint8Array> {
  if (method === 'none' || data.length === 0) return data
  if (method === 'aesv3') {
    return aesCbcDecrypt(fileKey, data)
  }
  const key = objectKey(fileKey, ref.objectNumber, ref.generationNumber, method === 'aesv2')
  if (method === 'aesv2') return aesCbcDecrypt(key, data)
  return rc4(key, data)
}

async function hashR6(password: Uint8Array, salt: Uint8Array, u: Uint8Array | null, r: number): Promise<Uint8Array> {
  let k = await sha(256, concatBytes(password, salt, u ?? new Uint8Array()))
  if (r < 6) return k
  let round = 0
  while (true) {
    const k1Base = concatBytes(password, k, u ?? new Uint8Array())
    const k1 = new Uint8Array(k1Base.length * 64)
    for (let i = 0; i < 64; i++) k1.set(k1Base, i * k1Base.length)
    const aesKey = k.subarray(0, 16)
    const iv = k.subarray(16, 32)
    // AES-CBC encrypt K1 with key aesKey/iv, no mention of padding in spec — data is multiple of 16.
    const e = aesCbcEncryptNoPad(aesKey, iv, k1)
    let sum = 0
    for (let i = 0; i < 16; i++) sum += e[i]!
    const mod = sum % 3
    k = await sha(mod === 0 ? 256 : mod === 1 ? 384 : 512, e)
    round++
    if (round >= 64 && e[e.length - 1]! <= round - 32) break
  }
  return k.subarray(0, 32)
}

function aesCbcEncryptNoPad(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const roundKeys = aesExpandKey(key)
  const out = new Uint8Array(data.length)
  let prev = iv
  for (let off = 0; off < data.length; off += 16) {
    const block = new Uint8Array(16)
    for (let i = 0; i < 16; i++) block[i] = data[off + i]! ^ prev[i]!
    const enc = aesEncryptBlock(block, roundKeys)
    out.set(enc, off)
    prev = enc
  }
  return out
}

function passwordBytesR6(password: string): Uint8Array {
  // PDF R6 uses SASLprep; for typical passwords UTF-8 is enough.
  return new TextEncoder().encode(password)
}

async function computeFileKeyR5R6(
  encrypt: PDFDict,
  password: string,
  r: number,
): Promise<Uint8Array | null> {
  const pw = passwordBytesR6(password)
  const u = asByteString(encrypt.lookup(PDFName.of('U')))
  const o = asByteString(encrypt.lookup(PDFName.of('O')))
  const ue = asByteString(encrypt.lookup(PDFName.of('UE')))
  const oe = asByteString(encrypt.lookup(PDFName.of('OE')))
  if (!u || !o || !ue || !oe || u.length < 48 || o.length < 48) return null

  const uHash = u.subarray(0, 32)
  const uValSalt = u.subarray(32, 40)
  const uKeySalt = u.subarray(40, 48)
  const userHash = await hashR6(pw, uValSalt, null, r)
  if (userHash.every((b, i) => b === uHash[i])) {
    const intermediate = await hashR6(pw, uKeySalt, null, r)
    const zeros = new Uint8Array(16)
    return aesCbcDecryptNoPad(intermediate, zeros, ue.subarray(0, 32))
  }

  const oHash = o.subarray(0, 32)
  const oValSalt = o.subarray(32, 40)
  const oKeySalt = o.subarray(40, 48)
  const ownerHash = await hashR6(pw, oValSalt, u.subarray(0, 48), r)
  if (ownerHash.every((b, i) => b === oHash[i])) {
    const intermediate = await hashR6(pw, oKeySalt, u.subarray(0, 48), r)
    const zeros = new Uint8Array(16)
    return aesCbcDecryptNoPad(intermediate, zeros, oe.subarray(0, 32))
  }
  return null
}

function firstFileId(doc: PDFDocument): Uint8Array {
  const id = doc.context.trailerInfo.ID
  if (id instanceof PDFArray && id.size() > 0) {
    const first = id.lookup(0)
    const bytes = asByteString(first)
    if (bytes) return bytes
  }
  return new Uint8Array()
}

function isXrefOrEncryptStream(obj: PDFObject, encryptRef: PDFRef | undefined, ref: PDFRef): boolean {
  if (encryptRef && ref.objectNumber === encryptRef.objectNumber && ref.generationNumber === encryptRef.generationNumber) {
    return true
  }
  if (obj instanceof PDFRawStream) {
    const type = obj.dict.lookup(PDFName.of('Type'))
    if (type instanceof PDFName && type.decodeText() === 'XRef') return true
  }
  return false
}

function streamCryptMethod(stream: PDFRawStream, filters: CryptFilters): CryptMethod {
  if (!filters.encryptMetadata) {
    const type = stream.dict.lookup(PDFName.of('Type'))
    if (type instanceof PDFName && type.decodeText() === 'Metadata') return 'none'
  }
  const crypt = stream.dict.lookup(PDFName.of('Filter'))
  // Crypt filter as first filter is rare; default to StmF.
  void crypt
  return filters.stm
}

async function decryptObjectGraph(
  doc: PDFDocument,
  fileKey: Uint8Array,
  filters: CryptFilters,
  mixed: boolean,
): Promise<void> {
  const encryptRef = doc.context.trailerInfo.Encrypt instanceof PDFRef ? doc.context.trailerInfo.Encrypt : undefined

  const decryptStringObj = async (obj: PDFString | PDFHexString, ref: PDFRef): Promise<PDFHexString> => {
    const raw = obj.asBytes()
    if (mixed && looksLikePlainPdfString(raw)) return PDFHexString.of(bytesToHex(raw))
    const plain = await decryptBytes(raw, fileKey, ref, filters.str)
    return PDFHexString.of(bytesToHex(plain))
  }

  const walk = async (obj: PDFObject, ref: PDFRef): Promise<PDFObject> => {
    if (obj instanceof PDFString || obj instanceof PDFHexString) {
      return decryptStringObj(obj, ref)
    }
    if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) {
        const child = obj.get(i)
        if (child instanceof PDFRef) continue
        obj.set(i, await walk(child, ref))
      }
      return obj
    }
    if (obj instanceof PDFDict) {
      for (const [key, child] of obj.entries()) {
        if (child instanceof PDFRef) continue
        obj.set(key, await walk(child, ref))
      }
      return obj
    }
    if (obj instanceof PDFRawStream) {
      await walk(obj.dict, ref)
      const method = streamCryptMethod(obj, filters)
      let contents = obj.contents
      const filter = obj.dict.lookup(PDFName.of('Filter'))
      const flate =
        (filter instanceof PDFName && filter.decodeText() === 'FlateDecode') ||
        (filter instanceof PDFArray &&
          filter.size() > 0 &&
          filter.lookup(0) instanceof PDFName &&
          (filter.lookup(0) as PDFName).decodeText() === 'FlateDecode')
      const skipMixed = mixed && flate && looksLikeZlib(contents)
      if (!skipMixed && method !== 'none') {
        contents = await decryptBytes(contents, fileKey, ref, method)
      }
      const next = PDFRawStream.of(obj.dict, contents)
      doc.context.assign(ref, next)
      return next
    }
    return obj
  }

  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (isXrefOrEncryptStream(obj, encryptRef, ref)) continue
    if (obj instanceof PDFRawStream) {
      await walk(obj, ref)
    } else {
      const next = await walk(obj, ref)
      if (next !== obj) doc.context.assign(ref, next)
    }
  }
}

function detectMixedEncryption(doc: PDFDocument): boolean {
  let zlib = 0
  let other = 0
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    const type = obj.dict.lookup(PDFName.of('Type'))
    if (type instanceof PDFName && type.decodeText() === 'XRef') continue
    const filter = obj.dict.lookup(PDFName.of('Filter'))
    const flate =
      (filter instanceof PDFName && filter.decodeText() === 'FlateDecode') ||
      (filter instanceof PDFArray &&
        filter.size() > 0 &&
        filter.lookup(0) instanceof PDFName &&
        (filter.lookup(0) as PDFName).decodeText() === 'FlateDecode')
    if (!flate) continue
    if (looksLikeZlib(obj.contents)) zlib++
    else other++
  }
  return zlib > 0 && other > 0
}

async function resolveFileKey(
  doc: PDFDocument,
  encrypt: PDFDict,
  password: string,
  filters: CryptFilters,
): Promise<Uint8Array> {
  if (filters.r >= 5 || filters.v >= 5) {
    const key = await computeFileKeyR5R6(encrypt, password, filters.r)
    if (!key) throw new PdfPasswordError()
    return key
  }

  const o = asByteString(encrypt.lookup(PDFName.of('O')))
  const u = asByteString(encrypt.lookup(PDFName.of('U')))
  if (!o || !u) throw new PdfEncryptionError('Encrypt-Dictionary unvollständig.')
  const p = asNumber(encrypt.lookup(PDFName.of('P')), 0)
  const id0 = firstFileId(doc)

  const tryUser = (pw: string): Uint8Array | null => {
    const key = computeFileKeyR2R4(pw, o, p, id0, filters.r, filters.keyLen, filters.encryptMetadata)
    return authenticateUserR2R4(key, u, id0, filters.r) ? key : null
  }

  const direct = tryUser(password)
  if (direct) return direct

  const recoveredPad = userPasswordFromOwnerR2R4(password, o, filters.r, filters.keyLen)
  const recovered = latin1FromPad(recoveredPad)
  const fromOwner = tryUser(recovered)
  if (fromOwner) return fromOwner

  throw new PdfPasswordError()
}

/**
 * Returns unencrypted PDF bytes. Empty user-password files (typical Praxis-Formulare)
 * open without a prompt. Already rewritten mixed files are repaired heuristically.
 */
export async function preparePdfBytes(bytes: ArrayBuffer, password = ''): Promise<ArrayBuffer> {
  let probe: PDFDocument
  try {
    probe = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  } catch (err) {
    throw err
  }
  if (!probe.isEncrypted) return bytes

  const encryptObj = probe.context.lookup(probe.context.trailerInfo.Encrypt)
  if (!(encryptObj instanceof PDFDict)) {
    throw new PdfEncryptionError('Verschlüsselung wird nicht unterstützt.')
  }
  const filter = asName(encryptObj.lookup(PDFName.of('Filter')))
  if (filter && filter !== 'Standard') {
    throw new PdfEncryptionError(`Verschlüsselungsfilter ${filter} wird nicht unterstützt.`)
  }

  const filters = readCryptFilters(encryptObj)
  if (filters.r >= 5 && typeof crypto === 'undefined') {
    throw new PdfEncryptionError('AES-256-PDFs brauchen WebCrypto.')
  }
  const fileKey = await resolveFileKey(probe, encryptObj, password, filters)
  const mixed = detectMixedEncryption(probe)
  await decryptObjectGraph(probe, fileKey, filters, mixed)

  const encryptRef = probe.context.trailerInfo.Encrypt
  probe.context.trailerInfo.Encrypt = undefined
  if (encryptRef instanceof PDFRef) {
    try {
      probe.context.delete(encryptRef)
    } catch {
      /* ignore */
    }
  }

  const saved = await probe.save({ useObjectStreams: false, updateFieldAppearances: false })
  // Verify encryption is gone.
  const check = await PDFDocument.load(saved, { updateMetadata: false })
  if (check.isEncrypted) {
    throw new PdfEncryptionError('PDF konnte nicht entschlüsselt werden.')
  }
  return toArrayBuffer(saved)
}

export async function loadPdfDocument(bytes: ArrayBuffer, password = ''): Promise<PDFDocument> {
  const plain = await preparePdfBytes(bytes, password)
  return PDFDocument.load(plain, { updateMetadata: false })
}
