'use client'

import Link from 'next/link'
import React from 'react'

export function RichFieldDescription({ path }: { path?: string }) {
  if (path === 'allowRegistration') {
    return (
      <div className="field-description">
        取消勾选后，前台{' '}
        <a href="/register" target="_blank" rel="noopener noreferrer" className="dc-inline-link">
          /register ↗
        </a>{' '}
        将暂停新用户注册（不影响已有用户登录）
      </div>
    )
  }

  if (path === 'requireEmailVerification') {
    return (
      <div className="field-description">
        开启前请先在{' '}
        <Link href="/admin/globals/system-integrations" prefetch={false} className="dc-inline-link">
          「服务与密钥设置 → 邮件发信」
        </Link>{' '}
        配置并测通发信通道；不影响老用户与管理员
      </div>
    )
  }

  if (path === 'commentRequireApproval') {
    return (
      <div className="field-description">
        勾选后，普通用户发表的评论需在{' '}
        <Link href="/admin/collections/comments" prefetch={false} className="dc-inline-link">
          「评论管理」
        </Link>{' '}
        审核通过才会公开显示
      </div>
    )
  }

  if (path === 'allowUserSubmissions') {
    return (
      <div className="field-description">
        取消勾选后，普通用户访问{' '}
        <a href="/submit" target="_blank" rel="noopener noreferrer" className="dc-inline-link">
          /submit ↗
        </a>{' '}
        显示「暂未开放投稿」，且 /site-api/submit 拒绝非管理员提交（管理员不受影响）
      </div>
    )
  }

  return null
}
