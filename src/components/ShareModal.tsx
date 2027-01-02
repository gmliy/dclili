'use client'

import { Check, Copy, Download, FileText, Image as ImageIcon, Link2, Loader2, Send, Share2, X } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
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
  subtitle?: string | null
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
  articles: '精选文章',
  series: '专题合集',
  creator: '创作者主页',
  site: '平台首页',
}

function XIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[15px] w-[15px] fill-current" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[16px] w-[16px] fill-current" aria-hidden="true">
      <path d="M21.94 4.66c.3-1.26-.46-1.76-1.58-1.33L2.88 10.12c-1.2.47-1.18 1.14-.22 1.44l4.48 1.4 10.4-6.56c.49-.3.94-.14.57.19l-8.42 7.6-.32 4.67c.47 0 .68-.22.94-.47l2.26-2.2 4.7 3.47c.86.48 1.48.23 1.7-.8l3.08-14.2z" />
    </svg>
  )
}

function WeiboIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[17px] w-[17px] fill-current" aria-hidden="true">
      <path d="M10.098 20c-4.612 0-8.352-2.244-8.352-5.012 0-1.488 1.07-3.22 2.912-4.88 2.456-2.212 5.318-3.23 6.462-2.238.49.424.544 1.158.232 1.988-.09.242.192.346.41.258 1.682-.682 3.164-.736 3.748.036.382.504.336 1.24-.012 2.02-.106.238.07.34.334.416 1.744.502 2.756 1.54 2.756 2.846C18.588 17.756 14.71 20 10.098 20zm-.44-7.924c-2.662.262-4.672 1.75-4.49 3.324.184 1.574 2.49 2.64 5.152 2.378 2.662-.262 4.674-1.75 4.49-3.324-.184-1.574-2.49-2.64-5.152-2.378zm.82 4.198c-.848.132-1.622-.258-1.728-.872-.106-.614.494-1.22 1.342-1.352.848-.132 1.622.258 1.728.872.106.614-.494 1.22-1.342 1.352zM16.95 4.65c2.29-.446 4.498 1.076 4.94 3.404a4.28 4.28 0 0 1-.06 1.908.68.68 0 0 1-1.318-.326 2.9 2.9 0 0 0 .04-1.314c-.3-1.58-1.802-2.616-3.36-2.312a.68.68 0 1 1-.242-1.36zm-.196 2.556c1.044-.202 2.05.492 2.252 1.552a1.94 1.94 0 0 1-.028.87.64.64 0 0 1-1.242-.308.66.66 0 0 0 .01-.316c-.082-.43-.49-.712-.914-.63a.64.64 0 1 1-.078-1.168z" />
    </svg>
  )
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[16px] w-[16px] fill-current" aria-hidden="true">
      <path d="M12.03 2C6.5 2 2 6.49 2 12.02c0 1.96.57 3.87 1.64 5.5L2 22l4.62-1.59a9.97 9.97 0 0 0 5.41 1.58h.01c5.52 0 10.01-4.49 10.01-10.02C22.05 6.49 17.56 2 12.03 2zm5.84 14.13c-.25.7-1.45 1.34-2.01 1.42-.52.08-1.18.11-1.91-.12-.44-.14-1.01-.33-1.74-.64-3.06-1.32-5.06-4.41-5.21-4.61-.15-.2-1.24-1.65-1.24-3.15 0-1.5.78-2.24 1.06-2.55.28-.3.61-.38.81-.38h.59c.19 0 .44-.07.69.53.25.6.86 2.1.94 2.25.07.15.12.33.02.53-.1.2-.15.33-.3.5-.15.18-.32.4-.46.53-.15.15-.31.32-.13.62.18.3.8 1.32 1.72 2.14 1.18 1.05 2.18 1.38 2.48 1.53.3.15.48.13.66-.08.18-.2.76-.89.96-1.2.2-.3.4-.25.68-.15.28.1 1.77.83 2.08.99.3.15.5.23.58.35.07.13.07.73-.18 1.43z" />
    </svg>
  )
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[16px] w-[16px] fill-current" aria-hidden="true">
      <path d="M13.5 21v-7.6h2.55l.38-2.96H13.5V8.55c0-.86.24-1.44 1.47-1.44h1.57V4.46c-.27-.04-1.2-.12-2.29-.12-2.26 0-3.81 1.38-3.81 3.92v2.18H7.88v2.96h2.56V21h3.06z" />
    </svg>
  )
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

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
) {
  let cursorX = x
  for (const ch of Array.from(text)) {
    ctx.fillText(ch, cursorX, y)
    cursorX += ctx.measureText(ch).width + letterSpacing
  }
}

