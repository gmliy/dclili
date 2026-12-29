import React from 'react'

export function AdminIcon() {
  return (
    <span className="dc-admin-brand-icon" aria-label="DCLILI">
      DC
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
