'use client'

import { Camera, Copy, KeyRound, MailCheck, Shield, User as UserIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import React, { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput, Textarea } from '@/components/ui/FormControls'

type AccountProfilePanelProps = {
  initialNickname: string
  initialBio: string
  initialAvatarUrl: string | null
  displayName: string
  email?: string
  emailVerified?: boolean
  role: 'admin' | 'vip' | 'member'
  isVipActive: boolean
  vipExpiresAtText: string | null
}

export function AccountProfilePanel({
  initialNickname,
  initialBio,
  initialAvatarUrl,
  displayName,
  email,
  emailVerified = true,
  role,
  isVipActive,
  vipExpiresAtText,
}: AccountProfilePanelProps) {
  const router = useRouter()
  const avatarInputRef = useRef<HTMLInputElement | null>(null)

  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarMsg, setAvatarMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [nickname, setNickname] = useState(initialNickname)
  const [bio, setBio] = useState(initialBio)

  useEffect(() => {
    setAvatarUrl(initialAvatarUrl)
    setNickname(initialNickname)
    setBio(initialBio)
  }, [initialAvatarUrl, initialNickname, initialBio])

  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)

  const [code, setCode] = useState('')
  const [redeemMsg, setRedeemMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [redeeming, setRedeeming] = useState(false)

  const [sendingVerify, setSendingVerify] = useState(false)
  const [verifyOtpCode, setVerifyOtpCode] = useState('')
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [verifyCooldown, setVerifyCooldown] = useState(0)
  const [verifyMsg, setVerifyMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (verifyCooldown <= 0) return
    const timer = window.setInterval(() => {
      setVerifyCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [verifyCooldown])

  const [batchCount, setBatchCount] = useState('10')
  const [batchDays, setBatchDays] = useState('30')
  const [batchNote, setBatchNote] = useState('')
  const [generatingBatch, setGeneratingBatch] = useState(false)
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([])
  const [batchMsg, setBatchMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [copiedBatch, setCopiedBatch] = useState(false)

  const copyBatchTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyBatchTimerRef.current !== null) {
        window.clearTimeout(copyBatchTimerRef.current)
      }
    }
  }, [])

  const handleSendVerificationEmail = async () => {
    if (sendingVerify || verifyCooldown > 0) return
    setSendingVerify(true)
    setVerifyMsg(null)
    try {
      const res = await fetch('/site-api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        cooldownSeconds?: number
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setVerifyMsg({ type: 'err', text: data.error || '发送失败，请稍后重试' })
      } else {
        setVerifyMsg({ type: 'ok', text: data.message || '6 位验证码已发送，请查收邮箱' })
        setVerifyCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60)
      }
    } catch {
      setVerifyMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setSendingVerify(false)
    }
  }

  const handleVerifyAccountOtp = async () => {
    if (verifyingOtp || !email) return
    const cleaned = verifyOtpCode.trim()
    if (!/^\d{6}$/.test(cleaned)) {
      setVerifyMsg({ type: 'err', text: '请输入 6 位数字验证码' })
      return
    }
    setVerifyingOtp(true)
    setVerifyMsg(null)
    try {
      const res = await fetch('/site-api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: cleaned }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setVerifyMsg({ type: 'err', text: data.error || '验证失败，请核对验证码' })
      } else {
        setVerifyMsg({ type: 'ok', text: data.message || '邮箱验证成功' })
        setVerifyOtpCode('')
        router.refresh()
      }
    } catch {
      setVerifyMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setVerifyingOtp(false)
    }
  }

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setAvatarMsg({ type: 'err', text: '图片大小不超过 5MB' })
      return
    }

    setUploadingAvatar(true)
    setAvatarMsg(null)
    try {
      const formData = new FormData()
      formData.append('avatar', file)
      const res = await fetch('/site-api/account/avatar', {
        method: 'POST',
        body: formData,
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        avatarUrl?: string | null
      }
      if (!res.ok || !data.ok) {
        setAvatarMsg({ type: 'err', text: data.error || '上传失败' })
      } else {
        if (data.avatarUrl) setAvatarUrl(data.avatarUrl)
        setAvatarMsg({ type: 'ok', text: '头像已更新' })
        router.refresh()
      }
    } catch {
      setAvatarMsg({ type: 'err', text: '网络异常，上传失败' })
    } finally {
      setUploadingAvatar(false)
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingProfile(true)
    setProfileMsg(null)
    try {
      const res = await fetch('/site-api/account/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname, bio }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setProfileMsg({ type: 'err', text: data.error || '保存失败' })
      } else {
        setProfileMsg({ type: 'ok', text: '资料已保存' })
        router.refresh()
      }
    } catch {
      setProfileMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim()) {
      setRedeemMsg({ type: 'err', text: '请输入兑换码' })
      return
    }
    setRedeeming(true)
    setRedeemMsg(null)
    try {
      const res = await fetch('/site-api/vip/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        durationDays?: number
      }
      if (!res.ok || !data.ok) {
        setRedeemMsg({ type: 'err', text: data.error || '兑换失败，请核对兑换码' })
      } else {
        setRedeemMsg({
          type: 'ok',
          text:
            data.durationDays === 0
              ? '兑换成功，已开通永久会员'
              : `兑换成功，已增加 ${data.durationDays} 天会员`,
        })
        setCode('')
        router.refresh()
      }
    } catch {
      setRedeemMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setRedeeming(false)
    }
  }

  const handleGenerateBatch = async (e: React.FormEvent) => {
    e.preventDefault()
    setGeneratingBatch(true)
    setBatchMsg(null)
    setCopiedBatch(false)
    try {
      const res = await fetch('/site-api/admin/redeem-codes/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: Number.parseInt(batchCount, 10),
          durationDays: Number.parseInt(batchDays, 10),
          note: batchNote.trim(),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        count?: number
        durationDays?: number
        codes?: string[]
      }
      if (!res.ok || !data.ok || !data.codes) {
        setBatchMsg({ type: 'err', text: data.error || '生成失败' })
      } else {
        setGeneratedCodes(data.codes)
        setBatchMsg({
          type: 'ok',
          text: `已生成 ${data.count} 个${data.durationDays === 0 ? '永久' : ` ${data.durationDays} 天`}兑换码`,
        })
      }
    } catch {
      setBatchMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setGeneratingBatch(false)
    }
  }

  const handleCopyCodes = async () => {
    if (generatedCodes.length === 0) return
    const text = generatedCodes.join('\n')
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) throw new Error('copy failed')
      }
      setCopiedBatch(true)
      if (copyBatchTimerRef.current !== null) window.clearTimeout(copyBatchTimerRef.current)
      copyBatchTimerRef.current = window.setTimeout(() => {
        setCopiedBatch(false)
        copyBatchTimerRef.current = null
      }, 2000)
    } catch {
      setBatchMsg({ type: 'err', text: '复制失败，请手动选中复制' })
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col space-y-5">
      {/* 未验证邮箱提示卡 */}
      {!emailVerified && (
        <div
          className="flex flex-col justify-between gap-3 rounded-[12px] border px-5 py-4 sm:flex-row sm:items-center"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-border)',
          }}
        >
          <div className="space-y-0.5">
            <p
              className="flex items-center gap-1.5 text-[13.5px] font-medium"
              style={{ color: 'var(--warning)' }}
            >
              <MailCheck className="h-4 w-4 shrink-0" />
              <span>当前邮箱尚未验证</span>
            </p>
            <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              验证邮箱以保障账号安全及正常接收找回密码邮件。
            </p>
            {verifyMsg && (
              <p
                className="text-[12px] font-medium"
                style={{ color: verifyMsg.type === 'ok' ? 'var(--success)' : 'var(--danger)' }}
              >
                {verifyMsg.text}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              controlSize="md"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              className="w-[140px] !text-[16px] font-mono tracking-[0.2em] placeholder:tracking-normal tabular-nums"
              value={verifyOtpCode}
              onChange={(e) => setVerifyOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6 位验证码"
            />
            <Button
              type="button"
              variant="outline"
              size="md"
              loading={sendingVerify}
              disabled={verifyCooldown > 0}
              onClick={handleSendVerificationEmail}
              className="min-h-[44px]"
            >
              <span>{verifyCooldown > 0 ? `${verifyCooldown}s` : '获取验证码'}</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              loading={verifyingOtp}
              disabled={verifyOtpCode.trim().length !== 6}
              onClick={handleVerifyAccountOtp}
              className="min-h-[44px]"
            >
              <span>{verifyingOtp ? '验证中...' : '确认激活'}</span>
            </Button>
          </div>
        </div>
      )}

      {/* 个人资料独立细边框卡片 */}
      <section
        className="flex-1 rounded-[12px] border p-5 sm:p-6"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="mb-5 flex items-center gap-2 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
          <UserIcon className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} strokeWidth={1.7} />
          <div>
            <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
              个人资料
            </h2>
            <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              头像、昵称与个人简介
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-8">
        <form onSubmit={handleSaveProfile} className="w-full space-y-5">
          {/* 头像 */}
          <div className="flex items-center gap-4">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                width={56}
                height={56}
                loading="eager"
                decoding="async"
                className="h-14 w-14 shrink-0 rounded-full border object-cover object-top"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-base font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="space-y-1.5">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => avatarInputRef.current?.click()}
                loading={uploadingAvatar}
                className="min-h-[38px]"
              >
                {!uploadingAvatar && <Camera className="h-3.5 w-3.5" />}
                <span>{uploadingAvatar ? '上传中...' : '更换头像'}</span>
              </Button>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                支持 JPG / PNG / WebP，大小不超过 5MB
              </p>
              {avatarMsg && (
                <p
                  className="text-[12px]"
                  style={{ color: avatarMsg.type === 'ok' ? 'var(--success)' : 'var(--danger)' }}
                >
                  {avatarMsg.text}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <FieldLabel htmlFor="profile-nickname">昵称</FieldLabel>
            <Input
              id="profile-nickname"
              type="text"
              controlSize="lg"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={32}
              placeholder="输入昵称"
            />
          </div>

          <div className="space-y-1.5">
            <FieldLabel
              htmlFor="profile-bio"
              hint={<span className="tabular-nums">{bio.length} / 300</span>}
            >
              简介
            </FieldLabel>
            <Textarea
              id="profile-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={300}
              placeholder="添加简介（选填）"
            />
          </div>

          {profileMsg && (
            <FormAlert tone={profileMsg.type === 'ok' ? 'success' : 'error'}>
              {profileMsg.text}
            </FormAlert>
          )}

          <div className="pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={savingProfile}
              className="min-h-[44px] px-5"
            >
              <span>{savingProfile ? '保存中...' : '保存资料'}</span>
            </Button>
          </div>
        </form>

        <aside
          className="hidden flex-col justify-between rounded-[10px] border p-4 xl:flex"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="space-y-3 text-[12.5px] leading-relaxed">
            <p className="font-semibold" style={{ color: 'var(--text)' }}>
              资料展示说明
            </p>
            <ul className="space-y-2" style={{ color: 'var(--text-secondary)' }}>
              <li>· 昵称与头像将显示在你的评论、创作者主页与投稿作品中。</li>
              <li>· 个人简介最多支持 300 字，便于其他用户了解你的创作方向。</li>
              <li>· 绑定邮箱：{email || '未设置'}（{emailVerified ? '已验证' : '未验证'}）。</li>
            </ul>
          </div>
          <p className="mt-4 border-t pt-3 text-[11.5px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
            修改保存后会即时同步至全站页面
          </p>
        </aside>
        </div>
      </section>

      {/* 会员卡密兑换独立细边框卡片 */}
      <section
        id="vip"
        className="scroll-mt-24 rounded-[12px] border p-5 sm:p-6"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} strokeWidth={1.7} />
            <div>
              <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                卡密兑换
              </h2>
              <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                支持直接粘贴兑换码，有效期内兑换自动顺延时长
              </p>
            </div>
          </div>
          <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {role === 'admin'
              ? '管理员权限'
              : isVipActive
                ? vipExpiresAtText
                  ? `有效至 ${vipExpiresAtText}`
                  : '永久有效'
                : '当前为普通账号'}
          </span>
        </div>

        <form onSubmit={handleRedeem} className="max-w-2xl space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="min-w-0 flex-1">
              <Input
                id="vip-code"
                type="text"
                controlSize="lg"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="粘贴或输入兑换码"
                aria-label="会员兑换码"
                className="font-mono uppercase tracking-wider"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={redeeming}
              className="min-h-[44px] px-5"
            >
              <span>{redeeming ? '兑换中...' : '立即兑换'}</span>
            </Button>
          </div>

          {redeemMsg && (
            <FormAlert tone={redeemMsg.type === 'ok' ? 'success' : 'error'}>
              {redeemMsg.text}
            </FormAlert>
          )}
        </form>
      </section>

      {/* 管理员专属：批量生成兑换码卡片 */}
      {role === 'admin' && (
        <section
          className="rounded-[12px] border p-5 sm:p-6"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="mb-4 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
            <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
              批量生成兑换码
            </h2>
            <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              单次最多 50 个，0 天表示永久
            </p>
          </div>

          <form onSubmit={handleGenerateBatch} className="max-w-2xl space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="batch-count">数量（1–50）</FieldLabel>
                <Input
                  id="batch-count"
                  type="number"
                  controlSize="lg"
                  min={1}
                  max={50}
                  required
                  value={batchCount}
                  onChange={(e) => setBatchCount(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel htmlFor="batch-days">天数（0 = 永久）</FieldLabel>
                <Input
                  id="batch-days"
                  type="number"
                  controlSize="lg"
                  min={0}
                  max={3650}
                  required
                  value={batchDays}
                  onChange={(e) => setBatchDays(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel htmlFor="batch-note">备注（选填）</FieldLabel>
                <Input
                  id="batch-note"
                  type="text"
                  controlSize="lg"
                  maxLength={100}
                  value={batchNote}
                  onChange={(e) => setBatchNote(e.target.value)}
                  placeholder="批次备注"
                />
              </div>
            </div>

            {batchMsg && (
              <FormAlert tone={batchMsg.type === 'ok' ? 'success' : 'error'}>
                {batchMsg.text}
              </FormAlert>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={generatingBatch}
                className="min-h-[44px] px-5"
              >
                <span>{generatingBatch ? '生成中...' : '生成兑换码'}</span>
              </Button>
              {generatedCodes.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={handleCopyCodes}
                  className="min-h-[44px]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copiedBatch ? '已复制' : '复制全部'}</span>
                </Button>
              )}
            </div>

            {generatedCodes.length > 0 && (
              <Textarea
                readOnly
                rows={Math.min(generatedCodes.length, 8)}
                value={generatedCodes.join('\n')}
                className="font-mono text-[13px] leading-6"
              />
            )}
          </form>
        </section>
      )}
    </div>
  )
}

export function AccountSecurityPanel() {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [savingPassword, setSavingPassword] = useState(false)

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordMsg(null)
    if (newPassword.length < 8 || newPassword.length > 32) {
      setPasswordMsg({ type: 'err', text: '密码长度需为 8–32 位，建议包含字母与数字' })
      return
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordMsg({ type: 'err', text: '两次输入的新密码不一致' })
      return
    }
    setSavingPassword(true)
    try {
      const res = await fetch('/site-api/account/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !data.ok) {
        setPasswordMsg({ type: 'err', text: data.error || '修改密码失败' })
      } else {
        setPasswordMsg({ type: 'ok', text: data.message || '密码已更新' })
        setCurrentPassword('')
        setNewPassword('')
        setConfirmNewPassword('')
      }
    } catch {
      setPasswordMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <section
      className="flex min-h-full flex-1 flex-col rounded-[12px] border p-5 sm:p-6"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="mb-5 flex items-center gap-2 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
        <Shield className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} strokeWidth={1.7} />
        <div>
          <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
            安全与密码
          </h2>
          <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            8–32 位，建议包含字母与数字
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-8">
      <form onSubmit={handleChangePassword} className="w-full space-y-4">
        <div className="space-y-1.5">
          <FieldLabel htmlFor="pwd-current">当前密码</FieldLabel>
          <PasswordInput
            id="pwd-current"
            controlSize="lg"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="输入当前密码"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="pwd-new">新密码</FieldLabel>
            <PasswordInput
              id="pwd-new"
              controlSize="lg"
              required
              minLength={8}
              maxLength={32}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="8–32 位，建议包含字母与数字"
            />
          </div>

          <div className="space-y-1.5">
            <FieldLabel htmlFor="pwd-confirm">确认新密码</FieldLabel>
            <PasswordInput
              id="pwd-confirm"
              controlSize="lg"
              required
              minLength={8}
              maxLength={32}
              autoComplete="new-password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="再次输入新密码"
            />
          </div>
        </div>

        {passwordMsg && (
          <FormAlert tone={passwordMsg.type === 'ok' ? 'success' : 'error'}>
            {passwordMsg.text}
          </FormAlert>
        )}

        <div className="pt-1">
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={savingPassword}
            className="min-h-[44px] px-5"
          >
            <span>{savingPassword ? '提交中...' : '更新密码'}</span>
          </Button>
        </div>
      </form>

      <aside
        className="hidden flex-col justify-between rounded-[10px] border p-4 xl:flex"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="space-y-3 text-[12.5px] leading-relaxed">
          <p className="font-semibold" style={{ color: 'var(--text)' }}>
            账号安全建议
          </p>
          <ul className="space-y-2" style={{ color: 'var(--text-secondary)' }}>
            <li>· 请使用 8–32 位字母与数字组合，避免与其他平台共用同一密码。</li>
            <li>· 定期更换密码可有效降低账号被盗风险。</li>
            <li>· 若忘记原密码，可在退出后通过「忘记密码」使用验证邮箱重置。</li>
          </ul>
        </div>
      </aside>
      </div>
    </section>
  )
}
