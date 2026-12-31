'use client'

import { FieldDescription, FieldError, FieldLabel, useField } from '@payloadcms/ui'
import type { TextFieldClientComponent } from 'payload'
import React, { useEffect, useRef, useState } from 'react'

const ENCRYPTED_PREFIX = 'enc:v1:'

export const EncryptedSecretField: TextFieldClientComponent = ({ field, path }) => {
  const { value, setValue, showError, errorMessage } = useField<string>({ path })
  const storedInitialRef = useRef<string>('')
  const [draft, setDraft] = useState('')
  const [markedClear, setMarkedClear] = useState(false)

  const currentVal = typeof value === 'string' ? value : ''
  const isEncryptedStored = currentVal.startsWith(ENCRYPTED_PREFIX)

  useEffect(() => {
    if (isEncryptedStored && !storedInitialRef.current) {
      storedInitialRef.current = currentVal
    }
  }, [currentVal, isEncryptedStored])

  const hasSavedSecret = Boolean(isEncryptedStored || storedInitialRef.current)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value
    setDraft(next)
    setMarkedClear(false)
    if (next.length > 0) {
      setValue(next)
    } else if (storedInitialRef.current) {
      // 留空时恢复原密文值，确保保存其他字段时不会意外清空密钥
      setValue(storedInitialRef.current)
    } else {
      setValue('')
    }
  }

  const handleToggleClear = () => {
    if (markedClear) {
      setMarkedClear(false)
      setDraft('')
      if (storedInitialRef.current) {
        setValue(storedInitialRef.current)
      }
    } else {
      setMarkedClear(true)
      setDraft('')
      setValue('')
    }
  }

  const inputId = `field-${path.replace(/\./g, '__')}`
  const placeholderText = markedClear
    ? '保存后将清除已保存密钥'
    : hasSavedSecret
      ? '已加密保存，留空不修改；输入新值则覆盖'
      : typeof field.admin?.placeholder === 'string'
        ? field.admin.placeholder
        : '请输入密钥'

  return (
    <div
      className={`field-type text dc-secret-field${showError ? ' error' : ''}`}
      style={
        field.admin?.width
          ? ({ '--field-width': field.admin.width } as React.CSSProperties)
          : undefined
      }
    >
      <div className="dc-secret-field__head">
        <FieldLabel htmlFor={inputId} label={field.label} path={path} required={field.required} />
        {hasSavedSecret && (
          <div className="dc-secret-field__meta">
            <span className={`dc-secret-field__badge ${markedClear ? 'is-clearing' : 'is-saved'}`}>
              {markedClear ? '待清除' : '已加密保存'}
            </span>
            <button
              type="button"
              onClick={handleToggleClear}
              className="dc-secret-field__clear-btn"
            >
              {markedClear ? '撤销清除' : '清除密钥'}
            </button>
          </div>
        )}
      </div>

      <div className="field-type__wrap">
        <FieldError message={errorMessage} path={path} showError={showError} />
        <input
          id={inputId}
          name={path}
          type="password"
          autoComplete="new-password"
          disabled={markedClear || Boolean(field.admin?.readOnly)}
          value={draft}
          onChange={handleInputChange}
          placeholder={placeholderText}
          className="dc-secret-field__input"
        />
      </div>

      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  )
}
