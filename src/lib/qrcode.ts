/**
 * 零依赖轻量级 QR Code 矩阵生成器（支持 UTF-8 Byte 模式，ECC-L，版本 1–10，最高支持 271 字节）
 * 用于前端 Canvas 分享海报绘制可扫码二维码，无需引入外部 npm 依赖或远程二维码接口。
 */

type QrMatrix = {
  size: number
  modules: boolean[][]
}

// 版本 1..10 在 ECC-L 下的总码字数、每块数据码字数与纠错块配置
// 格式：[总数据码字, 每块EC码字, 组1块数, 组1数据码字, 组2块数, 组2数据码字]
const VERSION_SPEC_L: Record<number, [number, number, number, number, number, number]> = {
  1: [19, 7, 1, 19, 0, 0],
  2: [34, 10, 1, 34, 0, 0],
  3: [55, 15, 1, 55, 0, 0],
  4: [80, 20, 1, 80, 0, 0],
  5: [108, 26, 1, 108, 0, 0],
  6: [136, 18, 2, 68, 0, 0],
  7: [156, 20, 2, 78, 0, 0],
  8: [194, 24, 2, 97, 0, 0],
  9: [232, 30, 2, 116, 0, 0],
  10: [274, 18, 2, 68, 2, 69],
}

// 对齐图形中心坐标（版本 2..10）
const ALIGNMENT_CENTERS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
}

// GF(256) 乘法与 Reed-Solomon 纠错码生成
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(ecLen: number): number[] {
  let poly = [1]
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(poly.length + 1).fill(0)
    const factor = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], factor)
    }
    poly = next
  }
  return poly
}

function rsComputeEc(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen)
  const res = new Array<number>(ecLen).fill(0)
  for (const byte of data) {
    const factor = byte ^ res[0]
    res.shift()
    res.push(0)
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        res[j] ^= gfMul(gen[j + 1], factor)
      }
    }
  }
  return res
}

function utf8ToBytes(text: string): number[] {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(text))
  }
  const encoded = unescape(encodeURIComponent(text))
  const out: number[] = []
  for (let i = 0; i < encoded.length; i++) {
    out.push(encoded.charCodeAt(i))
  }
  return out
}

function chooseVersion(byteLen: number): number {
  for (let v = 1; v <= 10; v++) {
    const totalDataCodewords = VERSION_SPEC_L[v][0]
    const charCountBits = v <= 9 ? 8 : 16
    const maxBytes = Math.floor((totalDataCodewords * 8 - 4 - charCountBits) / 8)
    if (byteLen <= maxBytes) return v
  }
  return -1
}

function appendBits(bits: number[], value: number, length: number) {
  for (let i = length - 1; i >= 0; i--) {
    bits.push((value >>> i) & 1)
  }
}

function buildCodewords(bytes: number[], version: number): number[] {
  const [totalDataCw, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] = VERSION_SPEC_L[version]
  const bits: number[] = []
  // Byte mode indicator (0100)
  appendBits(bits, 0b0100, 4)
  appendBits(bits, bytes.length, version <= 9 ? 8 : 16)
  for (const b of bytes) {
    appendBits(bits, b, 8)
  }

  const maxBits = totalDataCw * 8
  const terminatorLen = Math.min(4, maxBits - bits.length)
  for (let i = 0; i < terminatorLen; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)

  const dataCw: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]
    dataCw.push(byte)
  }
  const padBytes = [0xec, 0x11]
  let padIdx = 0
  while (dataCw.length < totalDataCw) {
    dataCw.push(padBytes[padIdx % 2])
    padIdx++
  }

  // 分块计算 Reed-Solomon 纠错码并交错排布
  const dataBlocks: number[][] = []
  const ecBlocks: number[][] = []
  let offset = 0
  for (let i = 0; i < g1Blocks; i++) {
    const block = dataCw.slice(offset, offset + g1DataCw)
    offset += g1DataCw
    dataBlocks.push(block)
    ecBlocks.push(rsComputeEc(block, ecPerBlock))
  }
  for (let i = 0; i < g2Blocks; i++) {
    const block = dataCw.slice(offset, offset + g2DataCw)
    offset += g2DataCw
    dataBlocks.push(block)
    ecBlocks.push(rsComputeEc(block, ecPerBlock))
  }

  const result: number[] = []
  const maxDataLen = Math.max(g1DataCw, g2DataCw)
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i])
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      result.push(ec[i])
    }
  }
  return result
}

// 15-bit 格式信息（ECC-L 对应指标 01，掩码 0..7）
function computeFormatBits(mask: number): number {
  const data = (0b01 << 3) | (mask & 7)
  let rem = data << 10
  const poly = 0b10100110111
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10)
  }
  return ((data << 10) | rem) ^ 0b101010000010010
}

// 18-bit 版本信息（仅 version >= 7）
function computeVersionBits(version: number): number {
  let rem = version << 12
  const poly = 0b1111100100101
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 12)
  }
  return (version << 12) | rem
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0
    case 1:
      return r % 2 === 0
    case 2:
      return c % 3 === 0
    case 3:
      return (r + c) % 3 === 0
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default:
      return false
  }
}

