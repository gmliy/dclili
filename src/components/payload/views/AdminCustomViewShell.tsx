import { DefaultTemplate } from '@payloadcms/next/templates'
import { SetStepNav } from '@payloadcms/ui'
import { redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import React from 'react'

type ShellProps = {
  viewProps: AdminViewServerProps
  title: string
  description?: string
  children: React.ReactNode
}

export function AdminCustomViewShell({ viewProps, title, description, children }: ShellProps) {
  const { initPageResult, params, searchParams } = viewProps
  const user = initPageResult?.req?.user

  if (!user || (user as { role?: string }).role !== 'admin') {
    redirect('/admin/login')
  }

  return (
    <DefaultTemplate
      i18n={initPageResult.req.i18n}
      locale={initPageResult.locale}
      params={params}
      payload={initPageResult.req.payload}
      permissions={initPageResult.permissions}
      searchParams={searchParams}
      user={user}
      viewActions={initPageResult.req.payload.config.admin?.components?.actions}
      visibleEntities={initPageResult.visibleEntities}
    >
      <SetStepNav nav={[{ label: title }]} />
      <div className="dc-admin-view">
        <header className="dc-admin-view__header">
          <div>
            <h1 className="dc-admin-view__title">{title}</h1>
            {description ? <p className="dc-admin-view__desc">{description}</p> : null}
          </div>
        </header>
        {children}
      </div>
    </DefaultTemplate>
  )
}
