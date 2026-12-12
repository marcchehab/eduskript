# Object storage: Swift S3 layer → Infomaniak Ceph Object Storage

Done 2026-12-12 (Saturday evening), see "Log" at the end.

Why: every S3 endpoint we use (`s3.pub1`, `s3.pub2`) is Infomaniak's S3
compatibility layer over OpenStack Swift. Infomaniak: "This S3 compatibility
layer over Swift is deprecated and will be retired in the future. New
customers should use Ceph Object Storage"
(https://docs.infomaniak.cloud/object_storage/s3/). It caused three outages
of our offsite backups (2026-10-22..24 and 10-30/31: 503s and timeouts,
ticket INK-QSH-86247-359; 2026-12-01 10:08–10:43 UTC: 403
SignatureDoesNotMatch). No retirement date published.

Ceph (product "Object Storage", launched 2026-11-05): endpoint
`https://s3.gva2.infomaniak.cloud`, real S3 (SigV4, versioning, lifecycle,
Object Lock COMPLIANCE only, bucket policies, multipart), CHF 0.000016/GB/h,
10 TB egress/month included, no request fees. Public objects are path-style
only: `https://s3.gva2.infomaniak.cloud/<tenant_id>:<bucket>/<key>`.
Docs: https://docs.infomaniak.cloud/s3aas/.

## Inventory (2026-12-01)

| What | Where now | Config |
|---|---|---|
| App buckets `eduskript-teacher-files` (public), `eduskript-user-data`, `eduskript-imports` | `s3.pub1` (dc3-a, Geneva) | `config/deploy.yml` `S3_ENDPOINT`, `S3_PUBLIC_BASE_URL` (Swift URL `…/object/v1/AUTH_0545793e…`), `SCW_*_BUCKET`; key `S3_ACCESS_KEY/SECRET` in `/etc/eduskript/app.env` |
| Kara tileset | teacher bucket | `NEXT_PUBLIC_KARA_TILESET_URL` (build arg) |
| DB backups (pgbackrest repo2) | `s3.pub2` (dc4-a, Winterthur), bucket `eduskript-backups` | `PGBACKREST_REPO2_S3_*` in `config/deploy.yml` (db accessory) |
| File backups (rclone, encrypted) | pub1 → pub2 `eduskript-files-backup` | `scripts/ops/files-backup.sh` |

Full Infomaniak URLs stored in the prod DB (`LIKE '%infomaniak.cloud%'`):
`videos.metadata` 127 (all), `page_versions.content` 30, `user_data.data` 25,
`import_jobs.result` 9, `plugin_versions.entryHtml` 5, `pages.content` 5,
`sites.page_icon` 3, `sites.extra_settings` 2, `plugins.entryHtml` 2.
Teacher files referenced by key (`files` table) build their URL at runtime
(`getTeacherFileUrl`, `src/lib/s3.ts`) and need no rewrite. Snap URLs are
matched by `src/lib/snap-url.ts` (regex knows the Swift form only).

## Decisions to make first (Thursday, before touching anything)

Status 2026-12-03: Marc wants everything at Infomaniak. Docs say gva1 = Geneva
DC3, gva2 = Geneva DC4 (console labels new buckets "Data Center 3"); candidate
plan: app on one, backups on the other. Asked support (reply to INK-QSH-86247-359)
(sent 2026-12-03) for a recommendation, whether DC3 and DC4 are separate
buildings, and which one the VPS runs in. Console replication is no backup
(not accessible, mirrors deletes). Migration waits for the answer.

Support answer 2026-12-08: DC3 and DC4 are two different buildings; the VPS
currently runs in the DC4 building ("may be subject to change"). No
recommendation given. Proposed: app buckets on gva2 (DC4, next to the VPS),
backups (pgbackrest repo2 + files backup) on gva1 (DC3). Datenschutz: "Winterthur"
→ second data center in Geneva.

1. Offsite location. Ceph lives in Geneva (`gva2`), like the VPS. Today the
   offsite copies are in Winterthur. Options:
   1. Ceph bucket replication to a second region, if Infomaniak offers one
      outside Geneva (docs mention gva1/gva2 only; ask or check the console).
   2. Keep offsite copies on Swift in Winterthur via Swift's native API
      (rclone `swift` backend works; pgbackrest has no Swift backend, so DB
      backups would need another target).
   3. Another provider for offsite only (e.g. a second Swiss S3).
2. Object Lock for `eduskript-backups`: pgbackrest deletes expired backups
   itself, so a COMPLIANCE lock must be shorter than the retention
   (`repo2-retention-full`) or expiry fails. Lock can't be removed once on.
3. Keep or drop the old Swift containers after the move (recommend: keep
   read-only for 30 days, then delete).

## Steps

### 0. Prepare (local, no prod change)

Status 2026-12-03: code for 3.1–3.6 done in worktree `../eduskript-ceph`
(branch `feat/s3-ceph`, uncommitted): `publicBucketUrl()` handles the
`<tenant>:` form, snap keys parsed host-independently, files-backup.sh
endpoints/keys configurable, `scripts/migrate-s3-urls.mjs` (tested on a scratch
DB incl. idempotence and `--reverse`), `scripts/ops/s3-compat-test.mjs` for
step 0.2. deploy.yml has the Ceph values as comments.
0.2 done 2026-12-03 (test key, `~/.config/eduskript/ceph-test.env`): all checks
pass on `s3.gva2` — tenant id = Keystone project id `0545793e…`, public URL
`https://s3.gva2.infomaniak.cloud/0545793e6966429094ae4a572cd0e156:<bucket>/<key>`,
public read via bucket policy, CORS via PutBucketCors, signed Content-Length
enforced (403), DeleteObjects works without Content-MD5, multipart OK,
anonymous path-style GET 404. Console: Cloud Computing → eduskript → Object
Storage (Buckets / Zugriffsliste); bucket "Datenreplikation" copy is not
retrievable, so it is no offsite backup. Open: decision 1, app/backup keys,
3.7 (depends on decision 1).

1. Console: order/activate Ceph Object Storage in project `PCP-XAUZCPS`,
   create S3 credentials (separate keys for app and backups).
2. Throwaway bucket test with the AWS SDK and rclone, like the 2026-10-05
   Swift test (`scripts/ops/README.md`): PutObject, presigned PUT with
   Content-Length signing (video uploads rely on it), DeleteObjects,
   public read via bucket policy, CORS via `PutBucketCors`, multipart,
   `HeadObject`. Write down what differs from Swift.
3. Code (branch, tests):
   1. `src/lib/s3.ts`: drop or gate the Swift workarounds (Content-MD5
      middleware only if Ceph still needs it); update header comment.
   2. `src/lib/snap-url.ts`: accept the Ceph URL form too.
   3. `src/lib/video-playback.ts`, `scripts/video-worker.mjs`: check every
      place that builds public URLs from `S3_PUBLIC_BASE_URL`.
   4. `config/deploy.yml`: new `S3_ENDPOINT`, `S3_PUBLIC_BASE_URL`
      (`https://s3.gva2.infomaniak.cloud/<tenant_id>:`, note the colon form
      means `${base}/${bucket}` needs adjusting), Kara tileset URL,
      `PGBACKREST_REPO2_S3_ENDPOINT`/`_REGION`.
   5. `scripts/ops/files-backup.sh`: new source endpoint.
   6. URL rewrite script `scripts/migrate-s3-urls.mjs`: old Swift base →
      new base in the columns listed above, dry-run by default, prints
      counts per column, idempotent.
   7. Datenschutz page mentions the storage location; check wording.

### 1. Copy data (prod reads only, app keeps running)

1. Create the three app buckets on Ceph, set public read on
   `eduskript-teacher-files` (bucket policy) and CORS.
2. `rclone sync` pub1 → gva2 for all three buckets (run on the VPS; sizes
   unknown yet: `rclone size` first to estimate time).
3. Verify: object counts and total size per bucket match; spot-check a few
   public URLs (image, HLS playlist + segment, poster) in the browser.

### 2. Switch (short write freeze, ~15 min)

1. Announce nothing needed if done in the afternoon; uploads during the
   freeze window would land in the old bucket.
2. Final `rclone sync` (delta only).
3. Deploy the branch with the new config (`bin/deploy`).
4. Run `scripts/migrate-s3-urls.mjs` without dry-run (needs explicit OK).
5. Revalidate caches (ISR), check: page with images, a video plays (HLS,
   captions, scrub previews), snap upload, teacher file upload, video upload
   → encode → play, import job, site icon, Kara tileset.

### 3. Backups

1. Create `eduskript-backups` on the decided target, configure repo2,
   `pgbackrest stanza-create --repo=2`, full backup to repo2, `check`.
2. `files-backup.sh` against the new source; run once, compare counts.
3. Health check (`scripts/ops/health-check.sh`) green for an hour.
4. Update `scripts/ops/README.md`, `RESTORE.md`, `BREAK-GLASS.md`.

### 4. Afterwards

1. Old Swift containers read-only for 30 days, then delete (and their key).
2. Old URLs in content we didn't catch (external links, cached pages) die
   with the containers; the rewrite covers the DB.

## Rollback

Until step 2.4 nothing irreversible happens: redeploy the previous commit,
old buckets are untouched. After the URL rewrite: run the rewrite script in
reverse (it maps base → base) and redeploy.

## Log 2026-12-12

1. App key (old EC2 key `8b9818…`) works on Ceph gva1 and gva2 (keys are
   project-wide), so no new keys. Test key from 2026-12-03 still exists.
2. Buckets on gva2 created from the app container (SDK): teacher-files with
   public-read bucket policy, CORS `*` GET/HEAD/PUT/POST on all three.
3. `rclone sync -M` pub1 → gva2 on the VPS (/root/ceph-sync.sh): 26'071
   objects / 5.095 GiB teacher files + 31 snaps in ~3.5 min; counts, sizes,
   md5 and Content-Type/Cache-Control/Content-Disposition identical.
4. Deployed 64b47d2e (S3_* → gva2), delta sync, `migrate-s3-urls.mjs --apply`:
   213 + 5 rows. A scan of all text/json columns found 3 columns missing from
   the inventory (front_pages, front_page_versions, user_data_checkpoints);
   added to the script and rewritten. Afterwards no `s3.pub1` left in the DB.
5. Checks: frontpage images + HLS (playlist, variant, segment, CORS) from gva2,
   Kara tiles, server PutObject + public GET, presigned PUT (teacher, imports),
   user bucket 403 anonymously.
6. Backups: buckets `eduskript-backups`, `eduskript-files-backup` on gva1;
   repo2 endpoint → s3.gva1 (bin/reboot-db), stanza-create, check, full backup
   to repo2; files-backup.sh now gva2 → gva1, first full run.
7. Open: browser-side upload tests (image, video → encode → play, snap);
   delete the test key; step 4 (old Swift containers + old Winterthur repo2
   ~2027-01-12).
8. Video upload from the browser failed: Ceph answers the anonymous CORS
   preflight on the plain path-style URL with 403 (no CORS headers); only the
   tenant form `<tenant>:<bucket>` resolves. Fixed in 4c7a3c00 (presigned
   uploads signed with the tenant bucket form). Server-side tests had missed
   it because they send no preflight; s3-compat-test.mjs preflighted the
   tenant URL only.
9. The tenant form did not fix it either (Chrome: 17/20; preflights with the
   presigned query string are mostly 403). Final fix 27e58e6b: browser uploads
   go same-origin through Caddy `/_s3/*` → s3.gva2 (S3_UPLOAD_PROXY_PATH,
   browserUploadUrl in src/lib/s3.ts), no preflight at all. Tested with
   browser fetch on prod: 20/20, 50 MB in 2.9 s. Preflight bug reported to
   Infomaniak support (sent 2026-12-12, reply to INK-QSH-86247-359).
10. Alternative found 2026-12-12: SigV4 in headers (Authorization,
    x-amz-date, x-amz-content-sha256) on the tenant URL without query string:
    preflight 30/30, Chrome uploads 20/20 direct to Ceph. Canonical path must
    sign the colon as %3A, else 403 InvalidAccessKeyId. Header signatures are
    accepted ~15 min. Not adopted: asked Infomaniak whether to rely on it;
    the Caddy proxy stays until they answer.
