import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

type SearchParamsInput = Promise<Record<string, string | string[] | undefined>>

function pickFirst(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || ''
  return value || ''
}

export default async function AdminToolsRedirectPage({
  searchParams,
}: {
  searchParams: SearchParamsInput
}) {
  const sp = await searchParams
  const tab = pickFirst(sp?.tab).trim().toLowerCase()
  const sub = pickFirst(sp?.sub).trim().toLowerCase()

  switch (tab) {
    case 'review':
    case 'moderation':
      redirect('/admin/moderation')
    case 'manage':
      redirect('/admin/batch?tab=manage')
    case 'bulk':
      redirect('/admin/batch?tab=bulk')
    case 'analytics':
      redirect('/admin/analytics')
    case 'inspect':
      if (sub === 'media' || sub === 'links' || sub === 'maintenance') {
        redirect(`/admin/maintenance?sub=${sub}`)
      }
      redirect('/admin/maintenance')
    case 'media':
    case 'links':
    case 'maintenance':
      redirect(`/admin/maintenance?sub=${tab}`)
    case 'users':
      redirect('/admin/collections/users')
    case 'orders':
      redirect('/admin/collections/orders')
    case 'vip':
      redirect('/admin/collections/redeem-codes')
    case 'notify':
      redirect('/admin/globals/site-settings')
    case 'integrations':
      redirect('/admin/globals/system-integrations')
    case 'audit':
      redirect('/admin/collections/admin-audit-logs')
    default:
      redirect('/admin')
  }
}