function placeFormatInfo(grid: boolean[][], size: number, mask: number) {
  const bits = computeFormatBits(mask)
  // 左上角周围
  for (let i = 0; i <= 5; i++) grid[8][i] = Boolean((bits >>> (14 - i)) & 1)
  grid[8][7] = Boolean((bits >>> 8) & 1)
  grid[8][8] = Boolean((bits >>> 7) & 1)
  grid[7][8] = Boolean((bits >>> 6) & 1)
  for (let i = 0; i <= 5; i++) grid[5 - i][8] = Boolean((bits >>> (5 - i)) & 1)

  // 左下角 + 右上角
  for (let i = 0; i <= 6; i++) grid[size - 1 - i][8] = Boolean((bits >>> (14 - i)) & 1)
  for (let i = 0; i <= 7; i++) grid[8][size - 8 + i] = Boolean((bits >>> (7 - i)) & 1)
}

function evaluatePenalty(grid: boolean[][], size: number): number {
  let penalty = 0
  // 规则 1：同色连续 5 个及以上
  for (let r = 0; r < size; r++) {
    let run = 1
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        run++
        if (run === 5) penalty += 3
        else if (run > 5) penalty += 1
      } else {
        run = 1
      }
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1
    for (let r = 1; r < size; r++) {
      if (grid[r][c] === grid[r - 1][c]) {
        run++
        if (run === 5) penalty += 3
        else if (run > 5) penalty += 1
      } else {
        run = 1
      }
    }
  }
  // 规则 2：2x2 同色块
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c]
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        penalty += 3
      }
    }
  }
  // 规则 4：黑块比例偏离 50%
  let dark = 0
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) dark++
    }
  }
  const ratio = Math.abs((dark * 100) / (size * size) - 50)
  penalty += Math.floor(ratio / 5) * 10
  return penalty
}

/**
 * 将文本（通常为短链接 URL）编码为 QR Code 布尔矩阵。
 * 若输入为空或超出容量限制（>271 UTF-8 字节）返回 null。
 */
export function generateQrMatrix(text: string): QrMatrix | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const bytes = utf8ToBytes(trimmed)
  const version = chooseVersion(bytes.length)
  if (version < 1) return null

  const size = version * 4 + 17
  const baseGrid: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false))

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      baseGrid[r][c] = val
      isFunction[r][c] = true
    }
  }

  // 三个定位图形（7x7 + 1px 白边）
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr
        const c = left + dc
        if (r < 0 || r >= size || c < 0 || c >= size) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
        const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
        setFunc(r, c, inOuter && (isBorder || isCenter))
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // 对齐图形（version >= 2）
  const centers = ALIGNMENT_CENTERS[version] || []
  for (const cr of centers) {
    for (const cc of centers) {
      // 跳过与三个定位图形重叠的角落
      if (isFunction[cr][cc]) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          setFunc(cr + dr, cc + dc, dark)
        }
      }
    }
  }

  // 定时图形
  for (let i = 8; i < size - 8; i++) {
    if (!isFunction[6][i]) setFunc(6, i, i % 2 === 0)
    if (!isFunction[i][6]) setFunc(i, 6, i % 2 === 0)
  }

  // 预留格式信息区域与固定暗模块
  for (let i = 0; i <= 8; i++) {
    if (!isFunction[8][i]) setFunc(8, i, false)
    if (!isFunction[i][8]) setFunc(i, 8, false)
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunction[8][i]) setFunc(8, i, false)
    if (!isFunction[i][8]) setFunc(i, 8, false)
  }
  setFunc(size - 8, 8, true)

  // 版本信息（version >= 7）
  if (version >= 7) {
    const vBits = computeVersionBits(version)
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >>> i) & 1)
      const r = Math.floor(i / 3)
      const c = size - 11 + (i % 3)
      setFunc(r, c, bit)
      setFunc(c, r, bit)
    }
  }

  // 放置数据与纠错比特流（蛇形从右下向上下填充）
  const codewords = buildCodewords(bytes, version)
  const bitStream: boolean[] = []
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) {
      bitStream.push(Boolean((cw >>> b) & 1))
    }
  }

  let bitIdx = 0
  let upward = true
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx
        if (!isFunction[r][c]) {
          baseGrid[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx] : false
          bitIdx++
        }
      }
    }
    upward = !upward
  }

  // 选择惩罚分最低的掩码模式
  let bestMask = 0
  let bestPenalty = Number.POSITIVE_INFINITY
  let bestGrid = baseGrid

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseGrid.map((row, r) =>
      row.map((val, c) => (!isFunction[r][c] && maskCondition(mask, r, c) ? !val : val)),
    )
    placeFormatInfo(candidate, size, mask)
    const p = evaluatePenalty(candidate, size)
    if (p < bestPenalty) {
      bestPenalty = p
      bestMask = mask
      bestGrid = candidate
    }
  }

  placeFormatInfo(bestGrid, size, bestMask)
  return { size, modules: bestGrid }
}
