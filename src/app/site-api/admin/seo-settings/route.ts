import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { resolveUmamiConfig } from '@/lib/analyticsConfig'
import { recordAdminAudit } from '@/lib/auditLog'
import { getCurrentUser, getMediaUrl, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateSiteSettingsCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Media, SiteSetting } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export type SeoMediaPreview = {
  id: number
  url: string
  filename: string
  alt: string
  width: number | null
  height: number | null
}

function serializeMedia(raw: unknown): SeoMediaPreview | null {
  if (!raw || typeof raw !== 'object') return null
  const media = raw as Partial<Media>
  const id = Number(media.id)
  if (!Number.isInteger(id) || id <= 0) return null
  const url = getMediaUrl(media as Media) || (typeof media.url === 'string' ? media.url : '')
  return {
    id,
    url,
    filename: typeof media.filename === 'string' ? media.filename : `#${id}`,
    alt: typeof media.alt === 'string' ? media.alt : '',
    width: typeof media.width === 'number' ? media.width : null,
    height: typeof media.height === 'number' ? media.height : null,
  }
}

function extractSeoPayload(doc: Partial<SiteSetting>) {
  const umami = resolveUmamiConfig(doc.umamiScriptUrl, doc.umamiWebsiteId)
  const rawImg = doc.seoDefaultImage
  const seoDefaultImageId =
    rawImg && typeof rawImg === 'object' && 'id' in rawImg
      ? Number((rawImg as { id?: unknown }).id) || null
      : typeof rawImg === 'number' && Number.isInteger(rawImg) && rawImg > 0
        ? rawImg
        : null

  return {
    seoHomeTitle: doc.seoHomeTitle || '',
    seoPhotosTitle: doc.seoPhotosTitle || '',
    seoPhotosDescription: doc.seoPhotosDescription || '',
    seoVideosTitle: doc.seoVideosTitle || '',
    seoVideosDescription: doc.seoVideosDescription || '',
    seoArticlesTitle: doc.seoArticlesTitle || '',
    seoArticlesDescription: doc.seoArticlesDescription || '',
    seoSeriesTitle: doc.seoSeriesTitle || '',
    seoSeriesDescription: doc.seoSeriesDescription || '',
    photosLabel: doc.photosLabel || '',
    videosLabel: doc.videosLabel || '',
    articlesLabel: doc.articlesLabel || '',
    seoDefaultImage: seoDefaultImageId,
    seoDefaultImagePreview: serializeMedia(rawImg),
    seoDefaultDescription: doc.seoDefaultDescription || '',
    seoTitleSuffix: doc.seoTitleSuffix || '',
    seoNoindex: doc.seoNoindex === true,
    seoDefaultKeywords: doc.seoDefaultKeywords || '',
    googleSiteVerification: doc.googleSiteVerification || '',
    bingSiteVerification: doc.bingSiteVerification || '',
    baiduSiteVerification: doc.baiduSiteVerification || '',
    yandexSiteVerification: doc.yandexSiteVerification || '',
    indexNowKey: doc.indexNowKey || '',
    twitterHandle: doc.twitterHandle || '',
    telegramChannel: doc.telegramChannel || '',
    instagramUrl: doc.instagramUrl || '',
    socialOtherUrls: doc.socialOtherUrls || '',
    umamiScriptUrl: umami.scriptUrl || doc.umamiScriptUrl || '',
    umamiWebsiteId: umami.websiteId || doc.umamiWebsiteId || '',
    googleAnalyticsId: doc.googleAnalyticsId || '',
    cloudflareBeaconToken: doc.cloudflareBeaconToken || '',
    clarityProjectId: doc.clarityProjectId || '',
    baiduTongjiId: doc.baiduTongjiId || '',
    customRobotsTxt: doc.customRobotsTxt || '',
    customHeadCode: doc.customHeadCode || '',
    customBodyEndCode: doc.customBodyEndCode || '',
  }
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可访问' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:seo-settings:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const payload = await getPayloadClient()
    const doc = (await payload.findGlobal({
      slug: 'site-settings',
      depth: 1,
      overrideAccess: true,
    })) as Partial<SiteSetting>

    return NextResponse.json(
      {
        ok: true,
        data: extractSeoPayload(doc),
      },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/seo-settings GET] error:', err)
    return NextResponse.json({ error: '读取 SEO 设置失败' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可修改 SEO 设置' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:seo-settings:post', {
    limit: 40,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: PRIVATE_NO_STORE })
    }

    const body = rawBody as Record<string, unknown>
    const cleanStr = (v: unknown, maxLen: number) =>
      typeof v === 'string' ? v.trim().slice(0, maxLen) : ''

    let seoDefaultImage: number | null = null
    if (body.seoDefaultImage !== null && body.seoDefaultImage !== undefined && body.seoDefaultImage !== '') {
      const parsedId = Number(body.seoDefaultImage)
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        return NextResponse.json({ error: '默认社交分享封面图 ID 无效' }, { status: 400, headers: PRIVATE_NO_STORE })
      }
      seoDefaultImage = parsedId
    }

    const seoHomeTitle = cleanStr(body.seoHomeTitle, 160)
    const seoPhotosTitle = cleanStr(body.seoPhotosTitle, 160)
    const seoPhotosDescription = cleanStr(body.seoPhotosDescription, 500)
    const seoVideosTitle = cleanStr(body.seoVideosTitle, 160)
    const seoVideosDescription = cleanStr(body.seoVideosDescription, 500)
    const seoArticlesTitle = cleanStr(body.seoArticlesTitle, 160)
    const seoArticlesDescription = cleanStr(body.seoArticlesDescription, 500)
    const seoSeriesTitle = cleanStr(body.seoSeriesTitle, 160)
    const seoSeriesDescription = cleanStr(body.seoSeriesDescription, 500)
    const photosLabel = cleanStr(body.photosLabel, 24)
    const videosLabel = cleanStr(body.videosLabel, 24)
    const articlesLabel = cleanStr(body.articlesLabel, 24)
    const seoDefaultDescription = cleanStr(body.seoDefaultDescription, 500)
    // 保留标题后缀前导空格（例如 " - DCLILI"），仅当全为空白时置空
    const rawTitleSuffix = typeof body.seoTitleSuffix === 'string' ? body.seoTitleSuffix.slice(0, 80) : ''
    const seoTitleSuffix = rawTitleSuffix.trim().length > 0 ? rawTitleSuffix.replace(/\s+$/, '') : ''
    const seoNoindex = body.seoNoindex === true
    const seoDefaultKeywords = cleanStr(body.seoDefaultKeywords, 300)

    const googleSiteVerification = cleanStr(body.googleSiteVerification, 128)
    const bingSiteVerification = cleanStr(body.bingSiteVerification, 128)
    const baiduSiteVerification = cleanStr(body.baiduSiteVerification, 128)
    const yandexSiteVerification = cleanStr(body.yandexSiteVerification, 128)

    const indexNowKey = cleanStr(body.indexNowKey, 128)
    if (indexNowKey && !/^[A-Za-z0-9-]{8,128}$/.test(indexNowKey)) {
      return NextResponse.json(
        { error: 'IndexNow 密钥须为 8~128 位字母、数字或连字符' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const twitterHandle = cleanStr(body.twitterHandle, 120)
    const telegramChannel = cleanStr(body.telegramChannel, 120)
    const instagramUrl = cleanStr(body.instagramUrl, 200)
    const socialOtherUrls = cleanStr(body.socialOtherUrls, 600)

    const rawUmamiScriptUrl = cleanStr(body.umamiScriptUrl, 500)
    const rawUmamiWebsiteId = cleanStr(body.umamiWebsiteId, 80)
    const resolvedUmami = resolveUmamiConfig(rawUmamiScriptUrl, rawUmamiWebsiteId)
    if (rawUmamiScriptUrl && !resolvedUmami.scriptUrl) {
      return NextResponse.json(
        { error: 'Umami 脚本地址须为有效的 http(s) URL（或完整的 Umami <script> 嵌入代码）' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }
    const umamiScriptUrl = resolvedUmami.scriptUrl || ''
    const umamiWebsiteId = resolvedUmami.websiteId || rawUmamiWebsiteId

    const googleAnalyticsId = cleanStr(body.googleAnalyticsId, 40)
    if (googleAnalyticsId && !/^[A-Za-z0-9_-]{4,40}$/.test(googleAnalyticsId)) {
      return NextResponse.json(
        { error: 'GA4 衡量 ID 格式无效（例如 G-XXXXXXXXXX）' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const cloudflareBeaconToken = cleanStr(body.cloudflareBeaconToken, 64)
    const clarityProjectId = cleanStr(body.clarityProjectId, 32)
    if (clarityProjectId && !/^[A-Za-z0-9]{6,32}$/.test(clarityProjectId)) {
      return NextResponse.json(
        { error: 'Microsoft Clarity 项目 ID 格式无效' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const baiduTongjiId = cleanStr(body.baiduTongjiId, 64)
    if (baiduTongjiId && !/^[A-Fa-f0-9]{16,64}$/.test(baiduTongjiId)) {
      return NextResponse.json(
        { error: '百度统计站点 ID 须为 16~64 位十六进制字符' },
        { status: 400, headers: PRIVATE_NO_STORE },
      )
    }

    const customRobotsTxt = typeof body.customRobotsTxt === 'string' ? body.customRobotsTxt.trim().slice(0, 8000) : ''
    const customHeadCode = typeof body.customHeadCode === 'string' ? body.customHeadCode.trim().slice(0, 20000) : ''
    const customBodyEndCode =
      typeof body.customBodyEndCode === 'string' ? body.customBodyEndCode.trim().slice(0, 20000) : ''

    const payload = await getPayloadClient()

    // 若指定了封面图 ID，校验媒体记录存在
    if (seoDefaultImage !== null) {
      const mediaExists = await payload
        .findByID({
          collection: 'media',
          id: seoDefaultImage,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => null)
      if (!mediaExists) {
        return NextResponse.json(
          { error: '所选默认社交分享封面图不存在或已被删除' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }
    }

    const prevDoc = (await payload.findGlobal({
      slug: 'site-settings',
      depth: 0,
      overrideAccess: true,
    })) as Partial<SiteSetting>

    // 仅更新 SEO / 频道展示名与 SEO / 社媒 / 统计 / 自定义代码字段，绝不触碰站点基础信息、维护模式或导航配置
    const nextSeoOnlyData = {
      seoHomeTitle,
      seoPhotosTitle,
      seoPhotosDescription,
      seoVideosTitle,
      seoVideosDescription,
      seoArticlesTitle,
      seoArticlesDescription,
      seoSeriesTitle,
      seoSeriesDescription,
      photosLabel,
      videosLabel,
      articlesLabel,
      seoDefaultImage,
      seoDefaultDescription,
      seoTitleSuffix,
      seoNoindex,
      seoDefaultKeywords,
      googleSiteVerification,
      bingSiteVerification,
      baiduSiteVerification,
      yandexSiteVerification,
      indexNowKey,
      twitterHandle,
      telegramChannel,
      instagramUrl,
      socialOtherUrls,
      umamiScriptUrl,
      umamiWebsiteId,
      googleAnalyticsId,
      cloudflareBeaconToken,
      clarityProjectId,
      baiduTongjiId,
      customRobotsTxt,
      customHeadCode,
      customBodyEndCode,
    }

    const changes: Record<string, { before: unknown; after: unknown }> = {}
    for (const [k, v] of Object.entries(nextSeoOnlyData)) {
      const prevRaw = (prevDoc as Record<string, unknown>)[k]
      const prevNorm =
        k === 'seoDefaultImage'
          ? prevRaw && typeof prevRaw === 'object' && 'id' in prevRaw
            ? (prevRaw as { id: number }).id
            : (prevRaw ?? null)
          : (prevRaw ?? '')
      if (String(prevNorm ?? '') !== String(v ?? '')) {
        changes[k] = {
          before: k === 'indexNowKey' && prevNorm ? '已配置' : prevNorm,
          after: k === 'indexNowKey' && v ? '已更新（脱敏）' : v,
        }
      }
    }

    const updated = (await payload.updateGlobal({
      slug: 'site-settings',
      data: nextSeoOnlyData as never,
      depth: 1,
      context: { allowSeoFieldsUpdate: true },
      overrideAccess: true,
    })) as Partial<SiteSetting>

    invalidateSiteSettingsCache()
    try {
      revalidatePath('/', 'layout')
      revalidatePath('/photos')
      revalidatePath('/videos')
      revalidatePath('/articles')
      revalidatePath('/series')
      revalidatePath('/robots.txt')
      revalidatePath('/sitemap.xml')
    } catch {
      // ignore outside Next.js request lifecycle
    }

    await recordAdminAudit({
      payload,
      operator: user,
      action: 'seo_config_update',
      targetType: 'site-settings',
      targetCount: Math.max(1, Object.keys(changes).length),
      summary: `更新 SEO 设置（${Object.keys(changes).length} 项变更）`,
      details: Object.keys(changes).length > 0 ? { changes } : undefined,
    })

    return NextResponse.json(
      {
        ok: true,
        message: 'SEO 设置已保存并立即生效',
        data: extractSeoPayload(updated),
      },
      { headers: PRIVATE_NO_STORE },
    )
  } catch (err) {
    console.error('[admin/seo-settings POST] error:', err)
    return NextResponse.json({ error: '保存 SEO 设置失败，请稍后重试' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
