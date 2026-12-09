# Titan Eye+ Chair Unit Service

Service-record system for dismantling, installing and relocating Titan Eye+ Chair Units and moving the related Optical Items and Lab Fittings.

- Business rules: [docs/briefing.md](docs/briefing.md)
- Design decisions: [docs/decisions.md](docs/decisions.md)

## Stack

- **App:** Expo (React Native, TypeScript, Expo Router). Android for technicians; web export for management.
- **Backend:** Supabase (Postgres, Auth, Storage, Row Level Security), run locally in Docker.

## Layout

```
src/app/              Expo Router screens
src/types/            Generated database types
supabase/migrations/  Schema migrations
supabase/seed.sql     Catalog + sample data
docs/                 Briefing and decisions
```

## Run locally

Prerequisites: Node 22 (`nvm use`), Docker running.

```bash
npm install
npm run db:start      # start local Supabase (first run pulls Docker images)
npm run db:reset      # apply migrations + seed from scratch
npm run db:types      # regenerate src/types/database.ts
npm run web           # management web (placeholder in Phase 1)
npm run android       # technician app (placeholder in Phase 1)
```

Database checks (pgTAP, run inside a rolled-back transaction):

```bash
npx supabase test db
```

Sample logins (local only, password `password123`): `manager@example.com` (management), `tech@example.com` (technician).

`npx supabase status` prints the local API URL, keys and Studio URL (default Studio: http://127.0.0.1:54323).

Phase 1 works against the **local** Supabase only. Do not run `supabase link` or anything with `--linked`.
