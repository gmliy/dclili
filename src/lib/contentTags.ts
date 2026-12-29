import type { Category, Tag } from '@/payload-types'

export type DetailTagChip = {
  key: string
  label: string
  href: string
  kind: 'category' | 'tag' | 'topic'
}

const NOISE_TOKENS = new Set([
  '写真',
  '图集',
  '套图',
  '合集',
  '高清',
  '无水印',
  '内购',
  '内购无水印',
  '纯享',
  '原图',
  '全套',
  '私房',
  '精选',
])

function extractKeywordsFromTitle(title: string): string[] {
  const results: string[] = []
  const seen = new Set<string>()
  const push = (raw: string) => {
    const cleaned = raw
      .replace(/^[\s\-·•:：|｜/\\,，、\[\]【】()（）《》]+|[\s\-·•:：|｜/\\,，、\[\]【】()（）《》]+$/g, '')
      .replace(/^(?:No|Vol|NO|VOL)\.?\s*\d+[A-Za-z]?$/i, '')
      .replace(/^\d+\s*[Pp张部期集]$/i, '')
      .trim()
    if (!cleaned || cleaned.length < 2 || cleaned.length > 16) return
    if (/^\d+$/.test(cleaned)) return
    if (NOISE_TOKENS.has(cleaned)) return
    const norm = cleaned.toLowerCase()
    if (seen.has(norm)) return
    seen.add(norm)
    results.push(cleaned)
  }

  // 1. 提取方括号或圆括号中的机构/系列名（如 [XiuRen秀人网] / （语画界 Vol.1083））
  const bracketMatches = title.matchAll(/[\[\]【】()（）]([^\[\]【】()（）]{2,28})[\[\]【】()（）]/g)
  for (const m of bracketMatches) {
    const inner = (m[1] || '').trim()
    if (!inner) continue
    // 拆分机构名与期号（如 "语画界 Vol.1083" -> "语画界"）
    const parts = inner.split(/\s+/).filter(Boolean)
    for (const p of parts) {
      push(p)
    }
  }

  // 2. 去掉括号和期号后按常见分隔符切分人物名与主题词
  const stripped = title
    .replace(/[\[\]【】()（）][^\[\]【】()（）]*[\[\]【】()（）]/g, ' ')
    .replace(/(?:No|Vol)\.?\s*\d+[A-Za-z]?/gi, ' ')
    .replace(/\b\d+\s*[Pp张]\b/g, ' ')

  const segments = stripped.split(/[\s·•:：|｜/\\,，、—–-]+/).filter(Boolean)
  for (const seg of segments) {
    push(seg)
  }

  return results
}

export function buildDetailTags({
  categories,
  tags,
  seoKeywords,
  title,
  channelLabel,
  channelHref,
}: {
  categories: Category[]
  tags: Tag[]
  seoKeywords?: string | null
  title: string
  channelLabel: string
  channelHref: string
}): DetailTagChip[] {
  const chips: DetailTagChip[] = []
  const seenLabels = new Set<string>()

  const addChip = (chip: DetailTagChip) => {
    const norm = chip.label.trim().toLowerCase()
    if (!norm || seenLabels.has(norm)) return
    seenLabels.add(norm)
    chips.push(chip)
  }

  for (const cat of categories) {
    addChip({
      key: `cat-${cat.id}`,
      label: cat.name,
      href: `${channelHref}?category=${encodeURIComponent(cat.slug)}`,
      kind: 'category',
    })
  }

  for (const tag of tags) {
    addChip({
      key: `tag-${tag.id}`,
      label: tag.name,
      href: `/tags/${encodeURIComponent(tag.slug)}`,
      kind: 'tag',
    })
  }

  // 若后台填写了 seoKeywords，补充为可点击搜索标签
  if (seoKeywords?.trim()) {
    for (const kw of seoKeywords.split(/[,，、;；]+/)) {
      const trimmed = kw.trim()
      if (trimmed.length >= 2 && trimmed.length <= 16) {
        addChip({
          key: `kw-${trimmed}`,
          label: trimmed,
          href: `/search?q=${encodeURIComponent(trimmed)}`,
          kind: 'topic',
        })
      }
    }
  }

  // 若尚无实体标签，从真实标题中智能提取系列、模特与主题词，并附带频道类型标签
  if (chips.length === 0) {
    addChip({
      key: `channel-${channelLabel}`,
      label: channelLabel,
      href: channelHref,
      kind: 'category',
    })
    for (const kw of extractKeywordsFromTitle(title).slice(0, 5)) {
      addChip({
        key: `auto-${kw}`,
        label: kw,
        href: `/search?q=${encodeURIComponent(kw)}`,
        kind: 'topic',
      })
    }
  }

  return chips.slice(0, 8)
}
