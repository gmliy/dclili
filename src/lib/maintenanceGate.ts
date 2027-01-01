/**
 * 维护模式（关站）轻量数据门禁。
 *
 * 设计约束：
 * - 供 src/proxy.ts（Next 16 Node.js runtime）在每个前台请求上快速决策，
 *   因此不依赖完整 Payload 实例，仅使用独立小型连接池（max 2）直读 site_settings。
 * - 5 秒进程内 TTL 缓存 + 失败短缓存（2 秒），防止 DB 抖动时的连接风暴。
 * - fail-open：读取失败视为「未开启维护」，绝不误锁全站。
 * - SiteSettings afterChange hook 会主动调用 invalidateMaintenanceGateCache()，
 *   保证后台切换开关后 0 秒生效（proxy 与 Payload 运行在同一进程）。
 */
import { Pool } from 'pg'

export type MaintenanceGateState = {
  enabled: boolean
  title: string
  message: string
  etaIso: string | null
  contactLabel: string
  contactUrl: string | null
  xHandle: string
  telegramChannel: string
}

export type MaintenanceContact = { label: string; href: string }

const MAINTENANCE_CACHE_TTL_MS = 5_000
const MAINTENANCE_FAIL_CACHE_TTL_MS = 2_000
const ADMIN_ROLE_CACHE_TTL_MS = 15_000

type MaintenanceRow = {
  maintenance_mode: boolean | null
  maintenance_title: string | null
  maintenance_message: string | null
  maintenance_eta: Date | string | null
  maintenance_contact_label: string | null
  maintenance_contact_url: string | null
  twitter_handle: string | null
  telegram_channel: string | null
}

type MaintenanceGateStore = {
  pool: Pool | null
  listenersAttached: boolean
  stateCache: { value: MaintenanceGateState | null; expiresAt: number } | null
  // 并发 in-flight 去重 + 失效代次保护：冷缓存突发请求共享一次查询，且失效后旧查询结果不回写（与 lib/payload.ts 站点配置缓存同模式）
  stateInFlight: Promise<MaintenanceGateState | null> | null
  stateEpoch: number
  adminRoleCache: Map<number, { isAdmin: boolean; expiresAt: number }>
}

/**
 * 与 runtimeCache.ts 相同的 globalThis 单例模式：
 * Next 16 会将 proxy 与应用代码编译为独立 bundle，模块级变量在两侧不共享；
 * 挂到 globalThis 后，SiteSettings afterChange（应用侧）的缓存失效才能真实作用于
 * proxy 侧的读取（同一 Node 进程内），实现后台切换开关 0 秒生效。
 */
const globalForMaintenanceGate = globalThis as typeof globalThis & {
  __dcliliMaintenanceGateStore?: MaintenanceGateStore
}

const store: MaintenanceGateStore =
  globalForMaintenanceGate.__dcliliMaintenanceGateStore ??
  (globalForMaintenanceGate.__dcliliMaintenanceGateStore = {
    pool: null,
    listenersAttached: false,
    stateCache: null,
    stateInFlight: null,
    stateEpoch: 0,
    adminRoleCache: new Map(),
  })

