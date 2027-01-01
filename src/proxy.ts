/**
 * Next 16 Proxy（原 middleware，文件约定已更名为 proxy）。
 *
 * 职责：网站维护 / 关站总开关。
 * - 维护开启时，对前台请求直接返回真实 HTTP 503 + Retry-After: 300 + Cache-Control: no-store，
 *   响应体为自包含黑白极简维护页（src/lib/maintenancePage.ts）。
 * - 放行：/admin（后台与管理员登录）、/api/*（Payload REST，含 /api/users/*）、
 *   /site-api/*（含 /site-api/health 监控）、/_next/* 与全部带扩展名的静态资源。
 * - 已登录管理员（payload-token JWT → users.role === 'admin'）访问前台正常放行。
 * - 全链路 fail-open：任何异常（含 DB 不可达）一律放行，绝不误锁全站。
 */
import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { verifyPayloadJwtFromHeaders } from '@/access/roles'
import { getMaintenanceGateState, isMaintenanceAdmin } from '@/lib/maintenanceGate'
import { renderMaintenancePage } from '@/lib/maintenancePage'

export async function proxy(request: NextRequest) {
  try {
    const state = await getMaintenanceGateState()
    if (!state || !state.enabled) return NextResponse.next()

    const { present, payload: jwt } = verifyPayloadJwtFromHeaders(request.headers)
    if (present && jwt?.collection === 'users' && jwt.id != null) {
      const userId = Number(jwt.id)
      if (await isMaintenanceAdmin(userId)) return NextResponse.next()
    }

    return new NextResponse(renderMaintenancePage(state), {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Retry-After': '300',
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    console.error(
      '[proxy] 维护模式门禁异常，fail-open 放行:',
      error instanceof Error ? error.message : error,
    )
    return NextResponse.next()
  }
}

export const config = {
  matcher: [
    // 负向前瞻排除：/admin*、/api/*、/site-api/*、/_next/* 与带扩展名静态资源（含 robots.txt、sitemap.xml、
    // feed.xml、manifest、favicon 等）。注意 admin/api/site-api 均按完整路径段匹配，
    // 因此前台 /admin-tools、/articles 等页面仍会被门禁覆盖。
    '/((?!admin(?:[/?]|$)|api(?:[/?]|$)|site-api(?:[/?]|$)|_next(?:[/?]|$)|.*\\.(?:atom|css|eot|gif|ico|jpe?g|js|mjs|map|mp3|mp4|otf|pdf|png|svg|txt|webmanifest|webm|webp|woff2?|xml|zip)$).*)',
  ],
}