'use client'

import { FileText, Heart, UserCog } from 'lucide-react'
import React, { useEffect, useState } from 'react'

export type AccountTabKey = 'profile' | 'activity' | 'records'

type AccountTabsProps = {
  defaultTab?: AccountTabKey
  activityCount: number
  recordsCount: number
  profileSlot: React.ReactNode
  activitySlot: React.ReactNode
  recordsSlot: React.ReactNode
}

export function AccountTabs({
  defaultTab = 'profile',
  activityCount,
  recordsCount,
  profileSlot,
  activitySlot,
  recordsSlot,
}: AccountTabsProps) {
  const [activeTab, setActiveTab] = useState<AccountTabKey>(defaultTab)

  useEffect(() => {
    setActiveTab(defaultTab)
  }, [defaultTab])

  useEffect(() => {
    if (window.location.hash !== '#vip') return
    setActiveTab('profile')
    const timer = window.setTimeout(() => {
      document.getElementById('vip')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [])

  const tabs: {
    key: AccountTabKey
    label: string
    hint: string
    icon: typeof UserCog
    count?: number
  }[] = [
    { key: 'profile', label: '账号与 VIP', hint: '资料、卡密与安全', icon: UserCog },
    { key: 'activity', label: '我的互动', hint: '足迹、收藏与关注', icon: Heart, count: activityCount },
    { key: 'records', label: '投稿与订单', hint: '审核记录与账单', icon: FileText, count: recordsCount },
  ]

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* 移动端横向标签条 / 桌面端独立卡片侧边导航 */}
      <aside>
        <div
          role="tablist"
          aria-label="个人中心分区"
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b pb-3 lg:sticky lg:top-20 lg:flex-col lg:items-stretch lg:gap-1 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-5"
          style={{ borderColor: 'var(--border)' }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.key)
                  if (typeof window !== 'undefined') {
                    const url = new URL(window.location.href)
                    if (tab.key === 'profile') url.searchParams.delete('tab')
                    else url.searchParams.set('tab', tab.key)
                    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
                  }
                }}
                className={`flex min-h-10 shrink-0 items-center justify-between gap-2.5 rounded-[8px] px-3 py-2 text-left text-[14px] transition-colors ${
                  active
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                    : 'bg-transparent font-normal text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="flex flex-col">
                    <span>{tab.label}</span>
                    <span
                      className="hidden text-[11px] font-normal lg:block"
                      style={{
                        color: active ? 'var(--accent-ink)' : 'var(--text-muted)',
                        opacity: active ? 0.78 : 1,
                      }}
                    >
                      {tab.hint}
                    </span>
                  </span>
                </span>

                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className="tabular-nums rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold leading-none"
                    style={
                      active
                        ? {
                            backgroundColor: 'color-mix(in srgb, var(--accent-ink) 14%, transparent)',
                            color: 'var(--accent-ink)',
                          }
                        : {
                            backgroundColor: 'var(--surface-muted)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className="min-w-0">
        {activeTab === 'profile' && <div className="space-y-8">{profileSlot}</div>}
        {activeTab === 'activity' && <div className="space-y-10">{activitySlot}</div>}
        {activeTab === 'records' && <div className="space-y-10">{recordsSlot}</div>}
      </div>
    </div>
  )
}
