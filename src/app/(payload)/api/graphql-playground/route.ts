import config from '@payload-config'
import '@payloadcms/next/css'
import { GRAPHQL_PLAYGROUND_GET } from '@payloadcms/next/routes'
import type { NextRequest } from 'next/server'

const handler = GRAPHQL_PLAYGROUND_GET(config)

export const GET = async (req: NextRequest) => {
  if (process.env.NODE_ENV === 'production') {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
  return handler(req)
}
