'use client'

import { AlertCircle, CheckCircle2, Eye, EyeOff, Info } from 'lucide-react'
import React, { useState } from 'react'

export type ControlSize = 'sm' | 'md' | 'lg'

const INPUT_SIZE_CLASS: Record<ControlSize, string> = {
  sm: 'ui-input-sm',
  md: '',
  lg: 'ui-input-lg',
}

const SELECT_SIZE_CLASS: Record<ControlSize, string> = {
  sm: 'ui-select-sm',
  md: '',
  lg: 'ui-select-lg',
}

export type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  controlSize?: ControlSize
  invalid?: boolean
  leftIcon?: React.ReactNode
  rightElement?: React.ReactNode
  containerClassName?: string
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    controlSize = 'md',
    invalid = false,
    leftIcon,
    rightElement,
    className = '',
    containerClassName = '',
    ...rest
  },
  ref,
) {
  const inputCls = [
    'ui-input',
    INPUT_SIZE_CLASS[controlSize],
    leftIcon ? (controlSize === 'sm' ? 'pl-8' : 'pl-9') : '',
    rightElement ? 'pr-10' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  if (!leftIcon && !rightElement) {
    return (
      <input
        ref={ref}
        data-invalid={invalid ? 'true' : undefined}
        aria-invalid={invalid || undefined}
        className={inputCls}
        {...rest}
      />
    )
  }

  return (
    <div className={`relative flex w-full min-w-0 items-center ${containerClassName}`}>
      {leftIcon && (
        <span
          className="pointer-events-none absolute left-3 flex items-center justify-center"
          style={{ color: 'var(--text-faint)' }}
        >
          {leftIcon}
        </span>
      )}
      <input
        ref={ref}
        data-invalid={invalid ? 'true' : undefined}
        aria-invalid={invalid || undefined}
        className={inputCls}
        {...rest}
      />
      {rightElement && (
        <div className="absolute right-1.5 flex items-center">{rightElement}</div>
      )}
    </div>
  )
})

export type PasswordInputProps = Omit<InputProps, 'type' | 'rightElement'>

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ controlSize = 'lg', ...rest }, ref) {
    const [visible, setVisible] = useState(false)

    return (
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        controlSize={controlSize}
        rightElement={
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? '隐藏密码' : '显示密码'}
            title={visible ? '隐藏密码' : '显示密码'}
            className="flex h-8 w-8 items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--text-muted)' }}
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        }
        {...rest}
      />
    )
  },
)

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid = false, className = '', ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      data-invalid={invalid ? 'true' : undefined}
      aria-invalid={invalid || undefined}
      className={`ui-textarea ${className}`}
      {...rest}
    />
  )
})

export type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
  controlSize?: ControlSize
  invalid?: boolean
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { controlSize = 'md', invalid = false, className = '', ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      data-invalid={invalid ? 'true' : undefined}
      aria-invalid={invalid || undefined}
      className={`ui-select ${SELECT_SIZE_CLASS[controlSize]} ${className}`}
      {...rest}
    />
  )
})

export function FieldLabel({
  htmlFor,
  children,
  hint,
  className = '',
}: {
  htmlFor?: string
  children: React.ReactNode
  hint?: React.ReactNode
  className?: string
}) {
  return (
    <div className={`flex items-center justify-between gap-2 ${className}`}>
      <label
        htmlFor={htmlFor}
        className="block text-[13px] font-medium"
        style={{ color: 'var(--text-body)' }}
      >
        {children}
      </label>
      {hint ? (
        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {hint}
        </span>
      ) : null}
    </div>
  )
}

export function FormAlert({
  tone,
  children,
  className = '',
}: {
  tone: 'error' | 'success' | 'warning' | 'info'
  children: React.ReactNode
  className?: string
}) {
  const styles =
    tone === 'error'
      ? {
          backgroundColor: 'var(--danger-soft)',
          borderColor: 'var(--danger-border)',
          color: 'var(--danger)',
        }
      : tone === 'success'
        ? {
            backgroundColor: 'var(--success-soft)',
            borderColor: 'var(--success-border)',
            color: 'var(--success)',
          }
        : tone === 'warning'
          ? {
              backgroundColor: 'var(--warning-soft)',
              borderColor: 'var(--warning-border)',
              color: 'var(--warning)',
            }
          : {
              backgroundColor: 'var(--info-soft)',
              borderColor: 'var(--info-border)',
              color: 'var(--info)',
            }

  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-[6px] border px-3.5 py-2.5 text-[13px] leading-relaxed ${className}`}
      style={styles}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
