import type { Payload, PayloadRequest } from 'payload'

type MediaAccessLevel = 'public' | 'login' | 'vip'

const LEVEL_RANK: Record<MediaAccessLevel, number> = {
  public: 0,
  login: 1,
  vip: 2,
}

export function normalizeAccessLevel(raw: unknown): MediaAccessLevel {
  if (raw === 'vip' || raw === 'login') return raw
  return 'public'
}

/**
 * 递归提取 Lexical 富文本中引用的媒体库 (media) ID 列表
 */
export function extractLexicalMediaIds(node: unknown, out = new Set<number>()): Set<number> {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) {
      extractLexicalMediaIds(item, out)
    }
    return out
  }

  const record = node as Record<string, unknown>
  if (record.type === 'upload' && record.relationTo === 'media') {
    const val = record.value
    if (typeof val === 'number' && Number.isFinite(val)) {
      out.add(val)
    } else if (val && typeof val === 'object' && 'id' in val) {
      const id = Number((val as { id?: unknown }).id)
      if (Number.isFinite(id) && id > 0) out.add(id)
    }
  }

  for (const child of Object.values(record)) {
    if (child && typeof child === 'object') {
      extractLexicalMediaIds(child, out)
    }
  }

  return out
}

/**
 * 逐页流式遍历文档：每批仅驻留 100 条（含 Lexical 正文或图集列表），
 * 处理完立刻释放，防止内容增多后编辑/发布图集或文章时引发内存峰值飙升。
 */
async function forEachDocsPage<T>(
  payload: Payload,
  collection: 'galleries' | 'articles',
  where: Record<string, unknown>,
  select: Record<string, boolean>,
  onPage: (docs: T[]) => void,
  req?: PayloadRequest,
): Promise<void> {
  let page = 1
  const pageSize = 100

  while (true) {
    const res = await payload.find({
      collection,
      where: where as never,
      limit: pageSize,
      page,
      depth: 0,
      select: select as never,
      overrideAccess: true,
      ...(req ? { req } : {}),
    })
    if (res.docs.length > 0) {
      onPage(res.docs as T[])
    }
    if (!res.hasNextPage || page >= 100) break
    page += 1
  }
}

export function extractMediaId(val: unknown): number | null {
  if (typeof val === 'number' && Number.isInteger(val) && val > 0) return val
  if (val && typeof val === 'object' && 'id' in val) {
    const id = Number((val as { id?: unknown }).id)
    if (Number.isInteger(id) && id > 0) return id
  }
  return null
}

/**
 * 同步媒体文件访问权限：
 * - 需要提升为 login/vip 的媒体文件直接升级（但不会把已被更高权限内容保护的文件降级）；
 * - 需要恢复为 public 的媒体文件，先检查是否仍被其他已发布的 vip/login 图集或文章正文引用，避免共享图片权限被意外降级泄露；
 * - 当图集或文章从「已发布」撤回为「草稿」时（传入 privateMediaIds），若媒体不再被任何其他已发布内容、专题封面或用户头像引用，自动收紧为 private。
 */