function isDefaultAdminAuthor(name?: string | null): boolean {
  const normalized = (name || '').trim().toLowerCase()
  return !normalized || normalized === '管理员' || normalized === 'admin' || normalized === 'administrator'
}

function formatDisplayShortUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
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
  subtitle,
  coverUrl,
  authorName,
  siteName,
}: ShareModalProps) {
  const [activeTab, setActiveTab] = useState<'link' | 'poster'>('link')
  const [shortUrl, setShortUrl] = useState('')
  const [fullUrl, setFullUrl] = useState('')
  const [copiedMode, setCopiedMode] = useState<'short' | 'full' | 'caption' | null>(null)
  const [copyFailed, setCopyFailed] = useState(false)
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null)
  const [posterSaved, setPosterSaved] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [canNativeShare, setCanNativeShare] = useState(false)
  const [canNativeShareFiles, setCanNativeShareFiles] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const posterReqIdRef = useRef(0)

  useEffect(() => {
    if (!open) return
    setActiveTab('link')
    setPosterSaved(false)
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
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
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
      const H = 1440
      const PAD = 36
      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const displaySite = (siteName || 'DCLILI').trim()
      const displayTitle = (title || document.title || displaySite).trim()
      const displayChannel = CHANNEL_LABEL[targetType] || '内容'
      const cleanAuthor = isDefaultAdminAuthor(authorName) ? '' : (authorName || '').trim()
      const customSubtitle = (subtitle || '').trim()
      const subtitleText =
        customSubtitle && customSubtitle !== displayChannel ? customSubtitle : cleanAuthor
      const displayUrl = formatDisplayShortUrl(shortUrl)

      // 纯白杂志底色
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, H)

      // 1. 大画幅主角封面区（占海报上半约 68.3% 高度）
      const imgX = PAD
      const imgY = PAD
      const imgW = W - PAD * 2
      const imgH = 984
      const imgRadius = 20

      let loadedImg: HTMLImageElement | null = null
      if (coverUrl) {
        loadedImg = await loadImageForCanvas(coverUrl)
      }

      ctx.save()
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, imgRadius)
      ctx.clip()
      if (loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0) {
        const nw = loadedImg.naturalWidth
        const nh = loadedImg.naturalHeight
        const targetRatio = imgW / imgH
        const srcRatio = nw / nh
        let sx = 0
        let sy = 0
        let cropW = nw
        let cropH = nh

        if (srcRatio > targetRatio) {
          // 横图或宽图：居中满幅裁剪
          cropH = nh
          cropW = Math.round(nh * targetRatio)
          sx = Math.round((nw - cropW) / 2)
          sy = 0
        } else {
          // 竖图人像：纵向偏上 15% 锁定人脸，避免切头
          cropW = nw
          cropH = Math.round(nw / targetRatio)
          sx = 0
          sy = Math.round((nh - cropH) * 0.15)
        }
        ctx.drawImage(loadedImg, sx, sy, cropW, cropH, imgX, imgY, imgW, imgH)
      } else {
        ctx.fillStyle = '#141414'
        ctx.fillRect(imgX, imgY, imgW, imgH)
        ctx.fillStyle = '#ffffff'
        ctx.font = '800 58px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
        drawTrackedText(ctx, displaySite.toUpperCase(), imgX + 52, imgY + imgH / 2 - 12, 6)
        ctx.fillStyle = '#a3a3a3'
        ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
        ctx.fillText(displayChannel, imgX + 52, imgY + imgH / 2 + 40)
      }

      // 封面右上角极简半透明深色微标
      if (displayChannel) {
        ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
        const badgeTextW = ctx.measureText(displayChannel).width
        const badgePadX = 18
        const badgeW = Math.ceil(badgeTextW + badgePadX * 2)
        const badgeH = 40
        const badgeX = imgX + imgW - badgeW - 22
        const badgeY = imgY + 22
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 20)
        ctx.fillStyle = 'rgba(17, 17, 17, 0.58)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.fillStyle = '#ffffff'
        ctx.fillText(displayChannel, badgeX + badgePadX, badgeY + 28)
      }
      ctx.restore()

      // 极细浅灰封面外框，防止纯白边缘与底色融为一体
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, imgRadius)
      ctx.strokeStyle = '#efefef'
      ctx.lineWidth = 1.5
      ctx.stroke()

      // 2. 紧凑精致的杂志文字区
      ctx.fillStyle = '#111111'
      ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      const titleLines = wrapTextLines(ctx, displayTitle, imgW, 2)
      let textY = subtitleText
        ? titleLines.length <= 1
          ? imgY + imgH + 76
          : imgY + imgH + 56
        : titleLines.length <= 1
          ? imgY + imgH + 112
          : imgY + imgH + 84
      for (const line of titleLines) {
        ctx.fillText(line, PAD, textY)
        textY += 52
      }

      // 轻灰副信息行（1 行，无数据时优雅省略）
      if (subtitleText) {
        ctx.fillStyle = '#737373'
        ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
        const subLines = wrapTextLines(ctx, subtitleText, imgW, 1)
        ctx.fillText(subLines[0] || subtitleText, PAD, textY - 6)
      }

      // 1px 极细浅灰分割线
      const dividerY = 1220
      ctx.strokeStyle = '#eaeaea'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(PAD, dividerY)
      ctx.lineTo(W - PAD, dividerY)
      ctx.stroke()

      // 3. 底部品牌与二维码栏
      const qrMatrix = generateQrMatrix(shortUrl)
      const qrBoxSize = 152
      const qrBoxX = W - PAD - qrBoxSize
      const qrBoxY = dividerY + 26
      const leftMaxW = qrMatrix ? qrBoxX - PAD - 28 : W - PAD * 2

      // 左侧：纯黑极简品牌字标
      ctx.fillStyle = '#111111'
      ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      drawTrackedText(ctx, displaySite.toUpperCase(), PAD, qrBoxY + 42, 4)

      // 分享短链
      ctx.fillStyle = '#525252'
      ctx.font = '500 22px ui-monospace, SFMono-Regular, Menlo, monospace'
      const urlLines = wrapTextLines(ctx, displayUrl, leftMaxW, 1)
      ctx.fillText(urlLines[0] || displayUrl, PAD, qrBoxY + 90)

      // 克制提示语
      ctx.fillStyle = '#8c8c8c'
      ctx.font = '400 20px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText('长按识别二维码查看', PAD, qrBoxY + 132)

      // 右侧：清晰二维码（带 1px 极细灰边框与小圆角）
      if (qrMatrix) {
        drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 12)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.strokeStyle = '#e5e5e5'
        ctx.lineWidth = 1.5
        ctx.stroke()

        const quietPad = 10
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
  }, [shortUrl, siteName, title, subtitle, targetType, authorName, coverUrl])

  useEffect(() => {
    if (open && activeTab === 'poster' && shortUrl && !posterDataUrl && !generating) {
      void buildPoster()
    }
  }, [open, activeTab, shortUrl, posterDataUrl, generating, buildPoster])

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
    setPosterSaved(true)
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => setPosterSaved(false), 2000)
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
    typeof window !== 'undefined' &&
    (targetType === 'galleries' || targetType === 'videos' || targetType === 'articles') &&
    targetId > 0
      ? `${window.location.origin}/og?type=${targetType}&id=${targetId}&v=2`
      : coverUrl &&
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

  const socialItems: Array<{
    key: string
    label: string
    icon: React.ReactNode
    href: string
    method: string
  }> = shortUrl
    ? [
        {
          key: 'x',
          label: 'X',
          icon: <XIcon />,
          href: `https://x.com/intent/tweet?text=${encodeURIComponent(displayTitle)}&url=${encodeURIComponent(withUtm('x'))}`,
          method: 'x_twitter',
        },
        {
          key: 'telegram',
          label: 'Telegram',
          icon: <TelegramIcon />,
          href: `https://t.me/share/url?url=${encodeURIComponent(withUtm('telegram'))}&text=${encodeURIComponent(displayTitle)}`,
          method: 'telegram',
        },
        {
          key: 'weibo',
          label: '微博',
          icon: <WeiboIcon />,
          href: `https://service.weibo.com/share/share.php?url=${encodeURIComponent(withUtm('weibo'))}&title=${encodeURIComponent(displayTitle)}${absCoverUrl ? `&pic=${encodeURIComponent(absCoverUrl)}` : ''}`,
          method: 'weibo',
        },
        {
          key: 'whatsapp',
          label: 'WhatsApp',
          icon: <WhatsAppIcon />,
          href: `https://api.whatsapp.com/send?text=${encodeURIComponent(`${displayTitle} ${withUtm('whatsapp')}`.trim())}`,
          method: 'whatsapp',
        },
        {
          key: 'facebook',
          label: 'Facebook',
          icon: <FacebookIcon />,
          href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(withUtm('facebook'))}`,
          method: 'facebook',
        },
      ]
    : []

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[6px]"
      role="dialog"
      aria-modal="true"
      aria-label="分享内容与海报"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-card animate-modal-spring flex max-h-[86svh] w-full max-w-[392px] flex-col overflow-hidden rounded-[24px]">
        {/* 极简一体化头部：封面缩略图 + 标题直呈，零多余嵌套盒子 */}
        <div className="flex items-center gap-3 px-5 pb-4 pt-5">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={displayTitle}
              width={42}
              height={42}
              loading="eager"
              decoding="async"
              className="h-[42px] w-[42px] shrink-0 rounded-[11px] border object-cover object-top"
              style={{ borderColor: 'var(--border)' }}
            />
          ) : (
            <span
              className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[11px]"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            >
              <Share2 className="h-4.5 w-4.5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[14.5px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              {displayTitle}
            </h3>
            <p className="mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {displayChannel}
              {authorName ? ` · ${authorName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭分享弹窗"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-200 hover:rotate-90 hover:bg-[var(--surface-hover)] active:scale-90"
            style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 丝滑滑动胶囊分段器（纯白主题 + 弹性位移动效） */}
        <div className="px-5 pb-4">
          <div
            className="relative grid grid-cols-2 rounded-full p-1"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
            role="tablist"
            aria-label="分享方式切换"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                backgroundColor: 'var(--surface)',
                transform: activeTab === 'poster' ? 'translateX(100%)' : 'translateX(0%)',
              }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'link'}
              onClick={() => setActiveTab('link')}
              className="relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors"
              style={{ color: activeTab === 'link' ? 'var(--text)' : 'var(--text-muted)' }}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>链接转发</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'poster'}
              onClick={() => setActiveTab('poster')}
              className="relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors"
              style={{ color: activeTab === 'poster' ? 'var(--text)' : 'var(--text-muted)' }}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>精美海报</span>
            </button>
          </div>
        </div>

        <div className="overflow-y-auto px-5 pb-5">
          {activeTab === 'link' ? (
            <div key="tab-link" className="animate-fade-in space-y-5">
              {/* 聚焦短链复制区 + 波纹反馈特效 */}
              <div className="space-y-2.5">
                <div
                  className="flex items-center gap-1.5 rounded-[14px] border p-1.5 pl-3.5 transition-colors focus-within:border-[var(--border-strong)]"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]" style={{ color: 'var(--text)' }}>
                    {shortUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(shortUrl, 'short')}
                    className={`btn-primary h-9 shrink-0 rounded-[10px] px-3.5 text-[12px] font-medium ${
                      copiedMode === 'short' ? 'animate-copy-pulse' : ''
                    }`}
                  >
                    {copiedMode === 'short' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedMode === 'short' ? '已复制' : '复制'}</span>
                  </button>
                </div>

                {/* 轻量辅助复制胶囊（文案 / 完整地址） */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyText(`${displayTitle} ${shortUrl}`.trim(), 'caption')}
                    className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-all hover:border-[var(--border-strong)] hover:text-[var(--text)] active:scale-95"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: copiedMode === 'caption' ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    {copiedMode === 'caption' ? <Check className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                    <span>{copiedMode === 'caption' ? '已复制标题+短链' : '复制标题与短链'}</span>
                  </button>
                  {showFullUrlButton && (
                    <button
                      type="button"
                      onClick={() => void copyText(fullUrl, 'full')}
                      className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-all hover:border-[var(--border-strong)] hover:text-[var(--text)] active:scale-95"
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: copiedMode === 'full' ? 'var(--text)' : 'var(--text-secondary)',
                      }}
                    >
                      {copiedMode === 'full' ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                      <span>{copiedMode === 'full' ? '已复制完整链接' : '完整链接'}</span>
                    </button>
                  )}
                </div>

                {copyFailed && (
                  <p className="text-[11px]" style={{ color: 'var(--warning)' }}>
                    当前浏览器限制自动复制，请长按上方链接手动复制
                  </p>
                )}
              </div>

              {/* 简洁矢量品牌图标行（错峰入场 + 悬停微浮 + 按压弹性缩放） */}
              {socialItems.length > 0 && (
                <div className="grid grid-cols-5 gap-1.5 pt-0.5">
                  {socialItems.map((item, idx) => (
                    <a
                      key={item.key}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent('share', { method: item.method, content_type: targetType, item_id: String(targetId) })}
                      style={{ animationDelay: `${idx * 40}ms` }}
                      className="animate-stagger-item group flex flex-col items-center gap-1.5 rounded-[12px] py-1.5 text-center transition-transform duration-200 hover:-translate-y-0.5 active:scale-90"
                    >
                      <span
                        className="flex h-11 w-11 items-center justify-center rounded-full border transition-all duration-200 group-hover:border-[var(--text)] group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-ink)] group-hover:shadow-sm"
                        style={{
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                        }}
                      >
                        {item.icon}
                      </span>
                      <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {item.label}
                      </span>
                    </a>
                  ))}
                </div>
              )}

              {/* 仅在设备支持系统分享时展示底部精简按钮 */}
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="btn-outline h-10 w-full rounded-full text-[13px] font-medium"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>调用系统更多分享</span>
                </button>
              )}
            </div>
          ) : (
            /* 第二分页：纯净海报展台 + 渐入动效 */
            <div key="tab-poster" className="animate-fade-in space-y-3.5">
              <div
                className="flex min-h-[280px] items-center justify-center overflow-hidden rounded-[18px] border p-4"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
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
                    className="animate-poster-reveal max-h-[48svh] max-w-full w-auto rounded-[12px] object-contain shadow-md transition-transform duration-300 hover:scale-[1.02]"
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
                  长按海报可直接保存或发给好友
                </p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!posterDataUrl || generating}
                  onClick={handleDownloadPoster}
                  className={`btn-primary h-10 flex-1 rounded-full px-4 text-[13px] font-medium disabled:opacity-50 ${
                    posterSaved ? 'animate-copy-pulse' : ''
                  }`}
                >
                  {posterSaved ? <Check className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                  <span>{posterSaved ? '已开始保存' : '保存高清海报'}</span>
                </button>
                {canNativeShareFiles && posterDataUrl && !generating && (
                  <button
                    type="button"
                    onClick={() => void handleNativeSharePoster()}
                    className="btn-outline h-10 rounded-full px-4 text-[13px] font-medium"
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
