import { NextResponse } from 'next/server'

import { resolveValidatedImageMime } from '@/lib/imageOptimizer'
import { withLock } from '@/lib/lock'
import { notifyAdmins } from '@/lib/notifications'
import { getCurrentUser, getDisplayName, getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isBlockedPrivateHost, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'
import { formatSubmitBanError, getSubmitRestrictionStatus } from '@/lib/userRestrictions'
import type { Media } from '@/payload-types'

const MAX_GALLERY_IMAGES = 20
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_GALLERY_TOTAL_BYTES = 50 * 1024 * 1024

function isValidPublicVideoUrl(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 2048) return false
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (!parsed.hostname) return false
    return !isBlockedPrivateHost(rawUrl)
  } catch {
    return false
  }
}

function buildLexicalDocument(plainText: string) {
  const paragraphs = plainText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  return {
    root: {
      type: 'root',
      format: '',
      indent: 0,
      version: 1,
      direction: 'ltr',
      children: (paragraphs.length > 0 ? paragraphs : [plainText.trim()]).map((text) => ({
        type: 'paragraph',
        format: '',
        indent: 0,
        version: 1,
        direction: 'ltr',
        textFormat: 0,
        textStyle: '',
        children: [
          {
            type: 'text',
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text,
            version: 1,
          },
        ],
      })),
    },
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录后再投稿' }, { status: 401 })
  }

  if (user.role !== 'admin') {
    const submitBan = getSubmitRestrictionStatus(user)
    if (submitBan.active) {
      return NextResponse.json({ error: formatSubmitBanError(submitBan) }, { status: 403 })
    }
  }

  const settings = await getSiteSettings()
  if (settings.allowUserSubmissions === false && user.role !== 'admin') {
    return NextResponse.json({ error: '暂未开放投稿' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'content:submit', {
    limit: 6,
    windowMs: 15 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  return withLock(`submit:u:${user.id}`, async () => {
  try {
    const contentType = request.headers.get('content-type') || ''
    const payload = await getPayloadClient()

    const validateCategoryId = async (rawInput: unknown): Promise<number | null | 'invalid'> => {
      if (rawInput === undefined || rawInput === null || String(rawInput).trim() === '') return null
      const categoryId = Number(rawInput)
      if (!Number.isInteger(categoryId) || categoryId <= 0) return 'invalid'
      const catDoc = await payload
        .findByID({
          collection: 'categories',
          id: categoryId,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => null)
      return catDoc ? categoryId : 'invalid'
    }

    const uploadDraftCoverImage = async (file: File, prefix: 'v' | 'a', title: string): Promise<number | NextResponse> => {
      if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json({ error: '封面图片大小需在 10MB 以内' }, { status: 400 })
      }
      const buffer = Buffer.from(await file.arrayBuffer())
      const detected = resolveValidatedImageMime(buffer, file.type)
      if (!detected) {
        return NextResponse.json(
          { error: '封面仅支持有效的 JPG、PNG、WebP、GIF 或 AVIF 图片，请重新选择' },
          { status: 400 },
        )
      }
      const mediaDoc = (await payload.create({
        collection: 'media',
        data: {
          alt: `${title} - 封面`,
          accessLevel: 'private',
        },
        file: {
          data: buffer,
          mimetype: detected.mimetype,
          name: `submit-${prefix}-${user.id}-${Date.now()}.${detected.ext}`,
          size: buffer.length,
        },
        overrideAccess: true,
      })) as Media
      return mediaDoc.id
    }

    // 支持 multipart/form-data：图集多图投稿，以及携带封面图的视频/文章投稿
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData().catch(() => null)
      if (!formData) {
        return NextResponse.json({ error: '请求表单格式无效' }, { status: 400 })
      }
      const turnstileToken = String(formData.get('turnstileToken') || '')
      const check = await verifyTurnstileToken(turnstileToken, getClientIp(request))
      if (!check.ok) {
        return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400 })
      }

      const rawFormType = String(formData.get('type') || 'galleries')
      const formType: 'galleries' | 'videos' | 'articles' =
        rawFormType === 'videos' || rawFormType === 'articles' ? rawFormType : 'galleries'

      const title = String(formData.get('title') || '').trim()
      const summary = String(formData.get('summary') || '').trim()
      const rawCat = String(formData.get('categoryId') || '').trim()

      if (title.length < 3 || title.length > 120) {
        return NextResponse.json({ error: '标题长度需在 3 到 120 个字符之间' }, { status: 400 })
      }

      const validCategoryId = await validateCategoryId(rawCat)
      if (validCategoryId === 'invalid') {
        return NextResponse.json({ error: '所选分类不存在，请刷新页面后重试' }, { status: 400 })
      }

      const slugSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const baseSlug = `u${user.id}-${slugSuffix}`

      if (formType === 'galleries') {
        const rawGalleryType = String(formData.get('galleryType') || 'portrait')
        const galleryType: 'photo' | 'portrait' = rawGalleryType === 'photo' ? 'photo' : 'portrait'

        const rawFiles = formData.getAll('images').filter((entry): entry is File => entry instanceof File)
        if (rawFiles.length === 0) {
          return NextResponse.json({ error: '请至少上传 1 张图片' }, { status: 400 })
        }
        if (rawFiles.length > MAX_GALLERY_IMAGES) {
          return NextResponse.json(
            { error: `单次投稿最多支持上传 ${MAX_GALLERY_IMAGES} 张图片` },
            { status: 400 },
          )
        }

        let totalBytes = 0
        for (const file of rawFiles) {
          if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
            return NextResponse.json({ error: '单张图片大小需在 10MB 以内' }, { status: 400 })
          }
          totalBytes += file.size
          if (totalBytes > MAX_GALLERY_TOTAL_BYTES) {
            return NextResponse.json(
              { error: '单次图集投稿图片总大小不能超过 50MB，请压缩或分批上传' },
              { status: 400 },
            )
          }
        }

        const validatedFiles: Array<{ buffer: Buffer; mimetype: string; ext: string }> = []
        for (const file of rawFiles) {
          const buffer = Buffer.from(await file.arrayBuffer())
          const detected = resolveValidatedImageMime(buffer, file.type)
          if (!detected) {
            return NextResponse.json(
              { error: '仅支持有效的 JPG、PNG、WebP、GIF 或 AVIF 图片，请重新选择' },
              { status: 400 },
            )
          }
          validatedFiles.push({ buffer, mimetype: detected.mimetype, ext: detected.ext })
        }

        const createdMediaIds: number[] = []
        try {
          for (let i = 0; i < validatedFiles.length; i += 1) {
            const item = validatedFiles[i]
            const mediaDoc = (await payload.create({
              collection: 'media',
              data: {
                alt: `${title} - 图 ${i + 1}`,
                accessLevel: 'private',
              },
              file: {
                data: item.buffer,
                mimetype: item.mimetype,
                name: `submit-g-${user.id}-${Date.now()}-${i + 1}.${item.ext}`,
                size: item.buffer.length,
              },
              overrideAccess: true,
            })) as Media
            createdMediaIds.push(mediaDoc.id)
          }

          await payload.create({
            collection: 'galleries',
            data: {
              title,
              slug: baseSlug,
              author: user.id,
              coverImage: createdMediaIds[0],
              description: summary.slice(0, 1000),
              galleryType,
              images: createdMediaIds.map((mediaId) => ({ image: mediaId })),
              ...(validCategoryId ? { categories: [validCategoryId] } : {}),
              accessLevel: 'public',
              status: 'draft',
            },
            context: { skipMediaAccessSync: true },
            overrideAccess: true,
          })
        } catch (uploadErr) {
          await Promise.all(
            createdMediaIds.map((id) =>
              payload.delete({ collection: 'media', id, overrideAccess: true }).catch(() => {}),
            ),
          )
          throw uploadErr
        }

        await notifyAdmins({
          actorId: user.id,
          type: 'system',
          title: `收到新图集投稿待审核：${title.slice(0, 40)}`,
          message: `${getDisplayName(user)} 提交了包含 ${createdMediaIds.length} 张图片的${galleryType === 'portrait' ? '人像写真' : '图集'}草稿，请前往后台审核。`,
          link: '/admin/collections/galleries',
        })

        return NextResponse.json({
          ok: true,
          message: '图集投稿已提交为草稿，管理员审核发布后即可在前台展示。',
        })
      }

      const rawCover = formData.get('coverImage')
      const coverFile = rawCover instanceof File && rawCover.size > 0 ? rawCover : null

      if (formType === 'videos') {
        const videoUrl = String(formData.get('videoUrl') || '').trim()
        if (!isValidPublicVideoUrl(videoUrl)) {
          return NextResponse.json({ error: '请输入有效的公网视频播放地址（http/https，不超过 2048 字符）' }, { status: 400 })
        }
        const rawQuality = String(formData.get('quality') || '1080P')
        const quality: '4K' | '1080P' | '720P' | 'HDR' =
          rawQuality === '4K' || rawQuality === '1080P' || rawQuality === '720P' || rawQuality === 'HDR'
            ? rawQuality
            : '1080P'
        const duration = String(formData.get('duration') || '').trim().slice(0, 20)

        let coverMediaId: number | null = null
        if (coverFile) {
          const uploaded = await uploadDraftCoverImage(coverFile, 'v', title)
          if (uploaded instanceof NextResponse) return uploaded
          coverMediaId = uploaded
        }

        try {
          await payload.create({
            collection: 'videos',
            data: {
              title,
              slug: baseSlug,
              author: user.id,
              videoUrl,
              duration,
              quality,
              description: summary.slice(0, 1000),
              ...(coverMediaId ? { coverImage: coverMediaId } : {}),
              ...(validCategoryId ? { categories: [validCategoryId] } : {}),
              accessLevel: 'public',
              status: 'draft',
            },
            context: { skipMediaAccessSync: true },
            overrideAccess: true,
          })
        } catch (err) {
          if (coverMediaId) {
            await payload.delete({ collection: 'media', id: coverMediaId, overrideAccess: true }).catch(() => {})
          }
          throw err
        }

        await notifyAdmins({
          actorId: user.id,
          type: 'system',
          title: `收到新投稿待审核：${title.slice(0, 40)}`,
          message: `${getDisplayName(user)} 提交了新的视频草稿，请前往后台审核。`,
          link: '/admin/collections/videos',
        })

        return NextResponse.json({
          ok: true,
          message: '视频投稿已提交为草稿，管理员审核发布后即可在前台展示。',
        })
      }

      // formType === 'articles'
      const content = String(formData.get('content') || '').trim()
      if (content.length < 20) {
        return NextResponse.json({ error: '文章正文至少需要 20 个字' }, { status: 400 })
      }
      if (content.length > 50000) {
        return NextResponse.json({ error: '文章正文不能超过 50000 字' }, { status: 400 })
      }

      let coverMediaId: number | null = null
      if (coverFile) {
        const uploaded = await uploadDraftCoverImage(coverFile, 'a', title)
        if (uploaded instanceof NextResponse) return uploaded
        coverMediaId = uploaded
      }

      try {
        await payload.create({
          collection: 'articles',
          data: {
            title,
            slug: baseSlug,
            author: user.id,
            summary: summary.slice(0, 300),
            content: buildLexicalDocument(content) as never,
            ...(coverMediaId ? { coverImage: coverMediaId } : {}),
            ...(validCategoryId ? { categories: [validCategoryId] } : {}),
            accessLevel: 'public',
            status: 'draft',
          },
          context: { skipMediaAccessSync: true },
          overrideAccess: true,
        })
      } catch (err) {
        if (coverMediaId) {
          await payload.delete({ collection: 'media', id: coverMediaId, overrideAccess: true }).catch(() => {})
        }
        throw err
      }

      await notifyAdmins({
        actorId: user.id,
        type: 'system',
        title: `收到新投稿待审核：${title.slice(0, 40)}`,
        message: `${getDisplayName(user)} 提交了新的文章草稿，请前往后台审核。`,
        link: '/admin/collections/articles',
      })

      return NextResponse.json({
        ok: true,
        message: '文章投稿已提交为草稿，管理员审核发布后即可在前台展示。',
      })
    }

    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }

    const body = rawBody as {
      type?: 'videos' | 'articles'
      title?: string
      categoryId?: number | null
      summary?: string
      videoUrl?: string
      duration?: string
      quality?: '4K' | '1080P' | '720P' | 'HDR'
      content?: string
      turnstileToken?: string
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400 })
    }

    const type = body.type === 'videos' ? 'videos' : 'articles'
    const title = (typeof body.title === 'string' ? body.title : '').trim()
    const summary = (typeof body.summary === 'string' ? body.summary : '').trim()
    if (title.length < 3 || title.length > 120) {
      return NextResponse.json({ error: '标题长度需在 3 到 120 个字符之间' }, { status: 400 })
    }

    const validCategoryId = await validateCategoryId(body.categoryId)
    if (validCategoryId === 'invalid') {
      return NextResponse.json({ error: '所选分类不存在，请刷新页面后重试' }, { status: 400 })
    }

    const slugSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const baseSlug = `u${user.id}-${slugSuffix}`

    if (type === 'videos') {
      const videoUrl = (typeof body.videoUrl === 'string' ? body.videoUrl : '').trim()
      if (!isValidPublicVideoUrl(videoUrl)) {
        return NextResponse.json({ error: '请输入有效的公网视频播放地址（http/https，不超过 2048 字符）' }, { status: 400 })
      }
      const quality =
        body.quality && ['4K', '1080P', '720P', 'HDR'].includes(body.quality)
          ? body.quality
          : '1080P'

      await payload.create({
        collection: 'videos',
        data: {
          title,
          slug: baseSlug,
          author: user.id,
          videoUrl,
          duration: (typeof body.duration === 'string' ? body.duration : '').trim().slice(0, 20),
          quality,
          description: summary.slice(0, 1000),
          ...(validCategoryId ? { categories: [validCategoryId] } : {}),
          accessLevel: 'public',
          status: 'draft',
        },
        overrideAccess: true,
      })
    } else {
      const content = (typeof body.content === 'string' ? body.content : '').trim()
      if (content.length < 20) {
        return NextResponse.json({ error: '文章正文至少需要 20 个字' }, { status: 400 })
      }
      if (content.length > 50000) {
        return NextResponse.json({ error: '文章正文不能超过 50000 字' }, { status: 400 })
      }

      await payload.create({
        collection: 'articles',
        data: {
          title,
          slug: baseSlug,
          author: user.id,
          summary: summary.slice(0, 300),
          content: buildLexicalDocument(content) as never,
          ...(validCategoryId ? { categories: [validCategoryId] } : {}),
          accessLevel: 'public',
          status: 'draft',
        },
        overrideAccess: true,
      })
    }

    await notifyAdmins({
      actorId: user.id,
      type: 'system',
      title: `收到新投稿待审核：${title.slice(0, 40)}`,
      message: `${getDisplayName(user)} 提交了新的${type === 'videos' ? '视频' : '文章'}草稿，请前往后台审核。`,
      link: `/admin/collections/${type}`,
    })

    return NextResponse.json({
      ok: true,
      message: '投稿已提交为草稿，管理员审核发布后即可在前台展示。',
    })
  } catch (err) {
    console.error('[submit] error:', err)
    return NextResponse.json({ error: '投稿提交失败，请稍后重试' }, { status: 500 })
  }
  })
}