function getPool(): Pool | null {
  const connectionString = process.env.DATABASE_URI?.trim()
  if (!connectionString) return null
  if (!store.pool) {
    store.pool = new Pool({
      connectionString,
      max: 2,
      connectionTimeoutMillis: 3_000,
      idleTimeoutMillis: 10_000,
    })
  }
  if (!store.listenersAttached) {
    store.listenersAttached = true
    store.pool.on('error', (err) => {
      console.error('[maintenanceGate] pg pool error:', err instanceof Error ? err.message : err)
    })
  }
  return store.pool
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const ms = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

export async function getMaintenanceGateState(): Promise<MaintenanceGateState | null> {
  const now = Date.now()
  if (store.stateCache && store.stateCache.expiresAt > now) return store.stateCache.value

  const client = getPool()
  if (!client) return null

  if (store.stateInFlight) return store.stateInFlight

  const epochAtStart = store.stateEpoch
  const promise = (async (): Promise<MaintenanceGateState | null> => {
    try {
      const res = await client.query<MaintenanceRow>(
        `SELECT maintenance_mode, maintenance_title, maintenance_message, maintenance_eta,
                maintenance_contact_label, maintenance_contact_url, twitter_handle, telegram_channel
           FROM site_settings ORDER BY id LIMIT 1`,
      )
      const row = res.rows[0]
      const rawContactUrl =
        typeof row?.maintenance_contact_url === 'string' ? row.maintenance_contact_url.trim() : ''
      const value: MaintenanceGateState = {
        enabled: row?.maintenance_mode === true,
        title: typeof row?.maintenance_title === 'string' ? row.maintenance_title.trim() : '',
        message: typeof row?.maintenance_message === 'string' ? row.maintenance_message : '',
        etaIso: toIsoOrNull(row?.maintenance_eta),
        contactLabel:
          typeof row?.maintenance_contact_label === 'string' ? row.maintenance_contact_label.trim() : '',
        contactUrl: rawContactUrl || null,
        xHandle: typeof row?.twitter_handle === 'string' ? row.twitter_handle.trim() : '',
        telegramChannel: typeof row?.telegram_channel === 'string' ? row.telegram_channel.trim() : '',
      }
      if (store.stateEpoch === epochAtStart) {
        store.stateCache = { value, expiresAt: Date.now() + MAINTENANCE_CACHE_TTL_MS }
      }
      return value
    } catch (error) {
      console.error(
        '[maintenanceGate] 读取维护状态失败（fail-open 放行）:',
        error instanceof Error ? error.message : error,
      )
      // 短暂缓存失败结果，防止 DB 异常期间每请求重试造成连接风暴
      if (store.stateEpoch === epochAtStart) {
        store.stateCache = { value: null, expiresAt: Date.now() + MAINTENANCE_FAIL_CACHE_TTL_MS }
      }
      return null
    }
  })()

  store.stateInFlight = promise
  void promise.finally(() => {
    if (store.stateInFlight === promise) store.stateInFlight = null
  })
  return promise
}

/** SiteSettings afterChange 调用：后台保存后立即清空缓存，实现 0 秒生效 */
export function invalidateMaintenanceGateCache(): void {
  store.stateEpoch += 1
  store.stateCache = null
  store.stateInFlight = null
}

/**
 * 维护模式下判断用户 ID 是否为管理员（15 秒短缓存）。
 * 查询失败时 fail-closed 返回 false（管理员仍可使用 /admin 后台，风险最低）。
 */
export async function isMaintenanceAdmin(userId: number): Promise<boolean> {
  if (!Number.isInteger(userId) || userId <= 0) return false
  const now = Date.now()
  const cached = store.adminRoleCache.get(userId)
  if (cached && cached.expiresAt > now) return cached.isAdmin

  const client = getPool()
  if (!client) return false
  try {
    const res = await client.query<{ role: string | null }>(
      'SELECT role FROM users WHERE id = $1 LIMIT 1',
      [userId],
    )
    const isAdmin = res.rows[0]?.role === 'admin'
    store.adminRoleCache.set(userId, { isAdmin, expiresAt: Date.now() + ADMIN_ROLE_CACHE_TTL_MS })
    return isAdmin
  } catch (error) {
    console.error(
      '[maintenanceGate] 读取管理员角色失败:',
      error instanceof Error ? error.message : error,
    )
    return false
  }
}

/**
 * 维护联系链接安全白名单：仅允许 https://、http://、mailto: 或站内相对路径。
 * 拒绝 javascript:、data:、协议相对 //host、反斜杠与空白注入。
 */
const SAFE_HTTP_URL_RE = /^https?:\/\/[^\s/?#]+[^\s]*$/i
const SAFE_MAILTO_RE = /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i
const SAFE_RELATIVE_PATH_RE = /^\/(?![/\\])[^\\\s]*$/

export function isSafeMaintenanceUrl(raw: string | null | undefined): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return null
  if (SAFE_HTTP_URL_RE.test(trimmed)) return trimmed
  if (SAFE_MAILTO_RE.test(trimmed)) return trimmed
  if (SAFE_RELATIVE_PATH_RE.test(trimmed)) return trimmed
  return null
}

function normalizeSocialHandle(raw: string): string | null {
  const trimmed = raw
    .replace(/^https?:\/\/(www\.)?(x\.com|twitter\.com|t\.me|telegram\.me)\//i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
  if (!trimmed || !/^[A-Za-z0-9_]{2,64}$/.test(trimmed)) return null
  return trimmed
}

/**
 * 联系入口回退链：自定义链接（白名单校验）→ 站内已配置 X → 站内已配置 Telegram。
 * 与 src/lib/seo.ts 的 normalizeSocialHandle 规则保持一致（proxy 侧零依赖内联实现）。
 */
export function resolveMaintenanceContact(state: MaintenanceGateState): MaintenanceContact | null {
  const label = state.contactLabel || '联系我们'
  const custom = isSafeMaintenanceUrl(state.contactUrl)
  if (custom) return { label, href: custom }

  const xHandle = normalizeSocialHandle(state.xHandle)
  if (xHandle) return { label, href: `https://x.com/${xHandle}` }

  const tgChannel = normalizeSocialHandle(state.telegramChannel)
  if (tgChannel) return { label, href: `https://t.me/${tgChannel}` }

  return null
}