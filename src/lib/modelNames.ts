export const MODEL_NAME_MAX_LENGTH = 200

export const MODEL_NAME_SPLIT_RE = /[、,，&＆/]+/

export type ModelTagLike = {
  id?: number
  name?: string | null
  slug?: string | null
  description?: string | null
  isModel?: boolean | null
  aliases?: string | readonly string[] | null
}

export type ModelAliasRegistry = {
  /** 小写主名或小写别名 -> 规范主名 */
  canonicalByKey: Map<string, string>
  /** 规范主名 -> 对应的模特标签 */
  tagByCanonical: Map<string, ModelTagLike>
  /** 规范主名 -> [主名, ...所有别名]（去重） */
  termsByCanonical: Map<string, string[]>
}

/**
 * 拆分多人模特字段或别名列表，去空白、按大小写不敏感去重，保留首次出现写法。
 */
export function splitModelNames(raw: string | null | undefined): string[] {
  if (typeof raw !== 'string') return []
  const trimmed = raw.trim()
  if (!trimmed) return []

  const seen = new Set<string>()
  const result: string[] = []
  for (const part of trimmed.split(MODEL_NAME_SPLIT_RE)) {
    const clean = part.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(clean)
  }
  return result
}

/**
 * 解析模特标签的 aliases 字段（支持顿号、逗号、斜杠等分隔符，或已拆分数组）。
 */
export function parseModelAliases(raw: string | readonly string[] | null | undefined): string[] {
  if (Array.isArray(raw)) {
    return splitModelNames(raw.join('、'))
  }
  return splitModelNames(typeof raw === 'string' ? raw : '')
}

/**
 * 将多位模特名规范拼接为「A、B、C」格式并限制总长度。
 */
export function formatModelNames(
  names: readonly string[],
  maxLength = MODEL_NAME_MAX_LENGTH,
): string {
  const flat: string[] = []
  for (const item of names) {
    flat.push(...splitModelNames(item))
  }
  const unique = splitModelNames(flat.join('、'))
  return unique.join('、').slice(0, maxLength)
}

/**
 * 基于模特标签集合构建别名归并索引（别名匹配不区分大小写）。
 */
export function buildModelAliasRegistry(tags: readonly ModelTagLike[]): ModelAliasRegistry {
  const canonicalByKey = new Map<string, string>()
  const tagByCanonical = new Map<string, ModelTagLike>()
  const termsByCanonical = new Map<string, string[]>()

  const modelTags = tags.filter((t) => Boolean(t?.isModel) && typeof t.name === 'string' && t.name.trim())

  // 第一遍先注册所有主名，确保主名优先级高于别名冲突
  for (const tag of modelTags) {
    const canonical = tag.name!.trim()
    const key = canonical.toLowerCase()
    canonicalByKey.set(key, canonical)
    if (!tagByCanonical.has(canonical)) {
      tagByCanonical.set(canonical, tag)
    }
    if (!termsByCanonical.has(canonical)) {
      termsByCanonical.set(canonical, [canonical])
    }
  }

  // 第二遍注册所有别名，归并到主名
  for (const tag of modelTags) {
    const canonical = tag.name!.trim()
    const terms = termsByCanonical.get(canonical) || [canonical]
    const termKeys = new Set(terms.map((t) => t.toLowerCase()))

    for (const alias of parseModelAliases(tag.aliases)) {
      const aliasKey = alias.toLowerCase()
      if (!canonicalByKey.has(aliasKey)) {
        canonicalByKey.set(aliasKey, canonical)
      }
      if (!termKeys.has(aliasKey)) {
        termKeys.add(aliasKey)
        terms.push(alias)
      }
    }
    termsByCanonical.set(canonical, terms)
  }

  return { canonicalByKey, tagByCanonical, termsByCanonical }
}

/**
 * 将单个模特名（或别名）归并为其主名；未命中别名表时原样返回去空白文本。
 */
export function normalizeModelName(
  name: string | null | undefined,
  registry?: ModelAliasRegistry,
): string {
  if (typeof name !== 'string') return ''
  const clean = name.trim()
  if (!clean) return ''
  if (!registry) return clean
  return registry.canonicalByKey.get(clean.toLowerCase()) || clean
}

/**
 * 拆分多人模特名并逐个归并到主名（去重、保序）。
 */
export function resolveModelNames(
  raw: string | null | undefined,
  registry?: ModelAliasRegistry,
): string[] {
  const parts = splitModelNames(raw)
  if (parts.length === 0) return []
  const seen = new Set<string>()
  const resolved: string[] = []
  for (const part of parts) {
    const canonical = normalizeModelName(part, registry)
    if (!canonical) continue
    const key = canonical.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    resolved.push(canonical)
  }
  return resolved
}

/**
 * 根据前台查询的模特名（可能是主名或别名）解析出：
 * - canonical：归并后的主名
 * - terms：用于检索/筛选的所有名称（主名 + 全部别名 + 原始查询词，去重）
 * - matchedTag：命中的模特标签（如有）
 */
export function getModelMatchTerms(
  queryName: string | null | undefined,
  registry?: ModelAliasRegistry,
): {
  canonical: string
  terms: string[]
  matchedTag?: ModelTagLike
} {
  const raw = typeof queryName === 'string' ? queryName.trim() : ''
  if (!raw) return { canonical: '', terms: [] }

  const canonical = normalizeModelName(raw, registry)
  const matchedTag = registry?.tagByCanonical.get(canonical)
  const baseTerms = registry?.termsByCanonical.get(canonical) || [canonical]

  const seen = new Set<string>()
  const terms: string[] = []
  for (const item of [...baseTerms, raw]) {
    const clean = item.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    terms.push(clean)
  }

  return { canonical, terms, matchedTag }
}
