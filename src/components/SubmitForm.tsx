'use client'

import { CheckCircle2, FileText, Film, ImagePlus, Images, Send, Star, Upload, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import React, { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, Select, Textarea } from '@/components/ui/FormControls'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

type CategoryOption = {
  id: number
  name: string
}

type SubmitFormProps = {
  categories: CategoryOption[]
}

type PreviewFileItem = {
  id: string
  file: File
  previewUrl: string
}

const MAX_GALLERY_IMAGES = 20
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_GALLERY_TOTAL_BYTES = 50 * 1024 * 1024

export function SubmitForm({ categories }: SubmitFormProps) {
  const [type, setType] = useState<'videos' | 'galleries' | 'articles'>('videos')
  const [title, setTitle] = useState('')
  const [categoryId, setCategoryId] = useState<string>('')
  const [summary, setSummary] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [duration, setDuration] = useState('')
  const [quality, setQuality] = useState<'4K' | '1080P' | '720P' | 'HDR'>('1080P')
  const [galleryType, setGalleryType] = useState<'portrait' | 'photo'>('portrait')
  const [galleryItems, setGalleryItems] = useState<PreviewFileItem[]>([])
  const [coverItem, setCoverItem] = useState<PreviewFileItem | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const galleryItemsRef = useRef<PreviewFileItem[]>([])
  const coverItemRef = useRef<PreviewFileItem | null>(null)
  const [content, setContent] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ loaded: number; total: number; percent: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    galleryItemsRef.current = galleryItems
  }, [galleryItems])

  useEffect(() => {
    coverItemRef.current = coverItem
  }, [coverItem])

  useEffect(() => {
    return () => {
      for (const item of galleryItemsRef.current) {
        URL.revokeObjectURL(item.previewUrl)
      }
      if (coverItemRef.current) {
        URL.revokeObjectURL(coverItemRef.current.previewUrl)
      }
    }
  }, [])

  const appendGalleryFiles = (picked: File[]) => {
    if (picked.length === 0) return
    setError(null)
    const valid: File[] = []
    for (const file of picked) {
      if (file.size > MAX_IMAGE_BYTES) {
        setError(`图片「${file.name}」超过 10MB 限制，已跳过`)
        continue
      }
      valid.push(file)
    }

    const next: PreviewFileItem[] = [...galleryItems]
    let runningBytes = galleryItems.reduce((sum, item) => sum + item.file.size, 0)
    let limitError: string | null = null
    for (const file of valid) {
      if (next.length >= MAX_GALLERY_IMAGES) {
        limitError = `单次最多上传 ${MAX_GALLERY_IMAGES} 张图片，超出部分已忽略`
        break
      }
      if (runningBytes + file.size > MAX_GALLERY_TOTAL_BYTES) {
        limitError = '单次图集投稿图片总大小不能超过 50MB，超出部分已忽略'
        break
      }
      next.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      })
      runningBytes += file.size
    }
    setGalleryItems(next)
    if (limitError) {
      setError(limitError)
    }
  }

  const handleSelectImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || [])
    e.target.value = ''
    appendGalleryFiles(picked)
  }

  const handleDropImages = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragActive(false)
    const dropped = Array.from(e.dataTransfer.files || [])
    appendGalleryFiles(dropped)
  }

  const handleRemoveImage = (index: number) => {
    setGalleryItems((prev) => {
      const target = prev[index]
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((_, idx) => idx !== index)
    })
  }

  const handleSetAsCover = (index: number) => {
    if (index <= 0) return
    setGalleryItems((prev) => {
      if (index >= prev.length) return prev
      const next = [...prev]
      const [picked] = next.splice(index, 1)
      next.unshift(picked)
      return next
    })
  }

  const handleSelectCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    if (file.size > MAX_IMAGE_BYTES) {
      setError(`封面图「${file.name}」超过 10MB 限制，请压缩后再试`)
      return
    }
    setCoverItem((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl)
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }
    })
  }

  const handleRemoveCover = () => {
    setCoverItem((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl)
      return null
    })
  }

  const clearUploadedPreviews = () => {
    setGalleryItems((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.previewUrl)
      return []
    })
    setCoverItem((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl)
      return null
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMsg(null)

    if (type === 'galleries' && galleryItems.length === 0) {
      setError('请至少选择 1 张图片后再提交')
      return
    }

    const uploadFormWithProgress = (
      formData: FormData,
    ): Promise<{ ok: boolean; status: number; data: { ok?: boolean; error?: string; message?: string } }> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', '/site-api/submit', true)
        xhr.timeout = 180_000
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const percent = Math.min(100, Math.round((ev.loaded / ev.total) * 100))
            setUploadProgress({ loaded: ev.loaded, total: ev.total, percent })
          }
        }
        xhr.onload = () => {
          let parsed: { ok?: boolean; error?: string; message?: string } = {}
          try {
            parsed = JSON.parse(xhr.responseText || '{}') as { ok?: boolean; error?: string; message?: string }
          } catch {
            // 非 JSON 响应回退默认提示
          }
          resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data: parsed })
        }
        xhr.onerror = () => reject(new Error('network_error'))
        xhr.ontimeout = () => reject(new Error('upload_timeout'))
        xhr.send(formData)
      })

    setSubmitting(true)
    setUploadProgress(null)
    try {
      let okStatus = false
      let data: { ok?: boolean; error?: string; message?: string } = {}
      if (type === 'galleries') {
        const formData = new FormData()
        formData.set('type', 'galleries')
        formData.set('title', title)
        formData.set('summary', summary)
        formData.set('galleryType', galleryType)
        if (categoryId) formData.set('categoryId', categoryId)
        if (turnstileToken) formData.set('turnstileToken', turnstileToken)
        for (const item of galleryItems) {
          formData.append('images', item.file)
        }
        const galleryTotalBytes = galleryItems.reduce((sum, item) => sum + item.file.size, 0)
        setUploadProgress({ loaded: 0, total: galleryTotalBytes || 1, percent: 0 })
        const uploaded = await uploadFormWithProgress(formData)
        okStatus = uploaded.ok
        data = uploaded.data
      } else if (coverItem) {
        const formData = new FormData()
        formData.set('type', type)
        formData.set('title', title)
        formData.set('summary', summary)
        if (categoryId) formData.set('categoryId', categoryId)
        if (turnstileToken) formData.set('turnstileToken', turnstileToken)
        if (type === 'videos') {
          formData.set('videoUrl', videoUrl)
          formData.set('duration', duration)
          formData.set('quality', quality)
        } else {
          formData.set('content', content)
        }
        formData.set('coverImage', coverItem.file)
        setUploadProgress({ loaded: 0, total: coverItem.file.size || 1, percent: 0 })
        const uploaded = await uploadFormWithProgress(formData)
        okStatus = uploaded.ok
        data = uploaded.data
      } else {
        const res = await fetch('/site-api/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type,
            title,
            categoryId: categoryId ? Number(categoryId) : null,
            summary,
            videoUrl,
            duration,
            quality,
            content,
            turnstileToken,
          }),
        })
        okStatus = res.ok
        data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string }
      }

      if (!okStatus || !data.ok) {
        setError(data.error || '投稿失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      setResetSignal((n) => n + 1)
      setSuccessMsg(data.message || '投稿已提交，等待管理员审核发布。')
      setTitle('')
      setSummary('')
      setVideoUrl('')
      setDuration('')
      setContent('')
      clearUploadedPreviews()
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'upload_timeout'
          ? '上传超时，请减少单次图片数量或检查网络后重试'
          : '网络异常，请稍后重试',
      )
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
      setUploadProgress(null)
    }
  }

  const renderOptionalCoverUploader = (label: string) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          {label}（选填，单张 ≤ 10MB）
        </span>
        {coverItem && (
          <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {(coverItem.file.size / 1024 / 1024).toFixed(2)} MB
          </span>
        )}
      </div>
      <input
        ref={coverInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        onChange={handleSelectCover}
        className="hidden"
      />
      {coverItem ? (
        <div
          className="flex items-center gap-3 rounded-[8px] border p-2.5"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          <img
            src={coverItem.previewUrl}
            alt="封面预览"
            loading="lazy"
            decoding="async"
            className="h-16 w-28 shrink-0 rounded-[6px] object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium" style={{ color: 'var(--text)' }}>
              {coverItem.file.name}
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex min-h-8 items-center rounded-[5px] border px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                更换封面
              </button>
              <button
                type="button"
                onClick={handleRemoveCover}
                className="inline-flex min-h-8 items-center rounded-[5px] px-2 text-[11px] font-medium transition-opacity hover:opacity-75"
                style={{ color: 'var(--danger)' }}
              >
                移除
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => coverInputRef.current?.click()}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)]"
        >
          <ImagePlus className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span>点击上传自定义封面图（支持 JPG / PNG / WebP / AVIF）</span>
        </button>
      )}
    </div>
  )

  return (
    <div
      className="rounded-[8px] border p-5 sm:p-7"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      {/* 顶部胶囊分段器：发布视频 / 发布图集写真 / 发布专栏文章 */}
      <div
        className="mb-6 inline-flex flex-wrap rounded-[8px] border p-1"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--border)',
        }}
      >
        <button
          type="button"
          onClick={() => {
            setType('videos')
            setError(null)
            setSuccessMsg(null)
          }}
          className="inline-flex min-h-10 items-center gap-2 rounded-[6px] px-4 text-sm font-medium transition-colors"
          style={
            type === 'videos'
              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
              : { color: 'var(--text-secondary)' }
          }
        >
          <Film className="h-4 w-4" />
          <span>发布视频</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setType('galleries')
            setError(null)
            setSuccessMsg(null)
          }}
          className="inline-flex min-h-10 items-center gap-2 rounded-[6px] px-4 text-sm font-medium transition-colors"
          style={
            type === 'galleries'
              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
              : { color: 'var(--text-secondary)' }
          }
        >
          <Images className="h-4 w-4" />
          <span>发布图集/写真</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setType('articles')
            setError(null)
            setSuccessMsg(null)
          }}
          className="inline-flex min-h-10 items-center gap-2 rounded-[6px] px-4 text-sm font-medium transition-colors"
          style={
            type === 'articles'
              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
              : { color: 'var(--text-secondary)' }
          }
        >
          <FileText className="h-4 w-4" />
          <span>发布专栏文章</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-1.5">
          <FieldLabel htmlFor="sub-title" hint={<span className="tabular-nums">{title.length} / 120</span>}>
            作品标题
          </FieldLabel>
          <Input
            id="sub-title"
            type="text"
            required
            minLength={3}
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="请输入清晰、克制的标题"
          />
        </div>

        {categories.length > 0 && (
          <div className="space-y-2">
            <span className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              所属分类（选填）
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCategoryId('')}
                className="min-h-9 rounded-[6px] border px-3 text-xs font-medium transition-colors"
                style={
                  categoryId === ''
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                不指定分类
              </button>
              {categories.map((cat) => {
                const selected = categoryId === String(cat.id)
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(String(cat.id))}
                    className="min-h-9 rounded-[6px] border px-3 text-xs font-medium transition-colors"
                    style={
                      selected
                        ? {
                            backgroundColor: 'var(--accent)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent-ink)',
                          }
                        : {
                            backgroundColor: 'var(--surface-subtle)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {cat.name}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {type === 'videos' ? (
          <>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="sub-url">视频播放源 / M3U8 地址（支持 .m3u8 或 .mp4）</FieldLabel>
              <Input
                id="sub-url"
                type="url"
                required
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://cdn.example.com/video/index.m3u8"
                className="font-mono"
              />
            </div>

            {renderOptionalCoverUploader('视频封面图')}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="sub-duration" hint="选填">视频时长</FieldLabel>
                <Input
                  id="sub-duration"
                  type="text"
                  maxLength={20}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="例如 12:35"
                />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor="sub-quality">画质规格</FieldLabel>
                <Select
                  id="sub-quality"
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as '4K' | '1080P' | '720P' | 'HDR')}
                >
                  <option value="1080P">1080P 高清</option>
                  <option value="4K">4K 超清</option>
                  <option value="HDR">HDR 臻彩</option>
                  <option value="720P">720P 标清</option>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="sub-desc" hint={<span className="tabular-nums">{summary.length} / 1000</span>}>
                作品简介（选填）
              </FieldLabel>
              <Textarea
                id="sub-desc"
                rows={4}
                maxLength={1000}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="介绍一下影像创作背景、器材或视觉看点..."
              />
            </div>
          </>
        ) : type === 'galleries' ? (
          <>
            <div className="space-y-2">
              <span className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                图集展示类型
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setGalleryType('portrait')}
                  className="min-h-9 rounded-[6px] border px-3.5 text-xs font-medium transition-colors"
                  style={
                    galleryType === 'portrait'
                      ? {
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  人像写真（3:4 竖图）
                </button>
                <button
                  type="button"
                  onClick={() => setGalleryType('photo')}
                  className="min-h-9 rounded-[6px] border px-3.5 text-xs font-medium transition-colors"
                  style={
                    galleryType === 'photo'
                      ? {
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  精选图集（4:3 横图）
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  上传图片（首张作为封面，最多 {MAX_GALLERY_IMAGES} 张，单张 ≤ 10MB，总计 ≤ 50MB）
                </span>
                <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  已选 {galleryItems.length} / {MAX_GALLERY_IMAGES} ·{' '}
                  {(galleryItems.reduce((sum, item) => sum + item.file.size, 0) / 1024 / 1024).toFixed(1)} / 50 MB
                </span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                multiple
                onChange={handleSelectImages}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragActive(true)
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDropImages}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed px-4 py-5 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                  style={{
                    borderColor: dragActive ? 'var(--accent)' : 'var(--border-strong)',
                    backgroundColor: dragActive ? 'var(--surface-hover)' : 'var(--surface-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Upload className="h-5 w-5" style={{ color: 'var(--text-muted)' }} />
                  <span className="font-medium" style={{ color: 'var(--text)' }}>
                    {dragActive ? '松开鼠标即可添加到图集' : '点击或拖拽多张图片到此区域（支持 JPG / PNG / WebP / AVIF）'}
                  </span>
                </button>
              </div>

              {galleryItems.length > 0 && (
                <ul className="grid grid-cols-2 gap-2.5 pt-2 sm:grid-cols-3 md:grid-cols-4">
                  {galleryItems.map((item, idx) => (
                    <li
                      key={item.id}
                      className="overflow-hidden rounded-[6px] border"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: idx === 0 ? 'var(--accent)' : 'var(--border)',
                      }}
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden" style={{ backgroundColor: 'var(--surface-muted)' }}>
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                        {idx === 0 && (
                          <span
                            className="absolute left-1.5 top-1.5 rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                          >
                            封面
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          aria-label={`移除 ${item.file.name}`}
                          className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white transition-opacity hover:opacity-85"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 px-2 py-1.5">
                        <span className="min-w-0 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {(item.file.size / 1024 / 1024).toFixed(2)} MB
                        </span>
                        {idx > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleSetAsCover(idx)}
                            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium transition-opacity hover:opacity-75"
                            style={{ color: 'var(--text)' }}
                          >
                            <Star className="h-3 w-3" />
                            <span>设为封面</span>
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                            #1
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="sub-gallery-desc" hint={<span className="tabular-nums">{summary.length} / 1000</span>}>
                图集简介（选填）
              </FieldLabel>
              <Textarea
                id="sub-gallery-desc"
                rows={4}
                maxLength={1000}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="介绍一下拍摄主题、出镜模特或器材信息..."
              />
            </div>
          </>
        ) : (
          <>
            {renderOptionalCoverUploader('文章封面图')}

            <div className="space-y-1.5">
              <FieldLabel htmlFor="sub-summary" hint="选填">文章摘要</FieldLabel>
              <Input
                id="sub-summary"
                type="text"
                maxLength={300}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="一句话概括文章核心观点"
              />
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="sub-content" hint={<span className="tabular-nums">{content.length} 字</span>}>
                文章正文（使用空行自动分段）
              </FieldLabel>
              <Textarea
                id="sub-content"
                rows={12}
                required
                minLength={20}
                maxLength={50000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="在这里输入正文内容，使用空行分隔段落..."
              />
            </div>
          </>
        )}

        <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

        {error && <FormAlert tone="error">{error}</FormAlert>}
        {successMsg && <FormAlert tone="success">{successMsg}</FormAlert>}

        {submitting && uploadProgress && (
          <div
            className="space-y-1.5 rounded-[8px] border px-3.5 py-3"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            role="progressbar"
            aria-valuenow={uploadProgress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="图片上传进度"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium" style={{ color: 'var(--text)' }}>
                {uploadProgress.percent >= 100
                  ? '上传完成，服务端正在压缩并生成多尺寸缩略图...'
                  : `正在上传媒体文件 (${uploadProgress.percent}%)`}
              </span>
              <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {(uploadProgress.loaded / 1024 / 1024).toFixed(2)} / {(uploadProgress.total / 1024 / 1024).toFixed(2)} MB
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--border)' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${uploadProgress.percent}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        <div className="border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <Button type="submit" variant="primary" size="lg" loading={submitting} className="w-full sm:w-auto">
            {!submitting && <Send className="h-4 w-4" />}
            <span>{submitting ? '提交中...' : '提交审核'}</span>
          </Button>
        </div>
      </form>
    </div>
  )
}
