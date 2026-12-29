'use client'

import { Check, Copy, Download, Link2, Loader2, Share2, X } from 'lucide-react'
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
        // 受保护媒体需携带同源会话 Cookie；若重定向到 CORS * 对象存储则平滑回退 anonymous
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

      // 纯白纸质画布与外框
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, H)

      // 顶部黑色装饰线
      ctx.fillStyle = '#111111'
      ctx.fillRect(48, 48, W - 96, 6)

      // 顶部品牌与频道标签
      ctx.fillStyle = '#111111'
      ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(displaySite, 48, 108)

      ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      const badgeW = ctx.measureText(displayChannel).width + 32
      drawRoundedRect(ctx, W - 48 - badgeW, 78, badgeW, 40, 6)
      ctx.fillStyle = '#f5f5f5'
      ctx.fill()
      ctx.strokeStyle = '#e5e5e5'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = '#333333'
      ctx.fillText(displayChannel, W - 48 - badgeW + 16, 105)

      // 封面图区域（804 x 520）
      const imgX = 48
      const imgY = 148
      const imgW = W - 96
      const imgH = 520
      let loadedImg: HTMLImageElement | null = null
      if (coverUrl) {
        loadedImg = await loadImageForCanvas(coverUrl)
      }

      ctx.save()
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 12)
      ctx.clip()
      if (loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0) {
        const scale = Math.max(imgW / loadedImg.naturalWidth, imgH / loadedImg.naturalHeight)
        const drawW = loadedImg.naturalWidth * scale
        const drawH = loadedImg.naturalHeight * scale
        const dx = imgX + (imgW - drawW) / 2
        const dy = imgY + (imgH - drawH) / 2
        ctx.drawImage(loadedImg, dx, dy, drawW, drawH)
      } else {
        // 封面跨域受限或无封面时的极简杂志风占位图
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

      // 细边框描边
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 12)
      ctx.strokeStyle = '#e8e8e8'
      ctx.lineWidth = 2
      ctx.stroke()

      // 标题（最多 3 行）
      ctx.fillStyle = '#111111'
      ctx.font = '700 40px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      const titleLines = wrapTextLines(ctx, displayTitle, imgW, 3)
      let textY = imgY + imgH + 74
      for (const line of titleLines) {
        ctx.fillText(line, 48, textY)
        textY += 56
      }

      // 作者信息
      if (displayAuthor) {
        ctx.fillStyle = '#666666'
        ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
        ctx.fillText(`创作者：${displayAuthor}`, 48, textY + 12)
      }

      // 底部分割线与短链 + 二维码信息卡
      const footerY = H - 224
      ctx.strokeStyle = '#eaeaea'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(48, footerY)
      ctx.lineTo(W - 48, footerY)
      ctx.stroke()

      drawRoundedRect(ctx, 48, footerY + 26, W - 96, 152, 10)
      ctx.fillStyle = '#fafafa'
      ctx.fill()
      ctx.strokeStyle = '#e8e8e8'
      ctx.lineWidth = 1.5
      ctx.stroke()

      // 右侧可扫码 QR Code
      const qrMatrix = generateQrMatrix(shortUrl)
      const qrBoxSize = 128
      const qrBoxX = W - 48 - 14 - qrBoxSize
      const qrBoxY = footerY + 38
      const leftMaxW = qrMatrix ? qrBoxX - 76 - 20 : W - 152

      ctx.fillStyle = '#737373'
      ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(
        targetType === 'site'
          ? qrMatrix
            ? '微信 / 相机扫码直达 · 官网首页'
            : '官网首页链接 · 打开即可浏览全部内容'
          : qrMatrix
            ? '微信 / 相机扫码直达 · 专属短链接'
            : '专属短链接 · 打开即可直达完整内容',
        76,
        footerY + 80,
      )

      ctx.fillStyle = '#111111'
      ctx.font = '600 24px ui-monospace, SFMono-Regular, Menlo, monospace'
      const urlLines = wrapTextLines(ctx, shortUrl, leftMaxW, 1)
      ctx.fillText(urlLines[0] || shortUrl, 76, footerY + 124)

      ctx.fillStyle = '#8c8c8c'
      ctx.font = '400 18px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(`长按识别二维码或在浏览器打开 · ${displaySite}`, 76, footerY + 158)

      if (qrMatrix) {
        drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 6)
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

  useEffect(() => {
    if (open && shortUrl) {
      void buildPoster()
    }
  }, [open, shortUrl, buildPoster])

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

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="分享内容与生成海报"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="glass-panel animate-modal-in flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-[12px]"
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            <Share2 className="h-4 w-4" />
            分享短链与海报卡片
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭分享弹窗"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-subtle)] sm:h-8 sm:w-8"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-4">
          {/* 专属短链复制区 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium" style={{ color: 'var(--text)' }}>
                {isSiteShare ? '平台首页链接' : '专属短链接（改标题也不失效）'}
              </span>
              {showFullUrlButton && (
                <button
                  type="button"
                  onClick={() => void copyText(fullUrl, 'full')}
                  className="inline-flex min-h-10 items-center rounded px-1.5 text-[11px] hover:underline sm:min-h-8"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {copiedMode === 'full' ? '已复制完整链接' : '复制完整链接'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div
                className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-[6px] border px-3 text-xs"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span className="truncate font-mono text-[12px]">{shortUrl}</span>
              </div>
              <button
                type="button"
                onClick={() => void copyText(shortUrl, 'short')}
                className="btn-primary inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3.5 text-xs sm:min-h-10"
              >
                {copiedMode === 'short' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedMode === 'short' ? '已复制' : isSiteShare ? '复制链接' : '复制短链'}
              </button>
            </div>
            {copyFailed && (
              <p className="text-[11px]" style={{ color: 'var(--warning)' }}>
                当前浏览器限制自动复制，请长按上方{isSiteShare ? '链接' : '短链'}手动复制
              </p>
            )}
          </div>

          {/* 分享海报预览区 */}
          <div className="space-y-2">
            <div className="text-xs font-medium" style={{ color: 'var(--text)' }}>
              分享海报卡片预览
            </div>
            <div
              className="flex min-h-60 items-center justify-center overflow-hidden rounded-[8px] border p-3"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              {generating ? (
                <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在生成高清海报...
                </div>
              ) : posterDataUrl ? (
                <img
                  src={posterDataUrl}
                  alt="分享海报预览"
                  loading="eager"
                  decoding="async"
                  className="max-h-72 w-auto rounded-[6px] border shadow-sm"
                  style={{ borderColor: 'var(--border)' }}
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-center">
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    海报生成失败，可直接复制上方短链分享
                  </p>
                  <button
                    type="button"
                    onClick={() => void buildPoster()}
                    className="btn-outline inline-flex min-h-11 items-center px-3 text-xs sm:min-h-8"
                  >
                    重新生成海报
                  </button>
                </div>
              )}
            </div>
            {posterDataUrl && !generating && (
              <p className="text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                手机端也可直接长按上方海报保存或转发给微信好友
              </p>
            )}
          </div>

          {/* 社交平台一键转发与带标题文案复制 */}
          {shortUrl && (
            <div className="space-y-2">
              <div className="text-xs font-medium" style={{ color: 'var(--text)' }}>
                一键转发到社交平台
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(() => {
                  const shareHeading = (title || (typeof document !== 'undefined' ? document.title : '') || '').trim()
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
                  const weiboShareUrl = withUtm('weibo')
                  const twitterShareUrl = withUtm('x')
                  const telegramShareUrl = withUtm('telegram')
                  const facebookShareUrl = withUtm('facebook')
                  const whatsappShareUrl = withUtm('whatsapp')
                  const weiboUrl = `https://service.weibo.com/share/share.php?url=${encodeURIComponent(weiboShareUrl)}&title=${encodeURIComponent(shareHeading)}${absCoverUrl ? `&pic=${encodeURIComponent(absCoverUrl)}` : ''}`
                  const rawVia = (twitterHandle || '')
                    .trim()
                    .replace(/^https?:\/\/(www\.)?(x\.com|twitter\.com)\//i, '')
                    .replace(/^@+/, '')
                    .replace(/\/.*$/, '')
                  const cleanTwitterVia = /^[A-Za-z0-9_]{2,64}$/.test(rawVia) ? rawVia : ''
                  const twitterUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(shareHeading)}&url=${encodeURIComponent(twitterShareUrl)}${cleanTwitterVia ? `&via=${encodeURIComponent(cleanTwitterVia)}` : ''}`
                  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(facebookShareUrl)}`
                  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareHeading} ${whatsappShareUrl}`.trim())}`
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const caption = `${shareHeading} ${shortUrl}`.trim()
                          void copyText(caption, 'caption')
                        }}
                        className="btn-outline inline-flex min-h-11 items-center justify-center gap-1 px-2.5 text-xs sm:min-h-9"
                      >
                        {copiedMode === 'caption' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedMode === 'caption' ? '已复制文案' : '标题+短链'}</span>
                      </button>
                      <a
                        href={twitterUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackEvent('share', { method: 'x_twitter', content_type: targetType, item_id: String(targetId) })}
                        className="btn-outline inline-flex min-h-11 items-center justify-center px-2.5 text-xs sm:min-h-9"
                      >
                        X / Twitter
                      </a>
                      <a
                        href={`https://t.me/share/url?url=${encodeURIComponent(telegramShareUrl)}&text=${encodeURIComponent(shareHeading)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackEvent('share', { method: 'telegram', content_type: targetType, item_id: String(targetId) })}
                        className="btn-outline inline-flex min-h-11 items-center justify-center px-2.5 text-xs sm:min-h-9"
                      >
                        Telegram
                      </a>
                      <a
                        href={facebookUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackEvent('share', { method: 'facebook', content_type: targetType, item_id: String(targetId) })}
                        className="btn-outline inline-flex min-h-11 items-center justify-center px-2.5 text-xs sm:min-h-9"
                      >
                        Facebook
                      </a>
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackEvent('share', { method: 'whatsapp', content_type: targetType, item_id: String(targetId) })}
                        className="btn-outline inline-flex min-h-11 items-center justify-center px-2.5 text-xs sm:min-h-9"
                      >
                        WhatsApp
                      </a>
                      <a
                        href={weiboUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackEvent('share', { method: 'weibo', content_type: targetType, item_id: String(targetId) })}
                        className="btn-outline inline-flex min-h-11 items-center justify-center px-2.5 text-xs sm:min-h-9"
                      >
                        微博
                      </a>
                    </>
                  )
                })()}
              </div>
            </div>
          )}

          {/* 操作按钮 */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!posterDataUrl || generating}
              onClick={handleDownloadPoster}
              className="btn-primary inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 px-4 text-xs disabled:opacity-50 sm:min-h-10"
            >
              <Download className="h-4 w-4" />
              保存分享海报 (PNG)
            </button>
            {canNativeShareFiles && posterDataUrl && !generating && (
              <button
                type="button"
                onClick={() => void handleNativeSharePoster()}
                className="btn-outline inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-10"
              >
                <Share2 className="h-4 w-4" />
                转发海报
              </button>
            )}
            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="btn-outline inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-10"
              >
                <Share2 className="h-4 w-4" />
                系统分享
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
