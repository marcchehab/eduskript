#!/usr/bin/env node
/**
 * Rewrite stored object-storage URLs from Infomaniak Swift (s3.pub1) to
 * Infomaniak Ceph (s3.gva2), step 2.4 of MIGRATION-S3.md.
 *
 * Usage (in the app container after the deploy, so S3_ENDPOINT and
 * S3_PUBLIC_BASE_URL already hold the Ceph values):
 *   node scripts/migrate-s3-urls.mjs              # dry run: rows per column/rule
 *   node scripts/migrate-s3-urls.mjs --apply      # rewrite, one transaction
 *   node scripts/migrate-s3-urls.mjs --reverse    # Ceph → Swift (rollback), also dry run without --apply
 *
 * Old bases default to production's Swift values; override with
 * OLD_S3_ENDPOINT / OLD_S3_PUBLIC_BASE_URL.
 *
 * Rules, per bucket (teacher, user, import):
 *   Swift public  …/object/v1/AUTH_<p>/<bucket>/  → Ceph public …/<tenant>:<bucket>/
 *   S3 path style <old endpoint>/<bucket>/       → teacher bucket: Ceph public form
 *                                                   (Ceph serves anonymous reads
 *                                                   only there); private buckets:
 *                                                   <new endpoint>/<bucket>/
 * Plain string replace on the column text (jsonb via ::text, which Postgres
 * prints without escaping "/"). Idempotent: after --apply no old prefix is
 * left, so a second run changes 0 rows. --reverse maps the Ceph forms back,
 * including URLs created on Ceph after the switch — those objects exist only
 * on Ceph, so reversing them breaks them; see "Rollback" in MIGRATION-S3.md.
 * user_data rows get version + 1 so syncing clients pull the new value.
 *
 * Cost: one full scan per (column, rule): 12 columns × 6 rules. Fine at
 * today's size (pages/page_versions are the big ones).
 */

import pg from 'pg'

const apply = process.argv.includes('--apply')
const reverse = process.argv.includes('--reverse')

const OLD_ENDPOINT = (process.env.OLD_S3_ENDPOINT || 'https://s3.pub1.infomaniak.cloud').replace(/\/+$/, '')
const OLD_PUBLIC = (process.env.OLD_S3_PUBLIC_BASE_URL
  || 'https://s3.pub1.infomaniak.cloud/object/v1/AUTH_0545793e6966429094ae4a572cd0e156').replace(/\/+$/, '')
const NEW_ENDPOINT = (process.env.S3_ENDPOINT || '').replace(/\/+$/, '')
const NEW_PUBLIC = (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/+$/, '')
const BUCKETS = {
  teacher: process.env.SCW_TEACHER_BUCKET,
  user: process.env.SCW_USER_BUCKET,
  import: process.env.SCW_IMPORT_BUCKET,
}

if (!process.env.DATABASE_URL || !NEW_ENDPOINT || !NEW_PUBLIC || Object.values(BUCKETS).some(b => !b)) {
  console.error('Missing DATABASE_URL, S3_ENDPOINT, S3_PUBLIC_BASE_URL or SCW_{TEACHER,USER,IMPORT}_BUCKET')
  process.exit(1)
}
if (NEW_ENDPOINT === OLD_ENDPOINT || NEW_PUBLIC === OLD_PUBLIC) {
  console.error(`New and old bases are equal (${NEW_ENDPOINT}, ${NEW_PUBLIC}); deploy the new config first`)
  process.exit(1)
}

// Same join as publicBucketUrl() in src/lib/s3-public-url.ts.
const bucketUrl = (base, bucket) => (base.endsWith(':') ? `${base}${bucket}` : `${base}/${bucket}`)

const rules = []
for (const [kind, bucket] of Object.entries(BUCKETS)) {
  const cephPublic = `${bucketUrl(NEW_PUBLIC, bucket)}/`
  rules.push({ name: `${kind}:swift-public`, from: `${bucketUrl(OLD_PUBLIC, bucket)}/`, to: cephPublic })
  rules.push({
    name: `${kind}:path-style`,
    from: `${OLD_ENDPOINT}/${bucket}/`,
    to: kind === 'teacher' ? cephPublic : `${NEW_ENDPOINT}/${bucket}/`,
  })
}
// The teacher bucket's two old forms map onto one Ceph form; reversing picks
// the Swift public form (the one the app produced for public objects).
const active = reverse
  ? rules.filter(r => r.name !== 'teacher:path-style').map(r => ({ ...r, from: r.to, to: r.from }))
  : rules

// [table, column, isJson]
const COLUMNS = [
  ['videos', 'metadata', true],
  ['page_versions', 'content', false],
  ['user_data', 'data', true],
  ['import_jobs', 'result', true],
  ['plugin_versions', '"entryHtml"', false],
  ['pages', 'content', false],
  ['sites', 'page_icon', false],
  ['sites', 'extra_settings', true],
  ['plugins', '"entryHtml"', false],
  // Not in the 2026-12-01 inventory; found by a scan of all text/json columns
  // after the first run on 2026-12-12.
  ['front_pages', 'content', false],
  ['front_page_versions', 'content', false],
  ['user_data_checkpoints', 'payload', true],
]

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()

console.log(`${apply ? 'APPLY' : 'DRY RUN'}${reverse ? ' (reverse)' : ''}`)
for (const r of active) console.log(`  ${r.name}: ${r.from} → ${r.to}`)

let total = 0
try {
  await db.query('BEGIN')
  for (const [table, col, isJson] of COLUMNS) {
    const text = isJson ? `${col}::text` : col
    for (const r of active) {
      const where = `${col} IS NOT NULL AND strpos(${text}, $1) > 0`
      let n
      if (apply) {
        const set = isJson ? `${col} = replace(${text}, $1, $2)::jsonb` : `${col} = replace(${col}, $1, $2)`
        const bump = table === 'user_data' ? ', version = version + 1' : ''
        n = (await db.query(`UPDATE ${table} SET ${set}${bump} WHERE ${where}`, [r.from, r.to])).rowCount
      } else {
        n = Number((await db.query(`SELECT count(*) AS n FROM ${table} WHERE ${where}`, [r.from])).rows[0].n)
      }
      if (n) console.log(`${table}.${col.replace(/"/g, '')} ${r.name}: ${n}`)
      total += n
    }
  }
  await db.query(apply ? 'COMMIT' : 'ROLLBACK')
} catch (e) {
  await db.query('ROLLBACK').catch(() => {})
  throw e
} finally {
  await db.end()
}
console.log(`${apply ? 'rewritten' : 'would rewrite'}: ${total} (row × rule)`)
