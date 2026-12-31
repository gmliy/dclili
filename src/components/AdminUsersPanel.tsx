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
  Trash2,
  Unlock,
  UserCog,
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
  isSelf?: boolean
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
    targetTitle?: string
    targetUrl?: string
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

  // 角色 / 回收 VIP / 封禁 / 重置密码 / 延期 VIP / 删评状态
  const [selectedRole, setSelectedRole] = useState<UserRow['role']>('member')
  const [confirmRevokeVip, setConfirmRevokeVip] = useState(false)
  const [confirmBan, setConfirmBan] = useState(false)
  const [banReason, setBanReason] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [copiedPwd, setCopiedPwd] = useState(false)
  const [vipDays, setVipDays] = useState('30')
  const [vipNote, setVipNote] = useState('')
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<number | null>(null)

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
      setConfirmRevokeVip(false)
      setConfirmDeleteCommentId(null)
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
        setSelectedRole(json.user.role)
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

  const handleDeleteComment = async (commentId: number) => {
    if (!detailUserId) return
    setBusyAction(`del_comment_${commentId}`)
    try {
      const res = await fetch('/site-api/admin/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'comments', id: commentId, action: 'delete' }),
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '删除评论失败')
        return
      }
      onMessage('ok', json.message || '评论已删除')
      setConfirmDeleteCommentId(null)
      await loadDetail(detailUserId)
    } catch {
      onMessage('err', '网络异常，删除评论失败')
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

  const inputClass =
    'rounded-[6px] border border-neutral-200 bg-white text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none dark:border-neutral-800 dark:bg-[#1a1a1d] dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-neutral-600'

  const canRevokeVip =
    Boolean(detail) &&
    detail!.user.role !== 'admin' &&
    !detail!.user.isSelf &&
    (detail!.user.isVipActive || Boolean(detail!.user.vipExpiresAt) || detail!.user.role === 'vip')

  return (
    <div className="space-y-3.5" data-testid="admin-users-panel">
      {/* 搜索与筛选栏：PC/iPad 单行紧凑，手机端 2 行规整 */}
      <div className="space-y-2.5 rounded-[10px] border border-neutral-200 bg-neutral-50/70 p-3.5 dark:border-neutral-800 dark:bg-[#18181b]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              全站用户检索与账号管控
            </h3>
          </div>
          <span className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
            共 {totalDocs} 位用户
          </span>
        </div>

        <div className="flex flex-col gap-2 md:flex-row md:items-center" data-testid="users-filter-bar">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setAppliedQ(qInput.trim())
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5"
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              <input
                type="search"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="搜邮箱、昵称或用户 ID..."
                aria-label="搜索用户"
                className={`h-9 w-full min-w-0 pl-8 pr-2.5 text-xs ${inputClass}`}
              />
            </div>
            <button
              type="submit"
              className="touch-manipulation inline-flex h-9 shrink-0 items-center justify-center rounded-[6px] bg-neutral-900 px-3.5 text-xs font-medium text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              搜索
            </button>
          </form>

          <div className="flex items-center gap-2 md:shrink-0">
            <select
              aria-label="按用户角色筛选"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className={`h-9 min-w-0 flex-1 px-2.5 text-xs md:w-[124px] md:flex-none ${inputClass}`}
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
              className={`h-9 min-w-0 flex-1 px-2.5 text-xs md:w-[132px] md:flex-none ${inputClass}`}
            >
              <option value="all">全部状态</option>
              <option value="active">正常可用</option>
              <option value="banned">已封禁/锁定</option>
              <option value="unverified">邮箱未验证</option>
            </select>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadList(page, appliedQ, roleFilter, statusFilter)}
              aria-label="刷新用户列表"
              title="刷新用户列表"
              data-testid="users-refresh-btn"
              className="touch-manipulation inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-800 dark:bg-[#141414] dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 列表：骨架屏 -> 响应式 1/2 列紧凑卡片 */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2" aria-busy="true" aria-label="正在加载用户列表">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-[104px] animate-pulse rounded-[10px] border border-neutral-200 bg-neutral-100/70 p-3.5 dark:border-neutral-800 dark:bg-neutral-900/60"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-[8px] border border-neutral-200 py-10 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          暂无匹配的用户记录
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2" data-testid="users-card-grid">
          {items.map((u) => (
            <div
              key={u.id}
              className="flex flex-col justify-between gap-2.5 rounded-[10px] border border-neutral-200 bg-white p-3.5 text-xs transition-colors hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#141414] dark:hover:border-neutral-700"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[13.5px] font-semibold text-neutral-900 dark:text-neutral-100">
                      {u.displayName}
                    </p>
                    <span className="tabular-nums shrink-0 text-[11px] text-neutral-400 dark:text-neutral-500">
                      #{u.id}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1">
                    <p className="truncate text-[11.5px] text-neutral-500 dark:text-neutral-400">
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
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                  <span
                    className={`rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold ${
                      u.role === 'admin'
                        ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-950'
                        : u.isVipActive
                          ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300'
                          : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
                    }`}
                  >
                    {ROLE_LABELS[u.role]}
                  </span>
                  {u.isBanned ? (
                    <span className="rounded-[4px] bg-red-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-400">
                      已封禁
                    </span>
                  ) : !u.emailVerified ? (
                    <span className="rounded-[4px] bg-amber-50 px-1.5 py-0.5 text-[10.5px] text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                      未验邮箱
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-2.5 dark:border-neutral-800/80">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span className="tabular-nums">
                    VIP：
                    {u.role === 'admin'
                      ? '管理员'
                      : u.isVipActive
                        ? u.vipExpiresAt
                          ? `余 ${u.vipDaysLeft ?? 0} 天`
                          : '永久 VIP'
                        : '-'}
                  </span>
                  <span className="tabular-nums">注册：{formatDateTime(u.createdAt).slice(0, 10)}</span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void loadDetail(u.id)}
                    data-testid="user-manage-btn"
                    className="touch-manipulation inline-flex h-8 shrink-0 items-center justify-center rounded-[6px] border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
                  >
                    管理账号
                  </button>
                  <a
                    href={u.adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="在 Payload 后台打开"
                    aria-label={`在原生后台打开 ${u.email}`}
                    className="touch-manipulation inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs text-neutral-600 dark:text-neutral-400">
          <span className="tabular-nums">
            第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadList(page - 1, appliedQ, roleFilter, statusFilter)}
              className="touch-manipulation inline-flex h-9 items-center gap-1 rounded-[6px] border border-neutral-200 bg-white px-3 text-neutral-900 disabled:opacity-45 dark:border-neutral-800 dark:bg-[#141414] dark:text-neutral-100"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>上一页</span>
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadList(page + 1, appliedQ, roleFilter, statusFilter)}
              className="touch-manipulation inline-flex h-9 items-center gap-1 rounded-[6px] border border-neutral-200 bg-white px-3 text-neutral-900 disabled:opacity-45 dark:border-neutral-800 dark:bg-[#141414] dark:text-neutral-100"
            >
              <span>下一页</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 用户详情与管控右侧抽屉（带 dc-admin-embed 作用域 + 显式不透明实色背景，彻底杜绝透明透底与生硬黑框） */}
      {detailUserId !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="dc-admin-embed fixed inset-0 z-[90] flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label="用户详情与账号管控"
            data-testid="user-detail-drawer"
          >
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
              onClick={() => setDetailUserId(null)}
            />
            <div
              data-testid="user-detail-drawer-panel"
              className="relative z-10 flex h-full w-[520px] max-w-[94vw] flex-col border-l border-neutral-200 bg-white text-neutral-900 shadow-2xl dark:border-neutral-800 dark:bg-[#141414] dark:text-neutral-100"
            >
              {/* 抽屉顶栏 */}
              <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-white px-5 py-4 dark:border-neutral-800 dark:bg-[#141414]">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-neutral-900 dark:text-neutral-100">
                    {detail?.user.displayName || `用户 #${detailUserId}`}
                  </h3>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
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
                  className="touch-manipulation inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:bg-[#1a1a1d] dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {loadingDetail || !detail ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-white p-6 text-xs text-neutral-500 dark:bg-[#141414] dark:text-neutral-400">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>正在加载用户 VIP、订单与评论数据...</span>
                </div>
              ) : (
                <div className="flex-1 space-y-4 overflow-y-auto bg-white p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] dark:bg-[#141414]">
                  {/* 基础概览卡 */}
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-[8px] border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-[#1a1a1d]">
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">账号角色与状态</p>
                      <p
                        className={`mt-1 font-semibold ${
                          detail.user.isBanned
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {ROLE_LABELS[detail.user.role]} · {detail.user.isBanned ? '已封禁' : '正常'}
                      </p>
                    </div>
                    <div className="rounded-[8px] border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-[#1a1a1d]">
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">VIP 权益状态</p>
                      <p className="tabular-nums mt-1 font-semibold text-neutral-900 dark:text-neutral-100">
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

                  {/* 角色权限切换 */}
                  <div className="space-y-2.5 rounded-[8px] border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-[#1a1a1d]">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      <UserCog className="h-3.5 w-3.5" />
                      <span>角色权限调整</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="切换用户角色"
                        data-testid="drawer-role-select"
                        value={selectedRole}
                        disabled={detail.user.isSelf || busyAction !== null}
                        onChange={(e) => setSelectedRole(e.target.value as UserRow['role'])}
                        className={`h-9 min-w-[140px] flex-1 px-2.5 text-xs disabled:opacity-50 ${inputClass}`}
                      >
                        <option value="member">普通用户</option>
                        <option value="vip">VIP 会员</option>
                        <option value="admin">管理员</option>
                      </select>
                      <button
                        type="button"
                        data-testid="drawer-role-save-btn"
                        disabled={detail.user.isSelf || busyAction !== null || selectedRole === detail.user.role}
                        onClick={() => void runUserAction({ action: 'set_role', role: selectedRole }, 'set_role')}
                        className="touch-manipulation inline-flex h-9 shrink-0 items-center justify-center rounded-[6px] bg-neutral-900 px-3.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-45 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200"
                      >
                        {busyAction === 'set_role' ? '保存中...' : '保存角色'}
                      </button>
                    </div>
                    {detail.user.isSelf && (
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        当前登录的管理员账号已开启防误操作保护，禁止自行降权或封禁。
                      </p>
                    )}
                  </div>

                  {/* 账号安全管控：封禁/解封 + 重置密码 */}
                  <div className="space-y-3 rounded-[8px] border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-[#1a1a1d]">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>账号风控与安全操作</span>
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {detail.user.role !== 'admin' && !detail.user.isSelf && (
                        detail.user.isBanned ? (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void runUserAction({ action: 'unban' }, 'unban')}
                            className="touch-manipulation inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            <span>{busyAction === 'unban' ? '解封中...' : '解除封禁'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => setConfirmBan((v) => !v)}
                            className="touch-manipulation inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-red-200 bg-white px-3 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:bg-[#141414] dark:text-red-400 dark:hover:bg-red-950/40"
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
                        className="touch-manipulation inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>重置登录密码</span>
                      </button>
                    </div>

                    {confirmBan && !detail.user.isBanned && (
                      <div className="space-y-2 rounded-[6px] border border-red-200 bg-red-50/80 p-3 dark:border-red-900/60 dark:bg-red-950/30">
                        <p className="text-xs font-medium text-red-700 dark:text-red-300">
                          确认封禁该账号？封禁后将立即踢出其所有设备登录态且禁止再次登录。
                        </p>
                        <input
                          type="text"
                          value={banReason}
                          onChange={(e) => setBanReason(e.target.value)}
                          placeholder="封禁原因（选填，将写入操作审计日志）"
                          className={`h-9 w-full px-3 text-xs ${inputClass}`}
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void runUserAction({ action: 'ban', reason: banReason }, 'ban')}
                            className="touch-manipulation h-9 rounded-[6px] bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {busyAction === 'ban' ? '封禁中...' : '确认永久封禁'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBan(false)}
                            className="touch-manipulation h-9 rounded-[6px] border border-neutral-200 bg-white px-3 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-200"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    )}

                    {resetOpen && (
                      <div className="space-y-2 rounded-[6px] border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-[#141414]">
                        <label className="block text-xs font-medium text-neutral-900 dark:text-neutral-100">
                          设置新密码（至少 8 位，重置后将强制下线该用户旧设备）
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="输入 8 位以上新密码"
                            className={`h-9 min-w-[160px] flex-1 px-3 font-mono text-xs ${inputClass}`}
                          />
                          <button
                            type="button"
                            onClick={() => setNewPassword(generateStrongPassword())}
                            className="touch-manipulation h-9 rounded-[6px] border border-neutral-200 bg-neutral-50 px-2.5 text-xs text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                          >
                            随机生成
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyPassword()}
                            className="touch-manipulation inline-flex h-9 items-center gap-1 rounded-[6px] border border-neutral-200 bg-neutral-50 px-2.5 text-xs text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
                          >
                            {copiedPwd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            <span>{copiedPwd ? '已复制' : '复制'}</span>
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction !== null || newPassword.trim().length < 8}
                            onClick={() =>
                              void runUserAction(
                                { action: 'reset_password', newPassword: newPassword.trim() },
                                'reset_password',
                              )
                            }
                            className="touch-manipulation h-9 rounded-[6px] bg-neutral-900 px-3.5 text-xs font-medium text-white disabled:opacity-45 dark:bg-neutral-100 dark:text-neutral-950"
                          >
                            {busyAction === 'reset_password' ? '重置中...' : '确认重置密码'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetOpen(false)}
                            className="touch-manipulation h-9 rounded-[6px] border border-neutral-200 bg-white px-3 text-xs text-neutral-600 dark:border-neutral-700 dark:bg-[#1a1a1d] dark:text-neutral-300"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 快捷 VIP 延期 + 取消/回收 VIP */}
                  <div className="space-y-3 rounded-[8px] border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-[#1a1a1d]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                        <Crown className="h-3.5 w-3.5" />
                        <span>快捷开通 / 延期 VIP</span>
                      </p>
                      <button
                        type="button"
                        data-testid="drawer-revoke-vip-btn"
                        disabled={!canRevokeVip || busyAction !== null}
                        title={
                          detail.user.role === 'admin'
                            ? '管理员账号无需回收 VIP'
                            : !canRevokeVip
                              ? '当前用户未持有有效 VIP'
                              : '一键清零该用户的 VIP 权益'
                        }
                        onClick={() => setConfirmRevokeVip((v) => !v)}
                        className="touch-manipulation inline-flex h-8 items-center gap-1 rounded-[6px] border border-red-200 bg-white px-2.5 text-[11.5px] font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-red-900/60 dark:bg-[#141414] dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <span>取消/回收 VIP</span>
                      </button>
                    </div>

                    {confirmRevokeVip && canRevokeVip && (
                      <div className="space-y-2 rounded-[6px] border border-red-200 bg-red-50/80 p-3 dark:border-red-900/60 dark:bg-red-950/30">
                        <p className="text-xs font-medium text-red-700 dark:text-red-300">
                          确认立即取消并清零该用户的 VIP 权益？其角色将恢复为普通用户且到期时间清空。
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void runUserAction({ action: 'revoke_vip' }, 'revoke_vip')}
                            className="touch-manipulation h-8 rounded-[6px] bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {busyAction === 'revoke_vip' ? '处理中...' : '确认回收 VIP'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeVip(false)}
                            className="touch-manipulation h-8 rounded-[6px] border border-neutral-200 bg-white px-3 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-200"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    )}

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
                          className={`touch-manipulation h-8 rounded-[5px] border px-2.5 text-[11px] font-medium transition-colors ${
                            vipDays === preset.days
                              ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950'
                              : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-300 dark:hover:bg-neutral-800'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-1.5 sm:shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={3650}
                          value={vipDays}
                          onChange={(e) => setVipDays(e.target.value)}
                          aria-label="赠送天数"
                          className={`tabular-nums h-10 w-24 px-2.5 text-xs ${inputClass}`}
                        />
                        <span className="shrink-0 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                          天
                        </span>
                      </div>
                      <input
                        type="text"
                        value={vipNote}
                        onChange={(e) => setVipNote(e.target.value)}
                        placeholder="备注（选填，0 为永久）"
                        className={`h-10 min-w-0 flex-1 px-2.5 text-xs ${inputClass}`}
                      />
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runUserAction(
                            { action: 'grant_vip', durationDays: Number(vipDays), note: vipNote },
                            'grant_vip',
                          )
                        }
                        className="touch-manipulation inline-flex h-10 w-full shrink-0 items-center justify-center rounded-[6px] bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50 sm:w-auto dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200"
                      >
                        {busyAction === 'grant_vip' ? '处理中...' : '确认赠送'}
                      </button>
                    </div>
                  </div>

                  {/* 关联记录 Tabs：订单 / 评论 / 卡密 */}
                  <div className="space-y-3">
                    <div
                      className="flex flex-wrap gap-1.5 border-b border-neutral-200 pb-2.5 dark:border-neutral-800"
                      role="tablist"
                      aria-label="用户关联记录"
                      data-testid="drawer-record-tabs"
                    >
                      {(
                        [
                          { key: 'orders', label: `支付订单 (${detail.orders.length})` },
                          { key: 'comments', label: `发表评论 (${detail.comments.length})` },
                          { key: 'codes', label: `核销卡密 (${detail.redeemCodes.length})` },
                        ] as const
                      ).map((t) => {
                        const isActive = detailTab === t.key
                        return (
                          <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            data-tab-key={t.key}
                            onClick={() => setDetailTab(t.key)}
                            className={`touch-manipulation h-9 rounded-[6px] border px-3 text-xs transition-colors ${
                              isActive
                                ? 'border-neutral-900 bg-neutral-900 font-semibold text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950'
                                : 'border-neutral-200 bg-neutral-100 font-medium text-neutral-600 hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-300 dark:hover:bg-neutral-800'
                            }`}
                          >
                            {t.label}
                          </button>
                        )
                      })}
                    </div>

                    {detailTab === 'orders' &&
                      (detail.orders.length === 0 ? (
                        <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                          暂无支付订单
                        </p>
                      ) : (
                        <div className="divide-y divide-neutral-200 rounded-[8px] border border-neutral-200 text-xs dark:divide-neutral-800 dark:border-neutral-800">
                          {detail.orders.map((o) => (
                            <div key={o.id} className="space-y-1 p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-medium text-neutral-900 dark:text-neutral-100">
                                  {o.orderNo}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                                    o.status === 'paid'
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                      : o.status === 'refunded'
                                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                        : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400'
                                  }`}
                                >
                                  {ORDER_STATUS_LABELS[o.status] || o.status}
                                </span>
                              </div>
                              <div className="tabular-nums flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                                <span>
                                  {o.planName} · {o.currency === 'USD' ? '$' : '¥'}
                                  {(o.amountCents / 100).toFixed(2)}
                                </span>
                                <span>{formatDateTime(o.paidAt || o.createdAt)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}

                    {detailTab === 'comments' &&
                      (detail.comments.length === 0 ? (
                        <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                          暂无发表评论
                        </p>
                      ) : (
                        <div className="divide-y divide-neutral-200 rounded-[8px] border border-neutral-200 text-xs dark:divide-neutral-800 dark:border-neutral-800">
                          {detail.comments.map((c) => {
                            const fallbackUrl = `/admin/collections/${c.targetType}/${c.targetId}`
                            const contentUrl = c.targetUrl || fallbackUrl
                            const deleting = busyAction === `del_comment_${c.id}`
                            return (
                              <div key={c.id} className="space-y-2 p-3">
                                <p className="break-words leading-relaxed text-neutral-900 dark:text-neutral-100">
                                  {c.content}
                                </p>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                                  <span className="tabular-nums">
                                    {c.targetTitle ? `《${c.targetTitle}》` : `${c.targetType}#${c.targetId}`} ·{' '}
                                    {c.approved ? '已展示' : '待审核'} · {formatDateTime(c.createdAt)}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <a
                                      href={contentUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 font-medium text-neutral-700 underline-offset-2 hover:underline dark:text-neutral-300"
                                    >
                                      <span>查看原内容 ↗</span>
                                    </a>
                                    {confirmDeleteCommentId === c.id ? (
                                      <span className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={busyAction !== null}
                                          onClick={() => void handleDeleteComment(c.id)}
                                          className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
                                        >
                                          {deleting ? '删除中...' : '确认删除'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteCommentId(null)}
                                          className="rounded border border-neutral-200 px-1.5 py-0.5 text-[11px] text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
                                        >
                                          取消
                                        </button>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={busyAction !== null}
                                        onClick={() => setConfirmDeleteCommentId(c.id)}
                                        className="inline-flex items-center gap-0.5 font-medium text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        <span>删除评论</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      ))}

                    {detailTab === 'codes' &&
                      (detail.redeemCodes.length === 0 ? (
                        <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                          暂无卡密兑换记录
                        </p>
                      ) : (
                        <div className="divide-y divide-neutral-200 rounded-[8px] border border-neutral-200 text-xs dark:divide-neutral-800 dark:border-neutral-800">
                          {detail.redeemCodes.map((rc) => (
                            <div key={rc.id} className="flex items-center justify-between gap-2 p-3">
                              <div className="min-w-0">
                                <p className="font-mono font-medium text-neutral-900 dark:text-neutral-100">
                                  {rc.code}
                                </p>
                                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                  {rc.durationDays === 0 ? '永久 VIP' : `${rc.durationDays} 天`}
                                  {rc.note ? ` · ${rc.note}` : ''}
                                </p>
                              </div>
                              <span className="tabular-nums shrink-0 text-[11px] text-neutral-500 dark:text-neutral-400">
                                {formatDateTime(rc.usedAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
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
