'use client'

import { Calendar, ChevronLeft, ChevronRight, Clock, FileUp, Lock, Trash2, Upload, X } from 'lucide-react'
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'

/* ============================================================================
 * ToggleSwitch — 黑白高级灰统一开关组件（替代杂乱复选框）
 * 触控热区 >= 44px，启用 touch-action: manipulation
 * ============================================================================ */
export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  disabledText = '已锁定',
  label,
  description,
  id,
  className = '',
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  disabledText?: string
  label?: React.ReactNode
  description?: React.ReactNode
  id?: string
  className?: string
}) {
  const autoId = useId()
  const switchId = id || autoId
  const effectiveChecked = disabled && !checked ? false : checked

  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      {(label || description) && (
        <label
          htmlFor={switchId}
          className={`min-w-0 flex-1 select-none ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {label && (
            <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium leading-snug" style={{ color: disabled ? 'var(--text-secondary)' : 'var(--text)' }}>
              <span>{label}</span>
              {disabled && (
                <span
                  className="inline-flex items-center gap-0.5 rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Lock className="h-2.5 w-2.5" />
                  <span>{disabledText}</span>
                </span>
              )}
            </span>
          )}
          {description && (
            <span className="mt-0.5 block text-[11.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {description}
            </span>
          )}
        </label>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={effectiveChecked}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onChange(!checked)
        }}
        className="touch-manipulation relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end disabled:cursor-not-allowed"
      >
        <span
          className="relative inline-flex h-6 w-11 items-center rounded-full border transition-colors duration-150"
          style={
            disabled
              ? {
                  backgroundColor: 'var(--surface-muted)',
                  borderColor: 'var(--border-strong)',
                  borderStyle: 'dashed',
                }
              : effectiveChecked
                ? {
                    backgroundColor: 'var(--accent)',
                    borderColor: 'var(--accent)',
                  }
                : {
                    backgroundColor: 'var(--border-strong)',
                    borderColor: 'var(--border-strong)',
                  }
          }
        >
          <span
            className="inline-flex h-4 w-4 items-center justify-center rounded-full transition-transform duration-150"
            style={{
              backgroundColor: disabled
                ? 'var(--surface-subtle)'
                : effectiveChecked
                  ? 'var(--accent-ink)'
                  : 'var(--surface)',
              border: disabled ? '1px solid var(--border-strong)' : 'none',
              transform: effectiveChecked ? 'translateX(22px)' : 'translateX(3px)',
              boxShadow: disabled ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.24)',
            }}
          >
            {disabled && <Lock className="h-2.5 w-2.5" style={{ color: 'var(--text-muted)' }} />}
          </span>
        </span>
      </button>
    </div>
  )
}

/* ============================================================================
 * FileDropPicker — 全中文文件选择与拖拽上传框（消除浏览器原生英文 Choose Files）
 * ============================================================================ */
function formatPickerBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function FileDropPicker({
  files,
  onChange,
  accept,
  multiple = true,
  disabled = false,
  buttonLabel = '选择图片或压缩包',
  emptyHint = '点击选择或将文件拖拽至此处（支持多图或 .zip / .tar.gz / .7z / .rar）',
}: {
  files: File[]
  onChange: (next: File[]) => void
  accept?: string
  multiple?: boolean
  disabled?: boolean
  buttonLabel?: string
  emptyHint?: string
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const totalBytes = useMemo(() => files.reduce((s, f) => s + f.size, 0), [files])

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList) return
    const next = Array.from(fileList)
    if (next.length > 0) onChange(next)
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (!disabled) handleFiles(e.dataTransfer.files)
      }}
      className="space-y-2.5 rounded-[8px] border border-dashed p-4 text-center transition-colors"
      style={{
        borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
        backgroundColor: dragging ? 'var(--surface-hover)' : 'var(--surface-subtle)',
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          handleFiles(e.target.files)
          e.target.value = ''
        }}
        className="sr-only"
      />

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="touch-manipulation inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border px-4 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          <Upload className="h-4 w-4 shrink-0" />
          <span>{files.length > 0 ? '重新选择文件' : buttonLabel}</span>
        </button>

        {files.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([])}
            className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>清空已选</span>
          </button>
        )}
      </div>

      {files.length > 0 ? (
        <div className="space-y-1">
          <p className="tabular-nums text-xs font-medium" style={{ color: 'var(--text)' }}>
            <FileUp className="mr-1 inline h-3.5 w-3.5 align-text-bottom" />
            已选择 {files.length} 个文件，合计 {formatPickerBytes(totalBytes)}
          </p>
          <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {files
              .slice(0, 3)
              .map((f) => f.name)
              .join('、')}
            {files.length > 3 ? ` 等 ${files.length} 项` : ''}
          </p>
        </div>
      ) : (
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {emptyHint}
        </p>
      )}
    </div>
  )
}

/* ============================================================================
 * ChineseDatePicker & ChineseDateTimePicker
 * 100% 中文化日历与时间选择器，彻底替代英文 mm/dd/yyyy 原生控件
 * - Date 值格式：YYYY-MM-DD（或空字符串）
 * - DateTime 值格式：YYYY-MM-DDTHH:mm（本地时间，或空字符串）
 * ============================================================================ */
const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日']

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function parseDateValue(value: string, withTime: boolean): {
  year: number
  month: number // 0-11
  day: number
  hour: number
  minute: number
  valid: boolean
} {
  const now = new Date()
  if (!value) {
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      hour: withTime ? now.getHours() : 0,
      minute: withTime ? now.getMinutes() : 0,
      valid: false,
    }
  }
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/)
  if (!match) {
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      hour: 0,
      minute: 0,
      valid: false,
    }
  }
  const year = Number(match[1])
  const month = Math.min(11, Math.max(0, Number(match[2]) - 1))
  const day = Math.min(31, Math.max(1, Number(match[3])))
  const hour = match[4] !== undefined ? Math.min(23, Math.max(0, Number(match[4]))) : 0
  const minute = match[5] !== undefined ? Math.min(59, Math.max(0, Number(match[5]))) : 0
  return { year, month, day, hour, minute, valid: true }
}

function formatChineseDisplay(value: string, withTime: boolean): string {
  const parsed = parseDateValue(value, withTime)
  if (!parsed.valid) return ''
  const datePart = `${parsed.year}年${pad2(parsed.month + 1)}月${pad2(parsed.day)}日`
  if (!withTime) return datePart
  return `${datePart} ${pad2(parsed.hour)}:${pad2(parsed.minute)}`
}

function buildValue(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  withTime: boolean,
): string {
  const datePart = `${year}-${pad2(month + 1)}-${pad2(day)}`
  if (!withTime) return datePart
  return `${datePart}T${pad2(hour)}:${pad2(minute)}`
}

function getCalendarCells(year: number, month: number): Array<{ day: number | null; key: string }> {
  const firstDay = new Date(year, month, 1)
  // 周一为 0，周日为 6
  const startOffset = (firstDay.getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: Array<{ day: number | null; key: string }> = []
  for (let i = 0; i < startOffset; i += 1) {
    cells.push({ day: null, key: `empty-start-${i}` })
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({ day: d, key: `day-${d}` })
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, key: `empty-end-${cells.length}` })
  }
  return cells
}

type ChinesePickerBaseProps = {
  value: string
  onChange: (next: string) => void
  withTime?: boolean
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  compact?: boolean
  className?: string
  align?: 'left' | 'right'
}

function ChineseDateBasePicker({
  value,
  onChange,
  withTime = false,
  placeholder,
  ariaLabel,
  disabled = false,
  compact = false,
  className = '',
  align = 'left',
}: ChinesePickerBaseProps) {
  const parsed = useMemo(() => parseDateValue(value, withTime), [value, withTime])
  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(parsed.year)
  const [viewMonth, setViewMonth] = useState(parsed.month)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (open) {
      const p = parseDateValue(value, withTime)
      setViewYear(p.year)
      setViewMonth(p.month)
    }
  }, [open, value, withTime])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const cells = useMemo(() => getCalendarCells(viewYear, viewMonth), [viewYear, viewMonth])
  const display = formatChineseDisplay(value, withTime)
  const defaultPlaceholder = withTime ? '选择日期与时间' : '选择日期'

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const selectDay = (day: number) => {
    const h = parsed.valid ? parsed.hour : 12
    const m = parsed.valid ? parsed.minute : 0
    onChange(buildValue(viewYear, viewMonth, day, h, m, withTime))
    if (!withTime) {
      setOpen(false)
    }
  }

  const applyPresetOffsetDays = (offsetDays: number) => {
    const target = new Date()
    target.setDate(target.getDate() + offsetDays)
    if (withTime) {
      target.setHours(offsetDays === 0 ? target.getHours() : 12, 0, 0, 0)
    }
    onChange(
      buildValue(
        target.getFullYear(),
        target.getMonth(),
        target.getDate(),
        target.getHours(),
        target.getMinutes(),
        withTime,
      ),
    )
    setViewYear(target.getFullYear())
    setViewMonth(target.getMonth())
    if (!withTime) setOpen(false)
  }

  const today = new Date()
  const isToday = (d: number) =>
    today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === d
  const isSelected = (d: number) =>
    parsed.valid && parsed.year === viewYear && parsed.month === viewMonth && parsed.day === d

  return (
    <div ref={wrapRef} className={`relative min-w-0 ${className}`}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel || placeholder || defaultPlaceholder}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={`touch-manipulation flex w-full min-w-0 items-center justify-between gap-2 rounded-[6px] border px-3 text-left transition-colors hover:border-[var(--border-strong)] disabled:opacity-50 ${
            compact ? 'min-h-[44px] sm:min-h-9 text-base sm:text-xs' : 'min-h-[44px] sm:min-h-10 text-base sm:text-sm'
          }`}
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: open ? 'var(--border-focus)' : 'var(--border-strong)',
            color: display ? 'var(--text)' : 'var(--text-muted)',
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span className="tabular-nums truncate">{display || placeholder || defaultPlaceholder}</span>
          </span>
        </button>

        {value && !disabled && (
          <button
            type="button"
            aria-label="清除所选日期"
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
            className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[6px] border transition-colors hover:bg-[var(--surface-hover)] sm:min-h-9 sm:min-w-9"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label={withTime ? '选择日期与时间' : '选择日期'}
          className={`modal-card absolute z-50 mt-1.5 w-[296px] max-w-[calc(100vw-2rem)] rounded-[10px] p-3 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* 年月切换头 */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="上一个月"
              className="touch-manipulation inline-flex h-9 w-9 items-center justify-center rounded-[6px] border hover:bg-[var(--surface-hover)]"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text)' }}>
              {viewYear} 年 {viewMonth + 1} 月
            </span>
            <button
              type="button"
              onClick={goNextMonth}
              aria-label="下一个月"
              className="touch-manipulation inline-flex h-9 w-9 items-center justify-center rounded-[6px] border hover:bg-[var(--surface-hover)]"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* 星期标题 */}
          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            {WEEKDAY_HEADERS.map((w) => (
              <span key={w} className="py-1">
                {w}
              </span>
            ))}
          </div>

          {/* 日期网格 */}
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((cell) => {
              if (cell.day === null) {
                return <span key={cell.key} className="h-9" />
              }
              const selected = isSelected(cell.day)
              const todayFlag = isToday(cell.day)
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => selectDay(cell.day!)}
                  className="touch-manipulation tabular-nums flex h-9 items-center justify-center rounded-[6px] text-xs font-medium transition-colors"
                  style={
                    selected
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                      : todayFlag
                        ? {
                            backgroundColor: 'var(--surface-subtle)',
                            border: '1px solid var(--border-strong)',
                            color: 'var(--text)',
                          }
                        : { color: 'var(--text)' }
                  }
                >
                  {cell.day}
                </button>
              )
            })}
          </div>

          {/* 时间选择（仅 datetime 模式） */}
          {withTime && (
            <div
              className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5"
              style={{ borderColor: 'var(--border)' }}
            >
              <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <Clock className="h-3.5 w-3.5" />
                <span>时间</span>
              </span>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="小时"
                  value={parsed.hour}
                  onChange={(e) => {
                    const nextH = Number(e.target.value)
                    onChange(
                      buildValue(
                        parsed.valid ? parsed.year : viewYear,
                        parsed.valid ? parsed.month : viewMonth,
                        parsed.valid ? parsed.day : today.getDate(),
                        nextH,
                        parsed.valid ? parsed.minute : 0,
                        true,
                      ),
                    )
                  }}
                  className="h-9 rounded-[6px] border px-2 text-base tabular-nums sm:text-xs"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {pad2(h)} 时
                    </option>
                  ))}
                </select>
                <span style={{ color: 'var(--text-muted)' }}>:</span>
                <select
                  aria-label="分钟"
                  value={parsed.minute}
                  onChange={(e) => {
                    const nextM = Number(e.target.value)
                    onChange(
                      buildValue(
                        parsed.valid ? parsed.year : viewYear,
                        parsed.valid ? parsed.month : viewMonth,
                        parsed.valid ? parsed.day : today.getDate(),
                        parsed.valid ? parsed.hour : 12,
                        nextM,
                        true,
                      ),
                    )
                  }}
                  className="h-9 rounded-[6px] border px-2 text-base tabular-nums sm:text-xs"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  {Array.from({ length: 60 }, (_, m) => (
                    <option key={m} value={m}>
                      {pad2(m)} 分
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* 快捷操作行 */}
          <div
            className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t pt-2.5"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => applyPresetOffsetDays(0)}
                className="touch-manipulation rounded-[5px] border px-2 py-1 text-[11px] hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => applyPresetOffsetDays(1)}
                className="touch-manipulation rounded-[5px] border px-2 py-1 text-[11px] hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                明天
              </button>
              <button
                type="button"
                onClick={() => applyPresetOffsetDays(7)}
                className="touch-manipulation rounded-[5px] border px-2 py-1 text-[11px] hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                7 天后
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="touch-manipulation rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              确定
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function ChineseDatePicker(props: Omit<ChinesePickerBaseProps, 'withTime'>) {
  return <ChineseDateBasePicker {...props} withTime={false} />
}

export function ChineseDateTimePicker(props: Omit<ChinesePickerBaseProps, 'withTime'>) {
  return <ChineseDateBasePicker {...props} withTime={true} />
}
