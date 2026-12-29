'use client'

type AnalyticsParams = Record<string, string | number | boolean | null | undefined>

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void
    umami?: {
      track?: (eventName: string, data?: Record<string, string | number | boolean>) => void
    }
  }
}

/**
 * 轻量级客户端业务事件上报：
 * 若后台配置了 GA4 或 Umami，自动双端派发；未配置时静默忽略，永不阻塞主流程。
 */
export function trackEvent(eventName: string, params?: AnalyticsParams): void {
  if (typeof window === 'undefined' || !eventName) return

  const cleanParams: Record<string, string | number | boolean> = {}
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') {
        cleanParams[k] = v
      }
    }
  }

  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, cleanParams)
    }
  } catch {
    // ignore analytics errors
  }

  try {
    if (typeof window.umami?.track === 'function') {
      window.umami.track(
        eventName,
        Object.keys(cleanParams).length > 0 ? cleanParams : undefined,
      )
    }
  } catch {
    // ignore analytics errors
  }
}
