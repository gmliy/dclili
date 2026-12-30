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
      <div className="flex flex-col items-center justify-center py-10 text-center">
        <span
          className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--surface-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <BookmarkIcon className="h-5 w-5" strokeWidth={1.6} />
        </span>
        <p className="text-[14px] font-medium" style={{ color: 'var(--text)' }}>
          暂无收藏内容
        </p>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          浏览视频、写真或文章时点击收藏，即可在这里按收藏夹分类管理
        </p>
        <Link prefetch={false} href="/explore" className="btn-outline mt-4 min-h-[40px] px-4 text-[13px]">
          去发现内容
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* 收藏夹分组条 + 新建分组 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto pb-0.5">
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

      {/* 统一标准封面卡片网格（手机 2 列 / 平板 3 列 / PC 3-4 列，移动端去卡片套卡片） */}
      {filteredItems.length === 0 ? (
        <p className="py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
          当前筛选条件下暂无匹配内容
        </p>
      ) : (
        <div
          data-testid="account-bookmarks-grid"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4"
        >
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
                className="group flex min-w-0 flex-col overflow-hidden rounded-[8px] transition-colors lg:rounded-[10px] lg:border lg:bg-[var(--surface)]"
                style={{
                  borderColor: 'var(--border)',
                }}
              >
                <Link
                  prefetch={false}
                  href={item.href}
                  className="relative block aspect-[4/3] w-full overflow-hidden rounded-[8px] lg:rounded-none"
                  style={{ backgroundColor: 'var(--surface-muted)' }}
                >
                  {item.coverUrl ? (
                    <img
                      src={item.coverUrl}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      className="media-zoom h-full w-full object-cover object-top"
                    />
                  ) : (
                    <span
                      className="flex h-full w-full items-center justify-center"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Icon className="h-6 w-6 opacity-40" />
                    </span>
                  )}
                  <span className="absolute bottom-1.5 right-1.5 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-white">
                    {TYPE_LABELS[item.targetType]}
                  </span>
                </Link>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 pt-2 lg:p-3">
                  <div className="min-w-0">
                    <Link
                      prefetch={false}
                      href={item.href}
                      className="line-clamp-2 text-[13px] font-medium leading-[1.4] transition-opacity hover:opacity-75"
                      style={{ color: 'var(--text)' }}
                    >
                      {item.title}
                    </Link>
                    <p
                      className="tabular-nums mt-1 truncate text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.meta}
                    </p>
                  </div>

                  <div
                    className="flex items-center justify-between gap-1.5 border-t pt-2"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0 flex-1">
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
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-40 lg:h-8 lg:w-8"
                      style={{ color: 'var(--text-muted)' }}
                      title="取消收藏"
                      aria-label={`取消收藏 ${item.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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
