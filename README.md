# 2CI Backend

Backend source of truth for the 2CI platform.

This repo owns database schema, Supabase migrations, seeds, backend/admin utilities, and future server-side jobs. The iOS app should consume the backend contract, not own it.

## Current Stack

- Supabase Postgres
- Supabase Auth
- Supabase Row Level Security
- Native iOS client in `2CI-Git/iOS`

## Structure

```text
admin/                Web admin portal (Next.js, deployed on Vercel at admin.the2ci.com)
supabase/
  migrations/
    0001_initial_schema.sql
    0002_rls_hardening.sql
    0003_v1_app_schema.sql   # what the v1 iOS app needs to save data
  tests/
    run_local.sh             # replays migrations on a local Postgres and checks RLS
docs/
  auth-plan-v0.md
  data-model-v0.md
```

## Local Workflow

Run migrations from the Supabase dashboard SQL editor for now. Once the Supabase CLI is adopted, these files can become the CLI migration source.

Migrations 0003 onward belong to the iOS app work; 0100 onward to the admin portal (`admin/`). Before applying a migration to the live project, run `supabase/tests/run_local.sh` against a throwaway local Postgres (set `PGHOST`/`PGPORT`). It replays every migration on a stand-in for the live state and checks what a member, a Council member, an admin, a deactivated member, and an anonymous caller can and cannot do. The SQL editor runs as a superuser and bypasses RLS, so it cannot show this.

The old `dev_seed.sql` was removed: it targeted Ryan's test login and the pre-0003 schema.

Never commit Supabase `service_role` keys or other production secrets.
