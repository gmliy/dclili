import { getPayload } from 'payload'

import config from '../src/payload.config'

async function main() {
  const payload = await getPayload({ config })
  console.log('[ci-push-schema] Schema pushed to ephemeral CI PostgreSQL successfully.')
  await payload.destroy()
}

main().catch((err) => {
  console.error('[ci-push-schema] Failed:', err)
  process.exit(1)
})
