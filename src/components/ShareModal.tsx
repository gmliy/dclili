'use client'

import { Check, Copy, Download, Image as ImageIcon, Link2, Loader2, Send, Share2, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { trackEvent } from '@/lib/analytics'
import { generateQrMatrix } from '@/lib/qrcode'
import { lockBodyScroll } from '@/lib/scrollLock'
import type { TargetCollection } from '@/payload-types'

type ShareTargetType = TargetCollection | 'series' | 'creator' | 'site'

type ShareModalProps = {
  open: boolean
  onClose: () => void
  targetType: ShareTargetType
  targetId: number
  title?: string
  coverUrl?: string | null
  authorName?: string | null
  siteName?: string | null
  twitterHandle?: string | null
}

const SHORT_CODE_MAP: Record<ShareTargetType, string> = {
  videos: 'v',
  galleries: 'g',
  articles: 'a',
  series: 'c',
  creator: 'r',
  site: 'home',
}

const CHANNEL_LABEL: Record<ShareTargetType, string> = {
  videos: '视频',
  galleries: '高清图集',
  articles: '专栏文章',
  series: '专题合集',
  creator: '创作者主页',
  site: '平台首页',
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const chars = Array.from(text.trim())
  const lines: string[] = []
  let current = ''

  let truncated = false
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]
    const test = current + ch
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      if (lines.length === maxLines - 1) {
        truncated = true
        break
      }
      lines.push(current)
      current = ch
    } else {
      current = test
    }
  }
  if (lines.length < maxLines && current) {
    if (truncated) {
      while (current.length > 1 && ctx.measureText(`${current}…`).width > maxWidth) {
        current = current.slice(0, -1)
      }
      lines.push(`${current}…`)
    } else {
      lines.push(current)
    }
  }
  return lines
}

function loadSingleImageForCanvas(
  src: string,
  crossOrigin?: 'anonymous' | 'use-credentials',
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    if (crossOrigin) {
      img.crossOrigin = crossOrigin
    }
    const timer = window.setTimeout(() => resolve(null), 6000)
    img.onload = () => {
      window.clearTimeout(timer)
      resolve(img)
    }
    img.onerror = () => {
      window.clearTimeout(timer)
      resolve(null)
    }
    img.src = src
  })
}

async function loadImageForCanvas(src: string): Promise<HTMLImageElement | null> {
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(src, window.location.origin)
      if (parsed.origin === window.location.origin) {
        if (parsed.pathname.includes('/site-api/media/signed/')) {
          const withCreds = await loadSingleImageForCanvas(src, 'use-credentials')
          if (withCreds) return withCreds
          return loadSingleImageForCanvas(src, 'anonymous')
        }
        return loadSingleImageForCanvas(src)
      }
    } catch {
      // 回退默认跨域策略
    }
  }
  return loadSingleImageForCanvas(src, 'anonymous')
}

