'use client'

import { useEffect, useRef, useState } from 'react'

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string
          theme?: 'auto' | 'light' | 'dark'
          callback?: (token: string) => void
          'expired-callback'?: () => void
          'error-callback'?: () => void
        },
      ) => string
      reset: (widgetId?: string) => void
      remove: (widgetId: string) => void
    }
  }
}

type TurnstileWidgetProps = {
  onToken: (token: string) => void
  resetSignal?: number
}

const SCRIPT_ID = 'cf-turnstile-script'

export function TurnstileWidget({ onToken, resetSignal = 0 }: TurnstileWidgetProps) {
  const [siteKey, setSiteKey] = useState<string>(
    () => process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '',
  )
  const containerRef = useRef<HTMLDivElement | null>(null)
  const widgetIdRef = useRef<string | null>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken

  useEffect(() => {
    const runtimeKey = document.body?.dataset?.turnstileSiteKey?.trim() || ''
    if (runtimeKey && runtimeKey !== siteKey) {
      setSiteKey(runtimeKey)
    } else if (!runtimeKey && document.body?.dataset && 'turnstileSiteKey' in document.body.dataset) {
      // 后台显式关闭 Turnstile 时清空公钥
      if (siteKey) setSiteKey('')
    }
  }, [siteKey])

  useEffect(() => {
    if (!siteKey) return

    let cancelled = false

    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // 忽略已卸载实例
        }
        widgetIdRef.current = null
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: 'auto',
        callback: (token) => onTokenRef.current(token),
        'expired-callback': () => onTokenRef.current(''),
        'error-callback': () => onTokenRef.current(''),
      })
    }

    if (window.turnstile) {
      renderWidget()
    } else {
      let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null
      if (!script) {
        script = document.createElement('script')
        script.id = SCRIPT_ID
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', renderWidget)
      return () => {
        cancelled = true
        script?.removeEventListener('load', renderWidget)
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current)
          } catch {
            // 忽略
          }
        }
      }
    }

    return () => {
      cancelled = true
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // 忽略
        }
      }
    }
  }, [siteKey])

  useEffect(() => {
    if (!siteKey || !resetSignal) return
    onTokenRef.current('')
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current)
      } catch {
        // 忽略
      }
    }
  }, [resetSignal, siteKey])

  if (!siteKey) return null

  return (
    <div className="my-2 overflow-hidden" data-testid="turnstile-widget">
      <div ref={containerRef} />
    </div>
  )
}
