import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { resolveUmamiConfig } from '@/lib/analyticsConfig'
import { recordAdminAudit } from '@/lib/auditLog'
import { notifyIndexNow } from '@/lib/indexNow'
import { getEffectiveEmailConfig } from '@/lib/integrations'
import { getCurrentUser, getPayloadClient, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateSiteSettingsCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest, sanitizeHref } from '@/lib/security'
import type { SiteSetting } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

const VALID_TONES = ['default', 'vip', 'warning'] as const
type AnnouncementTone = (typeof VALID_TONES)[number]

function isPublicProductionDomain(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
      return false
    }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      return false
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function revalidateSiteSettingsLayout() {
  try {
    revalidatePath('/', 'layout')
  } catch {
    // Ignore outside request context
  }
}

function buildSeoHealth(settings: Partial<SiteSetting>, serverUrl: string) {
  const umami = resolveUmamiConfig(settings.umamiScriptUrl, settings.umamiWebsiteId)
  return {
    serverUrl,
    isPublicDomain: isPublicProductionDomain(serverUrl),
    hasDefaultOgImage: Boolean(settings.seoDefaultImage),
    hasDefaultKeywords: Boolean(settings.seoDefaultKeywords?.trim()),
    hasIndexNowKey: Boolean(
      settings.indexNowKey?.trim() && /^[A-Za-z0-9-]{8,128}$/.test(settings.indexNowKey.trim()),
    ),
    verifications: {
      google: Boolean(settings.googleSiteVerification?.trim()),
      bing: Boolean(settings.bingSiteVerification?.trim()),
      baidu: Boolean(settings.baiduSiteVerification?.trim()),
      yandex: Boolean(settings.yandexSiteVerification?.trim()),
    },
    socials: {
      twitter: Boolean(settings.twitterHandle?.trim()),
      telegram: Boolean(settings.telegramChannel?.trim()),
      instagram: Boolean(settings.instagramUrl?.trim()),
      other: Boolean(settings.socialOtherUrls?.trim()),
    },
    analytics: {
      ga4: Boolean(settings.googleAnalyticsId?.trim()),
      umami: Boolean(umami.scriptUrl && umami.websiteId),
      clarity: Boolean(settings.clarityProjectId?.trim()),
      baidu: Boolean(settings.baiduTongjiId?.trim()),
      cloudflare: Boolean(settings.cloudflareBeaconToken?.trim()),
    },
  }
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可读取站点公告配置' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:site-config:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const [settings, emailCfg] = await Promise.all([getSiteSettings(), getEffectiveEmailConfig()])
    const serverUrl = getServerUrl()
    const seoHealth = buildSeoHealth(settings, serverUrl)
    const umami = resolveUmamiConfig(settings.umamiScriptUrl, settings.umamiWebsiteId)

    return NextResponse.json(
      {
        ok: true,
        basicConfig: {
          siteName: settings.siteName || 'DCLILI',
          logoText: settings.logoText || 'DC',
          siteTagline: settings.siteTagline || '',
          footerText: settings.footerText || '',
          allowRegistration: settings.allowRegistration !== false,
          requireEmailVerification: emailCfg.configured ? settings.requireEmailVerification === true : false,
          commentRequireApproval: settings.commentRequireApproval === true,
          emailConfigured: emailCfg.configured,
          emailProvider: emailCfg.provider,
        },
        announcementEnabled: settings.announcementEnabled !== false,
        announcement: settings.announcement || '',
        announcementLink: settings.announcementLink || '',
        announcementTone: (settings.announcementTone as AnnouncementTone) || 'default',
        announcementExpiresAt: settings.announcementExpiresAt || '',
        hotSearchKeywords: settings.hotSearchKeywords || '',
        seoConfig: {
          seoDefaultKeywords: settings.seoDefaultKeywords || '',
          indexNowKey: settings.indexNowKey || '',
          googleSiteVerification: settings.googleSiteVerification || '',
          bingSiteVerification: settings.bingSiteVerification || '',
          baiduSiteVerification: settings.baiduSiteVerification || '',
          yandexSiteVerification: settings.yandexSiteVerification || '',
          twitterHandle: settings.twitterHandle || '',
          telegramChannel: settings.telegramChannel || '',
          instagramUrl: settings.instagramUrl || '',
          socialOtherUrls: settings.socialOtherUrls || '',
          googleAnalyticsId: settings.googleAnalyticsId || '',
          umamiScriptUrl: umami.scriptUrl || settings.umamiScriptUrl || '',
          umamiWebsiteId: umami.websiteId || settings.umamiWebsiteId || '',
          clarityProjectId: settings.clarityProjectId || '',
          baiduTongjiId: settings.baiduTongjiId || '',
          cloudflareBeaconToken: settings.cloudflareBeaconToken || '',
        },
        seoHealth,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[admin/site-config GET] error:', err)
    return NextResponse.json({ error: '读取站点配置失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可修改站点公告配置' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:site-config', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }

    const body = rawBody as {
      action?: string
      siteName?: string
      logoText?: string
      siteTagline?: string
      footerText?: string
      allowRegistration?: boolean
      requireEmailVerification?: boolean
      commentRequireApproval?: boolean
      announcementEnabled?: boolean
      announcement?: string
      announcementLink?: string
      announcementTone?: AnnouncementTone
      announcementExpiresAt?: string | null
      hotSearchKeywords?: string
      seoDefaultKeywords?: string
      indexNowKey?: string
      googleSiteVerification?: string
      bingSiteVerification?: string
      baiduSiteVerification?: string
      yandexSiteVerification?: string
      twitterHandle?: string
      telegramChannel?: string
      instagramUrl?: string
      socialOtherUrls?: string
      googleAnalyticsId?: string
      umamiScriptUrl?: string
      umamiWebsiteId?: string
      clarityProjectId?: string
      baiduTongjiId?: string
      cloudflareBeaconToken?: string
    }

    if (body.action === 'update_basic') {
      const siteName = typeof body.siteName === 'string' ? body.siteName.trim().slice(0, 60) : ''
      const logoText = typeof body.logoText === 'string' ? body.logoText.trim().slice(0, 4) : ''
      const siteTagline = typeof body.siteTagline === 'string' ? body.siteTagline.trim().slice(0, 180) : ''
      const footerText = typeof body.footerText === 'string' ? body.footerText.trim().slice(0, 200) : ''
      const allowRegistration = body.allowRegistration !== false
      const requireEmailVerification = body.requireEmailVerification === true
      const commentRequireApproval = body.commentRequireApproval === true

      if (!siteName) {
        return NextResponse.json({ error: '站点名称不能为空' }, { status: 400, headers: ADMIN_NO_STORE_HEADERS })
      }

      const emailCfg = await getEffectiveEmailConfig()
      if (requireEmailVerification && !emailCfg.configured) {
        return NextResponse.json(
          { error: '请先在「服务集成」配置并测通 SMTP / Resend 发信服务，再开启注册邮箱验证' },
          { status: 400, headers: ADMIN_NO_STORE_HEADERS },
        )
      }

      const payload = await getPayloadClient()
      const prevSettings = await getSiteSettings()
      const nextBasic = {
        siteName,
        logoText: logoText || 'DC',
        siteTagline,
        footerText,
        allowRegistration,
        requireEmailVerification,
        commentRequireApproval,
      }
      const basicChanges: Record<string, { before: unknown; after: unknown }> = {}
      for (const [k, v] of Object.entries(nextBasic)) {
        const prevVal = (prevSettings as unknown as Record<string, unknown>)[k] ?? ''
        if (String(prevVal) !== String(v)) {
          basicChanges[k] = { before: prevVal, after: v }
        }
      }
      await payload.updateGlobal({
        slug: 'site-settings',
        data: nextBasic as never,
        overrideAccess: true,
      })

      invalidateSiteSettingsCache()
      revalidateSiteSettingsLayout()
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'site_config_update',
        targetType: 'site-settings',
        targetCount: Math.max(1, Object.keys(basicChanges).length),
        summary: `更新站点基础与安全配置（注册:${allowRegistration ? '开' : '关'} / 邮箱验证:${requireEmailVerification ? '开' : '关'} / 评论审核:${commentRequireApproval ? '开' : '关'}）`,
        details: Object.keys(basicChanges).length > 0 ? { changes: basicChanges } : undefined,
      })

      return NextResponse.json(
        {
          ok: true,
          message: '站点基础信息与注册安全设置已保存并立即生效',
          basicConfig: {
            siteName,
            logoText: logoText || 'DC',
            siteTagline,
            footerText,
            allowRegistration,
            requireEmailVerification,
            commentRequireApproval,
            emailConfigured: emailCfg.configured,
            emailProvider: emailCfg.provider,
          },
        },
        { headers: ADMIN_NO_STORE_HEADERS },
      )
    }

    if (body.action === 'test_indexnow') {
      const payload = await getPayloadClient()
      const res = await notifyIndexNow(['/'], payload)
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'indexnow_test',
        targetType: 'site-settings',
        targetCount: res.pushed,
        summary:
          res.pushed > 0
            ? '手动测试 IndexNow 推送首页成功'
            : `手动测试 IndexNow 推送跳过/失败（${res.skipped || 'unknown'}）`,
      })
      if (res.pushed > 0) {
        return NextResponse.json({
          ok: true,
          pushed: res.pushed,
          message: 'IndexNow 推送成功：已将站点首页通知至 Bing / Yandex / DuckDuckGo',
        })
      }
      const reasonMap: Record<string, string> = {
        localhost: '当前 SERVER_URL 为本机地址，需绑定正式公网域名后方可推送 IndexNow',
        noindex: '站点已开启「禁止搜索引擎收录」，已自动跳过 IndexNow 推送',
        no_key: '尚未配置有效的 IndexNow 密钥，请先前往站点设置填写（8~128 位字母/数字/连字符）',
        error: '请求 IndexNow 接口失败，请检查服务器外网连通性',
      }
      return NextResponse.json(
        {
          ok: false,
          error: reasonMap[res.skipped || ''] || `IndexNow 推送未成功（${res.skipped || '未知原因'}）`,
        },
        { status: 400 },
      )
    }

    if (body.action === 'push_recent_indexnow') {
      const payload = await getPayloadClient()
      const publishedWhere = getPublishedWhere()
      const [videosRes, galleriesRes, articlesRes, seriesRes] = await Promise.all([
        payload.find({
          collection: 'videos',
          where: publishedWhere,
          sort: '-updatedAt',
          limit: 10,
          pagination: false,
          depth: 0,
          select: { slug: true } as never,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'galleries',
          where: publishedWhere,
          sort: '-updatedAt',
          limit: 10,
          pagination: false,
          depth: 0,
          select: { slug: true } as never,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'articles',
          where: publishedWhere,
          sort: '-updatedAt',
          limit: 10,
          pagination: false,
          depth: 0,
          select: { slug: true } as never,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'series',
          where: { status: { equals: 'published' } },
          sort: '-updatedAt',
          limit: 5,
          pagination: false,
          depth: 0,
          select: { slug: true } as never,
          overrideAccess: true,
        }),
      ])

      const paths: string[] = ['/', '/videos', '/photos', '/photos/models', '/articles', '/series', '/creators', '/explore']
      for (const doc of videosRes.docs as Array<{ slug?: string | null }>) {
        if (doc.slug) paths.push(`/videos/${encodeURIComponent(doc.slug)}`)
      }
      for (const doc of galleriesRes.docs as Array<{ slug?: string | null }>) {
        if (doc.slug) paths.push(`/photos/${encodeURIComponent(doc.slug)}`)
      }
      for (const doc of articlesRes.docs as Array<{ slug?: string | null }>) {
        if (doc.slug) paths.push(`/articles/${encodeURIComponent(doc.slug)}`)
      }
      for (const doc of seriesRes.docs as Array<{ slug?: string | null }>) {
        if (doc.slug) paths.push(`/series/${encodeURIComponent(doc.slug)}`)
      }

      const res = await notifyIndexNow(paths, payload)
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'indexnow_batch',
        targetType: 'site-settings',
        targetCount: res.pushed,
        summary:
          res.pushed > 0
            ? `批量推送 ${res.pushed} 条最新内容 URL 至 IndexNow`
            : `批量推送 IndexNow 跳过/失败（${res.skipped || 'unknown'}）`,
      })
      if (res.pushed > 0) {
        return NextResponse.json({
          ok: true,
          pushed: res.pushed,
          message: `已批量推送 ${res.pushed} 条核心频道与最新内容 URL 至 IndexNow（Bing / Yandex / DuckDuckGo）`,
        })
      }
      const reasonMap: Record<string, string> = {
        localhost: '当前 SERVER_URL 为本机地址，需绑定正式公网域名后方可推送 IndexNow',
        noindex: '站点已开启「禁止搜索引擎收录」，已自动跳过 IndexNow 推送',
        no_key: '尚未配置有效的 IndexNow 密钥，请先在下方快捷配置中填写或随机生成',
        error: '请求 IndexNow 接口失败，请检查服务器外网连通性',
      }
      return NextResponse.json(
        {
          ok: false,
          error: reasonMap[res.skipped || ''] || `IndexNow 批量推送未成功（${res.skipped || '未知原因'}）`,
        },
        { status: 400 },
      )
    }

    if (body.action === 'update_seo') {
      const cleanStr = (v: unknown, maxLen: number) =>
        typeof v === 'string' ? v.trim().slice(0, maxLen) : ''
      const seoDefaultKeywords = cleanStr(body.seoDefaultKeywords, 300)
      const indexNowKey = cleanStr(body.indexNowKey, 128)
      if (indexNowKey && !/^[A-Za-z0-9-]{8,128}$/.test(indexNowKey)) {
        return NextResponse.json(
          { error: 'IndexNow 密钥须为 8~128 位字母、数字或连字符' },
          { status: 400 },
        )
      }
      const googleSiteVerification = cleanStr(body.googleSiteVerification, 128)
      const bingSiteVerification = cleanStr(body.bingSiteVerification, 128)
      const baiduSiteVerification = cleanStr(body.baiduSiteVerification, 128)
      const yandexSiteVerification = cleanStr(body.yandexSiteVerification, 128)
      const twitterHandle = cleanStr(body.twitterHandle, 120)
      const telegramChannel = cleanStr(body.telegramChannel, 120)
      const instagramUrl = cleanStr(body.instagramUrl, 200)
      const socialOtherUrls = cleanStr(body.socialOtherUrls, 600)
      const googleAnalyticsId = cleanStr(body.googleAnalyticsId, 40)
      if (googleAnalyticsId && !/^[A-Za-z0-9_-]{4,40}$/.test(googleAnalyticsId)) {
        return NextResponse.json(
          { error: 'GA4 衡量 ID 格式无效（例如 G-XXXXXXXXXX）' },
          { status: 400 },
        )
      }
      const rawUmamiScriptUrl = cleanStr(body.umamiScriptUrl, 500)
      const rawUmamiWebsiteId = cleanStr(body.umamiWebsiteId, 80)
      const resolvedUmami = resolveUmamiConfig(rawUmamiScriptUrl, rawUmamiWebsiteId)
      if (rawUmamiScriptUrl && !resolvedUmami.scriptUrl) {
        return NextResponse.json(
          { error: 'Umami 脚本地址须为有效的 http(s) URL（或完整的 Umami <script> 嵌入代码）' },
          { status: 400 },
        )
      }
      const umamiScriptUrl = resolvedUmami.scriptUrl || ''
      const umamiWebsiteId = resolvedUmami.websiteId || rawUmamiWebsiteId
      const clarityProjectId = cleanStr(body.clarityProjectId, 32)
      if (clarityProjectId && !/^[A-Za-z0-9]{6,32}$/.test(clarityProjectId)) {
        return NextResponse.json(
          { error: 'Microsoft Clarity Project ID 格式无效' },
          { status: 400 },
        )
      }
      const baiduTongjiId = cleanStr(body.baiduTongjiId, 64)
      if (baiduTongjiId && !/^[A-Fa-f0-9]{16,64}$/.test(baiduTongjiId)) {
        return NextResponse.json(
          { error: '百度统计 hm.js ID 须为 16~64 位十六进制字符' },
          { status: 400 },
        )
      }
      const cloudflareBeaconToken = cleanStr(body.cloudflareBeaconToken, 64)

      const payload = await getPayloadClient()
      const prevSeo = await getSiteSettings()
      const nextSeoData = {
        seoDefaultKeywords,
        indexNowKey,
        googleSiteVerification,
        bingSiteVerification,
        baiduSiteVerification,
        yandexSiteVerification,
        twitterHandle,
        telegramChannel,
        instagramUrl,
        socialOtherUrls,
        googleAnalyticsId,
        umamiScriptUrl,
        umamiWebsiteId,
        clarityProjectId,
        baiduTongjiId,
        cloudflareBeaconToken,
      }
      const seoChanges: Record<string, { before: unknown; after: unknown }> = {}
      for (const [k, v] of Object.entries(nextSeoData)) {
        const prevVal = (prevSeo as unknown as Record<string, unknown>)[k] ?? ''
        if (String(prevVal) !== String(v)) {
          seoChanges[k] = {
            before: k === 'indexNowKey' && prevVal ? '已配置' : prevVal,
            after: k === 'indexNowKey' && v ? '已更新（脱敏）' : v,
          }
        }
      }
      const updated = (await payload.updateGlobal({
        slug: 'site-settings',
        data: nextSeoData as never,
        context: { allowSeoFieldsUpdate: true },
        overrideAccess: true,
      })) as Partial<SiteSetting>

      invalidateSiteSettingsCache()
      revalidateSiteSettingsLayout()
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'seo_config_update',
        targetType: 'site-settings',
        targetCount: Math.max(1, Object.keys(seoChanges).length),
        summary: `快捷更新 SEO、社媒与统计接入配置（${Object.keys(seoChanges).length} 项变更）`,
        details: Object.keys(seoChanges).length > 0 ? { changes: seoChanges } : undefined,
      })

      return NextResponse.json({
        ok: true,
        message: 'SEO、社媒与统计接入配置已保存并立即生效',
        seoHealth: buildSeoHealth(updated, getServerUrl()),
      })
    }

    const announcementEnabled = body.announcementEnabled !== false
    const announcement = typeof body.announcement === 'string' ? body.announcement.trim().slice(0, 240) : ''
    const rawAnnouncementLink =
      typeof body.announcementLink === 'string' ? body.announcementLink.trim().slice(0, 300) : ''
    const announcementLink = rawAnnouncementLink ? sanitizeHref(rawAnnouncementLink, '') : ''
    const announcementTone: AnnouncementTone = VALID_TONES.includes(body.announcementTone as AnnouncementTone)
      ? (body.announcementTone as AnnouncementTone)
      : 'default'

    let announcementExpiresAt: string | null = null
    if (typeof body.announcementExpiresAt === 'string' && body.announcementExpiresAt.trim()) {
      const parsed = new Date(body.announcementExpiresAt.trim())
      if (!Number.isFinite(parsed.getTime())) {
        return NextResponse.json({ error: '公告自动下线时间格式无效' }, { status: 400 })
      }
      announcementExpiresAt = parsed.toISOString()
    }

    const hotSearchKeywords =
      typeof body.hotSearchKeywords === 'string' ? body.hotSearchKeywords.trim().slice(0, 300) : undefined

    const payload = await getPayloadClient()
    const prevAnn = await getSiteSettings()
    const nextAnnData = {
      announcementEnabled,
      announcement,
      announcementLink,
      announcementTone,
      announcementExpiresAt,
      ...(hotSearchKeywords !== undefined ? { hotSearchKeywords } : {}),
    }
    const annChanges: Record<string, { before: unknown; after: unknown }> = {}
    for (const [k, v] of Object.entries(nextAnnData)) {
      const prevVal = (prevAnn as unknown as Record<string, unknown>)[k] ?? ''
      if (String(prevVal ?? '') !== String(v ?? '')) {
        annChanges[k] = { before: prevVal ?? '', after: v ?? '' }
      }
    }
    await payload.updateGlobal({
      slug: 'site-settings',
      data: nextAnnData as never,
      overrideAccess: true,
    })

    invalidateSiteSettingsCache()
    revalidateSiteSettingsLayout()
    await recordAdminAudit({
      payload,
      operator: user,
      action: 'site_config_update',
      targetType: 'site-settings',
      targetCount: Math.max(1, Object.keys(annChanges).length),
      summary: '更新全站公告栏与热门搜索词配置',
      details: Object.keys(annChanges).length > 0 ? { changes: annChanges } : undefined,
    })

    return NextResponse.json({
      ok: true,
      message: '全站公告栏与热门搜索词配置已保存并立即生效',
    })
  } catch (err) {
    console.error('[admin/site-config POST] error:', err)
    return NextResponse.json({ error: '保存配置失败，请稍后重试' }, { status: 500 })
  }
}
