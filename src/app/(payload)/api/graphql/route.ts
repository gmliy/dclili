import config from '@payload-config'
import { GRAPHQL_POST, REST_OPTIONS } from '@payloadcms/next/routes'
import type { NextRequest } from 'next/server'

import { hasValidSessionVersion } from '@/access/roles'
import { getPayloadClient } from '@/lib/payload'

const graphqlPost = GRAPHQL_POST(config)
const FORBIDDEN_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'private, no-store',
}

export const POST = async (req: NextRequest) => {
  try {
    const payload = await getPayloadClient()
    const { user } = await payload.auth({ headers: req.headers })
    const typedUser = user as { role?: string; sessionVersion?: number | null } | null
    if (
      typedUser?.role !== 'admin' ||
      !hasValidSessionVersion({ user: typedUser as never, headers: req.headers })
    ) {
      return new Response(JSON.stringify({ errors: [{ message: 'Forbidden' }] }), {
        status: 403,
        headers: FORBIDDEN_HEADERS,
      })
    }
  } catch {
    return new Response(JSON.stringify({ errors: [{ message: 'Forbidden' }] }), {
      status: 403,
      headers: FORBIDDEN_HEADERS,
    })
  }
  return graphqlPost(req)
}

export const OPTIONS = REST_OPTIONS(config)
