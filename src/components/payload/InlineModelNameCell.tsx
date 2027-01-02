'use client'

import { Check, Pencil, Plus, Search, X } from 'lucide-react'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import {
  buildModelAliasRegistry,
  formatModelNames,
  MODEL_NAME_MAX_LENGTH,
  normalizeModelName,
  parseModelAliases,
  resolveModelNames,
  splitModelNames,
} from '@/lib/modelNames'

type InlineModelNameCellProps = {
  cellData?: unknown
  collectionSlug?: string
  rowData?: Record<string, unknown> | null
}

type ModelTagOption = {
  id: number
  name: string
  slug: string
  slugCompact: string
  aliases: string[]
  isModel: true
}

const MODEL_TAGS_CACHE_TTL_MS = 15_000
let cachedModelTags: { items: ModelTagOption[]; expiresAt: number } | null = null
let modelTagsInFlight: Promise<ModelTagOption[]> | null = null

async function fetchModelTags(): Promise<ModelTagOption[]> {
  const now = Date.now()
  if (cachedModelTags && cachedModelTags.expiresAt > now) {
    return cachedModelTags.items
  }
  if (modelTagsInFlight) return modelTagsInFlight

  modelTagsInFlight = fetch(
    '/api/tags?where[isModel][equals]=true&limit=500&sort=name&depth=0',
    { credentials: 'include' },
  )
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = (await res.json()) as {
        docs?: Array<{ id?: unknown; name?: unknown; slug?: unknown; aliases?: unknown }>
      }
      const seen = new Set<string>()
      const items: ModelTagOption[] = []
      for (const doc of Array.isArray(json.docs) ? json.docs : []) {
        const name = typeof doc?.name === 'string' ? doc.name.trim() : ''
        if (!name) continue
        const key = name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        const slug = typeof doc?.slug === 'string' ? doc.slug.trim().toLowerCase() : ''
        const aliases = parseModelAliases(typeof doc?.aliases === 'string' ? doc.aliases : '')
          .filter((a) => a.toLowerCase() !== key)
        items.push({
          id: Number(doc?.id ?? 0) || items.length + 1,
          name,
          slug,
          slugCompact: slug.replace(/[-_\s]+/g, ''),
          aliases,
          isModel: true,
        })
      }
      cachedModelTags = { items, expiresAt: Date.now() + MODEL_TAGS_CACHE_TTL_MS }
      return items
    })
    .finally(() => {
      modelTagsInFlight = null
    })

  return modelTagsInFlight
}

type DropdownCandidate = {
  option: ModelTagOption
  matchedAlias: string | null
  score: number
}

function matchModelOptions(options: ModelTagOption[], queryRaw: string): DropdownCandidate[] {
  const query = queryRaw.trim().toLowerCase()
  if (!query) {
    return options.map((option) => ({
      option,
      matchedAlias: option.aliases[0] ?? null,
      score: 0,
    }))
  }
  const compactQuery = query.replace(/[-_\s]+/g, '')
  const matched: DropdownCandidate[] = []

  for (const option of options) {
    const nameLower = option.name.toLowerCase()
    const exactAlias = option.aliases.find((a) => a.toLowerCase() === query) || null
    const partialAlias = exactAlias || option.aliases.find((a) => a.toLowerCase().includes(query)) || null

    if (nameLower === query) {
      matched.push({ option, matchedAlias: null, score: 100 })
      continue
    }
    if (exactAlias) {
      matched.push({ option, matchedAlias: exactAlias, score: 95 })
      continue
    }
    if (nameLower.startsWith(query)) {
      matched.push({ option, matchedAlias: partialAlias, score: 85 })
      continue
    }
    if (nameLower.includes(query)) {
      matched.push({ option, matchedAlias: partialAlias, score: 75 })
      continue
    }
    if (partialAlias) {
      matched.push({ option, matchedAlias: partialAlias, score: 70 })
      continue
    }
    if (
      option.slug &&
      (option.slug.includes(query) || (compactQuery && option.slugCompact.includes(compactQuery)))
    ) {
      matched.push({ option, matchedAlias: null, score: 60 })
    }
  }

  matched.sort((a, b) => b.score - a.score || a.option.name.localeCompare(b.option.name, 'zh-CN'))
  return matched
}

