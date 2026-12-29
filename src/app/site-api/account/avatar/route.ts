import { NextResponse } from 'next/server'

import { resolveValidatedImageMime } from '@/lib/imageOptimizer'
import { withLock } from '@/lib/lock'
import { extractMediaId } from '@/lib/mediaAccess'
import { getCurrentUser, getDisplayName, getMediaUrl, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Media } from '@/payload-types'

const MAX_AVATAR_BYTES = 5 * 1024 * 1024

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }

  const limit = checkRateLimit(request, 'account-avatar', {
    limit: 10,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!limit.allowed) {
    return rateLimitExceededResponse(limit.retryAfterSeconds)
  }

  try {
    const formData = await request.formData().catch(() => null)
    if (!formData) {
      return NextResponse.json({ error: '请求表单格式无效' }, { status: 400 })
    }
    const file = formData.get('avatar')

    if (!(file instanceof File)) {
      return NextResponse.json({ error: '请选择要上传的头像图片' }, { status: 400 })
    }

    if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
      return NextResponse.json({ error: '头像图片大小需在 5MB 以内' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const detected = resolveValidatedImageMime(buffer, file.type)
    if (!detected) {
      return NextResponse.json(
        { error: '仅支持有效的 JPG、PNG、WebP、GIF 或 AVIF 图片，请重新选择' },
        { status: 400 },
      )
    }

    const payload = await getPayloadClient()
    const createdMedia = await withLock(`avatar:${user.id}`, async () => {
      const latestUser = (await payload
        .findByID({
          collection: 'users',
          id: user.id,
          depth: 0,
          select: { avatar: true } as never,
          overrideAccess: true,
        })
        .catch(() => null)) as { avatar?: unknown } | null

      const oldAvatarId = extractMediaId(latestUser ? latestUser.avatar : user.avatar)

      const mediaDoc = (await payload.create({
        collection: 'media',
        data: {
          alt: `${getDisplayName(user)} 的头像`,
          accessLevel: 'public',
        },
        file: {
          data: buffer,
          mimetype: detected.mimetype,
          name: `avatar-${user.id}-${Date.now()}.${detected.ext}`,
          size: buffer.length,
        },
        overrideAccess: true,
      })) as Media

      try {
        await payload.update({
          collection: 'users',
          id: user.id,
          data: {
            avatar: mediaDoc.id,
          },
          overrideAccess: true,
        })
      } catch (updateErr) {
        await payload
          .delete({
            collection: 'media',
            id: mediaDoc.id,
            overrideAccess: true,
          })
          .catch(() => {})
        throw updateErr
      }

      // 仅清理属于当前用户专属上传（avatar-{userId}-*）且未被其他用户引用的旧头像，避免误删后台共享媒体库图片
      if (oldAvatarId && oldAvatarId !== mediaDoc.id) {
        const [oldMedia, otherRefs] = await Promise.all([
          payload
            .findByID({
              collection: 'media',
              id: oldAvatarId,
              depth: 0,
              select: { filename: true } as never,
              overrideAccess: true,
            })
            .catch(() => null) as Promise<{ filename?: string | null } | null>,
          payload
            .find({
              collection: 'users',
              where: {
                and: [
                  { avatar: { equals: oldAvatarId } },
                  { id: { not_equals: user.id } },
                ],
              },
              limit: 1,
              pagination: false,
              depth: 0,
              select: { id: true } as never,
              overrideAccess: true,
            })
            .catch(() => ({ docs: [] })),
        ])

        const isPersonalAvatar =
          typeof oldMedia?.filename === 'string' &&
          oldMedia.filename.startsWith(`avatar-${user.id}-`)

        if (isPersonalAvatar && otherRefs.docs.length === 0) {
          await payload
            .delete({
              collection: 'media',
              id: oldAvatarId,
              overrideAccess: true,
            })
            .catch(() => {})
        }
      }

      return mediaDoc
    })

    return NextResponse.json({
      ok: true,
      avatarUrl: getMediaUrl(createdMedia, 'thumbnail') || createdMedia.url || null,
    })
  } catch (err) {
    console.error('[account/avatar] upload error:', err)
    return NextResponse.json({ error: '头像上传失败，请稍后重试' }, { status: 500 })
  }
}
