# Ops: eduskript-prod (Infomaniak VPS)

Plan and rationale: `MIGRATION-VPS.md`. Deployment config: `config/deploy.yml`.

## Access

- `ssh eduskript-prod` → user `debian` (sudo). Kamal uses user `deploy`
  (docker group, no sudo — but docker access is root-equivalent).
- SSH key for `deploy` (bin/kamal, bin/deploy, bin/reboot-*): paste the
  private key into `EDUSKRIPT_DEPLOY_SSH_KEY`, or store it as
  `~/.ssh/eduskript-prod` (chmod 600); the scripts load it into a throwaway
  ssh-agent (bin/lib/prod-ssh.sh). Without either they use whatever agent
  `SSH_AUTH_SOCK` points at. The same key file serves `ssh eduskript-prod`
  (IdentityFile in ~/.ssh/config). Backup: Bitwarden SSH item "eduskript-prod".

## Secrets

Live only on the VPS: `/etc/eduskript/app.env` (web + encoder),
`db.env`, `caddy.env` — root:deploy, mode 640. Docker reads them via
`env-file` in `config/deploy.yml`; deploys carry no secrets, so any machine
with the SSH key can deploy. The build secret
`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is read from app.env over SSH by
bin/kamal.

Change a secret: `sudo nano /etc/eduskript/<file>.env` on the VPS, then
restart the container (`bin/deploy` for app.env, `bin/reboot-db`,
`bin/reboot-caddy`). Back up with `bin/sync-secrets` (Bitwarden note
"eduskript server env") after every change.

Until 2026-10-28 Kamal pushed secrets from a local
`~/.config/eduskript/prod.env`; a deploy from a machine without that file
pushed empty values and took Caddy down. Don't go back to that.

## File storage

App buckets: Infomaniak Ceph Object Storage (project `PCP-XAUZCPS`, region
gva2 = Geneva DC4, the VPS's building per Infomaniak support 2026-12-08;
endpoint `s3.gva2.infomaniak.cloud`) since 2026-12-12: `eduskript-teacher-files`
(public read via bucket policy), `eduskript-user-data` and `eduskript-imports`
(private); CORS `*` (GET/HEAD/PUT/POST) on all three via PutBucketCors.
Public URL: `https://s3.gva2.infomaniak.cloud/<project_id>:<bucket>/<key>`.
Credentials in /etc/eduskript/app.env (`S3_*`; the old EC2 key, Ceph keys are
project-wide). Console: Cloud Computing → eduskript → Object Storage. Bucket
setup and the provider check: `scripts/ops/s3-compat-test.mjs`, MIGRATION-S3.md.
The old Swift containers on `s3.pub1` (dc3-a) are kept untouched until
~2027-01-12 (MIGRATION-S3.md step 4).

## Everyday

| Task | Command |
|---|---|
| Deploy (checks first, pushes after) | `bin/deploy` (`--quick` skips tests) |
| Deploy without checks | `bin/kamal deploy` |
| Roll back | `bin/kamal app containers` → `bin/kamal rollback <version>` |
| App logs | `bin/kamal app logs -f` |
| Shell in app | `bin/kamal app exec -i sh` |
| DB shell | `ssh eduskript-prod sudo docker exec -it eduskript-db psql -U eduskript` |
| Caddy logs | `bin/kamal accessory logs caddy` |
| Restart Caddy (Caddyfile change) | `bin/reboot-caddy` |
| Rebuild Caddy image (config/caddy) | `bin/build-caddy-image && bin/reboot-caddy` |
| Restart DB with new config | `bin/reboot-db` (short outage; never `kamal accessory remove db` — deletes data dirs) |
| Rebuild DB image (config/db) | `bin/build-db-image && bin/reboot-db` |
| Backup status | `ssh eduskript-prod sudo docker exec -u postgres eduskript-db pgbackrest info` |
| Run app cron now (billing, trials, demo reset) | `ssh eduskript-prod sudo systemctl start eduskript-cron` |
| Files backup now / status | `ssh eduskript-prod sudo systemctl start eduskript-files-backup`; `journalctl -u eduskript-files-backup` |
| Timers / health | `ssh eduskript-prod 'systemctl list-timers "eduskript-*"; sudo eduskript-health'` |

Migrations must be expand/contract (old and new container run side by side
for ~30 s, and `kamal rollback` runs old code against the new schema).

## Backups (pgBackRest)

- repo1 local `/var/lib/eduskript/pgbackrest`: WAL continuously, full Sun
  01:15, diff Mon–Sat 01:15, 2 fulls kept → point-in-time restore ~14 days.
