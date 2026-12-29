import { getEffectiveTurnstileConfig } from '@/lib/integrations'
import { isValidIpAddress } from '@/lib/rateLimit'

/**
 * Cloudflare Turnstile 服务端校验。
 * 优先读取后台「服务集成」配置，留空回退 .env；未配置时自动跳过校验，保证首次部署开箱可用。
 */
export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteIp?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const { enabled, secretKey } = await getEffectiveTurnstileConfig()
  if (!enabled || !secretKey) {
    return { ok: true }
  }

  if (!token || token.trim().length === 0) {
    return { ok: false, error: '请先完成人机安全验证' }
  }

  try {
    const form = new URLSearchParams()
    form.set('secret', secretKey)
    form.set('response', token.trim())
    // 仅在获取到合法 IPv4/IPv6 地址时传入 remoteip，避免直连模式下传 "direct" 导致 Turnstile 校验报错
    if (remoteIp && isValidIpAddress(remoteIp)) {
      form.set('remoteip', remoteIp.trim())
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(8_000),
    })

    const data = (await res.json().catch(() => ({}))) as { success?: boolean }
    if (!res.ok || !data.success) {
      return { ok: false, error: '人机验证未通过，请刷新后重试' }
    }

    return { ok: true }
  } catch (err) {
    console.error('[turnstile] verify error:', err)
    return { ok: false, error: '安全验证服务暂时不可用，请稍后重试' }
  }
}
