# Production Deployment, Backup & Upgrade Guide

## Pre-Deployment Checklist
1. Serve behind HTTPS (Nginx / Caddy / Cloudflare Tunnel).
2. Use a dedicated non-superuser PostgreSQL role for the application.
3. Generate strong unique secrets:
   - `SESSION_SECRET` (32+ random characters)
   - `SETTINGS_ENCRYPTION_KEY` (64 hex characters; back this up separately — losing it makes encrypted Telegram tokens unreadable).
4. Set `NODE_ENV=production`. Never commit `.env` or include it in archives.
5. Configure automated daily `pg_dump` backups and test restoring them regularly.

## Backup
```bash
pg_dump -Fc -f backup_$(date +%Y%m%d_%H%M).dump "$DATABASE_URL"
```

## Restore (into an empty database)
```bash
createdb library_restored
pg_restore -d "postgres://USER:PASSWORD@localhost:5432/library_restored" backup_YYYYMMDD_HHMM.dump
```

## Upgrading an Existing Installation
1. Take a full `pg_dump` backup first.
2. Deploy the new application code.
3. Run `npm run migrate` for a fresh database. The initializer leaves an existing current database unchanged. Older installations require their historical migrations before deploying this version.
4. Restart the Next.js application process (`pm2 restart library` or the equivalent systemd/container restart command). Do not start a separate API process.

## Security Notes
- Passwords are hashed with `scrypt` and a per-user random salt, compared with `timingSafeEqual`.
- All posted financial records and audit logs are protected by PostgreSQL `immutable()` triggers.
- Every financial write runs inside a PostgreSQL transaction with row-level locking and `Idempotency-Key` deduplication.
- Login is rate-limited in memory per IP (10 attempts per 15 minutes). Behind a reverse proxy, consider adding proxy-level rate limiting as well.
- CSV exports include a UTF-8 BOM and neutralize Excel formula injection (`=`, `+`, `-`, `@`).
- Browser sessions use an HttpOnly `kayan_session` cookie; bearer tokens remain accepted for API compatibility. Both are HMAC-SHA256 signed, expire after 8 hours, and are revoked via `users.token_version`.