- repo2 Infomaniak Ceph object storage, region gva1 (Geneva DC3, a different
  building from the VPS and the app buckets in DC4), bucket `eduskript-backups`:
  since 2026-12-12 (Swift dc4-a Winterthur 2026-10-07..12-12, Scaleway before;
  the old Winterthur repo is kept until ~2027-01-12). Key = the app's key
  (`S3_ACCESS_KEY`/`S3_SECRET_KEY`, copied into /etc/eduskript/db.env).
  Setup steps, for a rebuild:
  1. Create the bucket (S3 CreateBucket, e.g. with the app container's SDK
     like MIGRATION-S3.md step 1; no public policy).
  2. `PGBACKREST_REPO2_CIPHER_PASS` must be in `/etc/eduskript/db.env`.
  3. In `config/deploy.yml` → `accessories.db.env`: clear
     `PGBACKREST_REPO2_TYPE: s3`, `PGBACKREST_REPO2_S3_BUCKET: eduskript-backups`,
     `PGBACKREST_REPO2_S3_ENDPOINT: s3.gva1.infomaniak.cloud`,
     `PGBACKREST_REPO2_S3_REGION: us-east-1`, `PGBACKREST_REPO2_PATH: /pgbackrest`,
     `PGBACKREST_REPO2_CIPHER_TYPE: aes-256-cbc`,
     `PGBACKREST_REPO2_RETENTION_FULL: "26"`, `PGBACKREST_REPO2_RETENTION_DIFF: "14"`,
     `PGBACKREST_REPO2_RETENTION_ARCHIVE: "2"`; secret: the three above.
  4. `bin/reboot-db`, then on the VPS:
     `docker exec -u postgres eduskript-db pgbackrest --stanza=eduskript stanza-create`
     and `… check`, then set `BACKUP_REPOS="1 2"` in `/etc/eduskript-ops.env`
     and run `systemctl start eduskript-backup@full`.
- Heartbeats: healthchecks.io project "eduskript" (API key in the Bitwarden note "eduskript prod.env"),
  checks `eduskript-backup` (daily), `eduskript-files-backup` (daily, see below), `eduskript-health` (hourly) and `eduskript-cron` (daily app cron, `CRON_SECRET` + `CRON_HEARTBEAT_URL` also in that file). Ping URLs
  are in `/etc/eduskript-ops.env` on the VPS (`BACKUP_HEARTBEAT_URL`,
  `HEALTH_HEARTBEAT_URL`). Alerts go to the project's email integration.
- External uptime monitor: UptimeRobot (free plan, dashboard.uptimerobot.com)
  checks `https://eduskript.org/api/health?db=1` every 5 min from North America
  (through DNS, Caddy, TLS and the DB) and alerts contact "CH". Free plan: no
  domain/SSL expiry alerts. The checks above only run on the VPS itself; this
  is the only one that sees the site from outside.
- Timers are installed by `install-ops.sh` (see its header).

## Backups (object storage)

`files-backup.sh` (installed as `/usr/local/sbin/eduskript-files-backup`,
timer `eduskript-files-backup.timer`, daily 03:15) mirrors the production
buckets `eduskript-teacher-files`, `eduskript-user-data` and `eduskript-imports`
from Ceph gva2 (Geneva DC4) to the bucket `eduskript-files-backup` on Ceph gva1
(Geneva DC3; endpoints `FILES_BACKUP_SRC_ENDPOINT`/`FILES_BACKUP_DST_ENDPOINT`
in `/etc/eduskript-ops.env`; Swift pub1 → pub2 until 2026-12-12) with
`rclone sync` through an `rclone crypt` remote (contents and object names
encrypted). Since 2026-10-29.

- Layout (decrypted view): `current/<bucket>/<key>` = mirror;
  `deleted/<YYYY-MM-DD>/<bucket>/<key>` = objects deleted or overwritten in
  the source that night (`--backup-dir`). `deleted/` dirs older than 30 days
  are purged by the same script, so deletions (e.g. account deletion) are
  gone from the backup after 30 days. No bucket versioning.
- Credentials: the app's EC2 key, read from `/etc/eduskript/app.env`
  (`S3_ACCESS_KEY`/`S3_SECRET_KEY`; valid for gva1 and gva2). Crypt password:
  `FILES_BACKUP_CRYPT_PASS` in `/etc/eduskript/files-backup.env` (root:deploy
  640, included in `bin/sync-secrets`). Without it the backup is unreadable.
- rclone is the Debian package (1.60, aws-sdk-go v1): it sends no
  aws-chunked/checksum headers (Swift's S3 layer rejected them; Ceph would
  accept them). Remotes are
  defined via `RCLONE_CONFIG_*` env in the script, there is no rclone.conf;
  `sudo eduskript-files-backup rclone <args>` runs rclone with them
  (`src:`, `dst:`, `filesbackup:`).
- Change detection: `--update --use-server-modtime` (LastModified + size, no
  HEAD per object). Nightly runs only list both sides.
- The destination bucket was created like `eduskript-backups` (S3
  CreateBucket on gva1), private (no bucket policy).
- Snaps: bucket `eduskript-user-data` (private, since 2026-10-30). Snaps saved
  before that are data URLs in the database (in the DB backups). Dev buckets and
  `eduskript-atlas-backup` (Swift dc3-a) are not backed up.
- Monitoring: heartbeat `FILES_BACKUP_HEARTBEAT_URL` in `/etc/eduskript-ops.env`
  (healthchecks.io check `eduskript-files-backup`, daily, 2 h grace; the ping
  body has object counts/sizes). On success the script writes
  `/var/lib/eduskript/files-backup.ok`; `eduskript-health` fails when it is
  older than 26 h.

## Restore

See `RESTORE.md`. Emergency handover: `BREAK-GLASS.md`.
