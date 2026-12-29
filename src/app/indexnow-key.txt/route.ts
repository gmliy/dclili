import { NextResponse } from 'next/server'

import { getSiteSettings } from '@/lib/payload'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const settings = await getSiteSettings()
    const key = settings.indexNowKey?.trim() || ''
    if (!key || !/^[A-Za-z0-9-]{8,128}$/.test(key)) {
      return new NextResponse('IndexNow key not configured', {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      })
    }

    return new NextResponse(key, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    })
  } catch (err) {
    console.error('[indexnow-key.txt] error:', err)
    return new NextResponse('Service temporarily unavailable', {
      status: 500,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}
