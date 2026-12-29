/**
 * 零外部依赖的流式标准 ZIP 打包器（Store 模式，无二次压缩，适合图片/媒体文件）
 * - 采用 pull() 按需拉流 + cancel() 联动 AbortController，避免慢速连接或中途取消导致服务端内存积压
 * - 启用 UTF-8 文件名标志 (bit 11 = 0x0800)，完整兼容 Windows / macOS / iOS / Android
 */

export type ZipStreamEntry = {
  name: string
  readData: (signal: AbortSignal) => Promise<Uint8Array | null>
}

const CRC32_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i += 1) {
  let c = i
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC32_TABLE[i] = c >>> 0
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function getDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107)
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f)
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f)
  return { dosTime, dosDate }
}

type CentralDirRecord = {
  nameBytes: Uint8Array
  crc: number
  size: number
  offset: number
  dosTime: number
  dosDate: number
}

export function createZipReadableStream(entries: ZipStreamEntry[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const now = new Date()
  const { dosTime, dosDate } = getDosDateTime(now)
  const abortController = new AbortController()
  const centralRecords: CentralDirRecord[] = []
  let entryIndex = 0
  let offset = 0
  let finalized = false

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (abortController.signal.aborted || finalized) {
        return
      }

      try {
        while (entryIndex < entries.length) {
          if (abortController.signal.aborted) return

          const entry = entries[entryIndex]
          entryIndex += 1

          const data = await entry.readData(abortController.signal)
          if (abortController.signal.aborted) return
          if (!data || data.length === 0) continue

          const safeName = entry.name.replace(/^\/+/, '').replace(/\.\./g, '_')
          const nameBytes = encoder.encode(safeName)
          const fileCrc = crc32(data)
          const size = data.length

          // Local File Header (30 bytes + filename)
          const localHeader = new Uint8Array(30 + nameBytes.length)
          const lv = new DataView(localHeader.buffer)
          lv.setUint32(0, 0x04034b50, true) // Local file header signature
          lv.setUint16(4, 20, true) // Version needed to extract (2.0)
          lv.setUint16(6, 0x0800, true) // General purpose bit flag: UTF-8
          lv.setUint16(8, 0, true) // Compression method: 0 (Store)
          lv.setUint16(10, dosTime, true)
          lv.setUint16(12, dosDate, true)
          lv.setUint32(14, fileCrc, true)
          lv.setUint32(18, size, true) // Compressed size
          lv.setUint32(22, size, true) // Uncompressed size
          lv.setUint16(26, nameBytes.length, true)
          lv.setUint16(28, 0, true) // Extra field length
          localHeader.set(nameBytes, 30)

          centralRecords.push({
            nameBytes,
            crc: fileCrc,
            size,
            offset,
            dosTime,
            dosDate,
          })

          controller.enqueue(localHeader)
          controller.enqueue(data)
          offset += localHeader.length + size
          // 每次 pull 仅推入单张图片，让下游网络消费完再拉下一张，防止慢速连接内存堆积
          return
        }

        // 所有文件推完后写入 Central Directory + EOCD
        finalized = true
        const centralStart = offset
        let centralSize = 0
        for (const rec of centralRecords) {
          const cdHeader = new Uint8Array(46 + rec.nameBytes.length)
          const cv = new DataView(cdHeader.buffer)
          cv.setUint32(0, 0x02014b50, true) // Central file header signature
          cv.setUint16(4, 20, true) // Version made by
          cv.setUint16(6, 20, true) // Version needed to extract
          cv.setUint16(8, 0x0800, true) // UTF-8 flag
          cv.setUint16(10, 0, true) // Compression method: Store
          cv.setUint16(12, rec.dosTime, true)
          cv.setUint16(14, rec.dosDate, true)
          cv.setUint32(16, rec.crc, true)
          cv.setUint32(20, rec.size, true)
          cv.setUint32(24, rec.size, true)
          cv.setUint16(28, rec.nameBytes.length, true)
          cv.setUint16(30, 0, true) // Extra field length
          cv.setUint16(32, 0, true) // File comment length
          cv.setUint16(34, 0, true) // Disk number start
          cv.setUint16(36, 0, true) // Internal file attributes
          cv.setUint32(38, 0, true) // External file attributes
          cv.setUint32(42, rec.offset, true) // Relative offset of local header
          cdHeader.set(rec.nameBytes, 46)

          controller.enqueue(cdHeader)
          centralSize += cdHeader.length
        }

        // End of Central Directory Record (22 bytes)
        const eocd = new Uint8Array(22)
        const ev = new DataView(eocd.buffer)
        ev.setUint32(0, 0x06054b50, true) // EOCD signature
        ev.setUint16(4, 0, true) // Number of this disk
        ev.setUint16(6, 0, true) // Disk where central directory starts
        ev.setUint16(8, centralRecords.length, true)
        ev.setUint16(10, centralRecords.length, true)
        ev.setUint32(12, centralSize, true)
        ev.setUint32(16, centralStart, true)
        ev.setUint16(20, 0, true) // Comment length

        controller.enqueue(eocd)
        controller.close()
      } catch (error) {
        if (!abortController.signal.aborted) {
          controller.error(error)
        }
      }
    },
    cancel() {
      abortController.abort()
    },
  })
}
