import React from 'react'

export function AdminIcon() {
  return (
    <span className="dc-admin-brand-icon" aria-label="DCLILI">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="6" fill="currentColor" />
        <text
          x="12"
          y="15.2"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="700"
          letterSpacing="0.06em"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
          fill="var(--dc-accent-ink, #ffffff)"
        >
          DC
        </text>
      </svg>
    </span>
  )
}

export function AdminLogo() {
  return (
    <div className="dc-admin-brand-logo">
      <span className="dc-admin-brand-logo__mark">DC</span>
      <div className="dc-admin-brand-logo__copy">
        <span className="dc-admin-brand-logo__name">DCLILI</span>
        <span className="dc-admin-brand-logo__sub">内容管理后台</span>
      </div>
    </div>
  )
}