export function ShareModal({
  open,
  onClose,
  targetType,
  targetId,
  title,
  coverUrl,
  authorName,
  siteName,
  twitterHandle,
}: ShareModalProps) {
  const [activeTab, setActiveTab] = useState<'link' | 'poster'>('link')
  const [shortUrl, setShortUrl] = useState('')
  const [fullUrl, setFullUrl] = useState('')
  const [copiedMode, setCopiedMode] = useState<'short' | 'full' | 'caption' | null>(null)
  const [copyFailed, setCopyFailed] = useState(false)
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [canNativeShare, setCanNativeShare] = useState(false)
  const [canNativeShareFiles, setCanNativeShareFiles] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const posterReqIdRef = useRef(0)

  useEffect(() => {
    if (!open) return
    setActiveTab('link')
    const unlock = lockBodyScroll()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      unlock()
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!open || typeof window === 'undefined') {
      posterReqIdRef.current += 1
      return
    }
    posterReqIdRef.current += 1
    setPosterDataUrl(null)
    setCopyFailed(false)
    const origin = window.location.origin
    if (targetType === 'site') {
      setShortUrl(`${origin}/`)
    } else if (targetType === 'creator') {
      setShortUrl(`${origin}/r/${targetId}`)
    } else {
      const shortCode = SHORT_CODE_MAP[targetType] || 'v'
      setShortUrl(`${origin}/s/${shortCode}/${targetId}`)
    }
    const canonicalHref = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href?.trim()
    setFullUrl(canonicalHref || `${origin}${window.location.pathname}`)
    const supportsShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
    setCanNativeShare(supportsShare)
    setCanNativeShareFiles(
      supportsShare &&
        typeof navigator.canShare === 'function' &&
        typeof File === 'function',
    )
  }, [open, targetType, targetId])

  const buildPoster = useCallback(async () => {
    if (!shortUrl) return
    const reqId = ++posterReqIdRef.current
    setGenerating(true)
    try {
      const W = 900
      const H = 1200
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const displaySite = (siteName || 'DCLILI').trim()
      const displayTitle = (title || document.title || displaySite).trim()
      const displayChannel = CHANNEL_LABEL[targetType] || '内容'
      const displayAuthor = authorName?.trim() || ''

      // 纯白极简杂志画布
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, H)

      // 顶部品牌细线
      ctx.fillStyle = '#111111'
      ctx.fillRect(48, 48, W - 96, 5)

      // 品牌名与频道胶囊
      ctx.fillStyle = '#111111'
      ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(displaySite, 48, 106)

      ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      const badgeW = ctx.measureText(displayChannel).width + 36
      drawRoundedRect(ctx, W - 48 - badgeW, 76, badgeW, 40, 20)
      ctx.fillStyle = '#f5f5f5'
      ctx.fill()
      ctx.strokeStyle = '#e5e5e5'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = '#333333'
      ctx.fillText(displayChannel, W - 48 - badgeW + 18, 103)

      // 封面图区域
      const imgX = 48
      const imgY = 148
      const imgW = W - 96
      const imgH = 528
      let loadedImg: HTMLImageElement | null = null
      if (coverUrl) {
        loadedImg = await loadImageForCanvas(coverUrl)
      }

      ctx.save()
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 16)
      ctx.clip()
      if (loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0) {
        const scale = Math.max(imgW / loadedImg.naturalWidth, imgH / loadedImg.naturalHeight)
        const drawW = loadedImg.naturalWidth * scale
        const drawH = loadedImg.naturalHeight * scale
        const dx = imgX + (imgW - drawW) / 2
        const dy = imgY + (imgH - drawH) / 2
        ctx.drawImage(loadedImg, dx, dy, drawW, drawH)
      } else {
        ctx.fillStyle = '#141414'
        ctx.fillRect(imgX, imgY, imgW, imgH)
        ctx.fillStyle = '#ffffff'
        ctx.font = '800 54px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
        ctx.fillText(displaySite.toUpperCase(), imgX + 48, imgY + 250)
        ctx.fillStyle = '#a3a3a3'
        ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
        ctx.fillText(`${displayChannel} · 精选分享卡片`, imgX + 48, imgY + 305)
      }
      ctx.restore()

      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 16)
      ctx.strokeStyle = '#ececec'
      ctx.lineWidth = 2
      ctx.stroke()

      // 标题
      ctx.fillStyle = '#111111'
      ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      const titleLines = wrapTextLines(ctx, displayTitle, imgW, 3)
      let textY = imgY + imgH + 72
      for (const line of titleLines) {
        ctx.fillText(line, 48, textY)
        textY += 54
      }

      if (displayAuthor) {
        ctx.fillStyle = '#666666'
        ctx.font = '500 23px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
        ctx.fillText(`创作者 · ${displayAuthor}`, 48, textY + 12)
      }

      // 底部短链 + 二维码信息卡
      const footerY = H - 222
      ctx.strokeStyle = '#ececec'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(48, footerY)
      ctx.lineTo(W - 48, footerY)
      ctx.stroke()

      drawRoundedRect(ctx, 48, footerY + 26, W - 96, 150, 14)
      ctx.fillStyle = '#fafafa'
      ctx.fill()
      ctx.strokeStyle = '#ebebeb'
      ctx.lineWidth = 1.5
      ctx.stroke()

      const qrMatrix = generateQrMatrix(shortUrl)
      const qrBoxSize = 124
      const qrBoxX = W - 48 - 14 - qrBoxSize
      const qrBoxY = footerY + 39
      const leftMaxW = qrMatrix ? qrBoxX - 76 - 20 : W - 152

      ctx.fillStyle = '#737373'
      ctx.font = '500 21px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(
        targetType === 'site'
          ? qrMatrix
            ? '扫码直达 · 官网首页'
            : '官网首页链接 · 打开即可浏览全部内容'
          : qrMatrix
            ? '扫码直达 · 专属分享短链'
            : '专属分享短链 · 打开直达完整内容',
        76,
        footerY + 80,
      )

      ctx.fillStyle = '#111111'
      ctx.font = '600 23px ui-monospace, SFMono-Regular, Menlo, monospace'
      const urlLines = wrapTextLines(ctx, shortUrl, leftMaxW, 1)
      ctx.fillText(urlLines[0] || shortUrl, 76, footerY + 122)

      ctx.fillStyle = '#8c8c8c'
      ctx.font = '400 18px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(`长按识别二维码或在浏览器打开 · ${displaySite}`, 76, footerY + 154)

      if (qrMatrix) {
        drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 10)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.strokeStyle = '#e5e5e5'
        ctx.lineWidth = 1
        ctx.stroke()

        const quietPad = 8
        const cellSize = (qrBoxSize - quietPad * 2) / qrMatrix.size
        ctx.fillStyle = '#111111'
        for (let r = 0; r < qrMatrix.size; r++) {
          for (let c = 0; c < qrMatrix.size; c++) {
            if (qrMatrix.modules[r][c]) {
              const rx = qrBoxX + quietPad + c * cellSize
              const ry = qrBoxY + quietPad + r * cellSize
              ctx.fillRect(rx, ry, Math.ceil(cellSize), Math.ceil(cellSize))
            }
          }
        }
      }

      if (reqId !== posterReqIdRef.current) return
      setPosterDataUrl(canvas.toDataURL('image/png'))
    } catch {
      if (reqId !== posterReqIdRef.current) return
      setPosterDataUrl(null)
    } finally {
      if (reqId === posterReqIdRef.current) {
        setGenerating(false)
      }
    }
  }, [shortUrl, siteName, title, targetType, authorName, coverUrl])

  // 仅当切换到「分享海报」标签时按需生成，或打开时静默预生成
  useEffect(() => {
    if (open && shortUrl && !posterDataUrl && !generating) {
      void buildPoster()
    }
  }, [open, shortUrl, posterDataUrl, generating, buildPoster])

  const copyText = async (text: string, mode: 'short' | 'full' | 'caption') => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        ta.setSelectionRange(0, text.length)
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) {
          setCopyFailed(true)
          return
        }
      }
      setCopyFailed(false)
      setCopiedMode(mode)
      trackEvent('share', { method: `copy_${mode}`, content_type: targetType, item_id: String(targetId) })
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMode((prev) => (prev === mode ? null : prev))
        copyTimerRef.current = null
      }, 2000)
    } catch {
      setCopyFailed(true)
    }
  }

  const handleNativeShare = async () => {
    if (!canNativeShare) return
    try {
      const shareHeading = (title || document.title || '').trim()
      await navigator.share({
        title: shareHeading,
        text: shareHeading,
        url: shortUrl || fullUrl,
      })
      trackEvent('share', { method: 'native_share', content_type: targetType, item_id: String(targetId) })
    } catch {
      // 用户取消系统分享
    }
  }

  const handleDownloadPoster = () => {
    if (!posterDataUrl) return
    const a = document.createElement('a')
    a.href = posterDataUrl
    a.download = `share-${SHORT_CODE_MAP[targetType]}-${targetId}.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    trackEvent('share', { method: 'download_poster', content_type: targetType, item_id: String(targetId) })
  }

  const handleNativeSharePoster = async () => {
    if (!canNativeShareFiles || !posterDataUrl) return
    try {
      const res = await fetch(posterDataUrl)
      const blob = await res.blob()
      const file = new File([blob], `share-${SHORT_CODE_MAP[targetType]}-${targetId}.png`, {
        type: 'image/png',
      })
      if (!navigator.canShare({ files: [file] })) {
        await handleNativeShare()
        return
      }
      const shareHeading = (title || document.title || '').trim()
      await navigator.share({
        files: [file],
        title: shareHeading,
      })
      trackEvent('share', {
        method: 'native_share_poster',
        content_type: targetType,
        item_id: String(targetId),
      })
    } catch {
      // 用户取消系统分享
    }
  }

  if (!open || typeof document === 'undefined') return null

  const isSiteShare = targetType === 'site'
  const showFullUrlButton = !isSiteShare && Boolean(fullUrl) && fullUrl !== shortUrl
  const displayTitle = (title || (typeof document !== 'undefined' ? document.title : '') || siteName || 'DCLILI').trim()
  const displayChannel = CHANNEL_LABEL[targetType] || '精选内容'

  const absCoverUrl =
    coverUrl &&
    typeof window !== 'undefined' &&
    !coverUrl.includes('/site-api/media/signed/')
      ? /^https?:\/\//i.test(coverUrl)
        ? coverUrl
        : coverUrl.startsWith('//')
          ? `${window.location.protocol}${coverUrl}`
          : `${window.location.origin}${coverUrl.startsWith('/') ? '' : '/'}${coverUrl}`
      : ''

  const withUtm = (source: string) => {
    const sep = shortUrl.includes('?') ? '&' : '?'
    return `${shortUrl}${sep}utm_source=${source}&utm_medium=share`
  }

  const rawVia = (twitterHandle || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?(x\.com|twitter\.com)\//i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
  const cleanTwitterVia = /^[A-Za-z0-9_]{2,64}$/.test(rawVia) ? rawVia : ''

  const socialItems = shortUrl
    ? [
        {
          key: 'x',
          label: 'X / Twitter',
          glyph: '𝕏',
          href: `https://x.com/intent/tweet?text=${encodeURIComponent(displayTitle)}&url=${encodeURIComponent(withUtm('x'))}${cleanTwitterVia ? `&via=${encodeURIComponent(cleanTwitterVia)}` : ''}`,
          method: 'x_twitter',
        },
        {
          key: 'telegram',
          label: 'Telegram',
          glyph: 'TG',
          href: `https://t.me/share/url?url=${encodeURIComponent(withUtm('telegram'))}&text=${encodeURIComponent(displayTitle)}`,
          method: 'telegram',
        },
        {
          key: 'weibo',
          label: '微博',
          glyph: '微',
          href: `https://service.weibo.com/share/share.php?url=${encodeURIComponent(withUtm('weibo'))}&title=${encodeURIComponent(displayTitle)}${absCoverUrl ? `&pic=${encodeURIComponent(absCoverUrl)}` : ''}`,
          method: 'weibo',
        },
        {
          key: 'whatsapp',
          label: 'WhatsApp',
          glyph: 'WA',
          href: `https://api.whatsapp.com/send?text=${encodeURIComponent(`${displayTitle} ${withUtm('whatsapp')}`.trim())}`,
          method: 'whatsapp',
        },
        {
          key: 'facebook',
          label: 'Facebook',
          glyph: 'f',
          href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(withUtm('facebook'))}`,
          method: 'facebook',
        },
      ]
    : []

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="分享内容与海报"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="glass-modal animate-modal-in flex max-h-[90svh] w-full max-w-[440px] flex-col overflow-hidden rounded-t-[26px] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-[22px] sm:pb-5">
        {/* 移动端顶部抽屉指示条 */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-[var(--text)]/15" />
        </div>

        {/* 弹窗顶栏 + 柔和分段切换器 */}
        <div className="flex items-center justify-between gap-3 px-5 pb-3.5 pt-3.5 sm:px-6 sm:pt-5">
          <div className="flex items-center gap-2">
            <h3 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              分享
            </h3>
            <span
              className="glass-inset rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {displayChannel}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="glass-inset inline-flex items-center rounded-full p-[3px]"
              role="tablist"
              aria-label="分享方式切换"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'link'}
                onClick={() => setActiveTab('link')}
                className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-all ${
                  activeTab === 'link' ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Link2 className="h-3 w-3" />
                <span>链接</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'poster'}
                onClick={() => setActiveTab('poster')}
                className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-all ${
                  activeTab === 'poster' ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <ImageIcon className="h-3 w-3" />
                <span>海报</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭分享弹窗"
              className="glass-inset inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-75"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto px-5 sm:px-6">
          {activeTab === 'link' ? (
            <div className="space-y-4">
              {/* 精致内容预览条 */}
              <div className="glass-inset flex items-center gap-3 rounded-[16px] p-2.5">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={displayTitle}
                    width={48}
                    height={48}
                    loading="eager"
                    decoding="async"
                    className="h-12 w-12 shrink-0 rounded-[10px] object-cover object-top"
                  />
                ) : (
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }}
                  >
                    <Share2 className="h-4.5 w-4.5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-[13.5px] font-semibold" style={{ color: 'var(--text)' }}>
                    {displayTitle}
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {authorName ? `${authorName} · ` : ''}
                    {siteName || 'DCLILI'}
                  </p>
                </div>
              </div>

              {/* 毛玻璃专属短链胶囊 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {isSiteShare ? '平台首页链接' : '永久专属短链'}
                  </span>
                  {showFullUrlButton && (
                    <button
                      type="button"
                      onClick={() => void copyText(fullUrl, 'full')}
                      className="text-[11.5px] font-medium transition-opacity hover:opacity-75"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {copiedMode === 'full' ? '已复制完整地址 ✓' : '复制完整地址'}
                    </button>
                  )}
                </div>

                <div className="glass-inset flex items-center gap-1.5 rounded-full p-1.5 pl-3.5">
                  <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px]" style={{ color: 'var(--text)' }}>
                    {shortUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(shortUrl, 'short')}
                    className="btn-primary h-8 shrink-0 rounded-full px-3.5 text-[12px] font-medium"
                  >
                    {copiedMode === 'short' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedMode === 'short' ? '已复制' : '复制'}</span>
                  </button>
                </div>

                {copyFailed && (
                  <p className="text-[11px]" style={{ color: 'var(--warning)' }}>
                    当前浏览器限制自动复制，请长按上方链接手动复制
                  </p>
                )}
              </div>

              {/* 社交与快捷操作毛玻璃宫格 */}
              <div className="space-y-2">
                <span className="block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  快速转发
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText(`${displayTitle} ${shortUrl}`.trim(), 'caption')}
                    className="glass-inset group flex flex-col items-center justify-center gap-1.5 rounded-[14px] px-2 py-3 text-center transition-all hover:bg-[var(--surface)]/80"
                  >
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface)]/90 shadow-xs transition-transform group-hover:scale-105"
                      style={{ color: 'var(--text)' }}
                    >
                      {copiedMode === 'caption' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </span>
                    <span className="text-[11.5px] font-medium" style={{ color: 'var(--text)' }}>
                      {copiedMode === 'caption' ? '已复制文案' : '复制文案'}
                    </span>
                  </button>

                  {socialItems.map((item) => (
                    <a
                      key={item.key}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent('share', { method: item.method, content_type: targetType, item_id: String(targetId) })}
                      className="glass-inset group flex flex-col items-center justify-center gap-1.5 rounded-[14px] px-2 py-3 text-center transition-all hover:bg-[var(--surface)]/80"
                    >
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface)]/90 text-[12px] font-bold shadow-xs transition-transform group-hover:scale-105"
                        style={{ color: 'var(--text)' }}
                      >
                        {item.glyph}
                      </span>
                      <span className="text-[11.5px] font-medium" style={{ color: 'var(--text)' }}>
                        {item.label}
                      </span>
                    </a>
                  ))}
                </div>
              </div>

              {/* 底部快捷切换海报 / 系统分享 */}
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('poster')}
                  className="btn-outline h-10 flex-1 rounded-full px-4 text-[12.5px] font-medium"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>生成二维码海报</span>
                </button>
                {canNativeShare && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="btn-primary h-10 rounded-full px-4 text-[12.5px] font-medium"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>系统分享</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* 第二页签：毛玻璃海报预览与保存 */
            <div className="space-y-3.5">
              <div className="glass-inset flex min-h-[290px] items-center justify-center overflow-hidden rounded-[18px] p-3.5">
                {generating ? (
                  <div className="flex flex-col items-center gap-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>正在渲染高清分享海报...</span>
                  </div>
                ) : posterDataUrl ? (
                  <img
                    src={posterDataUrl}
                    alt="分享海报预览"
                    loading="eager"
                    decoding="async"
                    className="max-h-[46svh] w-auto rounded-[12px] shadow-lg"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2.5 text-center">
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      海报渲染失败，可直接复制短链分享
                    </p>
                    <button
                      type="button"
                      onClick={() => void buildPoster()}
                      className="btn-outline h-9 rounded-full px-4 text-xs"
                    >
                      重新生成
                    </button>
                  </div>
                )}
              </div>

              {posterDataUrl && !generating && (
                <p className="text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  手机端可直接长按海报保存或转发给好友
                </p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!posterDataUrl || generating}
                  onClick={handleDownloadPoster}
                  className="btn-primary h-10 flex-1 rounded-full px-4 text-[12.5px] font-medium disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>保存高清海报</span>
                </button>
                {canNativeShareFiles && posterDataUrl && !generating && (
                  <button
                    type="button"
                    onClick={() => void handleNativeSharePoster()}
                    className="btn-outline h-10 rounded-full px-4 text-[12.5px] font-medium"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>转发</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
