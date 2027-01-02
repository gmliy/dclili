'use client'

import { AlertTriangle, ExternalLink, Globe, Layers, Loader2, RefreshCw, Send, X } from 'lucide-react'
import React, { useCallback, useEffect, useState } from 'react'

export function SiteSeoToolsField({ refreshKey = 0 }: { refreshKey?: number } = {}) {
  const [indexNowConfigured, setIndexNowConfigured] = useState(false)
  const [seoNoindex, setSeoNoindex] = useState(false)
  const [loadingStatus, setLoadingStatus] = useState(true)
  const [busy, setBusy] = useState<'sitemap' | 'indexnow_latest' | 'indexnow_all' | null>(null)
  const [confirmAllOpen, setConfirmAllOpen] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/site-api/admin/seo-tools', { cache: 'no-store' })
      if (!res.ok) return
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        indexNowConfigured?: boolean
        seoNoindex?: boolean
      }
      if (json.ok) {
        setIndexNowConfigured(Boolean(json.indexNowConfigured))
        setSeoNoindex(Boolean(json.seoNoindex))
      }
    } catch {
      // ignore
    } finally {
      setLoadingStatus(false)
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus, refreshKey])

  useEffect(() => {
    if (!confirmAllOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmAllOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmAllOpen])

  const runAction = async (action: 'refresh_sitemap' | 'push_indexnow', scope?: 'latest' | 'all') => {
    setBusy(
      action === 'refresh_sitemap'
        ? 'sitemap'
        : scope === 'all'
          ? 'indexnow_all'
          : 'indexnow_latest',
    )
    setNotice(null)
    try {
      const payload =
        action === 'push_indexnow' && scope === 'all'
          ? { action, scope: 'all' }
          : { action }
      const res = await fetch('/site-api/admin/seo-tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json().catch(() => ({}))) as {
        error?: string
        message?: string
        pushed?: number
      }
      if (!res.ok) throw new Error(json.error || '操作失败')
      setNotice({
        type: 'ok',
        text:
          json.message ||
          (typeof json.pushed === 'number'
            ? `已成功推送 ${json.pushed} 条链接至 IndexNow`
            : '操作已完成'),
      })
      void loadStatus()
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '操作失败' })
    } finally {
      setBusy(null)
    }
  }

  const pushDisabled = busy !== null || !indexNowConfigured || seoNoindex
  const pushDisabledTitle = seoNoindex
    ? '全站已开启 noindex，禁止主动推送'
    : !indexNowConfigured
      ? '请先在上方填写并保存 IndexNow 密钥'
      : undefined

  return (
    <div className="dc-admin-embed space-y-3" data-testid="seo-tools-bar">
      <div className="dc-list-toolbar__panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe size={15} />
            <h3 className="m-0 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              Sitemap 与主动推送
            </h3>
          </div>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {loadingStatus
              ? '检查配置中...'
              : seoNoindex
                ? '全站已开启 noindex（暂停推送）'
                : indexNowConfigured
                  ? 'IndexNow 密钥已就绪'
                  : '未配置 IndexNow 密钥'}
          </span>
        </div>

        <p className="m-0 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          直接预览全站 Sitemap、立即刷新索引缓存，或将最新内容 / 全站有效链接主动推送至 IndexNow（无需点击底部保存按钮；修改密钥后请先保存）。
        </p>

        <div className="dc-seo-tools__actions">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="dc-list-toolbar__btn dc-seo-tools__btn"
          >
            <ExternalLink size={13} />
            <span>预览 /sitemap.xml</span>
          </a>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction('refresh_sitemap')}
            className="dc-list-toolbar__btn dc-seo-tools__btn"
          >
            {busy === 'sitemap' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            <span>{busy === 'sitemap' ? '刷新中...' : '刷新 Sitemap 缓存'}</span>
          </button>

          <button
            type="button"
            disabled={pushDisabled}
            title={pushDisabledTitle || '向 IndexNow 推送最新一批已发布内容 URL'}
            onClick={() => void runAction('push_indexnow')}
            data-testid="seo-push-latest-btn"
            className="dc-list-toolbar__btn dc-list-toolbar__btn--primary dc-seo-tools__btn dc-seo-tools__btn--full-mobile disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy === 'indexnow_latest' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            <span>{busy === 'indexnow_latest' ? '推送中...' : '推送最新内容至 IndexNow'}</span>
          </button>

          <button
            type="button"
            disabled={pushDisabled}
            title={pushDisabledTitle || '一次性推送全站已发布且非 noIndex 的有效 Sitemap 链接'}
            onClick={() => setConfirmAllOpen(true)}
            data-testid="seo-push-all-btn"
            className="dc-list-toolbar__btn dc-seo-tools__btn dc-seo-tools__btn--full-mobile disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy === 'indexnow_all' ? <Loader2 size={13} className="animate-spin" /> : <Layers size={13} />}
            <span>{busy === 'indexnow_all' ? '全站推送中...' : '推送全站链接至 IndexNow'}</span>
          </button>
        </div>

        {notice ? (
          <div
            className={`dc-list-toolbar__notice ${notice.type === 'ok' ? 'is-ok' : 'is-err'}`}
            data-testid="seo-tools-notice"
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="关闭提示"
              className="inline-flex h-6 w-6 items-center justify-center border-0 bg-transparent text-current"
            >
              <X size={13} />
            </button>
          </div>
        ) : null}
      </div>

      {confirmAllOpen ? (
        <div
          className="dc-seo-confirm-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dc-seo-push-all-title"
          data-testid="seo-push-all-confirm-dialog"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmAllOpen(false)
          }}
        >
          <div className="dc-seo-confirm-dialog">
            <div className="dc-seo-confirm-dialog__head">
              <span className="dc-seo-confirm-dialog__icon" aria-hidden="true">
                <AlertTriangle size={16} />
              </span>
              <h4 id="dc-seo-push-all-title" className="dc-seo-confirm-dialog__title">
                确认推送全站链接至 IndexNow？
              </h4>
            </div>
            <p className="dc-seo-confirm-dialog__desc">
              仅建议在全站批量改版或导入后使用，将自动跳过 noIndex 页面（去重后单次上限 10,000 条）。
            </p>
            <div className="dc-seo-confirm-dialog__actions">
              <button
                type="button"
                onClick={() => setConfirmAllOpen(false)}
                data-testid="seo-push-all-cancel-btn"
                className="dc-list-toolbar__btn dc-seo-tools__btn"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmAllOpen(false)
                  void runAction('push_indexnow', 'all')
                }}
                data-testid="seo-push-all-confirm-btn"
                className="dc-list-toolbar__btn dc-list-toolbar__btn--primary dc-seo-tools__btn"
              >
                确认推送全站
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
