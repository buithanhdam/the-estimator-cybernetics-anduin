import { readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
import { loadEnvFile } from './env'

loadEnvFile()

const DATABASE_URL = process.env.DATABASE_URL ?? process.env.VITE_DATABASE_URL ?? ''
if (!DATABASE_URL) {
  console.error('Set DATABASE_URL (or VITE_DATABASE_URL) in your environment or .env, then rerun.')
  process.exit(1)
}
const sql = neon(DATABASE_URL)

const raw = readFileSync('sql/schema.sql', 'utf8')
const cleaned = raw
  .split(/\r?\n/)
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n')
const statements = cleaned
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean)

async function main() {
  let i = 0
  for (const stmt of statements) {
    await sql.query(stmt)
    i += 1
    console.log(`ok ${i}/${statements.length}`)
  }
  console.log(`Schema applied (${statements.length} statements)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
