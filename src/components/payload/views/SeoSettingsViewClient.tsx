'use client'

import {
  Check,
  ChevronDown,
  Code2,
  Globe,
  Image as ImageIcon,
  Layers,
  LineChart,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { SiteSeoToolsField } from '../SiteSeoToolsField'

type SeoMediaPreview = {
  id: number
  url: string
  filename: string
  alt: string
  width: number | null
  height: number | null
}

type SeoFormState = {
  seoHomeTitle: string
  seoPhotosTitle: string
  seoPhotosDescription: string
  seoVideosTitle: string
  seoVideosDescription: string
  seoArticlesTitle: string
  seoArticlesDescription: string
  seoSeriesTitle: string
  seoSeriesDescription: string
  photosLabel: string
  videosLabel: string
  articlesLabel: string
  seoDefaultImage: number | null
  seoDefaultDescription: string
  seoTitleSuffix: string
  seoNoindex: boolean
  seoDefaultKeywords: string
  googleSiteVerification: string
  bingSiteVerification: string
  baiduSiteVerification: string
  yandexSiteVerification: string
  indexNowKey: string
  twitterHandle: string
  telegramChannel: string
  instagramUrl: string
  socialOtherUrls: string
  umamiScriptUrl: string
  umamiWebsiteId: string
  googleAnalyticsId: string
  cloudflareBeaconToken: string
  clarityProjectId: string
  baiduTongjiId: string
  customRobotsTxt: string
  customHeadCode: string
  customBodyEndCode: string
}

const EMPTY_FORM: SeoFormState = {
  seoHomeTitle: '',
  seoPhotosTitle: '',
  seoPhotosDescription: '',
  seoVideosTitle: '',
  seoVideosDescription: '',
  seoArticlesTitle: '',
  seoArticlesDescription: '',
  seoSeriesTitle: '',
  seoSeriesDescription: '',
  photosLabel: '',
  videosLabel: '',
  articlesLabel: '',
  seoDefaultImage: null,
  seoDefaultDescription: '',
  seoTitleSuffix: '',
  seoNoindex: false,
  seoDefaultKeywords: '',
  googleSiteVerification: '',
  bingSiteVerification: '',
  baiduSiteVerification: '',
  yandexSiteVerification: '',
  indexNowKey: '',
  twitterHandle: '',
  telegramChannel: '',
  instagramUrl: '',
  socialOtherUrls: '',
  umamiScriptUrl: '',
  umamiWebsiteId: '',
  googleAnalyticsId: '',
  cloudflareBeaconToken: '',
  clarityProjectId: '',
  baiduTongjiId: '',
  customRobotsTxt: '',
  customHeadCode: '',
  customBodyEndCode: '',
}

function generateIndexNowKey(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function toFormState(data: Partial<SeoFormState>): SeoFormState {
  return {
    seoHomeTitle: data.seoHomeTitle || '',
    seoPhotosTitle: data.seoPhotosTitle || '',
    seoPhotosDescription: data.seoPhotosDescription || '',
    seoVideosTitle: data.seoVideosTitle || '',
    seoVideosDescription: data.seoVideosDescription || '',
    seoArticlesTitle: data.seoArticlesTitle || '',
    seoArticlesDescription: data.seoArticlesDescription || '',
    seoSeriesTitle: data.seoSeriesTitle || '',
    seoSeriesDescription: data.seoSeriesDescription || '',
    photosLabel: data.photosLabel || '',
    videosLabel: data.videosLabel || '',
    articlesLabel: data.articlesLabel || '',
    seoDefaultImage: typeof data.seoDefaultImage === 'number' ? data.seoDefaultImage : null,
    seoDefaultDescription: data.seoDefaultDescription || '',
    seoTitleSuffix: data.seoTitleSuffix || '',
    seoNoindex: data.seoNoindex === true,
    seoDefaultKeywords: data.seoDefaultKeywords || '',
    googleSiteVerification: data.googleSiteVerification || '',
    bingSiteVerification: data.bingSiteVerification || '',
    baiduSiteVerification: data.baiduSiteVerification || '',
    yandexSiteVerification: data.yandexSiteVerification || '',
    indexNowKey: data.indexNowKey || '',
    twitterHandle: data.twitterHandle || '',
    telegramChannel: data.telegramChannel || '',
    instagramUrl: data.instagramUrl || '',
    socialOtherUrls: data.socialOtherUrls || '',
    umamiScriptUrl: data.umamiScriptUrl || '',
    umamiWebsiteId: data.umamiWebsiteId || '',
    googleAnalyticsId: data.googleAnalyticsId || '',
    cloudflareBeaconToken: data.cloudflareBeaconToken || '',
    clarityProjectId: data.clarityProjectId || '',
    baiduTongjiId: data.baiduTongjiId || '',
    customRobotsTxt: data.customRobotsTxt || '',
    customHeadCode: data.customHeadCode || '',
    customBodyEndCode: data.customBodyEndCode || '',
  }
}

export function SeoSettingsViewClient() {
  const [form, setForm] = useState<SeoFormState>(EMPTY_FORM)
  const [savedForm, setSavedForm] = useState<SeoFormState>(EMPTY_FORM)
  const [imagePreview, setImagePreview] = useState<SeoMediaPreview | null>(null)
  const [savedImagePreview, setSavedImagePreview] = useState<SeoMediaPreview | null>(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [toolsRefreshKey, setToolsRefreshKey] = useState(0)

  const [openSections, setOpenSections] = useState({
    core: true,
    channels: false,
    analytics: false,
    advanced: false,
  })

  // 媒体库选择器状态
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerItems, setPickerItems] = useState<SeoMediaPreview[]>([])
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(savedForm), [form, savedForm])

  const loadSettings = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/site-api/admin/seo-settings', { cache: 'no-store' })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        data?: Partial<SeoFormState> & { seoDefaultImagePreview?: SeoMediaPreview | null }
      }
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || '读取 SEO 设置失败')
      }
      const next = toFormState(json.data)
      setForm(next)
      setSavedForm(next)
      setImagePreview(json.data.seoDefaultImagePreview || null)
      setSavedImagePreview(json.data.seoDefaultImagePreview || null)
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '读取 SEO 设置失败' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const loadMediaLibrary = useCallback(async (queryText: string) => {
    setPickerLoading(true)
    try {
      const params = new URLSearchParams({
        limit: '24',
        sort: '-createdAt',
        depth: '0',
      })
      const trimmed = queryText.trim()
      if (trimmed) {
        params.set('where[or][0][filename][contains]', trimmed)
        params.set('where[or][1][alt][contains]', trimmed)
      }
      const res = await fetch(`/api/media?${params.toString()}`, { cache: 'no-store' })
      const json = (await res.json().catch(() => ({}))) as {
        docs?: Array<{
          id?: number
          url?: string
          filename?: string
          alt?: string
          mimeType?: string
          width?: number | null
          height?: number | null
        }>
      }
      const list: SeoMediaPreview[] = (json.docs || [])
        .filter((d) => typeof d.id === 'number' && (!d.mimeType || d.mimeType.startsWith('image/')))
        .map((d) => ({
          id: d.id as number,
          url: d.url || (d.filename ? `/api/media/file/${encodeURIComponent(d.filename)}` : ''),
          filename: d.filename || `#${d.id}`,
          alt: d.alt || '',
          width: typeof d.width === 'number' ? d.width : null,
          height: typeof d.height === 'number' ? d.height : null,
        }))
      setPickerItems(list)
    } catch {
      setPickerItems([])
    } finally {
      setPickerLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!pickerOpen) return
    const timer = window.setTimeout(() => {
      void loadMediaLibrary(pickerQuery)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [pickerOpen, pickerQuery, loadMediaLibrary])

  const updateField = <K extends keyof SeoFormState>(key: K, value: SeoFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleUploadImage = async (file: File) => {
    setUploadingImage(true)
    setNotice(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('_payload', JSON.stringify({ alt: file.name.replace(/\.[^.]+$/, '') || 'SEO 默认社交分享图' }))
      const res = await fetch('/api/media', {
        method: 'POST',
        body: fd,
      })
      const json = (await res.json().catch(() => ({}))) as {
        doc?: {
          id?: number
          url?: string
          filename?: string
          alt?: string
          width?: number | null
          height?: number | null
        }
        errors?: Array<{ message?: string }>
      }
      if (!res.ok || !json.doc?.id) {
        throw new Error(json.errors?.[0]?.message || '上传封面图失败')
      }
      const uploaded: SeoMediaPreview = {
        id: json.doc.id,
        url: json.doc.url || (json.doc.filename ? `/api/media/file/${encodeURIComponent(json.doc.filename)}` : ''),
        filename: json.doc.filename || file.name,
        alt: json.doc.alt || '',
        width: typeof json.doc.width === 'number' ? json.doc.width : null,
        height: typeof json.doc.height === 'number' ? json.doc.height : null,
      }
      updateField('seoDefaultImage', uploaded.id)
      setImagePreview(uploaded)
      setNotice({ type: 'ok', text: '封面图已上传，点击底部「保存设置」后生效' })
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '上传封面图失败' })
    } finally {
      setUploadingImage(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleSave = useCallback(async () => {
    if (saving) return
    setSaving(true)
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/seo-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
        data?: Partial<SeoFormState> & { seoDefaultImagePreview?: SeoMediaPreview | null }
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || '保存 SEO 设置失败')
      }
      if (json.data) {
        const synced = toFormState(json.data)
        setForm(synced)
        setSavedForm(synced)
        setImagePreview(json.data.seoDefaultImagePreview || null)
        setSavedImagePreview(json.data.seoDefaultImagePreview || null)
      } else {
        setSavedForm(form)
        setSavedImagePreview(imagePreview)
      }
      setToolsRefreshKey((k) => k + 1)
      setNotice({ type: 'ok', text: json.message || 'SEO 设置已保存并立即生效' })
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '保存 SEO 设置失败' })
    } finally {
      setSaving(false)
    }
  }, [form, imagePreview, saving])

  const handleReset = () => {
    setForm(savedForm)
    setImagePreview(savedImagePreview)
    setNotice(null)
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void handleSave()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleSave])

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  if (loading) {
    return (
      <div className="dc-seo-view">
        <div className="dc-seo-card dc-seo-card--loading">
          <Loader2 size={18} className="animate-spin" />
          <span>正在加载 SEO 设置...</span>
        </div>
      </div>
    )
  }

  return (
    <div className="dc-seo-view" data-testid="seo-settings-view">
      {notice ? (
        <div
          className={`dc-list-toolbar__notice ${notice.type === 'ok' ? 'is-ok' : 'is-err'}`}
          role="status"
          data-testid="seo-save-notice"
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="dc-seo-notice-close"
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      {/* 分组 1：SEO、站长验证与官方社媒 */}
      <section className="dc-seo-card" data-section="core">
        <button
          type="button"
          className="dc-seo-card__toggle"
          aria-expanded={openSections.core}
          onClick={() => toggleSection('core')}
        >
          <span className="dc-seo-card__title-wrap">
            <Globe size={16} strokeWidth={1.8} />
            <span className="dc-seo-card__title">SEO、站长验证与官方社媒（选填）</span>
          </span>
          <ChevronDown
            size={16}
            className={`dc-seo-card__chevron ${openSections.core ? 'is-open' : ''}`}
          />
        </button>

        {openSections.core ? (
          <div className="dc-seo-card__body">
            {/* 首页专属 SEO 标题 */}
            <div className="dc-seo-field">
              <label htmlFor="seo-home-title" className="dc-seo-label">
                首页专属 SEO 标题（选填）
              </label>
              <input
                id="seo-home-title"
                type="text"
                value={form.seoHomeTitle}
                onChange={(e) => updateField('seoHomeTitle', e.target.value)}
                placeholder="留空时自动回退为「站点名称 · 站点副标题」"
                className="dc-seo-input"
              />
              <p className="dc-seo-desc">
                仅作用于前台首页 &lt;title&gt;（直接使用绝对标题，不再拼接页面标题后缀）；留空自动回退现有规则。
              </p>
            </div>

            {/* 全站默认社交分享封面图 */}
            <div className="dc-seo-field">
              <label className="dc-seo-label">全站默认社交分享封面图</label>
              <div className="dc-seo-media-box">
                {imagePreview?.url ? (
                  <div className="dc-seo-media-box__preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imagePreview.url}
                      alt={imagePreview.alt || imagePreview.filename}
                      className="dc-seo-media-box__thumb"
                    />
                    <div className="dc-seo-media-box__meta">
                      <span className="dc-seo-media-box__name" title={imagePreview.filename}>
                        {imagePreview.filename}
                      </span>
                      <span className="dc-seo-media-box__dim">
                        #{imagePreview.id}
                        {imagePreview.width && imagePreview.height
                          ? ` · ${imagePreview.width}×${imagePreview.height}`
                          : ''}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="dc-seo-media-box__empty">
                    <ImageIcon size={16} />
                    <span>尚未设置默认分享封面图（建议 1200×630）</span>
                  </div>
                )}

                <div className="dc-seo-media-box__actions">
                  <button
                    type="button"
                    className="dc-list-toolbar__btn"
                    onClick={() => setPickerOpen((v) => !v)}
                  >
                    <ImageIcon size={13} />
                    <span>{pickerOpen ? '收起媒体库' : '从媒体库选择'}</span>
                  </button>

                  <button
                    type="button"
                    className="dc-list-toolbar__btn"
                    disabled={uploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadingImage ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    <span>{uploadingImage ? '上传中...' : '上传新图'}</span>
                  </button>

                  {form.seoDefaultImage ? (
                    <button
                      type="button"
                      className="dc-list-toolbar__btn"
                      onClick={() => {
                        updateField('seoDefaultImage', null)
                        setImagePreview(null)
                      }}
                    >
                      <Trash2 size={13} />
                      <span>清除</span>
                    </button>
                  ) : null}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void handleUploadImage(file)
                    }}
                  />
                </div>
              </div>

              {pickerOpen ? (
                <div className="dc-seo-picker" data-testid="seo-media-picker">
                  <div className="dc-seo-picker__search">
                    <Search size={14} />
                    <input
                      type="text"
                      value={pickerQuery}
                      onChange={(e) => setPickerQuery(e.target.value)}
                      placeholder="按文件名或描述搜索媒体库..."
                      className="dc-seo-picker__input"
                    />
                    {pickerQuery ? (
                      <button
                        type="button"
                        onClick={() => setPickerQuery('')}
                        aria-label="清空搜索"
                        className="dc-seo-picker__clear"
                      >
                        <X size={13} />
                      </button>
                    ) : null}
                  </div>

                  {pickerLoading ? (
                    <div className="dc-seo-picker__empty">
                      <Loader2 size={15} className="animate-spin" />
                      <span>加载媒体库...</span>
                    </div>
                  ) : pickerItems.length === 0 ? (
                    <div className="dc-seo-picker__empty">暂无可选图片，请先上传新图</div>
                  ) : (
                    <div className="dc-seo-picker__grid">
                      {pickerItems.map((item) => {
                        const selected = form.seoDefaultImage === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`dc-seo-picker__item ${selected ? 'is-selected' : ''}`}
                            onClick={() => {
                              updateField('seoDefaultImage', item.id)
                              setImagePreview(item)
                              setPickerOpen(false)
                            }}
                            title={item.filename}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={item.url} alt={item.alt || item.filename} loading="lazy" />
                            {selected ? (
                              <span className="dc-seo-picker__badge" aria-label="已选中">
                                <Check size={12} />
                              </span>
                            ) : null}
                            <span className="dc-seo-picker__caption">{item.filename}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              <p className="dc-seo-desc">
                首页、频道页或未设置封面图的内容在微信 / Telegram / X 分享时显示的默认预览大图（建议 1200×630）。
              </p>
            </div>

            {/* 全站默认 SEO 描述 */}
            <div className="dc-seo-field">
              <label htmlFor="seo-default-desc" className="dc-seo-label">
                全站默认 SEO 描述（Meta Description）
              </label>
              <textarea
                id="seo-default-desc"
                rows={3}
                value={form.seoDefaultDescription}
                onChange={(e) => updateField('seoDefaultDescription', e.target.value)}
                placeholder="留空时自动回退站点副标题；子页面未单独设置描述时自动使用此默认描述"
                className="dc-seo-textarea"
              />
              <p className="dc-seo-desc">建议 60~160 字，用于搜索引擎结果摘要与社交分享默认描述。</p>
            </div>

            {/* 页面标题后缀 & noindex */}
            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-title-suffix" className="dc-seo-label">
                  页面标题后缀
                </label>
                <input
                  id="seo-title-suffix"
                  type="text"
                  value={form.seoTitleSuffix}
                  onChange={(e) => updateField('seoTitleSuffix', e.target.value)}
                  placeholder="例如： - DCLILI（留空走默认「 · 站点名称」）"
                  className="dc-seo-input"
                />
                <p className="dc-seo-desc">自动拼接在子页面标题末尾；留空时默认使用「 · 站点名称」。</p>
              </div>

              <div className="dc-seo-field">
                <span className="dc-seo-label">搜索引擎收录控制</span>
                <label className="dc-seo-checkbox-card">
                  <input
                    id="seo-noindex"
                    type="checkbox"
                    checked={form.seoNoindex}
                    onChange={(e) => updateField('seoNoindex', e.target.checked)}
                    className="dc-seo-checkbox"
                  />
                  <span>
                    <strong>禁止搜索引擎收录（全站 noindex）</strong>
                    <span className="dc-seo-checkbox-sub">
                      开启后前台输出 robots: noindex, nofollow 且 /robots.txt 返回 Disallow: /；关闭时恢复正常收录与 Sitemap 指向
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {/* 默认关键词 */}
            <div className="dc-seo-field">
              <label htmlFor="seo-default-keywords" className="dc-seo-label">
                全站默认 SEO 关键词（逗号分隔）
              </label>
              <input
                id="seo-default-keywords"
                type="text"
                value={form.seoDefaultKeywords}
                onChange={(e) => updateField('seoDefaultKeywords', e.target.value)}
                placeholder="例如：高清写真, 4K视频, 人像摄影, 精品图集"
                className="dc-seo-input"
              />
            </div>

            {/* 站长验证 */}
            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-google-verify" className="dc-seo-label">
                  Google 站长验证码
                </label>
                <input
                  id="seo-google-verify"
                  type="text"
                  value={form.googleSiteVerification}
                  onChange={(e) => updateField('googleSiteVerification', e.target.value)}
                  placeholder="填写 meta 标签中的 content 值"
                  className="dc-seo-input"
                />
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-bing-verify" className="dc-seo-label">
                  必应（Bing）站长验证码
                </label>
                <input
                  id="seo-bing-verify"
                  type="text"
                  value={form.bingSiteVerification}
                  onChange={(e) => updateField('bingSiteVerification', e.target.value)}
                  placeholder="填写 msvalidate.01 的 content 值"
                  className="dc-seo-input"
                />
              </div>
            </div>

            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-baidu-verify" className="dc-seo-label">
                  百度搜索资源平台验证码
                </label>
                <input
                  id="seo-baidu-verify"
                  type="text"
                  value={form.baiduSiteVerification}
                  onChange={(e) => updateField('baiduSiteVerification', e.target.value)}
                  placeholder="填写 baidu-site-verification 的 content 值"
                  className="dc-seo-input"
                />
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-yandex-verify" className="dc-seo-label">
                  Yandex 站长验证码
                </label>
                <input
                  id="seo-yandex-verify"
                  type="text"
                  value={form.yandexSiteVerification}
                  onChange={(e) => updateField('yandexSiteVerification', e.target.value)}
                  placeholder="填写 yandex-verification 的 content 值"
                  className="dc-seo-input"
                />
              </div>
            </div>

            {/* IndexNow 密钥 */}
            <div className="dc-seo-field">
              <div className="dc-seo-label-row">
                <label htmlFor="seo-indexnow-key" className="dc-seo-label">
                  IndexNow 实时推送密钥（Bing / Yandex / DuckDuckGo）
                </label>
                <button
                  type="button"
                  className="dc-seo-inline-btn"
                  onClick={() => updateField('indexNowKey', generateIndexNowKey())}
                >
                  <Sparkles size={12} />
                  <span>随机生成</span>
                </button>
              </div>
              <input
                id="seo-indexnow-key"
                type="text"
                value={form.indexNowKey}
                onChange={(e) => updateField('indexNowKey', e.target.value)}
                placeholder="填写 8~128 位字母/数字/连字符（如 dclili-indexnow-2026a1b2）"
                className="dc-seo-input dc-seo-input--mono"
              />
              <p className="dc-seo-desc">
                填写后系统自动在 /indexnow-key.txt 托管密钥，并在发布/更新内容时秒级推送给搜索引擎。
              </p>
            </div>

            {/* 官方社媒 */}
            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-twitter" className="dc-seo-label">
                  官方 X（Twitter）账号
                </label>
                <input
                  id="seo-twitter"
                  type="text"
                  value={form.twitterHandle}
                  onChange={(e) => updateField('twitterHandle', e.target.value)}
                  placeholder="例如：@dclili_official"
                  className="dc-seo-input"
                />
                <p className="dc-seo-desc">用于 X 分享大图卡片署名及结构化数据绑定。</p>
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-telegram" className="dc-seo-label">
                  官方 Telegram 频道
                </label>
                <input
                  id="seo-telegram"
                  type="text"
                  value={form.telegramChannel}
                  onChange={(e) => updateField('telegramChannel', e.target.value)}
                  placeholder="例如：@dclili_channel"
                  className="dc-seo-input"
                />
                <p className="dc-seo-desc">用于 Telegram 转发卡片显示频道来源。</p>
              </div>
            </div>

            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-instagram" className="dc-seo-label">
                  官方 Instagram 主页或用户名
                </label>
                <input
                  id="seo-instagram"
                  type="text"
                  value={form.instagramUrl}
                  onChange={(e) => updateField('instagramUrl', e.target.value)}
                  placeholder="例如：https://www.instagram.com/dclili/ 或 @dclili"
                  className="dc-seo-input"
                />
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-other-social" className="dc-seo-label">
                  其他官方社媒链接（逗号分隔，选填）
                </label>
                <input
                  id="seo-other-social"
                  type="text"
                  value={form.socialOtherUrls}
                  onChange={(e) => updateField('socialOtherUrls', e.target.value)}
                  placeholder="例如：Threads / YouTube / GitHub 主页链接"
                  className="dc-seo-input"
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* 分组 1.5：频道名称与 SEO 设置（默认折叠） */}
      <section className="dc-seo-card" data-section="channels">
        <button
          type="button"
          className="dc-seo-card__toggle"
          aria-expanded={openSections.channels}
          onClick={() => toggleSection('channels')}
        >
          <span className="dc-seo-card__title-wrap">
            <Layers size={16} strokeWidth={1.8} />
            <span className="dc-seo-card__title">频道名称与 SEO 设置（选填）</span>
          </span>
          <ChevronDown
            size={16}
            className={`dc-seo-card__chevron ${openSections.channels ? 'is-open' : ''}`}
          />
        </button>

        {openSections.channels ? (
          <div className="dc-seo-card__body">
            <p className="dc-seo-desc">
              自定义四大频道列表页（/photos、/videos、/articles、/series）的独立 SEO 标题与描述，以及三大主频道的前台展示名称（URL 路径固定不变；留空沿用系统默认文案）。
            </p>

            {/* 写真频道 /photos */}
            <div className="dc-seo-field">
              <strong className="dc-seo-label">写真频道（/photos）</strong>
              <div className="dc-seo-grid-2">
                <div className="dc-seo-field">
                  <label htmlFor="seo-photos-label" className="dc-seo-label">
                    前台名称（选填）
                  </label>
                  <input
                    id="seo-photos-label"
                    type="text"
                    maxLength={24}
                    value={form.photosLabel}
                    onChange={(e) => updateField('photosLabel', e.target.value)}
                    placeholder="留空默认：写真"
                    className="dc-seo-input"
                  />
                </div>
                <div className="dc-seo-field">
                  <label htmlFor="seo-photos-title" className="dc-seo-label">
                    SEO 标题（选填）
                  </label>
                  <input
                    id="seo-photos-title"
                    type="text"
                    maxLength={160}
                    value={form.seoPhotosTitle}
                    onChange={(e) => updateField('seoPhotosTitle', e.target.value)}
                    placeholder="留空优先用前台名称，默认：写真"
                    className="dc-seo-input"
                  />
                </div>
              </div>
              <label htmlFor="seo-photos-desc" className="dc-seo-label">
                SEO 描述（选填）
              </label>
              <textarea
                id="seo-photos-desc"
                rows={2}
                maxLength={500}
                value={form.seoPhotosDescription}
                onChange={(e) => updateField('seoPhotosDescription', e.target.value)}
                placeholder="留空沿用写真频道默认 SEO 描述"
                className="dc-seo-textarea"
              />
            </div>

            {/* 视频频道 /videos */}
            <div className="dc-seo-field">
              <strong className="dc-seo-label">视频频道（/videos）</strong>
              <div className="dc-seo-grid-2">
                <div className="dc-seo-field">
                  <label htmlFor="seo-videos-label" className="dc-seo-label">
                    前台名称（选填）
                  </label>
                  <input
                    id="seo-videos-label"
                    type="text"
                    maxLength={24}
                    value={form.videosLabel}
                    onChange={(e) => updateField('videosLabel', e.target.value)}
                    placeholder="留空默认：视频"
                    className="dc-seo-input"
                  />
                </div>
                <div className="dc-seo-field">
                  <label htmlFor="seo-videos-title" className="dc-seo-label">
                    SEO 标题（选填）
                  </label>
                  <input
                    id="seo-videos-title"
                    type="text"
                    maxLength={160}
                    value={form.seoVideosTitle}
                    onChange={(e) => updateField('seoVideosTitle', e.target.value)}
                    placeholder="留空优先用前台名称，默认：视频频道"
                    className="dc-seo-input"
                  />
                </div>
              </div>
              <label htmlFor="seo-videos-desc" className="dc-seo-label">
                SEO 描述（选填）
              </label>
              <textarea
                id="seo-videos-desc"
                rows={2}
                maxLength={500}
                value={form.seoVideosDescription}
                onChange={(e) => updateField('seoVideosDescription', e.target.value)}
                placeholder="留空沿用视频频道默认 SEO 描述"
                className="dc-seo-textarea"
              />
            </div>

            {/* 文章频道 /articles */}
            <div className="dc-seo-field">
              <strong className="dc-seo-label">文章频道（/articles）</strong>
              <div className="dc-seo-grid-2">
                <div className="dc-seo-field">
                  <label htmlFor="seo-articles-label" className="dc-seo-label">
                    前台名称（选填）
                  </label>
                  <input
                    id="seo-articles-label"
                    type="text"
                    maxLength={24}
                    value={form.articlesLabel}
                    onChange={(e) => updateField('articlesLabel', e.target.value)}
                    placeholder="留空默认：文章"
                    className="dc-seo-input"
                  />
                </div>
                <div className="dc-seo-field">
                  <label htmlFor="seo-articles-title" className="dc-seo-label">
                    SEO 标题（选填）
                  </label>
                  <input
                    id="seo-articles-title"
                    type="text"
                    maxLength={160}
                    value={form.seoArticlesTitle}
                    onChange={(e) => updateField('seoArticlesTitle', e.target.value)}
                    placeholder="留空优先用前台名称，默认：精选文章"
                    className="dc-seo-input"
                  />
                </div>
              </div>
              <label htmlFor="seo-articles-desc" className="dc-seo-label">
                SEO 描述（选填）
              </label>
              <textarea
                id="seo-articles-desc"
                rows={2}
                maxLength={500}
                value={form.seoArticlesDescription}
                onChange={(e) => updateField('seoArticlesDescription', e.target.value)}
                placeholder="留空沿用文章频道默认 SEO 描述"
                className="dc-seo-textarea"
              />
            </div>

            {/* 专题合集 /series */}
            <div className="dc-seo-field">
              <strong className="dc-seo-label">专题合集（/series）</strong>
              <div className="dc-seo-field">
                <label htmlFor="seo-series-title" className="dc-seo-label">
                  SEO 标题（选填）
                </label>
                <input
                  id="seo-series-title"
                  type="text"
                  maxLength={160}
                  value={form.seoSeriesTitle}
                  onChange={(e) => updateField('seoSeriesTitle', e.target.value)}
                  placeholder="留空默认：专题合集"
                  className="dc-seo-input"
                />
              </div>
              <label htmlFor="seo-series-desc" className="dc-seo-label">
                SEO 描述（选填）
              </label>
              <textarea
                id="seo-series-desc"
                rows={2}
                maxLength={500}
                value={form.seoSeriesDescription}
                onChange={(e) => updateField('seoSeriesDescription', e.target.value)}
                placeholder="留空沿用专题合集默认 SEO 描述"
                className="dc-seo-textarea"
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* 分组 2：访问统计配置 */}
      <section className="dc-seo-card" data-section="analytics">
        <button
          type="button"
          className="dc-seo-card__toggle"
          aria-expanded={openSections.analytics}
          onClick={() => toggleSection('analytics')}
        >
          <span className="dc-seo-card__title-wrap">
            <LineChart size={16} strokeWidth={1.8} />
            <span className="dc-seo-card__title">
              访问统计配置（GA4 / Umami / Clarity / 百度 / Cloudflare，选填）
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`dc-seo-card__chevron ${openSections.analytics ? 'is-open' : ''}`}
          />
        </button>

        {openSections.analytics ? (
          <div className="dc-seo-card__body">
            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-umami-url" className="dc-seo-label">
                  Umami 脚本地址
                </label>
                <input
                  id="seo-umami-url"
                  type="text"
                  value={form.umamiScriptUrl}
                  onChange={(e) => updateField('umamiScriptUrl', e.target.value)}
                  placeholder="例如：https://umami.example.com/script.js（也支持粘贴完整 <script> 标签）"
                  className="dc-seo-input"
                />
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-umami-id" className="dc-seo-label">
                  Umami 站点 ID
                </label>
                <input
                  id="seo-umami-id"
                  type="text"
                  value={form.umamiWebsiteId}
                  onChange={(e) => updateField('umamiWebsiteId', e.target.value)}
                  placeholder="填写 UUID"
                  className="dc-seo-input dc-seo-input--mono"
                />
              </div>
            </div>

            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-ga4-id" className="dc-seo-label">
                  Google Analytics 4 衡量 ID
                </label>
                <input
                  id="seo-ga4-id"
                  type="text"
                  value={form.googleAnalyticsId}
                  onChange={(e) => updateField('googleAnalyticsId', e.target.value)}
                  placeholder="例如：G-XXXXXXXXXX"
                  className="dc-seo-input dc-seo-input--mono"
                />
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-cf-token" className="dc-seo-label">
                  Cloudflare 统计令牌（Beacon Token）
                </label>
                <input
                  id="seo-cf-token"
                  type="text"
                  value={form.cloudflareBeaconToken}
                  onChange={(e) => updateField('cloudflareBeaconToken', e.target.value)}
                  placeholder="填写 Cloudflare Insights Token"
                  className="dc-seo-input dc-seo-input--mono"
                />
              </div>
            </div>

            <div className="dc-seo-grid-2">
              <div className="dc-seo-field">
                <label htmlFor="seo-clarity-id" className="dc-seo-label">
                  Microsoft Clarity 项目 ID（免费热力图/录屏）
                </label>
                <input
                  id="seo-clarity-id"
                  type="text"
                  value={form.clarityProjectId}
                  onChange={(e) => updateField('clarityProjectId', e.target.value)}
                  placeholder="例如：abc123def4"
                  className="dc-seo-input dc-seo-input--mono"
                />
              </div>

              <div className="dc-seo-field">
                <label htmlFor="seo-baidu-id" className="dc-seo-label">
                  百度统计站点 ID（hm.js? 后的 32 位哈希）
                </label>
                <input
                  id="seo-baidu-id"
                  type="text"
                  value={form.baiduTongjiId}
                  onChange={(e) => updateField('baiduTongjiId', e.target.value)}
                  placeholder="例如：a1b2c3d4e5f6...（32位十六进制）"
                  className="dc-seo-input dc-seo-input--mono"
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* 分组 3：自定义 robots.txt 与页面代码注入 */}
      <section className="dc-seo-card" data-section="advanced">
        <button
          type="button"
          className="dc-seo-card__toggle"
          aria-expanded={openSections.advanced}
          onClick={() => toggleSection('advanced')}
        >
          <span className="dc-seo-card__title-wrap">
            <Code2 size={16} strokeWidth={1.8} />
            <span className="dc-seo-card__title">自定义 robots.txt 与页面代码注入（高级，选填）</span>
          </span>
          <ChevronDown
            size={16}
            className={`dc-seo-card__chevron ${openSections.advanced ? 'is-open' : ''}`}
          />
        </button>

        {openSections.advanced ? (
          <div className="dc-seo-card__body">
            <div className="dc-seo-field">
              <label htmlFor="seo-robots-txt" className="dc-seo-label">
                自定义 robots.txt 规则（留空沿用系统默认规则）
              </label>
              <textarea
                id="seo-robots-txt"
                rows={5}
                value={form.customRobotsTxt}
                onChange={(e) => updateField('customRobotsTxt', e.target.value)}
                placeholder={'User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: https://your-domain.com/sitemap.xml'}
                className="dc-seo-textarea dc-seo-input--mono"
              />
              <p className="dc-seo-desc">
                保存后立即在 /robots.txt 生效；若上方开启了全站 noindex，则仍优先输出 Disallow: /。
              </p>
            </div>

            <div className="dc-seo-field">
              <label htmlFor="seo-head-code" className="dc-seo-label">
                自定义 &lt;head&gt; 注入代码（选填）
              </label>
              <textarea
                id="seo-head-code"
                rows={4}
                value={form.customHeadCode}
                onChange={(e) => updateField('customHeadCode', e.target.value)}
                placeholder={'例如：<meta name="xxx" content="yyy" /> 或 <link ... /> / <script ...></script>'}
                className="dc-seo-textarea dc-seo-input--mono"
              />
              <p className="dc-seo-desc">
                仅解析合法的 &lt;meta&gt;、&lt;link&gt;、&lt;style&gt;、&lt;script&gt; 标签并注入前台 &lt;head&gt;。
              </p>
            </div>

            <div className="dc-seo-field">
              <label htmlFor="seo-body-code" className="dc-seo-label">
                自定义 &lt;/body&gt; 前注入代码（选填）
              </label>
              <textarea
                id="seo-body-code"
                rows={4}
                value={form.customBodyEndCode}
                onChange={(e) => updateField('customBodyEndCode', e.target.value)}
                placeholder="例如：第三方客服或统计 <script> / <noscript> 代码"
                className="dc-seo-textarea dc-seo-input--mono"
              />
              <p className="dc-seo-desc">
                仅解析合法的 &lt;script&gt;、&lt;style&gt;、&lt;noscript&gt; 标签并注入前台 &lt;/body&gt; 前。
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* 底部 Sitemap 预览 / 刷新缓存 / 一键推送 IndexNow 面板 */}
      <SiteSeoToolsField refreshKey={toolsRefreshKey} />

      {/* 移动端友好的底部固定保存栏 */}
      <div className="dc-seo-savebar" data-testid="seo-savebar">
        <div className="dc-seo-savebar__inner">
          <span className="dc-seo-savebar__status">
            {saving ? '正在保存...' : isDirty ? '有未保存的更改' : '所有更改已保存'}
          </span>

          <div className="dc-seo-savebar__actions">
            {isDirty ? (
              <button
                type="button"
                className="dc-list-toolbar__btn"
                disabled={saving}
                onClick={handleReset}
              >
                <RotateCcw size={13} />
                <span>重置</span>
              </button>
            ) : null}

            <button
              type="button"
              className="dc-list-toolbar__btn dc-list-toolbar__btn--primary"
              disabled={saving}
              onClick={() => void handleSave()}
              data-testid="seo-save-btn"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>{saving ? '保存中...' : '保存设置'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
