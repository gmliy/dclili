'use client'

import {
  Camera,
  Copy,
  Crown,
  KeyRound,
  LogOut,
  MailCheck,
  Save,
  Ticket,
} from 'lucide-react'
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
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string }
      if (!res.ok || !data.ok) {
        setVerifyMsg({ type: 'err', text: data.error || '发送验证邮件失败，请稍后重试' })
      } else {
        setVerifyMsg({ type: 'ok', text: data.message || '验证邮件已发送，请查收邮箱。' })
      }
    } catch {
      setVerifyMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setSendingVerify(false)
    }
  }

  // 管理员批量生成兑换码状态
  const [batchCount, setBatchCount] = useState('10')
  const [batchDays, setBatchDays] = useState('30')
  const [batchNote, setBatchNote] = useState('')
  const [generatingBatch, setGeneratingBatch] = useState(false)
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([])
  const [batchMsg, setBatchMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [copiedBatch, setCopiedBatch] = useState(false)

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setAvatarMsg({ type: 'err', text: '头像图片大小需在 5MB 以内' })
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
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; avatarUrl?: string | null }
      if (!res.ok || !data.ok) {
        setAvatarMsg({ type: 'err', text: data.error || '头像上传失败' })
      } else {
        if (data.avatarUrl) setAvatarUrl(data.avatarUrl)
        setAvatarMsg({ type: 'ok', text: '头像已更新' })
        router.refresh()
      }
    } catch {
      setAvatarMsg({ type: 'err', text: '网络异常，头像上传失败' })
    } finally {
      setUploadingAvatar(false)
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordMsg(null)
    if (newPassword.length < 8) {
      setPasswordMsg({ type: 'err', text: '新密码长度至少需要 8 位' })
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
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string }
      if (!res.ok || !data.ok) {
        setPasswordMsg({ type: 'err', text: data.error || '修改密码失败' })
      } else {
        setPasswordMsg({ type: 'ok', text: data.message || '密码修改成功' })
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
        setProfileMsg({ type: 'ok', text: '个人资料已更新' })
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
        setRedeemMsg({ type: 'err', text: data.error || '兑换失败' })
      } else {
        setRedeemMsg({
          type: 'ok',
          text:
            data.durationDays === 0
              ? '兑换成功！已为你开通永久 VIP 权益'
              : `兑换成功！已为你增加 ${data.durationDays} 天 VIP 权益`,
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
        setBatchMsg({ type: 'err', text: data.error || '批量生成失败' })
      } else {
        setGeneratedCodes(data.codes)
        setBatchMsg({
          type: 'ok',
          text: `已成功生成 ${data.count} 个${data.durationDays === 0 ? '永久 VIP' : ` ${data.durationDays} 天 VIP`} 兑换码`,
        })
      }
    } catch {
      setBatchMsg({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setGeneratingBatch(false)
    }
  }

  const copyBatchTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyBatchTimerRef.current !== null) {
        window.clearTimeout(copyBatchTimerRef.current)
      }
    }
  }, [])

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
      setBatchMsg({ type: 'err', text: '浏览器限制自动复制，请手动全选文本框复制' })
    }
  }

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await fetch('/site-api/auth/logout', { method: 'POST' })
      router.push('/')
      router.refresh()
    } catch {
      setProfileMsg({ type: 'err', text: '网络异常，退出登录失败，请重试' })
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* 未验证邮箱提醒卡片 */}
      {!emailVerified && (
        <div
          className="card-surface flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:p-5"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-border)',
          }}
        >
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--warning)' }}>
              <MailCheck className="h-4 w-4" />
              <span>当前绑定邮箱尚未完成验证</span>
            </p>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              完成邮箱验证可保障账号安全并确保顺利接收找回密码与重要通知邮件。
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
            size="md"
            loading={sendingVerify}
            onClick={handleSendVerificationEmail}
          >
            <span>{sendingVerify ? '发送中...' : '发送验证邮件'}</span>
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* 个人资料 */}
        <form onSubmit={handleSaveProfile} className="card-surface space-y-5 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 border-b pb-3.5" style={{ borderColor: 'var(--border)' }}>
            <div>
              <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                个人资料
              </h2>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                管理公开显示的头像、昵称与个人简介
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout} disabled={loggingOut}>
              <LogOut className="h-3.5 w-3.5" />
              <span>{loggingOut ? '退出中...' : '退出登录'}</span>
            </Button>
          </div>

          {/* 头像上传 */}
          <div className="flex items-center gap-4">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                width={56}
                height={56}
                loading="eager"
                decoding="async"
                className="h-14 w-14 shrink-0 rounded-full border object-cover"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="space-y-1.5">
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
                支持 JPG / PNG / WebP / GIF / AVIF，不超过 5MB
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
              placeholder="设置你的公开昵称"
            />
          </div>

          <div className="space-y-1.5">
            <FieldLabel htmlFor="profile-bio" hint={`${bio.length} / 300`}>
              个人简介
            </FieldLabel>
            <Textarea
              id="profile-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={300}
              placeholder="介绍一下你自己..."
            />
          </div>

          {profileMsg && (
            <FormAlert tone={profileMsg.type === 'ok' ? 'success' : 'error'}>
              {profileMsg.text}
            </FormAlert>
          )}

          <Button type="submit" variant="primary" size="md" loading={savingProfile}>
            {!savingProfile && <Save className="h-4 w-4" />}
            <span>{savingProfile ? '保存中...' : '保存资料'}</span>
          </Button>
        </form>

        {/* VIP 会员状态与卡密兑换 */}
        <form
          id="vip"
          onSubmit={handleRedeem}
          className="card-surface flex flex-col justify-between space-y-5 p-5 sm:p-6"
          style={{
            borderColor: isVipActive ? 'var(--border-strong)' : 'var(--border)',
          }}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b pb-3.5" style={{ borderColor: 'var(--border)' }}>
              <h2 className="flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                <Crown className="h-4 w-4" />
                <span>VIP 会员与卡密兑换</span>
              </h2>
              <span
                className="rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
                style={
                  isVipActive
                    ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                    : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                }
              >
                {role === 'admin' ? '管理员（永久权限）' : isVipActive ? 'VIP 生效中' : '普通会员'}
              </span>
            </div>

            <div
              className="rounded-[8px] border p-4 text-[13px] leading-relaxed"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {role === 'admin'
                ? '当前为管理员账号，已拥有全站所有内容的访问与管理权限。'
                : isVipActive
                  ? vipExpiresAtText
                    ? `你的 VIP 会员有效期至：${vipExpiresAtText}。继续兑换卡密将自动顺延有效期。`
                    : '你当前拥有永久 VIP 会员权益，可畅享全站所有内容。'
                  : '输入管理员发放的 VIP 兑换码（如 DCLI-XXXX-XXXX-XXXX），即可立即开通或续费 VIP 会员，解锁全站 VIP 视频、高清图集与专栏文章。'}
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="vip-code">输入卡密兑换码</FieldLabel>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <Input
                    id="vip-code"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="例如 DCLI-A1B2-C3D4-E5F6"
                    className="font-mono uppercase tracking-wider"
                  />
                </div>
                <Button type="submit" variant="primary" size="md" loading={redeeming} className="h-[38px]">
                  {!redeeming && <Ticket className="h-4 w-4" />}
                  <span>{redeeming ? '兑换中...' : '立即兑换'}</span>
                </Button>
              </div>
            </div>

            {redeemMsg && (
              <FormAlert tone={redeemMsg.type === 'ok' ? 'success' : 'error'}>
                {redeemMsg.text}
              </FormAlert>
            )}
          </div>
        </form>
      </div>

      {/* 管理员专属：批量生成 VIP 兑换码 */}
      {role === 'admin' && (
        <form onSubmit={handleGenerateBatch} className="card-surface space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3.5" style={{ borderColor: 'var(--border)' }}>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
              <Ticket className="h-4 w-4" />
              <span>管理员工具：批量生成 VIP 兑换码</span>
            </h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              单次最多生成 50 个，有效天数填 0 表示永久 VIP
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <FieldLabel htmlFor="batch-count">生成数量（1–50）</FieldLabel>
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
              <FieldLabel htmlFor="batch-days">有效天数（0 = 永久）</FieldLabel>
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
              <FieldLabel htmlFor="batch-note">批次备注（可选）</FieldLabel>
              <Input
                id="batch-note"
                type="text"
                maxLength={100}
                value={batchNote}
                onChange={(e) => setBatchNote(e.target.value)}
                placeholder="例如：周年活动发卡"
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
              {!generatingBatch && <Ticket className="h-4 w-4" />}
              <span>{generatingBatch ? '生成中...' : '批量生成兑换码'}</span>
            </Button>
            {generatedCodes.length > 0 && (
              <Button variant="outline" size="md" onClick={handleCopyCodes}>
                <Copy className="h-4 w-4" />
                <span>{copiedBatch ? '已复制全部' : '一键复制全部'}</span>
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
      )}

      {/* 账户安全：修改登录密码 */}
      <form onSubmit={handleChangePassword} className="card-surface space-y-5 p-5 sm:p-6">
        <div className="border-b pb-3.5" style={{ borderColor: 'var(--border)' }}>
          <h2 className="flex items-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
            <KeyRound className="h-4 w-4" />
            <span>账户安全 · 修改登录密码</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="pwd-current">当前密码</FieldLabel>
            <PasswordInput
              id="pwd-current"
              controlSize="md"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="请输入当前密码"
            />
          </div>

          <div className="space-y-1.5">
            <FieldLabel htmlFor="pwd-new">新密码（至少 8 位）</FieldLabel>
            <PasswordInput
              id="pwd-new"
              controlSize="md"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="请输入至少 8 位新密码"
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
              placeholder="请再次输入新密码"
            />
          </div>
        </div>

        {passwordMsg && (
          <FormAlert tone={passwordMsg.type === 'ok' ? 'success' : 'error'}>
            {passwordMsg.text}
          </FormAlert>
        )}

        <Button type="submit" variant="primary" size="md" loading={savingPassword}>
          {!savingPassword && <KeyRound className="h-4 w-4" />}
          <span>{savingPassword ? '修改中...' : '更新密码'}</span>
        </Button>
      </form>
    </div>
  )
}
