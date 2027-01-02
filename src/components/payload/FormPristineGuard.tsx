'use client'

import { useDocumentInfo, useForm, useFormModified } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

const NON_MUTATING_KEYS = new Set([
  'Tab',
  'Escape',
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
])

const MUTATING_CONTROL_SELECTOR = [
  'input[type="checkbox"]',
  'input[type="radio"]',
  'input[type="file"]',
  'select',
  '.checkbox-input',
  '.rs__option',
  '.rs__clear-indicator',
  '.rs__multi-value__remove',
  '.array-field__add-row',
  '.array-row__action',
  '.array-row__drag',
  '.file-details__remove',
  '.file-field__remove',
  '.date-time-picker__clear-button',
  '.react-datepicker__day',
  '.react-datepicker__time-list-item',
  '.react-datepicker__month-select',
  '.react-datepicker__year-select',
  '.lexical-toolbar button',
  '[data-dc-media-select]',
  '.drawer .form-submit button',
].join(', ')

/**
 * 防止表单在初始化/挂载阶段因异步水合、富文本规范化或浏览器自动填充导致
 * Payload Form 在用户尚未进行任何真实交互前就被误标为 modified，从而误弹「离开而不保存」弹窗。
 */
export function FormPristineGuard() {
  const { formRef, setModified } = useForm()
  const modified = useFormModified()
  const { collectionSlug, id } = useDocumentInfo()
  const pathname = usePathname() || ''
  const hasUserInteractedRef = useRef(false)

  useEffect(() => {
    hasUserInteractedRef.current = false
  }, [pathname, collectionSlug, id])

  useEffect(() => {
    if (typeof document === 'undefined') return

    const isInsideFormOrOverlay = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false
      const formEl = formRef?.current
      if (formEl && formEl.contains(target)) {
        // 排除保存/导航链接等非编辑操作
        if (target.closest('a[href]')) return false
        return true
      }
      // 表单打开的选择浮层/日期选择器/抽屉内交互
      if (
        target.closest(
          '.rs__menu, .react-datepicker, .react-datepicker-popper, .drawer__content, .modal__content',
        )
      ) {
        if (target.closest('.doc-drawer__header-close, .drawer__header__close, .drawer__close')) {
          return false
        }
        return true
      }
      return false
    }

    const markInteractedOnInput = (event: Event) => {
      if (!event.isTrusted) return
      if (!isInsideFormOrOverlay(event.target)) return
      hasUserInteractedRef.current = true
    }

    const markInteractedOnKeydown = (event: KeyboardEvent) => {
      if (!event.isTrusted) return
      if (NON_MUTATING_KEYS.has(event.key)) return
      if ((event.ctrlKey || event.metaKey) && !['v', 'x', 'z', 'y', 'b', 'i', 'u'].includes(event.key.toLowerCase())) {
        return
      }
      if (!isInsideFormOrOverlay(event.target)) return
      hasUserInteractedRef.current = true
    }

    const markInteractedOnPointer = (event: Event) => {
      if (!event.isTrusted) return
      const target = event.target
      if (!(target instanceof Element)) return
      if (!isInsideFormOrOverlay(target)) return
      if (target.closest(MUTATING_CONTROL_SELECTOR)) {
        hasUserInteractedRef.current = true
      }
    }

    document.addEventListener('beforeinput', markInteractedOnInput, true)
    document.addEventListener('input', markInteractedOnInput, true)
    document.addEventListener('change', markInteractedOnInput, true)
    document.addEventListener('paste', markInteractedOnInput, true)
    document.addEventListener('cut', markInteractedOnInput, true)
    document.addEventListener('drop', markInteractedOnInput, true)
    document.addEventListener('keydown', markInteractedOnKeydown, true)
    document.addEventListener('pointerdown', markInteractedOnPointer, true)
    document.addEventListener('click', markInteractedOnPointer, true)

    return () => {
      document.removeEventListener('beforeinput', markInteractedOnInput, true)
      document.removeEventListener('input', markInteractedOnInput, true)
      document.removeEventListener('change', markInteractedOnInput, true)
      document.removeEventListener('paste', markInteractedOnInput, true)
      document.removeEventListener('cut', markInteractedOnInput, true)
      document.removeEventListener('drop', markInteractedOnInput, true)
      document.removeEventListener('keydown', markInteractedOnKeydown, true)
      document.removeEventListener('pointerdown', markInteractedOnPointer, true)
      document.removeEventListener('click', markInteractedOnPointer, true)
    }
  }, [formRef])

  useEffect(() => {
    if (modified && !hasUserInteractedRef.current) {
      setModified(false)
    }
  }, [modified, setModified])

  return null
}
