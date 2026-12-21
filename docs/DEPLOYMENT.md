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
3. Run `npm run migrate` — it tracks applied versions in `schema_migrations`, automatically detects legacy manual migrations `001`–`006`, and applies only new migrations (e.g. `007_complete.sql`).
4. Restart the Node.js process (`pm2 restart library` or `systemctl restart library`).

## Security Notes
- Passwords are hashed with `scrypt` and a per-user random salt, compared with `timingSafeEqual`.
- Bearer session tokens are HMAC-SHA256 signed with 8-hour expiry and instant revocation via `users.token_version` (logout, deactivation, password reset).
- All posted financial records and audit logs are protected by PostgreSQL `immutable()` triggers.
- Every financial write runs inside a PostgreSQL transaction with row-level locking and `Idempotency-Key` deduplication.
- Login is rate-limited in memory per IP (10 attempts per 15 minutes). Behind a reverse proxy, consider adding proxy-level rate limiting as well.
- CSV exports include a UTF-8 BOM and neutralize Excel formula injection (`=`, `+`, `-`, `@`).