export function InlineModelNameCell(props: InlineModelNameCellProps) {
  const { cellData, collectionSlug, rowData } = props
  const docId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? (rowData as { id?: number | string }).id
      : undefined
  const initialText =
    typeof cellData === 'string'
      ? cellData.trim()
      : rowData && typeof rowData.modelName === 'string'
        ? rowData.modelName.trim()
        : ''

  const [savedValue, setSavedValue] = useState(initialText)
  const [selectedModels, setSelectedModels] = useState<string[]>(() => splitModelNames(initialText))
  const [query, setQuery] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [modelTags, setModelTags] = useState<ModelTagOption[]>(cachedModelTags?.items || [])
  const [loadingTags, setLoadingTags] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; width: number }>({
    left: 12,
    top: 80,
    width: 316,
  })

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  const lastSyncedPropRef = useRef<{ docId: number | string | undefined; initialText: string }>({
    docId,
    initialText,
  })

  const aliasRegistry = useMemo(() => buildModelAliasRegistry(modelTags), [modelTags])

  useEffect(() => {
    const prev = lastSyncedPropRef.current
    if (prev.docId === docId && prev.initialText === initialText) {
      return
    }
    lastSyncedPropRef.current = { docId, initialText }
    setSavedValue(initialText)
    if (!openRef.current) {
      setSelectedModels(splitModelNames(initialText))
      setQuery('')
      setDropdownOpen(false)
    }
  }, [docId, initialText])

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger || typeof window === 'undefined') return
    const rect = trigger.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const pad = 12
    const width = Math.min(336, Math.max(256, viewportW - pad * 2))
    const estimatedHeight = 320

    let left = rect.left
    if (left + width > viewportW - pad) {
      left = viewportW - width - pad
    }
    if (left < pad) left = pad

    let top = rect.bottom + 6
    if (top + estimatedHeight > viewportH - pad && rect.top - estimatedHeight - 6 > pad) {
      top = Math.max(pad, rect.top - estimatedHeight - 6)
    } else if (top + estimatedHeight > viewportH - pad) {
      top = Math.max(pad, viewportH - estimatedHeight - pad)
    }

    setPos({ left: Math.round(left), top: Math.round(top), width: Math.round(width) })
  }, [])

  const closePopover = useCallback(() => {
    setOpen(false)
    setDropdownOpen(false)
    setQuery('')
    setErrorMsg('')
  }, [])

  const openPopover = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()
      e.stopPropagation()
      if (!collectionSlug || docId === undefined || docId === null) return
      setSelectedModels(splitModelNames(savedValue))
      setQuery('')
      setDropdownOpen(true)
      setErrorMsg('')
      updatePopoverPosition()
      setOpen(true)

      setLoadingTags(true)
      fetchModelTags()
        .then((tags) => setModelTags(tags))
        .catch(() => {
          setModelTags([])
        })
        .finally(() => setLoadingTags(false))
    },
    [collectionSlug, docId, savedValue, updatePopoverPosition],
  )

  useEffect(() => {
    if (!open) return
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
    const onResizeOrScroll = () => updatePopoverPosition()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      closePopover()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closePopover()
      }
    }

    window.addEventListener('resize', onResizeOrScroll)
    window.addEventListener('scroll', onResizeOrScroll, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResizeOrScroll)
      window.removeEventListener('scroll', onResizeOrScroll, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, updatePopoverPosition, closePopover])

  const selectedKeySet = useMemo(
    () => new Set(selectedModels.map((name) => name.toLowerCase())),
    [selectedModels],
  )

  const candidates = useMemo(() => matchModelOptions(modelTags, query), [modelTags, query])

  const trimmedQuery = query.trim()
  const exactMatchedCanonical = useMemo(() => {
    if (!trimmedQuery) return null
    return aliasRegistry.canonicalByKey.get(trimmedQuery.toLowerCase()) || null
  }, [aliasRegistry, trimmedQuery])

  const showCreateAction = Boolean(
    trimmedQuery &&
      !exactMatchedCanonical &&
      !selectedKeySet.has(trimmedQuery.toLowerCase()),
  )

  const addModelNames = useCallback(
    (rawInput: string) => {
      const resolved = resolveModelNames(rawInput, aliasRegistry)
      if (resolved.length === 0) return
      setSelectedModels((prev) => {
        const seen = new Set(prev.map((item) => item.toLowerCase()))
        const next = [...prev]
        for (const name of resolved) {
          const key = name.toLowerCase()
          if (!seen.has(key)) {
            seen.add(key)
            next.push(name)
          }
        }
        return next
      })
      setQuery('')
      setDropdownOpen(true)
      inputRef.current?.focus()
    },
    [aliasRegistry],
  )

  const toggleCanonicalModel = useCallback((canonicalName: string) => {
    const clean = canonicalName.trim()
    if (!clean) return
    const key = clean.toLowerCase()
    setSelectedModels((prev) => {
      if (prev.some((item) => item.toLowerCase() === key)) {
        return prev.filter((item) => item.toLowerCase() !== key)
      }
      return [...prev, clean]
    })
    setQuery('')
    setDropdownOpen(true)
    inputRef.current?.focus()
  }, [])

  const removeModel = useCallback((targetName: string) => {
    const key = targetName.toLowerCase()
    setSelectedModels((prev) => prev.filter((item) => item.toLowerCase() !== key))
  }, [])

  const handleSave = useCallback(
    async (explicitNames?: string[]) => {
      if (!collectionSlug || docId === undefined || docId === null || saving) return

      let finalList: string[]
      if (explicitNames !== undefined) {
        finalList = explicitNames
      } else {
        const pendingFromInput = trimmedQuery ? resolveModelNames(trimmedQuery, aliasRegistry) : []
        const merged = [...selectedModels, ...pendingFromInput].map((n) =>
          normalizeModelName(n, aliasRegistry),
        )
        finalList = splitModelNames(merged.join('、'))
      }

      const formatted = formatModelNames(finalList, MODEL_NAME_MAX_LENGTH)

      setSaving(true)
      setErrorMsg('')
      try {
        const res = await fetch(
          `/api/${encodeURIComponent(collectionSlug)}/${encodeURIComponent(String(docId))}`,
          {
            method: 'PATCH',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              modelName: formatted || null,
            }),
          },
        )
        if (!res.ok) {
          let detail = `保存失败 (${res.status})`
          try {
            const errJson = (await res.json()) as {
              errors?: Array<{ message?: string }>
              message?: string
            }
            detail = errJson.errors?.[0]?.message || errJson.message || detail
          } catch {
            // ignore json parse error
          }
          setErrorMsg(detail)
          return
        }
        let committed = formatted
        try {
          const resJson = (await res.json()) as {
            doc?: { modelName?: unknown }
            modelName?: unknown
          }
          const serverVal =
            typeof resJson?.doc?.modelName === 'string'
              ? resJson.doc.modelName.trim()
              : typeof resJson?.modelName === 'string'
                ? resJson.modelName.trim()
                : null
          if (serverVal !== null) {
            committed = serverVal
          }
        } catch {
          // ignore json parse error and use local formatted value
        }
        setSavedValue(committed)
        setSelectedModels(splitModelNames(committed))
        setQuery('')
        setDropdownOpen(false)
        setOpen(false)
      } catch {
        setErrorMsg('网络异常，保存失败，请重试')
      } finally {
        setSaving(false)
      }
    },
    [aliasRegistry, collectionSlug, docId, saving, selectedModels, trimmedQuery],
  )

  const canEdit = Boolean(collectionSlug && docId !== undefined && docId !== null)

  return (
    <div
      className="dc-inline-model-cell"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={!canEdit}
        onClick={openPopover}
        className={`dc-inline-model-trigger ${savedValue ? 'is-set' : 'is-empty'}`}
        data-dc-inline-model-trigger="1"
        data-doc-id={docId !== undefined && docId !== null ? String(docId) : ''}
        title={savedValue ? `出镜模特：${savedValue}（点击修改）` : '点击快捷设置出镜模特'}
        aria-label={savedValue ? `修改出镜模特 ${savedValue}` : '设置出镜模特'}
      >
        <span className="dc-inline-model-trigger__text">{savedValue || '未设置'}</span>
        {canEdit && (
          <Pencil size={11} strokeWidth={2} className="dc-inline-model-trigger__icon" aria-hidden="true" />
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="设置出镜模特"
            className="dc-inline-model-popover"
            data-dc-inline-model-popover="1"
            style={{
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              width: `${pos.width}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dc-inline-model-popover__header">
              <span className="dc-inline-model-popover__title">
                出镜模特{selectedModels.length > 0 ? `（已选 ${selectedModels.length}）` : ''}
              </span>
              <button
                type="button"
                className="dc-inline-model-popover__close"
                aria-label="关闭"
                onClick={closePopover}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>

            {selectedModels.length > 0 && (
              <div className="dc-inline-model-selected" data-dc-inline-model-selected="1">
                {selectedModels.map((name) => (
                  <span
                    key={name}
                    className="dc-inline-model-pill"
                    data-dc-inline-model-tag={name}
                  >
                    <span className="dc-inline-model-pill__label">{name}</span>
                    <button
                      type="button"
                      disabled={saving}
                      className="dc-inline-model-pill__remove"
                      data-dc-inline-model-remove={name}
                      aria-label={`移除 ${name}`}
                      onClick={() => removeModel(name)}
                    >
                      <X size={11} strokeWidth={2.2} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="dc-inline-model-popover__input-row">
              <div className="dc-inline-model-search-box">
                <Search size={13} strokeWidth={2} className="dc-inline-model-search-box__icon" aria-hidden="true" />
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={MODEL_NAME_MAX_LENGTH}
                  value={query}
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setDropdownOpen(true)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (trimmedQuery) {
                        addModelNames(trimmedQuery)
                      } else {
                        void handleSave()
                      }
                    } else if (e.key === 'Backspace' && !query && selectedModels.length > 0) {
                      setSelectedModels((prev) => prev.slice(0, -1))
                    }
                  }}
                  placeholder="搜索已有模特/别名或输入新名，回车添加"
                  className="dc-inline-model-popover__input"
                  data-dc-inline-model-input="1"
                  disabled={saving}
                />
              </div>
            </div>

            {dropdownOpen && (
              <div
                className="dc-inline-model-dropdown"
                data-dc-inline-model-dropdown="1"
                role="listbox"
                aria-label="模特联想列表"
              >
                {loadingTags && modelTags.length === 0 ? (
                  <div className="dc-inline-model-dropdown__empty">加载模特列表中...</div>
                ) : candidates.length > 0 ? (
                  candidates.map(({ option, matchedAlias }) => {
                    const isSelected = selectedKeySet.has(option.name.toLowerCase())
                    const aliasHint =
                      matchedAlias || (trimmedQuery && option.aliases.length > 0 ? option.aliases[0] : null)
                    return (
                      <button
                        key={option.name}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={saving}
                        data-dc-inline-model-option={option.name}
                        onClick={() => toggleCanonicalModel(option.name)}
                        className={`dc-inline-model-option ${isSelected ? 'is-selected' : ''}`}
                      >
                        <span className="dc-inline-model-option__text">
                          <span className="dc-inline-model-option__name">{option.name}</span>
                          {aliasHint && (
                            <span className="dc-inline-model-option__alias">（{aliasHint}）</span>
                          )}
                        </span>
                        {isSelected && (
                          <Check size={13} strokeWidth={2.3} className="dc-inline-model-option__check" />
                        )}
                      </button>
                    )
                  })
                ) : !showCreateAction ? (
                  <div className="dc-inline-model-dropdown__empty">
                    暂无匹配的模特标签，可直接输入新名回车添加
                  </div>
                ) : null}

                {showCreateAction && (
                  <button
                    type="button"
                    disabled={saving}
                    data-dc-inline-model-create="1"
                    onClick={() => addModelNames(trimmedQuery)}
                    className="dc-inline-model-option dc-inline-model-option--create"
                  >
                    <Plus size={13} strokeWidth={2.2} />
                    <span>添加“{trimmedQuery}”</span>
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="dc-inline-model-popover__error" role="alert">
                {errorMsg}
              </div>
            )}

            <div className="dc-inline-model-popover__footer">
              <button
                type="button"
                className="dc-inline-model-btn dc-inline-model-btn--ghost"
                disabled={saving || (selectedModels.length === 0 && !savedValue && !trimmedQuery)}
                onClick={() => {
                  setSelectedModels([])
                  setQuery('')
                  if (savedValue) {
                    void handleSave([])
                  }
                }}
              >
                清空
              </button>
              <div className="dc-inline-model-popover__footer-right">
                <button
                  type="button"
                  className="dc-inline-model-btn dc-inline-model-btn--secondary"
                  disabled={saving}
                  onClick={closePopover}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="dc-inline-model-btn dc-inline-model-btn--primary"
                  disabled={saving}
                  data-dc-inline-model-save="1"
                  onClick={() => void handleSave()}
                >
                  {saving ? (
                    '保存中...'
                  ) : (
                    <>
                      <Check size={13} strokeWidth={2.2} />
                      <span>保存</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
