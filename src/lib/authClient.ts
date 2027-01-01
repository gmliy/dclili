'use client'

import { useEffect, useState } from 'react'

/**
 * 前台客户端登录态同步工具。
 *
 * 背景：前台 layout 为服务端组件，`MobileBottomNav` / `SiteHeader` 的登录态来自 Cookie 渲染。
 * 登录 / 注册成功或退出登录后，fetch 写入的 Set-Cookie 不会触发 RSC 重新渲染，
 * 客户端软导航（router.push）可能命中路由缓存中的旧 payload，导致底栏「登录 ↔ 我的」
 * 需要手动刷新页面才更新。
 *
 * 解决方案：登录态变化时派发 `dclili:auth-change` 自定义事件，订阅组件立即用事件载荷
 * 更新客户端状态（无需等待刷新）；调用方同时触发 router.refresh() 让服务端状态收敛。
 * 另维护「上次登录邮箱」localStorage 键（仅邮箱，严禁存密码），供登录页自动回填。
 */

export const AUTH_CHANGE_EVENT = 'dclili:auth-change'
export const LAST_LOGIN_EMAIL_STORAGE_KEY = 'dclili_last_login_email'

export type AuthChangeUserSummary = {
  id: number | string
  email: string
  nickname?: string | null
  role?: 'admin' | 'vip' | 'member'
}

export type AuthChangeDetail = {
  isLoggedIn: boolean
  /** 登录成功时携带的用户摘要（退出登录时为 null）；仅供客户端即时渲染，服务端刷新后会以真实数据覆盖 */
  user?: AuthChangeUserSummary | null
}

declare global {
  interface WindowEventMap {
    [AUTH_CHANGE_EVENT]: CustomEvent<AuthChangeDetail>
  }
}

/** 派发登录态变更事件（仅浏览器环境生效） */
export function notifyAuthChange(detail: AuthChangeDetail): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent<AuthChangeDetail>(AUTH_CHANGE_EVENT, { detail }))
  } catch {
    // 忽略事件派发异常（如隐私模式限制），不影响主流程
  }
}

/** 读取上次登录邮箱（登录页回填用）；异常或无记录时返回空字符串 */
export function readLastLoginEmail(): string {
  if (typeof window === 'undefined') return ''
  try {
    return (window.localStorage.getItem(LAST_LOGIN_EMAIL_STORAGE_KEY) || '').trim()
  } catch {
    return ''
  }
}

/** 记录本次登录邮箱（仅邮箱，严禁写入密码）；退出登录时不清除该键 */
export function writeLastLoginEmail(email: string): void {
  if (typeof window === 'undefined') return
  const trimmed = (email || '').trim()
  if (!trimmed) return
  try {
    window.localStorage.setItem(LAST_LOGIN_EMAIL_STORAGE_KEY, trimmed)
  } catch {
    // 忽略存储异常（隐私模式 / 配额限制）
  }
}

/**
 * 订阅登录态变更：以服务端渲染值为初始值，收到 auth-change 事件后立即切换。
 * 服务端 props 变化（router.refresh 完成后）会重新同步，保证最终一致。
 */
export function useIsLoggedInFromAuthEvents(serverLoggedIn: boolean): boolean {
  const [loggedIn, setLoggedIn] = useState(serverLoggedIn)

  useEffect(() => {
    setLoggedIn(serverLoggedIn)
  }, [serverLoggedIn])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onChange = (event: WindowEventMap[typeof AUTH_CHANGE_EVENT]) => {
      const detail = event.detail
      if (detail && typeof detail.isLoggedIn === 'boolean') {
        setLoggedIn(detail.isLoggedIn)
      }
    }
    window.addEventListener(AUTH_CHANGE_EVENT, onChange)
    return () => window.removeEventListener(AUTH_CHANGE_EVENT, onChange)
  }, [])

  return loggedIn
}

/**
 * 订阅用户信息变更：登录事件携带用户摘要时即时顶替服务端用户（router.refresh 后以真实数据覆盖），
 * 退出事件立即清空。用于 SiteHeader 等需要用户摘要的客户端组件。
 */
export function useAuthUserFromAuthEvents<TUser extends AuthChangeUserSummary | null>(
  serverUser: TUser,
): TUser {
  const [clientUser, setClientUser] = useState<TUser>(serverUser)

  useEffect(() => {
    setClientUser(serverUser)
  }, [serverUser])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onChange = (event: WindowEventMap[typeof AUTH_CHANGE_EVENT]) => {
      const detail = event.detail
      if (!detail || typeof detail.isLoggedIn !== 'boolean') return
      if (!detail.isLoggedIn) {
        setClientUser(null as TUser)
        return
      }
      const summary = detail.user
      if (summary && summary.email) {
        setClientUser({
          id: summary.id,
          email: summary.email,
          nickname: summary.nickname ?? null,
          role: summary.role ?? 'member',
        } as TUser)
      }
    }
    window.addEventListener(AUTH_CHANGE_EVENT, onChange)
    return () => window.removeEventListener(AUTH_CHANGE_EVENT, onChange)
  }, [])

  return clientUser
}
