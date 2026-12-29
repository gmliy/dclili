import { NextResponse } from 'next/server'

import { getPayloadClient } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function GET() {
  const startedAt = Date.now()
  try {
    const payload = await getPayloadClient()
    await payload.count({
      collection: 'users',
      overrideAccess: true,
    })

    return NextResponse.json(
      {
        ok: true,
        db: 'up',
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    )
  } catch (err) {
    console.error('[health] database check failed:', err)
    return NextResponse.json(
      {
        ok: false,
        db: 'down',
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      },
    )
  }
}
