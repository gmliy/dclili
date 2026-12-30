import type { FieldHook } from 'payload'

/**
 * 将标题或名称转换为 URL 友好的 slug，支持中英文混合。
 */
export function toSlug(input: string): string {
  const normalized = input
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

  if (normalized.length > 0) {
    return normalized
  }

  return `item-${Date.now().toString(36)}`
}

export function formatSlug(fallbackField: string): FieldHook {
  return async ({ value, originalDoc, data, operation, req, collection }) => {
    let candidate = ''
    if (typeof value === 'string' && value.trim().length > 0) {
      candidate = toSlug(value)
    } else {
      const fallbackData = data?.[fallbackField] ?? originalDoc?.[fallbackField]
      if (typeof fallbackData === 'string' && fallbackData.trim().length > 0) {
        candidate = toSlug(fallbackData)
      }
    }

    if (!candidate) return value

    // 新建内容且自动生成 slug 时，检测是否已存在重名 slug，冲突则自动追加短后缀避免唯一键报错
    if (operation === 'create' && collection?.slug && req?.payload) {
      try {
        const existing = await req.payload.find({
          collection: collection.slug as never,
          where: { slug: { equals: candidate } },
          limit: 1,
          pagination: false,
          depth: 0,
          select: { id: true } as never,
          overrideAccess: true,
        })
        if (existing.docs.length > 0) {
          const suffix = Math.random().toString(36).slice(2, 6)
          return `${candidate}-${suffix}`
        }
      } catch {
        // 忽略预检异常，交给数据库唯一约束兜底
      }
    }

    return candidate
  }
}
