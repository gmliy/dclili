'use client'

import { Camera, Copy, LogOut, MailCheck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import React, { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput, Textarea } from '@/components/ui/FormControls'

type AccountPanelsProps = {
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

export function AccountPanels({
  initialNickname,
  initialBio,
  initialAvatarUrl,
  displayName,
  email,
  emailVerified = true,
  role,
  isVipActive,
  vipExpiresAtText,
}: AccountPanelsProps) {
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

  const [loggingOut, setLoggingOut] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [savingPassword, setSavingPassword] = useState(false)
  const [sendingVerify, setSendingVerify] = useState(false)
  const [verifyMsg, setVerifyMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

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
    if (sendingVerify) return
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
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setVerifyMsg({ type: 'err', text: data.error || '发送失败，请稍后重试' })
      } else {
        setVerifyMsg({ type: 'ok', text: data.message || '验证邮件已发送，请查收邮箱' })
      }
    } catch {
      setVerifyMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setSendingVerify(false)
    }
  }

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setAvatarMsg({ type: 'err', text: '图片大小需在 5MB 以内' })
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

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordMsg(null)
    if (newPassword.length < 8) {
      setPasswordMsg({ type: 'err', text: '新密码至少需要 8 位' })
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

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await fetch('/site-api/auth/logout', { method: 'POST' })
      router.push('/')
      router.refresh()
    } catch {
      setProfileMsg({ type: 'err', text: '网络异常，退出失败' })
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
      {/* 未验证邮箱提示条 */}
      {!emailVerified && (
        <div
          className="mb-8 flex flex-col justify-between gap-3 rounded-[8px] border px-4 py-3.5 sm:flex-row sm:items-center"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-border)',
          }}
        >
          <div className="space-y-0.5">
            <p className="flex items-center gap-1.5 text-[13px] font-medium" style={{ color: 'var(--warning)' }}>
              <MailCheck className="h-4 w-4 shrink-0" />
              <span>当前邮箱尚未验证</span>
            </p>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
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
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={sendingVerify}
            onClick={handleSendVerificationEmail}
          >
            <span>{sendingVerify ? '发送中...' : '发送验证邮件'}</span>
          </Button>
        </div>
      )}

      {/* 资料 */}
      <section className="grid grid-cols-1 gap-5 pb-9 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
        <div className="space-y-1">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
            资料
          </h2>
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            头像、昵称与个人简介
          </p>
        </div>

        <form onSubmit={handleSaveProfile} className="max-w-[540px] space-y-5">
          {/* 头像 */}
          <div className="flex items-center gap-4">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                width={52}
                height={52}
                loading="eager"
                decoding="async"
                className="h-[52px] w-[52px] shrink-0 rounded-full border object-cover"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full text-base font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="space-y-1">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => avatarInputRef.current?.click()}
                loading={uploadingAvatar}
              >
                {!uploadingAvatar && <Camera className="h-3.5 w-3.5" />}
                <span>{uploadingAvatar ? '上传中...' : '更换头像'}</span>
              </Button>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                支持常见图片格式，5MB 以内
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button type="submit" variant="primary" size="md" loading={savingProfile}>
              <span>{savingProfile ? '保存中...' : '保存'}</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={handleLogout} disabled={loggingOut}>
              <LogOut className="h-3.5 w-3.5" />
              <span>{loggingOut ? '退出中...' : '退出登录'}</span>
            </Button>
          </div>
        </form>
      </section>

      {/* 会员兑换 */}
      <section
        id="vip"
        className="scroll-mt-24 grid grid-cols-1 gap-5 py-9 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="space-y-1">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
            会员兑换
          </h2>
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {role === 'admin'
              ? '管理员权限'
              : isVipActive
                ? vipExpiresAtText
                  ? `有效至 ${vipExpiresAtText}`
                  : '永久有效'
                : '当前为普通账号'}
          </p>
        </div>

        <form onSubmit={handleRedeem} className="max-w-[540px] space-y-4">
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {role === 'admin'
              ? '当前账号拥有全站访问权限。'
              : isVipActive
                ? vipExpiresAtText
                  ? '继续兑换卡密将在当前有效期基础上自动顺延。'
                  : '当前已拥有永久会员权益，可浏览全站内容。'
                : '输入兑换码即可开通或续费会员。'}
          </p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="min-w-0 flex-1">
              <Input
                id="vip-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="输入兑换码"
                aria-label="会员兑换码"
                className="font-mono uppercase tracking-wider"
              />
            </div>
            <Button type="submit" variant="primary" size="md" loading={redeeming} className="h-[38px]">
              <span>{redeeming ? '兑换中...' : '兑换'}</span>
            </Button>
          </div>

          {redeemMsg && (
            <FormAlert tone={redeemMsg.type === 'ok' ? 'success' : 'error'}>
              {redeemMsg.text}
            </FormAlert>
          )}
        </form>
      </section>

      {/* 修改密码 */}
      <section
        className="grid grid-cols-1 gap-5 py-9 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="space-y-1">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
            修改密码
          </h2>
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            新密码至少 8 位
          </p>
        </div>

        <form onSubmit={handleChangePassword} className="max-w-[540px] space-y-4">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="pwd-current">当前密码</FieldLabel>
            <PasswordInput
              id="pwd-current"
              controlSize="md"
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
                controlSize="md"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="至少 8 位"
              />
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="pwd-confirm">确认新密码</FieldLabel>
              <PasswordInput
                id="pwd-confirm"
                controlSize="md"
                required
                minLength={8}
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
            <Button type="submit" variant="primary" size="md" loading={savingPassword}>
              <span>{savingPassword ? '提交中...' : '修改密码'}</span>
            </Button>
          </div>
        </form>
      </section>

      {/* 管理员专属：批量生成兑换码 */}
      {role === 'admin' && (
        <section
          className="grid grid-cols-1 gap-5 pt-9 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
              批量生成兑换码
            </h2>
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              单次最多 50 个，0 天表示永久
            </p>
          </div>

          <form onSubmit={handleGenerateBatch} className="max-w-[540px] space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="batch-count">数量（1–50）</FieldLabel>
                <Input
                  id="batch-count"
                  type="number"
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
              <Button type="submit" variant="primary" size="md" loading={generatingBatch}>
                <span>{generatingBatch ? '生成中...' : '生成兑换码'}</span>
              </Button>
              {generatedCodes.length > 0 && (
                <Button variant="outline" size="md" onClick={handleCopyCodes}>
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
