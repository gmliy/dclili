'use client'

import { Bell, CheckCheck, Crown, Megaphone, MessageSquare, Trash2, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { sanitizeHref } from '@/lib/url'

type NotificationListItem = {
  id: number
  type: 'comment' | 'follow' | 'vip' | 'system'
  title: string
  message: string
  link: string
  read: boolean
  createdAt: string
}

type FilterKey = 'all' | 'comment' | 'follow' | 'vip' | 'system'

type NotificationsClientProps = {
  initialItems: NotificationListItem[]
}

export function NotificationsClient({ initialItems }: NotificationsClientProps) {
  const router = useRouter()
  const [items, setItems] = useState(initialItems)

  useEffect(() => {
    setItems(initialItems)
  }, [initialItems])

  const [filter, setFilter] = useState<FilterKey>('all')
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pendingIdsRef = useRef<Set<number>>(new Set())

  const unreadCount = items.filter((item) => !item.read).length
  const readCount = items.length - unreadCount

  const unreadByType = useMemo(() => {
    const counts = { comment: 0, follow: 0, vip: 0, system: 0 }
    for (const item of items) {
      if (!item.read && item.type in counts) {
        counts[item.type] += 1
      }
    }
    return counts
  }, [items])

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (onlyUnread && item.read) return false
      if (filter === 'all') return true
      return item.type === filter
    })
  }, [items, filter, onlyUnread])

  const markRead = async (id: number) => {
    if (pendingIdsRef.current.has(id)) return
    const target = items.find((item) => item.id === id)
    if (!target || target.read) return
    pendingIdsRef.current.add(id)
    setError(null)
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, read: true } : item)))
    try {
      const res = await fetch('/site-api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) {
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, read: false } : item)))
        setError('标记已读失败，请稍后重试')
        return
      }
      router.refresh()
    } catch {
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, read: false } : item)))
      setError('网络异常，标记已读失败')
    } finally {
      pendingIdsRef.current.delete(id)
    }
  }

  const markAllRead = async () => {
    if (busy || unreadCount === 0) return
    const snapshot = items
    setBusy(true)
    setError(null)
    setItems((prev) => prev.map((item) => ({ ...item, read: true })))
    try {
      const res = await fetch('/site-api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAll: true }),
      })
      if (!res.ok) {
        setItems(snapshot)
        setError('全部标为已读失败，请稍后重试')
        return
      }
      router.refresh()
    } catch {
      setItems(snapshot)
      setError('网络异常，操作失败')
    } finally {
      setBusy(false)
    }
  }

  const deleteNotification = async (id: number) => {
    if (pendingIdsRef.current.has(id)) return
    const targetIndex = items.findIndex((item) => item.id === id)
    if (targetIndex === -1) return
    const removedItem = items[targetIndex]
    pendingIdsRef.current.add(id)
    setError(null)
    setItems((prev) => prev.filter((item) => item.id !== id))
    const restoreItem = () => {
      setItems((prev) => {
        if (prev.some((item) => item.id === removedItem.id)) return prev
        const next = [...prev]
        next.splice(Math.min(targetIndex, next.length), 0, removedItem)
        return next
      })
    }
    try {
      const res = await fetch('/site-api/notifications/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) {
        restoreItem()
        setError('删除通知失败，请稍后重试')
        return
      }
      router.refresh()
    } catch {
      restoreItem()
      setError('网络异常，删除失败')
    } finally {
      pendingIdsRef.current.delete(id)
    }
  }

  const clearReadNotifications = async () => {
    if (busy || readCount === 0) return
    const snapshot = items
    setBusy(true)
    setError(null)
    setItems((prev) => prev.filter((item) => !item.read))
    try {
      const res = await fetch('/site-api/notifications/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearRead: true }),
      })
      if (!res.ok) {
        setItems(snapshot)
        setError('清空已读通知失败，请稍后重试')
        return
      }
      router.refresh()
    } catch {
      setItems(snapshot)
      setError('网络异常，操作失败')
    } finally {
      setBusy(false)
    }
  }

  const renderIcon = (type: NotificationListItem['type']) => {
    switch (type) {
      case 'vip':
        return (
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full lg:h-9 lg:w-9"
            style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
          >
            <Crown className="h-3.5 w-3.5 lg:h-4 lg:w-4" strokeWidth={1.7} />
          </div>
        )
      case 'comment':
        return (
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border lg:h-9 lg:w-9"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <MessageSquare className="h-3.5 w-3.5 lg:h-4 lg:w-4" strokeWidth={1.7} />
          </div>
        )
      case 'follow':
        return (
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border lg:h-9 lg:w-9"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <UserPlus className="h-3.5 w-3.5 lg:h-4 lg:w-4" strokeWidth={1.7} />
          </div>
        )
      default:
        return (
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border lg:h-9 lg:w-9"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <Bell className="h-3.5 w-3.5 lg:h-4 lg:w-4" strokeWidth={1.7} />
          </div>
        )
    }
  }

  const filterTabs: Array<{
    key: FilterKey
    label: string
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
    unread: number
  }> = [
    { key: 'all', label: '全部', icon: Bell, unread: unreadCount },
    { key: 'comment', label: '评论回复', icon: MessageSquare, unread: unreadByType.comment },
    { key: 'follow', label: '关注动态', icon: UserPlus, unread: unreadByType.follow },
    { key: 'vip', label: 'VIP 会员', icon: Crown, unread: unreadByType.vip },
    { key: 'system', label: '系统通知', icon: Megaphone, unread: unreadByType.system },
  ]

  const activeTabMeta = filterTabs.find((t) => t.key === filter) || filterTabs[0]

  return (
    <div
      data-testid="notifications-layout"
      className="grid grid-cols-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-stretch lg:gap-6"
    >
      {/* ==================== iPad / 手机端 (< 1024px) 极简无框下划线 Tab + 克制工具栏 ==================== */}
      <div className="min-w-0 space-y-2 lg:hidden">
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <h1
              className="truncate text-[17px] font-semibold tracking-[-0.015em]"
              style={{ color: 'var(--text)' }}
            >
              消息通知
            </h1>
            {unreadCount > 0 && (
              <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {unreadCount} 未读
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setOnlyUnread((v) => !v)}
              aria-pressed={onlyUnread}
              className="inline-flex min-h-[44px] items-center rounded-[8px] px-2.5 text-[12px] font-medium transition-colors"
              style={{
                color: onlyUnread ? 'var(--text)' : 'var(--text-secondary)',
                fontWeight: onlyUnread ? 600 : 500,
              }}
            >
              {onlyUnread ? '看全部' : '仅未读'}
            </button>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                disabled={busy}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium transition-opacity hover:opacity-75 disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>全已读</span>
              </button>
            )}
            {readCount > 0 && (
              <button
                type="button"
                onClick={clearReadNotifications}
                disabled={busy}
                aria-label="清空已读通知"
                className="inline-flex min-h-[44px] items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium transition-opacity hover:opacity-75 disabled:opacity-40"
                style={{ color: 'var(--text-muted)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">清空已读</span>
              </button>
            )}
          </div>
        </div>

        <div
          data-testid="notifications-mobile-tabs"
          role="tablist"
          aria-label="消息通知分类"
          className="scroll-hint-x -mx-4 flex items-center gap-5 overflow-x-auto border-b px-4 sm:-mx-6 sm:gap-7 sm:px-6"
          style={{ borderColor: 'var(--border)' }}
        >
          {filterTabs.map((tab) => {
            const active = filter === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-tab-key={tab.key}
                onClick={() => setFilter(tab.key)}
                className="relative inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap border-0 bg-transparent text-[13.5px] transition-colors"
                style={{
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                <span>{tab.label}</span>
                {tab.unread > 0 && (
                  <span className="tabular-nums text-[11px] opacity-75">{tab.unread}</span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--text)' }}
                  />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* ==================== PC 端 (>= 1024px) 左侧固定 240px 分类菜单 ==================== */}
      <aside className="hidden min-w-0 lg:flex lg:flex-col">
        <div
          data-testid="notifications-sidebar"
          className="flex h-full flex-col rounded-[12px] border p-4"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="border-b px-2 pb-3.5" style={{ borderColor: 'var(--border)' }}>
            <h1
              className="text-[16px] font-semibold tracking-[-0.015em]"
              style={{ color: 'var(--text)' }}
            >
              消息通知
            </h1>
            <p className="mt-0.5 tabular-nums text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {unreadCount > 0 ? `${unreadCount} 条未读消息` : '全部消息已读'}
            </p>
          </div>

          <nav
            aria-label="消息通知分类"
            role="tablist"
            className="mt-3 flex flex-col gap-0.5"
          >
            {filterTabs.map((tab) => {
              const Icon = tab.icon
              const active = filter === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[8px] px-3 text-left text-[13.5px] transition-colors ${
                    active ? 'font-semibold' : 'font-normal hover:bg-[var(--surface-subtle)]'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--surface-subtle)' : 'transparent',
                    color: active ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={active ? 1.9 : 1.6} />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {tab.unread > 0 && (
                    <span
                      className="tabular-nums shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none"
                      style={
                        active
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                          : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                      }
                    >
                      {tab.unread}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>
      </aside>

      {/* ==================== 右侧消息列表主区域（PC 撑满 min-h-[420px] 卡片 / 移动端通栏分隔行） ==================== */}
      <section
        data-testid="notifications-main-card"
        className="flex min-w-0 flex-col lg:min-h-[420px] lg:rounded-[12px] lg:border lg:bg-[var(--surface)]"
        style={{ borderColor: 'var(--border)' }}
      >
        {/* PC 端顶部工具条：当前分类标题 + 仅看未读 / 全部标为已读 / 清空已读 */}
        <div
          data-testid="notifications-pc-toolbar"
          className="hidden items-center justify-between gap-3 border-b px-5 py-3.5 lg:flex"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
              {activeTabMeta.label}
            </h2>
            <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {filteredItems.length} 条
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyUnread((v) => !v)}
              aria-pressed={onlyUnread}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border px-3 text-[12px] font-medium transition-colors"
              style={
                onlyUnread
                  ? {
                      backgroundColor: 'var(--accent)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent-ink)',
                    }
                  : {
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              <span>仅看未读</span>
              {unreadCount > 0 && <span className="tabular-nums opacity-80">({unreadCount})</span>}
            </button>

            <button
              type="button"
              onClick={markAllRead}
              disabled={busy || unreadCount === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border px-3 text-[12px] font-medium transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>全部标为已读</span>
            </button>

            <button
              type="button"
              onClick={clearReadNotifications}
              disabled={busy || readCount === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border px-3 text-[12px] font-medium transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清空已读</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="px-0 pt-2 lg:px-5 lg:pt-4">
            <p
              role="alert"
              className="rounded-[8px] border px-3.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--danger-soft)',
                borderColor: 'var(--danger)',
                color: 'var(--danger)',
              }}
            >
              {error}
            </p>
          </div>
        )}

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <span
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <Bell className="h-5 w-5" strokeWidth={1.6} />
            </span>
            <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text)' }}>
              暂无消息通知
            </h2>
            <p className="mt-1.5 max-w-xs text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              当有人关注你、评论你的作品，或 VIP 会员权益变动时，通知会第一时间出现在这里。
            </p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
            <Bell className="h-6 w-6 opacity-35" style={{ color: 'var(--text-muted)' }} />
            <p className="mt-2.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {onlyUnread ? '当前分类下暂无未读通知' : '当前分类下暂无通知'}
            </p>
          </div>
        ) : (
          <div
            data-testid="notifications-list"
            className="-mx-4 divide-y sm:-mx-6 lg:mx-0"
            style={{ borderColor: 'var(--border)' }}
          >
            {filteredItems.map((item) => {
              const safeLink = sanitizeHref(item.link, '')
              const contentBlock = (
                <div className="min-w-0 flex-1">
                  <p
                    className="text-[13.5px] leading-snug lg:text-[14px]"
                    style={{
                      color: item.read ? 'var(--text-secondary)' : 'var(--text)',
                      fontWeight: item.read ? 400 : 600,
                    }}
                  >
                    {item.title}
                  </p>
                  {item.message && (
                    <p
                      className="mt-1 line-clamp-2 text-[12px] leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.message}
                    </p>
                  )}
                  <p className="mt-1 tabular-nums text-[11px] lg:hidden" style={{ color: 'var(--text-muted)' }}>
                    {item.createdAt}
                  </p>
                </div>
              )

              return (
                <div
                  key={item.id}
                  className="flex items-start gap-3 px-4 py-3.5 transition-colors sm:px-6 lg:gap-3.5 lg:px-5 lg:py-4"
                  style={{
                    backgroundColor: item.read ? 'transparent' : 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="mt-3 flex w-1.5 shrink-0 justify-center">
                    {!item.read && (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: 'var(--text)' }}
                        aria-label="未读"
                      />
                    )}
                  </div>

                  {renderIcon(item.type)}

                  {safeLink ? (
                    <Link
                      prefetch={false}
                      href={safeLink}
                      onClick={() => {
                        if (!item.read) void markRead(item.id)
                      }}
                      className="min-w-0 flex-1"
                    >
                      {contentBlock}
                    </Link>
                  ) : (
                    contentBlock
                  )}

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="tabular-nums hidden text-[12px] lg:inline" style={{ color: 'var(--text-muted)' }}>
                      {item.createdAt}
                    </span>
                    {!item.read && !safeLink && (
                      <button
                        type="button"
                        onClick={() => markRead(item.id)}
                        className="inline-flex min-h-[44px] items-center rounded-[6px] px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--surface-muted)] lg:min-h-8 lg:border lg:px-2.5"
                        style={{
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        已读
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteNotification(item.id)}
                      aria-label="删除通知"
                      title="删除通知"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-[6px] transition-opacity hover:opacity-75 lg:h-8 lg:w-8"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
