import Link from 'next/link'
import type { UIFieldServerProps } from 'payload'
import React from 'react'

import {
  getReportReasonLabel,
  getReportTargetTypeLabel,
  parseContactMessageDetails,
} from '@/lib/reportLabels'
import { resolveReportSubmitter, resolveReportTarget } from '@/lib/reportSubmitter'

import { ReportCopyEmailButton } from './ReportCopyEmailButton'

function formatReportDateTime(raw?: unknown): string {
  if (!raw) return '—'
  const d = new Date(String(raw))
  if (Number.isNaN(d.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(d)
      .replace(/\//g, '-')
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ')
  }
}

export async function ReportDetailCard(props: UIFieldServerProps) {
  const { data, operation, payload } = props

  if (operation === 'create' || !data || typeof data !== 'object') {
    return null
  }

  const record = data as {
    id?: number | string
    reporter?: unknown
    targetType?: string | null
    targetId?: number | string | null
    reason?: string | null
    details?: string | null
    createdAt?: string | null
  }

  const rawType = typeof record.targetType === 'string' ? record.targetType : ''
  const rawDetails = typeof record.details === 'string' ? record.details : ''
  const targetIdNum = Number(record.targetId)
  const isSiteMessage = rawType === 'site' || targetIdNum === 0

  const [{ isRegisteredUser, email }, target] = await Promise.all([
    resolveReportSubmitter(record.reporter, rawDetails, payload),
    resolveReportTarget(rawType, record.targetId, payload),
  ])

  const parsed = parseContactMessageDetails(rawDetails)
  const cleanBody = parsed.body
  const roleLabel = isRegisteredUser ? '注册用户' : '游客'
  const emailLabel = email || '未留邮箱'
  const typeLabel = getReportTargetTypeLabel(rawType)
  const reasonLabel = getReportReasonLabel(record.reason, rawType, targetIdNum)
  const createdLabel = formatReportDateTime(record.createdAt)
  const ticketIdText =
    record.id !== undefined && record.id !== null && String(record.id).trim() !== ''
      ? `#${record.id}`
      : ''

  return (
    <section
      className="dc-report-card"
      data-report-detail-card="true"
      aria-label="反馈工单详情"
    >
      <header className="dc-report-card__header">
        <div className="dc-report-card__identity">
          <span
            className={`dc-report-role-badge ${
              isRegisteredUser ? 'dc-report-role-badge--user' : 'dc-report-role-badge--guest'
            }`}
            data-report-detail-role={isRegisteredUser ? 'user' : 'guest'}
          >
            {roleLabel}
          </span>
          <span
            className={`dc-report-card__email ${!email ? 'dc-report-card__email--empty' : ''}`}
            data-report-detail-email={email || ''}
          >
            {emailLabel}
          </span>
          {email ? <ReportCopyEmailButton email={email} /> : null}
        </div>

        <div className="dc-report-card__meta">
          <span className="dc-report-card__type-pill" data-report-detail-type="true">
            {isSiteMessage ? `在线留言 · ${reasonLabel}` : `${typeLabel} · ${reasonLabel}`}
          </span>
          <time
            className="dc-report-card__time"
            data-report-detail-time="true"
            dateTime={record.createdAt || undefined}
          >
            {ticketIdText ? `工单 ${ticketIdText} · ` : ''}
            {createdLabel}
          </time>
        </div>
      </header>

      {target.kind === 'content' ? (
        <div className="dc-report-card__target" data-report-detail-target="true">
          <div className="dc-report-card__target-info">
            <span className="dc-report-card__target-label">关联内容</span>
            {target.exists ? (
              <span className="dc-report-card__target-title">
                <span className="dc-report-card__target-cat">
                  {target.categoryName || target.channelLabel}
                </span>
                <span className="dc-report-card__target-sep" aria-hidden="true">
                  ·
                </span>
                <span>{target.title || `#${target.id}`}</span>
              </span>
            ) : (
              <span className="dc-report-card__target-deleted">
                {target.channelLabel} #{target.id}（内容已删除）
              </span>
            )}
          </div>
          {target.exists ? (
            <div className="dc-report-card__target-actions">
              {target.frontHref ? (
                <a
                  href={target.frontHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dc-report-card__action-link"
                >
                  <span>打开前台详情</span>
                  <span aria-hidden="true">↗</span>
                </a>
              ) : null}
              <Link
                href={target.adminHref}
                prefetch={false}
                className="dc-report-card__action-link"
              >
                <span>后台编辑</span>
              </Link>
            </div>
          ) : null}
        </div>
      ) : target.kind === 'comment' ? (
        <div className="dc-report-card__target" data-report-detail-target="true">
          <div className="dc-report-card__target-info">
            <span className="dc-report-card__target-label">关联内容</span>
            {target.exists ? (
              <span className="dc-report-card__target-title">
                <span className="dc-report-card__target-cat">评论</span>
                <span className="dc-report-card__target-sep" aria-hidden="true">
                  ·
                </span>
                <span>{target.snippet || `#${target.id}`}</span>
              </span>
            ) : (
              <span className="dc-report-card__target-deleted">
                评论 #{target.id}（已删除）
              </span>
            )}
          </div>
          {target.exists ? (
            <div className="dc-report-card__target-actions">
              <Link
                href={target.adminHref}
                prefetch={false}
                className="dc-report-card__action-link"
              >
                <span>后台编辑</span>
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="dc-report-card__body-wrap">
        <div className="dc-report-card__section-label">
          {isSiteMessage ? '留言正文' : '反馈 / 举报说明'}
        </div>
        {cleanBody ? (
          <div className="dc-report-card__body" data-report-detail-body="true">
            {cleanBody}
          </div>
        ) : (
          <div
            className="dc-report-card__body dc-report-card__body--empty"
            data-report-detail-body="true"
          >
            （提交人未填写补充说明）
          </div>
        )}
      </div>

      <footer className="dc-report-card__footer">
        <span className="dc-report-card__readonly-note">
          工单原始信息为只读保护，请在下方更新处理状态
        </span>
        <Link
          href="/admin/moderation"
          prefetch={false}
          className="dc-report-card__moderation-link"
          data-report-moderation-link="true"
        >
          <span>前往审核中心回复并发送邮件</span>
          <span aria-hidden="true">→</span>
        </Link>
      </footer>
    </section>
  )
}
