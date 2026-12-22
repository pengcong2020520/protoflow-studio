import { resolve } from 'node:path'
// Keep the review sandbox and the main application independent.
process.env.PROTOFLOW_DATA ??= resolve('.local/studio-sandbox')
process.argv.push('--studio')
await import('../server/index.ts')
