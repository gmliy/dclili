import type { Payload } from 'payload'

import type { SiteSetting } from '@/payload-types'

function resolveServerUrl(): string {
  return (
    process.env.SERVER_URL ||
    process.env.NEXT_PUBLIC_SERVER_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '')
}

/**
 * 向 IndexNow（Bing / Yandex / DuckDuckGo 等）实时推送新发布或更新的内容 URL
 * 静默非阻塞执行：未配置 indexNowKey 或处于 localhost 时自动跳过
 */
export async function notifyIndexNow(
  pathsOrUrls: string[],
  _payloadInstance?: Payload,
  options?: { maxUrls?: number; timeoutMs?: number },
): Promise<{ pushed: number; skipped?: string }> {
  if (!pathsOrUrls.length) return { pushed: 0, skipped: 'empty' }

  try {
    const baseUrl = resolveServerUrl()
    const parsedBase = new URL(baseUrl)
    const normalizedHost = parsedBase.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
    if (
      !normalizedHost ||
      normalizedHost === 'localhost' ||
      normalizedHost.endsWith('.localhost') ||
      normalizedHost === '127.0.0.1' ||
      normalizedHost === '::1' ||
      normalizedHost.endsWith('.local') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(normalizedHost)
    ) {
      return { pushed: 0, skipped: 'localhost' }
    }

    // 统一走带内存缓存的 getSiteSettings()（修改站点配置时自动失效），避免每次发布/更新内容额外打一次 DB
    const { getSiteSettings } = await import('./payload')
    const settings: Partial<SiteSetting> | null = await getSiteSettings()

    if (settings?.seoNoindex === true) {
      return { pushed: 0, skipped: 'noindex' }
    }

    const key = settings?.indexNowKey?.trim() || ''
    if (!key || !/^[A-Za-z0-9-]{8,128}$/.test(key)) {
      return { pushed: 0, skipped: 'no_key' }
    }

    const maxUrls = Math.min(Math.max(Math.floor(options?.maxUrls ?? 100), 1), 10_000)
    const timeoutMs = Math.min(Math.max(Math.floor(options?.timeoutMs ?? 5000), 1000), 30_000)

    const urlList = Array.from(
      new Set(
        pathsOrUrls
          .map((item) => {
            const trimmed = item.trim()
            if (!trimmed) return null
            if (/^https?:\/\//i.test(trimmed)) return trimmed
            return `${baseUrl}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`
          })
          .filter((u): u is string => Boolean(u)),
      ),
    ).slice(0, maxUrls)

    if (urlList.length === 0) return { pushed: 0, skipped: 'empty' }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const res = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({
          host: parsedBase.host,
          key,
          keyLocation: `${baseUrl}/indexnow-key.txt`,
          urlList,
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        console.warn(`[indexNow] 推送返回状态 ${res.status}`)
        return { pushed: 0, skipped: `http_${res.status}` }
      }
      return { pushed: urlList.length }
    } finally {
      clearTimeout(timer)
    }
  } catch (err) {
    console.warn('[indexNow] 推送失败（已忽略）:', err instanceof Error ? err.message : err)
    return { pushed: 0, skipped: 'error' }
  }
}
