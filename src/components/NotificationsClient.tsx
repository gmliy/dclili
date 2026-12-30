'use client'

import { Bell, CheckCheck, Crown, MessageSquare, Trash2, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
          >
            <Crown className="h-4 w-4" />
          </div>
        )
      case 'comment':
        return (
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <MessageSquare className="h-4 w-4" />
          </div>
        )
      case 'follow':
        return (
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <UserPlus className="h-4 w-4" />
          </div>
        )
      default:
        return (
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <Bell className="h-4 w-4" />
          </div>
        )
    }
  }

  if (items.length === 0) {
    return (
      <div
        className="rounded-[8px] border border-dashed px-6 py-16 text-center"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <Bell className="mx-auto h-9 w-9 opacity-40" style={{ color: 'var(--text-muted)' }} />
        <h2 className="mt-4 text-base font-semibold" style={{ color: 'var(--text)' }}>
          暂无消息通知
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          当有人关注你、评论你的作品，或 VIP 会员权益变动时，通知会第一时间出现在这里。
        </p>
      </div>
    )
  }

  const filterTabs: { key: FilterKey; label: string; count?: number }[] = [
    { key: 'all', label: '全部', count: unreadCount },
    { key: 'comment', label: '评论与回复', count: unreadByType.comment },
    { key: 'follow', label: '关注动态', count: unreadByType.follow },
    { key: 'vip', label: 'VIP 会员', count: unreadByType.vip },
    { key: 'system', label: '系统通知', count: unreadByType.system },
  ]

  return (
    <div className="space-y-5">
      {/* 筛选栏 + 批量操作 */}
      <div
        className="flex flex-col justify-between gap-3 border-b pb-4 sm:flex-row sm:items-center"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto">
          {filterTabs.map((tab) => {
            const active = filter === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium transition-colors"
                style={
                  active
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="tabular-nums text-[11px] opacity-80">({tab.count})</span>
                )}
              </button>
            )
          })}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnread((v) => !v)}
            aria-pressed={onlyUnread}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors"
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
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              disabled={busy}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
              }}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>全部标为已读</span>
            </button>
          )}
          {readCount > 0 && (
            <button
              type="button"
              onClick={clearReadNotifications}
              disabled={busy}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清空已读</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-[6px] border px-3.5 py-2 text-xs"
          style={{
            backgroundColor: 'var(--danger-soft)',
            borderColor: 'var(--danger)',
            color: 'var(--danger)',
          }}
        >
          {error}
        </p>
      )}

      {filteredItems.length === 0 ? (
        <div
          className="rounded-[8px] border px-6 py-12 text-center text-xs"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          当前分类下暂无通知
        </div>
      ) : (
        <div
          className="divide-y overflow-hidden rounded-[8px] border"
          style={{ borderColor: 'var(--border)' }}
        >
          {filteredItems.map((item) => {
            const safeLink = sanitizeHref(item.link, '')
            const contentBlock = (
              <div className="min-w-0 flex-1">
                <p
                  className="text-sm leading-snug"
                  style={{
                    color: item.read ? 'var(--text-secondary)' : 'var(--text)',
                    fontWeight: item.read ? 400 : 600,
                  }}
                >
                  {item.title}
                </p>
                {item.message && (
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {item.message}
                  </p>
                )}
                <p className="mt-1 tabular-nums text-[11px] sm:hidden" style={{ color: 'var(--text-muted)' }}>
                  {item.createdAt}
                </p>
              </div>
            )

            return (
              <div
                key={item.id}
                className="flex items-start gap-3.5 px-4 py-4 transition-colors sm:px-5"
                style={{
                  backgroundColor: item.read ? 'var(--surface)' : 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="mt-3.5 flex w-2 shrink-0 justify-center">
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

                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums hidden text-xs sm:inline" style={{ color: 'var(--text-muted)' }}>
                    {item.createdAt}
                  </span>
                  {!item.read && !safeLink && (
                    <button
                      type="button"
                      onClick={() => markRead(item.id)}
                      className="min-h-10 rounded-[4px] border px-2.5 text-[11px] font-medium"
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
                    className="inline-flex h-10 w-10 items-center justify-center rounded-[4px] transition-opacity hover:opacity-75"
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
    </div>
  )
}
