'use client'

import { ExternalLink, Globe, Loader2, RefreshCw, Send, X } from 'lucide-react'
import React, { useCallback, useEffect, useState } from 'react'

export function SiteSeoToolsField({ refreshKey = 0 }: { refreshKey?: number } = {}) {
  const [indexNowConfigured, setIndexNowConfigured] = useState(false)
  const [seoNoindex, setSeoNoindex] = useState(false)
  const [loadingStatus, setLoadingStatus] = useState(true)
  const [busy, setBusy] = useState<'sitemap' | 'indexnow' | null>(null)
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

  const runAction = async (action: 'refresh_sitemap' | 'push_indexnow') => {
    setBusy(action === 'refresh_sitemap' ? 'sitemap' : 'indexnow')
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/seo-tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) throw new Error(json.error || '操作失败')
      setNotice({ type: 'ok', text: json.message || '操作已完成' })
      void loadStatus()
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '操作失败' })
    } finally {
      setBusy(null)
    }
  }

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
          直接预览全站 Sitemap、立即刷新索引缓存，或将最新已发布内容一键主动推送至 IndexNow（无需点击顶部保存按钮；修改密钥后请先保存）。
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="dc-list-toolbar__btn"
          >
            <ExternalLink size={13} />
            <span>预览 /sitemap.xml</span>
          </a>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction('refresh_sitemap')}
            className="dc-list-toolbar__btn"
          >
            {busy === 'sitemap' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            <span>{busy === 'sitemap' ? '刷新中...' : '刷新 Sitemap 缓存'}</span>
          </button>

          <button
            type="button"
            disabled={busy !== null || !indexNowConfigured || seoNoindex}
            title={
              seoNoindex
                ? '全站已开启 noindex，禁止主动推送'
                : !indexNowConfigured
                  ? '请先在上方填写并保存 IndexNow 密钥'
                  : '向 IndexNow 推送最新已发布内容 URL'
            }
            onClick={() => void runAction('push_indexnow')}
            className="dc-list-toolbar__btn dc-list-toolbar__btn--primary disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy === 'indexnow' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            <span>{busy === 'indexnow' ? '推送中...' : '一键推送最新内容至 IndexNow'}</span>
          </button>
        </div>

        {notice ? (
          <div className={`dc-list-toolbar__notice ${notice.type === 'ok' ? 'is-ok' : 'is-err'}`}>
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
    </div>
  )
}
