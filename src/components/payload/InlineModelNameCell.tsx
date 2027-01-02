'use client'

import { Check, Pencil, X } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type InlineModelNameCellProps = {
  cellData?: unknown
  collectionSlug?: string
  rowData?: Record<string, unknown> | null
}

let cachedModelTags: string[] | null = null
let modelTagsInFlight: Promise<string[]> | null = null

async function fetchModelTags(): Promise<string[]> {
  if (cachedModelTags) return cachedModelTags
  if (modelTagsInFlight) return modelTagsInFlight

  modelTagsInFlight = fetch(
    '/api/tags?where[isModel][equals]=true&limit=200&sort=name&depth=0',
    { credentials: 'include' },
  )
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = (await res.json()) as { docs?: Array<{ name?: unknown }> }
      const names = Array.from(
        new Set(
          (Array.isArray(json.docs) ? json.docs : [])
            .map((doc) => (typeof doc?.name === 'string' ? doc.name.trim() : ''))
            .filter(Boolean),
        ),
      )
      cachedModelTags = names
      return names
    })
    .finally(() => {
      modelTagsInFlight = null
    })

  return modelTagsInFlight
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
  const [draftValue, setDraftValue] = useState(initialText)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [modelTags, setModelTags] = useState<string[]>(cachedModelTags || [])
  const [loadingTags, setLoadingTags] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; width: number }>({
    left: 12,
    top: 80,
    width: 288,
  })

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setSavedValue(initialText)
    if (!open) {
      setDraftValue(initialText)
    }
  }, [initialText, open])

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger || typeof window === 'undefined') return
    const rect = trigger.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const pad = 12
    const width = Math.min(300, Math.max(220, viewportW - pad * 2))
    const estimatedHeight = 236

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
    setErrorMsg('')
  }, [])

  const openPopover = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()
      e.stopPropagation()
      if (!collectionSlug || docId === undefined || docId === null) return
      setDraftValue(savedValue)
      setErrorMsg('')
      updatePopoverPosition()
      setOpen(true)

      if (!cachedModelTags) {
        setLoadingTags(true)
        fetchModelTags()
          .then((tags) => setModelTags(tags))
          .catch(() => {
            setModelTags([])
          })
          .finally(() => setLoadingTags(false))
      } else {
        setModelTags(cachedModelTags)
      }
    },
    [collectionSlug, docId, savedValue, updatePopoverPosition],
  )

  useEffect(() => {
    if (!open) return
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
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

  const handleSave = useCallback(
    async (valueToSave?: string) => {
      if (!collectionSlug || docId === undefined || docId === null || saving) return
      const nextRaw = typeof valueToSave === 'string' ? valueToSave : draftValue
      const trimmed = nextRaw.trim().slice(0, 60)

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
              modelName: trimmed || null,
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
        setSavedValue(trimmed)
        setDraftValue(trimmed)
        setOpen(false)
      } catch {
        setErrorMsg('网络异常，保存失败，请重试')
      } finally {
        setSaving(false)
      }
    },
    [collectionSlug, docId, draftValue, saving],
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
        {canEdit && <Pencil size={11} strokeWidth={2} className="dc-inline-model-trigger__icon" aria-hidden="true" />}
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
              <span className="dc-inline-model-popover__title">出镜模特</span>
              <button
                type="button"
                className="dc-inline-model-popover__close"
                aria-label="关闭"
                onClick={closePopover}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>

            <div className="dc-inline-model-popover__input-row">
              <input
                ref={inputRef}
                type="text"
                maxLength={60}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void handleSave()
                  }
                }}
                placeholder="输入模特名或点选下方标签"
                className="dc-inline-model-popover__input"
                data-dc-inline-model-input="1"
                disabled={saving}
              />
            </div>

            <div className="dc-inline-model-popover__tags">
              {loadingTags ? (
                <span className="dc-inline-model-popover__hint">加载模特标签中...</span>
              ) : modelTags.length > 0 ? (
                <div className="dc-inline-model-popover__chips" data-dc-inline-model-chips="1">
                  {modelTags.map((tagName) => {
                    const isSelected = draftValue.trim() === tagName
                    return (
                      <button
                        key={tagName}
                        type="button"
                        disabled={saving}
                        onClick={() => setDraftValue(tagName)}
                        className={`dc-inline-model-chip ${isSelected ? 'is-active' : ''}`}
                      >
                        {tagName}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <span className="dc-inline-model-popover__hint">
                  暂无已标记为模特的标签，可直接输入
                </span>
              )}
            </div>

            {errorMsg && (
              <div className="dc-inline-model-popover__error" role="alert">
                {errorMsg}
              </div>
            )}

            <div className="dc-inline-model-popover__footer">
              <button
                type="button"
                className="dc-inline-model-btn dc-inline-model-btn--ghost"
                disabled={saving || (!draftValue && !savedValue)}
                onClick={() => {
                  setDraftValue('')
                  if (savedValue) {
                    void handleSave('')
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