export async function syncMediaAccessLevels(params: {
  payload: Payload
  req?: PayloadRequest
  protectedMediaIds: Iterable<number>
  protectedLevel: MediaAccessLevel
  publicMediaIds: Iterable<number>
  privateMediaIds?: Iterable<number>
  excludeCollection?: 'galleries' | 'articles' | 'videos'
  excludeDocId?: number | string
}): Promise<void> {
  const { payload, req, protectedLevel, excludeCollection, excludeDocId } = params
  const publicSet = new Set<number>(params.publicMediaIds)
  const protectedSet = new Set<number>(params.protectedMediaIds)
  const privateSet = new Set<number>(params.privateMediaIds ?? [])

  // 同一文档内，明确标记为 public（封面/免费预览图）的优先保留公开
  for (const id of publicSet) {
    protectedSet.delete(id)
    privateSet.delete(id)
  }
  for (const id of protectedSet) {
    privateSet.delete(id)
  }

  const candidateIds = Array.from(new Set<number>([...protectedSet, ...publicSet, ...privateSet]))
  if (candidateIds.length === 0) return

  // 记录每个候选媒体在全站已发布内容中所需的最高权限等级
  const requiredRank = new Map<number, MediaAccessLevel>()
  for (const id of protectedSet) {
    requiredRank.set(id, protectedLevel)
  }

  const referencedByOtherPublished = new Set<number>()

  try {
    const hasPrivateCandidates = privateSet.size > 0
    const galleryWhere = hasPrivateCandidates
      ? { status: { equals: 'published' } }
      : { and: [{ status: { equals: 'published' } }, { accessLevel: { in: ['login', 'vip'] } }] }
    const articleWhere = hasPrivateCandidates
      ? { status: { equals: 'published' } }
      : { and: [{ status: { equals: 'published' } }, { accessLevel: { in: ['login', 'vip'] } }] }

    const [otherVideosRes, otherSeriesRes, otherUsersRes, siteSettings] = await Promise.all([
      hasPrivateCandidates
        ? payload.find({
            collection: 'videos',
            where: {
              and: [
                { status: { equals: 'published' } },
                { coverImage: { in: Array.from(privateSet) } },
                ...(excludeCollection === 'videos' && excludeDocId !== undefined
                  ? [{ id: { not_equals: excludeDocId } }]
                  : []),
              ],
            },
            limit: Math.max(privateSet.size * 10, 500),
            pagination: false,
            depth: 0,
            select: { coverImage: true } as never,
            overrideAccess: true,
            ...(req ? { req } : {}),
          })
        : Promise.resolve({ docs: [] }),
      hasPrivateCandidates
        ? payload.find({
            collection: 'series',
            where: {
              and: [
                { status: { equals: 'published' } },
                { coverImage: { in: Array.from(privateSet) } },
              ],
            },
            limit: Math.max(privateSet.size * 10, 500),
            pagination: false,
            depth: 0,
            select: { coverImage: true } as never,
            overrideAccess: true,
            ...(req ? { req } : {}),
          })
        : Promise.resolve({ docs: [] }),
      hasPrivateCandidates
        ? payload.find({
            collection: 'users',
            where: { avatar: { in: Array.from(privateSet) } },
            limit: Math.max(privateSet.size * 10, 500),
            pagination: false,
            depth: 0,
            select: { avatar: true } as never,
            overrideAccess: true,
            ...(req ? { req } : {}),
          })
        : Promise.resolve({ docs: [] }),
      hasPrivateCandidates
        ? payload
            .findGlobal({
              slug: 'site-settings',
              depth: 0,
              overrideAccess: true,
              ...(req ? { req } : {}),
            })
            .catch(() => null)
        : Promise.resolve(null),
    ])

    const candidateLookup = new Set(candidateIds)
    const upgradeRank = (mediaId: number, level: MediaAccessLevel) => {
      if (!candidateLookup.has(mediaId)) return
      const cur = requiredRank.get(mediaId) ?? 'public'
      if (LEVEL_RANK[level] > LEVEL_RANK[cur]) {
        requiredRank.set(mediaId, level)
      }
    }

    for (const v of otherVideosRes.docs as Array<{ coverImage?: unknown }>) {
      const coverId = extractMediaId(v.coverImage)
      if (coverId && privateSet.has(coverId)) {
        referencedByOtherPublished.add(coverId)
      }
    }

    for (const s of otherSeriesRes.docs as Array<{ coverImage?: unknown }>) {
      const coverId = extractMediaId(s.coverImage)
      if (coverId && privateSet.has(coverId)) {
        referencedByOtherPublished.add(coverId)
      }
    }

    for (const u of otherUsersRes.docs as Array<{ avatar?: unknown }>) {
      const avatarId = extractMediaId(u.avatar)
      if (avatarId && privateSet.has(avatarId)) {
        referencedByOtherPublished.add(avatarId)
      }
    }

    if (siteSettings && typeof siteSettings === 'object') {
      const settingsObj = siteSettings as {
        seoDefaultImage?: unknown
        heroBanners?: Array<{ image?: unknown }> | null
      }
      const seoImgId = extractMediaId(settingsObj.seoDefaultImage)
      if (seoImgId && privateSet.has(seoImgId)) {
        referencedByOtherPublished.add(seoImgId)
      }
      if (Array.isArray(settingsObj.heroBanners)) {
        for (const banner of settingsObj.heroBanners) {
          const bannerId = extractMediaId(banner?.image)
          if (bannerId && privateSet.has(bannerId)) {
            referencedByOtherPublished.add(bannerId)
          }
        }
      }
    }

    // 若本次仅将媒体升级到最高权限 vip 且无降级/私有化候选，则无需全库扫描其他内容
    const needCrossDocScan =
      hasPrivateCandidates || publicSet.size > 0 || (protectedSet.size > 0 && protectedLevel !== 'vip')

    if (needCrossDocScan) {
      await Promise.all([
        forEachDocsPage<{
          id: number
          accessLevel?: string | null
          freePreviewCount?: number | null
          coverImage?: number | { id?: number } | null
          images?: Array<{ image?: number | { id?: number } | null }> | null
        }>(
          payload,
          'galleries',
          galleryWhere,
          { accessLevel: true, freePreviewCount: true, coverImage: true, images: true },
          (docs) => {
            for (const g of docs) {
              if (excludeCollection === 'galleries' && String(g.id) === String(excludeDocId)) continue
              const level = normalizeAccessLevel(g.accessLevel)
              const previewLimit = Math.max(0, Number(g.freePreviewCount ?? 2))
              const coverId = extractMediaId(g.coverImage)
              if (coverId && privateSet.has(coverId)) {
                referencedByOtherPublished.add(coverId)
              }
              const rawImages = Array.isArray(g.images) ? g.images : []
              rawImages.forEach((entry, idx) => {
                const mediaId = extractMediaId(entry?.image)
                if (!mediaId) return
                if (privateSet.has(mediaId)) {
                  referencedByOtherPublished.add(mediaId)
                }
                if (level !== 'public' && idx >= previewLimit && mediaId !== coverId) {
                  upgradeRank(mediaId, level)
                }
              })
            }
          },
          req,
        ),
        forEachDocsPage<{
          id: number
          accessLevel?: string | null
          coverImage?: number | { id?: number } | null
          content?: unknown
        }>(
          payload,
          'articles',
          articleWhere,
          { accessLevel: true, coverImage: true, content: true },
          (docs) => {
            for (const a of docs) {
              if (excludeCollection === 'articles' && String(a.id) === String(excludeDocId)) continue
              const level = normalizeAccessLevel(a.accessLevel)
              const coverId = extractMediaId(a.coverImage)
              if (coverId && privateSet.has(coverId)) {
                referencedByOtherPublished.add(coverId)
              }
              const embeddedIds = extractLexicalMediaIds(a.content)
              for (const mediaId of embeddedIds) {
                if (privateSet.has(mediaId)) {
                  referencedByOtherPublished.add(mediaId)
                }
                if (level !== 'public' && mediaId !== coverId) {
                  upgradeRank(mediaId, level)
                }
              }
            }
          },
          req,
        ),
      ])
    }

    const byLevel: Record<MediaAccessLevel | 'private', number[]> = {
      public: [],
      login: [],
      vip: [],
      private: [],
    }
    for (const id of candidateIds) {
      if (privateSet.has(id) && !referencedByOtherPublished.has(id)) {
        byLevel.private.push(id)
        continue
      }
      const targetLevel = requiredRank.get(id) ?? 'public'
      byLevel[targetLevel].push(id)
    }

    for (const level of ['private', 'vip', 'login', 'public'] as const) {
      if (byLevel[level].length > 0) {
        await payload.update({
          collection: 'media',
          where: { id: { in: byLevel[level] } },
          data: { accessLevel: level },
          overrideAccess: true,
          ...(req ? { req } : {}),
        })
      }
    }
  } catch (err) {
    console.error('[mediaAccess] sync failed:', err)
  }
}
