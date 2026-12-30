'use client'

import {
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlock,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { CopyButton } from '@/components/ui/CopyButton'

type UserRow = {
  id: number
  email: string
  nickname: string
  displayName: string
  role: 'admin' | 'vip' | 'member'
  isVipActive: boolean
  vipExpiresAt: string | null
  vipDaysLeft: number | null
  emailVerified: boolean
  isBanned: boolean
  lockUntil: string | null
  createdAt: string
  adminUrl: string
}

type UserDetail = {
  user: UserRow
  orders: Array<{
    id: number
    orderNo: string
    planName: string
    amountCents: number
    currency: string
    provider: string
    status: string
    durationDays: number
    createdAt: string
    paidAt: string | null
  }>
  comments: Array<{
    id: number
    targetType: string
    targetId: number
    content: string
    approved: boolean
    createdAt: string
  }>
  redeemCodes: Array<{
    id: number
    code: string
    durationDays: number
    note: string
    usedAt: string | null
  }>
}

const ROLE_LABELS: Record<UserRow['role'], string> = {
  admin: '管理员',
  vip: 'VIP 会员',
  member: '普通用户',
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  paid: '已支付',
  pending: '待支付',
  failed: '已关闭',
  refunded: '已退款',
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%'
  const bytes = new Uint8Array(12)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export function AdminUsersPanel({
  onMessage,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
}) {
  const [items, setItems] = useState<UserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [qInput, setQInput] = useState('')
  const [appliedQ, setAppliedQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)

  // 详情抽屉状态
  const [detailUserId, setDetailUserId] = useState<number | null>(null)
  const [detail, setDetail] = useState<UserDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailTab, setDetailTab] = useState<'orders' | 'comments' | 'codes'>('orders')
  const [busyAction, setBusyAction] = useState<string | null>(null)

  // 封禁 / 重置密码 / 延期 VIP 表单
  const [confirmBan, setConfirmBan] = useState(false)
  const [banReason, setBanReason] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [copiedPwd, setCopiedPwd] = useState(false)
  const [vipDays, setVipDays] = useState('30')
  const [vipNote, setVipNote] = useState('')

  const reqIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const loadList = useCallback(
    async (targetPage = page, qVal = appliedQ, roleVal = roleFilter, statusVal = statusFilter) => {
      const reqId = ++reqIdRef.current
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLoading(true)
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: '20',
          role: roleVal,
          status: statusVal,
        })
        if (qVal.trim()) params.set('q', qVal.trim())
        const res = await fetch(`/site-api/admin/users?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          items?: UserRow[]
          page?: number
          totalPages?: number
          totalDocs?: number
        }
        if (reqId !== reqIdRef.current) return
        if (!res.ok || !json.ok) {
          onMessage('err', json.error || '加载用户列表失败')
          return
        }
        setItems(json.items || [])
        setPage(json.page || 1)
        setTotalPages(json.totalPages || 1)
        setTotalDocs(json.totalDocs || 0)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (reqId === reqIdRef.current) onMessage('err', '网络异常，加载用户列表失败')
      } finally {
        if (reqId === reqIdRef.current) setLoading(false)
      }
    },
    [appliedQ, onMessage, page, roleFilter, statusFilter],
  )

  useEffect(() => {
    void loadList(1, appliedQ, roleFilter, statusFilter)
    return () => abortRef.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedQ, roleFilter, statusFilter])

  const loadDetail = useCallback(
    async (userId: number) => {
      setDetailUserId(userId)
      setLoadingDetail(true)
      setConfirmBan(false)
      setBanReason('')
      setResetOpen(false)
      setNewPassword('')
      setVipNote('')
      try {
        const res = await fetch(`/site-api/admin/users?userId=${userId}`, { cache: 'no-store' })
        const json = (await res.json().catch(() => ({}))) as UserDetail & { ok?: boolean; error?: string }
        if (!res.ok || !json.ok) {
          onMessage('err', json.error || '读取用户详情失败')
          return
        }
        setDetail({
          user: json.user,
          orders: json.orders || [],
          comments: json.comments || [],
          redeemCodes: json.redeemCodes || [],
        })
      } catch {
        onMessage('err', '网络异常，读取用户详情失败')
      } finally {
        setLoadingDetail(false)
      }
    },
    [onMessage],
  )

  useEffect(() => {
    if (detailUserId === null) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailUserId(null)
    }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [detailUserId])

  const runUserAction = async (payload: Record<string, unknown>, key: string) => {
    if (!detailUserId) return
    setBusyAction(key)
    try {
      const res = await fetch('/site-api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: detailUserId, ...payload }),
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '操作失败')
        return
      }
      onMessage('ok', json.message || '操作成功')
      await Promise.all([loadDetail(detailUserId), loadList(page, appliedQ, roleFilter, statusFilter)])
    } catch {
      onMessage('err', '网络异常，操作失败')
    } finally {
      setBusyAction(null)
    }
  }

  const copyPassword = async () => {
    if (!newPassword) return
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(newPassword)
      } else {
        const ta = document.createElement('textarea')
        ta.value = newPassword
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopiedPwd(true)
      setTimeout(() => setCopiedPwd(false), 1800)
    } catch {
      onMessage('err', '复制失败，请手动选中复制')
    }
  }

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--surface-subtle)',
    borderColor: 'var(--border)',
    color: 'var(--text)',
  }

  return (
    <div className="space-y-4">
      {/* 搜索与筛选栏 */}
      <div
        className="space-y-3 rounded-[10px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              全站用户检索与账号管理
            </h3>
          </div>
          <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
            共 {totalDocs} 位用户
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 @xl:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setAppliedQ(qInput.trim())
            }}
            className="flex items-center gap-1.5 @xl:col-span-5"
          >
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="搜邮箱、昵称或用户 ID..."
                aria-label="搜索用户"
                className="h-11 w-full min-w-0 rounded-[6px] border pl-9 pr-3 text-base sm:h-10 sm:text-xs"
                style={inputStyle}
              />
            </div>
            <button
              type="submit"
              className="touch-manipulation inline-flex h-11 shrink-0 items-center justify-center rounded-[6px] px-4 text-xs font-medium sm:h-10"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              搜索
            </button>
          </form>

          <select
            aria-label="按用户角色筛选"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-11 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs @xl:col-span-3"
            style={inputStyle}
          >
            <option value="all">全部角色</option>
            <option value="vip">VIP 会员</option>
            <option value="member">普通用户</option>
            <option value="admin">管理员</option>
          </select>

          <select
            aria-label="按账号状态筛选"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-11 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs @xl:col-span-3"
            style={inputStyle}
          >
            <option value="all">全部账号状态</option>
            <option value="active">正常可用</option>
            <option value="banned">已封禁/锁定</option>
            <option value="unverified">邮箱未验证</option>
          </select>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadList(page, appliedQ, roleFilter, statusFilter)}
            aria-label="刷新用户列表"
            className="touch-manipulation inline-flex h-11 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium sm:h-10 @xl:col-span-1"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 列表：窄屏卡片，宽屏表格 */}
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在加载用户列表...
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-[8px] border py-10 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
          暂无匹配的用户记录
        </p>
      ) : (
        <>
          {/* 窄容器卡片视图 */}
          <div className="space-y-2.5 @3xl:hidden">
            {items.map((u) => (
              <div
                key={u.id}
                className="space-y-2.5 rounded-[10px] border p-3.5 text-xs"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>
                      {u.displayName}
                      <span className="tabular-nums ml-1.5 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                        #{u.id}
                      </span>
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <p className="truncate text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        {u.email}
                      </p>
                      <CopyButton
                        size="xs"
                        iconOnly
                        text={u.email}
                        title={`复制邮箱 ${u.email}`}
                        ariaLabel={`复制邮箱 ${u.email}`}
                        onError={(msg) => onMessage('err', msg)}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    <span
                      className="rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={
                        u.role === 'admin'
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                          : u.isVipActive
                            ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                            : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                      }
                    >
                      {ROLE_LABELS[u.role]}
                    </span>
                    {u.isBanned && (
                      <span
                        className="rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold"
                        style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                      >
                        已封禁
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <span className="tabular-nums">
                    VIP：{u.role === 'admin' ? '管理员' : u.isVipActive ? (u.vipExpiresAt ? `余 ${u.vipDaysLeft ?? 0} 天` : '永久 VIP') : '未开通'}
                  </span>
                  <span className="tabular-nums">注册：{formatDateTime(u.createdAt)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadDetail(u.id)}
                  className="touch-manipulation inline-flex min-h-[42px] w-full items-center justify-center rounded-[6px] border text-xs font-medium hover:bg-[var(--surface-hover)]"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                >
                  查看 VIP / 订单 / 评论与管控
                </button>
              </div>
            ))}
          </div>

          {/* 宽容器表格视图 */}
          <div className="hidden overflow-x-auto rounded-[10px] border @3xl:block" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b text-[11px]" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                  <th className="px-3.5 py-2.5 font-medium">用户</th>
                  <th className="px-3 py-2.5 font-medium">角色 / 状态</th>
                  <th className="px-3 py-2.5 font-medium">VIP 有效期</th>
                  <th className="px-3 py-2.5 font-medium">注册时间</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {items.map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--surface-subtle)]">
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium" style={{ color: 'var(--text)' }}>
                        {u.displayName}
                        <span className="tabular-nums ml-1.5 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                          #{u.id}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span className="truncate">{u.email}</span>
                        <CopyButton
                          size="xs"
                          iconOnly
                          text={u.email}
                          title={`复制邮箱 ${u.email}`}
                          ariaLabel={`复制邮箱 ${u.email}`}
                          onError={(msg) => onMessage('err', msg)}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold"
                          style={
                            u.role === 'admin'
                              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                              : u.isVipActive
                                ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                                : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                          }
                        >
                          {ROLE_LABELS[u.role]}
                        </span>
                        {u.isBanned ? (
                          <span className="rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
                            已封禁
                          </span>
                        ) : !u.emailVerified ? (
                          <span className="rounded-[4px] px-1.5 py-0.5 text-[10.5px]" style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}>
                            未验邮箱
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="tabular-nums px-3 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                      {u.role === 'admin'
                        ? '管理员'
                        : u.isVipActive
                          ? u.vipExpiresAt
                            ? `${formatDateTime(u.vipExpiresAt).slice(0, 10)}（余 ${u.vipDaysLeft ?? 0} 天）`
                            : '永久 VIP'
                          : '—'}
                    </td>
                    <td className="tabular-nums px-3 py-2.5" style={{ color: 'var(--text-muted)' }}>
                      {formatDateTime(u.createdAt)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void loadDetail(u.id)}
                          className="touch-manipulation inline-flex min-h-8 items-center rounded-[5px] border px-2.5 text-[11px] font-medium hover:bg-[var(--surface-hover)]"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                        >
                          管理详情
                        </button>
                        <a
                          href={u.adminUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="在 Payload 后台打开"
                          aria-label={`在原生后台打开 ${u.email}`}
                          className="touch-manipulation inline-flex h-8 w-8 items-center justify-center rounded-[5px] border hover:bg-[var(--surface-hover)]"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span className="tabular-nums">第 {page} / {totalPages} 页</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadList(page - 1, appliedQ, roleFilter, statusFilter)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>上一页</span>
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadList(page + 1, appliedQ, roleFilter, statusFilter)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <span>下一页</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 用户详情与管控右侧抽屉（Portal 至 body 且 z-[60]，彻底避让顶栏裁切） */}
      {detailUserId !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label="用户详情与账号管控"
          >
            <div
              className="animate-backdrop-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setDetailUserId(null)}
            />
            <div
              className="animate-drawer-right relative z-10 flex h-full w-[520px] max-w-[94vw] flex-col border-l"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
            <div className="flex items-center justify-between gap-2 border-b px-5 py-4" style={{ borderColor: 'var(--border)' }}>
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold" style={{ color: 'var(--text)' }}>
                  {detail?.user.displayName || `用户 #${detailUserId}`}
                </h3>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {detail?.user.email || '正在读取用户资料...'}
                  </p>
                  {detail?.user.email && (
                    <CopyButton
                      size="xs"
                      iconOnly
                      text={detail.user.email}
                      title="复制用户邮箱"
                      ariaLabel="复制用户邮箱"
                      onError={(msg) => onMessage('err', msg)}
                    />
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailUserId(null)}
                aria-label="关闭用户详情抽屉"
                className="touch-manipulation inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingDetail || !detail ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在加载用户 VIP、订单与评论数据...</span>
              </div>
            ) : (
              <div className="flex-1 space-y-5 overflow-y-auto p-5 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                {/* 基础概览卡 */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-[8px] border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>账号角色与状态</p>
                    <p className="mt-1 font-semibold" style={{ color: detail.user.isBanned ? 'var(--danger)' : 'var(--text)' }}>
                      {ROLE_LABELS[detail.user.role]} · {detail.user.isBanned ? '已封禁' : '正常'}
                    </p>
                  </div>
                  <div className="rounded-[8px] border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>VIP 权益状态</p>
                    <p className="tabular-nums mt-1 font-semibold" style={{ color: 'var(--text)' }}>
                      {detail.user.role === 'admin'
                        ? '管理员权限'
                        : detail.user.isVipActive
                          ? detail.user.vipExpiresAt
                            ? `余 ${detail.user.vipDaysLeft ?? 0} 天`
                            : '永久 VIP'
                          : '未开通'}
                    </p>
                  </div>
                </div>

                {/* 账号安全管控：封禁/解封 + 重置密码 */}
                <div className="space-y-3 rounded-[8px] border p-4" style={{ borderColor: 'var(--border)' }}>
                  <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>账号风控与安全操作</span>
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {detail.user.role !== 'admin' && (
                      detail.user.isBanned ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void runUserAction({ action: 'unban' }, 'unban')}
                          className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                          style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          <span>{busyAction === 'unban' ? '解封中...' : '解除封禁'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setConfirmBan((v) => !v)}
                          className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                          style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>封禁账号</span>
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setResetOpen((v) => !v)
                        if (!newPassword) setNewPassword(generateStrongPassword())
                      }}
                      className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>重置登录密码</span>
                    </button>
                  </div>

                  {confirmBan && !detail.user.isBanned && (
                    <div className="space-y-2 rounded-[6px] border p-3" style={{ borderColor: 'var(--danger-border)', backgroundColor: 'var(--danger-soft)' }}>
                      <p className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                        确认封禁该账号？封禁后将立即踢出其所有设备登录态且禁止再次登录。
                      </p>
                      <input
                        type="text"
                        value={banReason}
                        onChange={(e) => setBanReason(e.target.value)}
                        placeholder="封禁原因（选填，将写入操作审计日志）"
                        className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void runUserAction({ action: 'ban', reason: banReason }, 'ban')}
                          className="touch-manipulation min-h-[38px] rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                          style={{ backgroundColor: 'var(--danger)', borderColor: 'var(--danger)', color: '#ffffff' }}
                        >
                          {busyAction === 'ban' ? '封禁中...' : '确认永久封禁'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmBan(false)}
                          className="touch-manipulation min-h-[38px] rounded-[6px] border px-3 text-xs"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}

                  {resetOpen && (
                    <div className="space-y-2 rounded-[6px] border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
                      <label className="block text-xs font-medium" style={{ color: 'var(--text)' }}>
                        设置新密码（至少 8 位，重置后将强制下线该用户旧设备）
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="输入 8 位以上新密码"
                          className="h-10 min-w-[160px] flex-1 rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                        />
                        <button
                          type="button"
                          onClick={() => setNewPassword(generateStrongPassword())}
                          className="touch-manipulation min-h-10 rounded-[6px] border px-2.5 text-xs"
                          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          随机生成
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyPassword()}
                          className="touch-manipulation inline-flex min-h-10 items-center gap-1 rounded-[6px] border px-2.5 text-xs"
                          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                        >
                          {copiedPwd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedPwd ? '已复制' : '复制'}</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAction !== null || newPassword.trim().length < 8}
                          onClick={() => void runUserAction({ action: 'reset_password', newPassword: newPassword.trim() }, 'reset_password')}
                          className="touch-manipulation min-h-[38px] rounded-[6px] px-3.5 text-xs font-medium disabled:opacity-45"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          {busyAction === 'reset_password' ? '重置中...' : '确认重置密码'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetOpen(false)}
                          className="touch-manipulation min-h-[38px] rounded-[6px] border px-3 text-xs"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 快捷 VIP 延期 */}
                <div className="space-y-3 rounded-[8px] border p-4" style={{ borderColor: 'var(--border)' }}>
                  <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    <Crown className="h-3.5 w-3.5" />
                    <span>快捷开通 / 延期 VIP</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '7 天', days: '7' },
                      { label: '30 天', days: '30' },
                      { label: '90 天', days: '90' },
                      { label: '365 天', days: '365' },
                      { label: '永久', days: '0' },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => setVipDays(preset.days)}
                        className="touch-manipulation min-h-8 rounded-[5px] border px-2.5 text-[11px] font-medium transition-colors"
                        style={
                          vipDays === preset.days
                            ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }
                            : { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                        }
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={3650}
                        value={vipDays}
                        onChange={(e) => setVipDays(e.target.value)}
                        aria-label="赠送天数"
                        className="tabular-nums h-10 w-24 rounded-[6px] border px-2.5 text-base sm:text-xs"
                        style={inputStyle}
                      />
                      <span className="shrink-0 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        天
                      </span>
                    </div>
                    <input
                      type="text"
                      value={vipNote}
                      onChange={(e) => setVipNote(e.target.value)}
                      placeholder="备注（选填，填 0 天为永久）"
                      className="h-10 min-w-[140px] flex-1 rounded-[6px] border px-2.5 text-base sm:text-xs"
                      style={inputStyle}
                    />
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runUserAction({ action: 'grant_vip', durationDays: Number(vipDays), note: vipNote }, 'grant_vip')}
                      className="touch-manipulation min-h-10 shrink-0 rounded-[6px] px-3.5 text-xs font-medium disabled:opacity-50"
                      style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                    >
                      {busyAction === 'grant_vip' ? '处理中...' : '确认赠送'}
                    </button>
                  </div>
                </div>

                {/* 关联记录 Tabs：订单 / 评论 / 卡密 */}
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5 border-b pb-2" style={{ borderColor: 'var(--border)' }}>
                    {(
                      [
                        { key: 'orders', label: `支付订单 (${detail.orders.length})` },
                        { key: 'comments', label: `发表评论 (${detail.comments.length})` },
                        { key: 'codes', label: `核销卡密 (${detail.redeemCodes.length})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setDetailTab(t.key)}
                        className="touch-manipulation min-h-9 rounded-[6px] px-3 text-xs font-medium"
                        style={
                          detailTab === t.key
                            ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                            : { backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }
                        }
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {detailTab === 'orders' && (
                    detail.orders.length === 0 ? (
                      <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>暂无支付订单</p>
                    ) : (
                      <div className="divide-y divide-[var(--border)] rounded-[8px] border text-xs" style={{ borderColor: 'var(--border)' }}>
                        {detail.orders.map((o) => (
                          <div key={o.id} className="space-y-1 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-medium" style={{ color: 'var(--text)' }}>{o.orderNo}</span>
                              <span
                                className="rounded px-1.5 py-0.5 text-[10.5px] font-semibold"
                                style={
                                  o.status === 'paid'
                                    ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                                    : o.status === 'refunded'
                                      ? { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                                      : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }
                                }
                              >
                                {ORDER_STATUS_LABELS[o.status] || o.status}
                              </span>
                            </div>
                            <div className="tabular-nums flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              <span>{o.planName} · {o.currency === 'USD' ? '$' : '¥'}{(o.amountCents / 100).toFixed(2)}</span>
                              <span>{formatDateTime(o.paidAt || o.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  )}

                  {detailTab === 'comments' && (
                    detail.comments.length === 0 ? (
                      <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>暂无发表评论</p>
                    ) : (
                      <div className="divide-y divide-[var(--border)] rounded-[8px] border text-xs" style={{ borderColor: 'var(--border)' }}>
                        {detail.comments.map((c) => (
                          <div key={c.id} className="space-y-1 p-3">
                            <p style={{ color: 'var(--text)' }}>{c.content}</p>
                            <div className="tabular-nums flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              <span>{c.targetType}#{c.targetId} · {c.approved ? '已展示' : '待审核'}</span>
                              <span>{formatDateTime(c.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  )}

                  {detailTab === 'codes' && (
                    detail.redeemCodes.length === 0 ? (
                      <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>暂无卡密兑换记录</p>
                    ) : (
                      <div className="divide-y divide-[var(--border)] rounded-[8px] border text-xs" style={{ borderColor: 'var(--border)' }}>
                        {detail.redeemCodes.map((rc) => (
                          <div key={rc.id} className="flex items-center justify-between gap-2 p-3">
                            <div className="min-w-0">
                              <p className="font-mono font-medium" style={{ color: 'var(--text)' }}>{rc.code}</p>
                              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {rc.durationDays === 0 ? '永久 VIP' : `${rc.durationDays} 天`}{rc.note ? ` · ${rc.note}` : ''}
                              </p>
                            </div>
                            <span className="tabular-nums shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {formatDateTime(rc.usedAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>,
          document.body,
        )}
    </div>
  )
}
