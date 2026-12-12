# Break-glass: eduskript.org is down and Chris is unreachable

For the trusted person with emergency access to Chris' Bitwarden. Goal: get
the site back up or at least keep the data safe. Don't delete anything.

## What is where

- Server: Infomaniak VPS "eduskript-prod" (ov-275f28.infomaniak.ch,
  179.237.126.129). Infomaniak login: Bitwarden item "Infomaniak".
- SSH key: Bitwarden SSH item "eduskript-prod" (user `debian`, has sudo).
- All app secrets: on the server in `/etc/eduskript/*.env` (app, db, caddy,
  files-backup); backup in Bitwarden note "eduskript server env".
- Backups: on the server (`/var/lib/eduskript/pgbackrest`) and encrypted at
  Infomaniak Ceph object storage gva1 (Geneva DC3, other building than the server; endpoint s3.gva1.infomaniak.cloud, bucket `eduskript-backups`, passphrase = `PGBACKREST_REPO2_CIPHER_PASS`
  in /etc/eduskript/db.env).
- File backups (teacher uploads, videos): encrypted copy of the object storage
  on Ceph gva1 (bucket `eduskript-files-backup`), refreshed
  nightly. Password = `FILES_BACKUP_CRYPT_PASS` in
  /etc/eduskript/files-backup.env, copy in the Bitwarden note "eduskript
  server env" (section `# files-backup.env`). Without it the file backup is
  unreadable. Restore: `scripts/ops/RESTORE.md` section C.
- Code + deploy config: GitHub repo eduskript, `config/deploy.yml`.

## 1. Look

```
ssh debian@ov-275f28.infomaniak.ch
sudo docker ps -a          # eduskript-web-*, kamal-proxy, eduskript-db, eduskript-caddy should be "Up"
df -h /; free -h
sudo eduskript-health      # disk, WAL archiving, backup age
```

## 2. The usual fixes (try in this order)

1. Something not "Up": `sudo docker start <name>` (or `sudo reboot` — all
   containers restart automatically).
2. Disk full: `sudo docker system prune -f` (removes unused images only).
3. App crashes after a recent deploy: on a computer with the repo and Docker,
   `bin/kamal rollback <previous version>` (`bin/kamal app containers` lists them).

## 3. If the server is lost

Follow `scripts/ops/RESTORE.md` section B, or hand this file plus the
Bitwarden access to someone who knows Docker/Linux.

## 4. Tell people

Teachers who use eduskript: short email from Chris' mail account;
status note on the eduskript.org frontpage is not possible while it is down.
