'use client'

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
    const hash = window.location.hash
    if (hash === '#vip') {
      setActiveTab('profile')
      const timer = window.setTimeout(() => {
        document.getElementById('vip')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
      return () => window.clearTimeout(timer)
    }
    if (hash === '#bookmarks' || hash === '#history') {
      setActiveTab('activity')
      const targetId = hash.slice(1)
      const timer = window.setTimeout(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 80)
      return () => window.clearTimeout(timer)
    }
  }, [])

  const tabs: {
    key: AccountTabKey
    label: string
    count?: number
  }[] = [
    { key: 'profile', label: '账号' },
    { key: 'activity', label: '互动', count: activityCount },
    { key: 'records', label: '投稿与订单', count: recordsCount },
  ]

  return (
    <div className="space-y-8">
      {/* 极简下划线 Tab 栏（与首页分类条视觉一致） */}
      <div
        role="tablist"
        aria-label="个人中心分区"
        className="scroll-hint-x flex items-center gap-6 overflow-x-auto border-b sm:gap-8"
        style={{ borderColor: 'var(--border)' }}
      >
        {tabs.map((tab) => {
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
              className={`relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-0.5 text-[14px] transition-colors ${
                active
                  ? 'font-semibold text-[var(--text)]'
                  : 'font-normal text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className="tabular-nums text-[12px] font-normal"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {tab.count}
                </span>
              )}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{ backgroundColor: 'var(--text)' }}
                />
              )}
            </button>
          )
        })}
      </div>

      {/* 内容区 */}
      <div className="min-w-0">
        {activeTab === 'profile' && <div>{profileSlot}</div>}
        {activeTab === 'activity' && <div className="space-y-10">{activitySlot}</div>}
        {activeTab === 'records' && <div className="space-y-10">{recordsSlot}</div>}
      </div>
    </div>
  )
}
