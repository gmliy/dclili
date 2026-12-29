'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'

/**
 * 支付回跳后若订单尚未收到异步回调确认，优先通过轻量接口轮询订单状态（每 3 秒一次，最多 15 次），
 * 仅在订单变为 paid / failed 时触发一次 router.refresh() 刷新页面展示，避免反复整页刷新。
 */
export function OrderStatusPoller({
  active,
  orderNo,
}: {
  active: boolean
  orderNo?: string
}) {
  const router = useRouter()
  const attemptsRef = useRef(0)

  useEffect(() => {
    if (!active) return
    attemptsRef.current = 0
    let cancelled = false
    let activeController: AbortController | null = null

    const poll = async () => {
      if (cancelled) return
      attemptsRef.current += 1

      if (!orderNo) {
        router.refresh()
        if (attemptsRef.current >= 10) {
          window.clearInterval(timer)
        }
        return
      }

      activeController?.abort()
      const controller = new AbortController()
      activeController = controller

      try {
        const res = await fetch(
          `/site-api/payment/status?order=${encodeURIComponent(orderNo)}`,
          { cache: 'no-store', signal: controller.signal },
        )
        if (cancelled) return
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string }
          if (data.ok && (data.status === 'paid' || data.status === 'failed')) {
            window.clearInterval(timer)
            router.refresh()
            return
          }
        }
      } catch {
        // 忽略偶发网络抖动，等待下一次轮询
      }

      if (attemptsRef.current >= 15) {
        window.clearInterval(timer)
      }
    }

    const timer = window.setInterval(() => {
      void poll()
    }, 3000)

    return () => {
      cancelled = true
      activeController?.abort()
      window.clearInterval(timer)
    }
  }, [active, orderNo, router])

  return null
}
