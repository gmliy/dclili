'use client'

import { Bookmark as BookmarkIcon, FileText, Film, Folder, FolderPlus, Images, Search, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FormAlert, Input, Select } from '@/components/ui/FormControls'
import type { TargetCollection } from '@/payload-types'

export type AccountBookmarkCardItem = {
  bookmarkId: number
  targetType: TargetCollection
  targetId: number
  folder: string
  title: string
  href: string
  coverUrl: string | null
  meta: string
}

const DEFAULT_FOLDER = '默认收藏'

const TYPE_LABELS: Record<'all' | TargetCollection, string> = {
  all: '全部类型',
  videos: '视频',
  galleries: '写真/图集',
  articles: '文章',
}

export function AccountBookmarksManager({
  initialItems,
  initialFolder,
}: {
  initialItems: AccountBookmarkCardItem[]
  initialFolder?: string
}) {
  const normalizedInitial = initialFolder?.trim() || ''
  const [items, setItems] = useState<AccountBookmarkCardItem[]>(initialItems)
  const [customFolders, setCustomFolders] = useState<string[]>(
    normalizedInitial && normalizedInitial !== DEFAULT_FOLDER ? [normalizedInitial] : [],
  )
  const [selectedFolder, setSelectedFolder] = useState<string>(normalizedInitial || 'ALL')
  const [selectedType, setSelectedType] = useState<'all' | TargetCollection>('all')
  const [keyword, setKeyword] = useState('')
  const [newFolderInput, setNewFolderInput] = useState('')
  const [showNewFolderForm, setShowNewFolderForm] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (!normalizedInitial) return
    setSelectedFolder(normalizedInitial)
    if (normalizedInitial !== DEFAULT_FOLDER) {
      setCustomFolders((prev) => (prev.includes(normalizedInitial) ? prev : [...prev, normalizedInitial]))
    }
  }, [normalizedInitial])

  const folders = useMemo(() => {
    const set = new Set<string>([DEFAULT_FOLDER, ...customFolders])
    for (const item of items) {
      set.add(item.folder || DEFAULT_FOLDER)
    }
    return Array.from(set)
  }, [items, customFolders])

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      const f = item.folder || DEFAULT_FOLDER
      counts.set(f, (counts.get(f) || 0) + 1)
    }
    return counts
  }, [items])

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return items.filter((item) => {
      const f = item.folder || DEFAULT_FOLDER
      if (selectedFolder !== 'ALL' && f !== selectedFolder) return false
      if (selectedType !== 'all' && item.targetType !== selectedType) return false
      if (q && !item.title.toLowerCase().includes(q) && !item.meta.toLowerCase().includes(q)) {
        return false
      }
      return true
    })
  }, [items, selectedFolder, selectedType, keyword])

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault()
    const name = newFolderInput.trim().slice(0, 32)
    if (!name) return
    if (!folders.includes(name)) {
      setCustomFolders((prev) => [...prev, name])
    }
    setSelectedFolder('ALL')
    setNewFolderInput('')
    setShowNewFolderForm(false)
    setNotice({ type: 'ok', text: `已创建收藏夹「${name}」，可在下方任意收藏项的下拉框中直接移入该分组` })
  }

  const handleMoveFolder = async (bookmarkId: number, nextFolder: string) => {
    if (busyId !== null) return
    setBusyId(bookmarkId)
    setNotice(null)
    const prevItems = items
    setItems((prev) =>
      prev.map((it) => (it.bookmarkId === bookmarkId ? { ...it, folder: nextFolder } : it)),
    )
    try {
      const res = await fetch('/site-api/account/bookmarks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookmarkId, folder: nextFolder }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setItems(prevItems)
        setNotice({ type: 'err', text: data.error || '移动收藏夹失败' })
        return
      }
      setNotice({ type: 'ok', text: `已移入「${nextFolder}」` })
    } catch {
      setItems(prevItems)
      setNotice({ type: 'err', text: '网络异常，移动失败' })
    } finally {
      setBusyId(null)
    }
  }

  const handleUnbookmark = async (item: AccountBookmarkCardItem) => {
    if (busyId !== null) return
    setBusyId(item.bookmarkId)
    setNotice(null)
    const prevItems = items
    setItems((prev) => prev.filter((it) => it.bookmarkId !== item.bookmarkId))
    try {
      const res = await fetch('/site-api/engage/bookmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType: item.targetType, targetId: item.targetId }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setItems(prevItems)
        setNotice({ type: 'err', text: data.error || '取消收藏失败' })
      }
    } catch {
      setItems(prevItems)
      setNotice({ type: 'err', text: '网络异常，操作失败' })
    } finally {
      setBusyId(null)
    }
  }

  if (items.length === 0) {
    return (
      <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
        暂无收藏内容，浏览视频、图集或文章时点击「收藏」即可保存至片单。
      </p>
    )
  }

  return (
    <div className="space-y-4">
      {/* 收藏夹分组条 + 新建分组 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedFolder('ALL')}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors"
            style={
              selectedFolder === 'ALL'
                ? {
                    backgroundColor: 'var(--accent)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent-ink)',
                  }
                : {
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <BookmarkIcon className="h-3.5 w-3.5" />
            <span>全部 ({items.length})</span>
          </button>
          {folders.map((folder) => {
            const active = selectedFolder === folder
            const count = folderCounts.get(folder) || 0
            return (
              <button
                key={folder}
                type="button"
                onClick={() => setSelectedFolder(folder)}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                <Folder className="h-3.5 w-3.5" />
                <span>{folder}</span>
                <span className="tabular-nums opacity-75">({count})</span>
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowNewFolderForm((v) => !v)}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-80"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>新建收藏夹</span>
        </button>
      </div>

      {showNewFolderForm && (
        <form
          onSubmit={handleCreateFolder}
          className="flex flex-wrap items-center gap-2 rounded-[8px] border p-3"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          <div className="min-w-0 flex-1">
            <Input
              type="text"
              controlSize="md"
              value={newFolderInput}
              onChange={(e) => setNewFolderInput(e.target.value)}
              maxLength={32}
              placeholder="输入新收藏夹名称（如：稍后再看、灵感合集）"
            />
          </div>
          <Button type="submit" variant="primary" size="md" className="h-[38px]">
            确定创建
          </Button>
        </form>
      )}

      {/* 类型筛选 + 关键词搜索 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'videos', 'galleries', 'articles'] as const).map((t) => {
            const active = selectedType === t
            return (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedType(t)}
                className="h-8 rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors"
                style={
                  active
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
                {TYPE_LABELS[t]}
              </button>
            )
          })}
        </div>

        <div className="w-full sm:w-64">
          <Input
            type="search"
            controlSize="sm"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索收藏标题..."
            leftIcon={<Search className="h-3.5 w-3.5" />}
          />
        </div>
      </div>

      {notice && (
        <FormAlert tone={notice.type === 'ok' ? 'success' : 'error'}>
          {notice.text}
        </FormAlert>
      )}

      {/* 收藏列表 */}
      {filteredItems.length === 0 ? (
        <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          当前筛选条件下暂无匹配收藏
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {filteredItems.map((item) => {
            const Icon =
              item.targetType === 'videos'
                ? Film
                : item.targetType === 'galleries'
                  ? Images
                  : FileText
            return (
              <div
                key={item.bookmarkId}
                className="flex items-start gap-3 rounded-[8px] border p-3 transition-colors"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <Link
                  prefetch={false}
                  href={item.href}
                  className="relative h-16 w-24 shrink-0 overflow-hidden rounded-[6px]"
                  style={{ backgroundColor: 'var(--surface-muted)' }}
                >
                  {item.coverUrl ? (
                    <img
                      src={item.coverUrl}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span
                      className="flex h-full w-full items-center justify-center"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Icon className="h-5 w-5 opacity-45" />
                    </span>
                  )}
                </Link>

                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <Link
                      prefetch={false}
                      href={item.href}
                      className="line-clamp-1 text-sm font-medium hover:underline"
                      style={{ color: 'var(--text)' }}
                    >
                      {item.title}
                    </Link>
                    <p className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {TYPE_LABELS[item.targetType]} · {item.meta}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="w-[144px] shrink-0">
                      <Select
                        controlSize="sm"
                        aria-label={`选择 ${item.title} 所属收藏夹`}
                        disabled={busyId === item.bookmarkId}
                        value={item.folder || DEFAULT_FOLDER}
                        onChange={(e) => handleMoveFolder(item.bookmarkId, e.target.value)}
                      >
                        {folders.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === item.bookmarkId}
                      onClick={() => handleUnbookmark(item)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-[5px] px-2 text-[11px] transition-opacity hover:opacity-75 disabled:opacity-40"
                      style={{ color: 'var(--text-muted)' }}
                      title="取消收藏"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>移出</span>
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
