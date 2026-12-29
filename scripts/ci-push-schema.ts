import { getPayload } from 'payload'

import config from '../src/payload.config'

const payload = await getPayload({ config })
const count = await payload.count({ collection: 'users', overrideAccess: true })
console.log(`[ci-push-schema] Schema pushed and verified (users=${count.totalDocs}).`)
await payload.destroy()
