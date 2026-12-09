# Titan Eye+ Chair Unit Service

Service-record system for dismantling, installing and relocating Titan Eye+ Chair Units and moving the related Optical Items and Lab Fittings.

- Business rules: [docs/briefing.md](docs/briefing.md)
- Design decisions: [docs/decisions.md](docs/decisions.md)

## Stack

- **App:** Expo (React Native, TypeScript, Expo Router). Android technician app (works offline); web export for management (Phase 3).
- **Backend:** Supabase (Postgres, Auth, Storage, Row Level Security), run locally in Docker.
- **Offline sync:** PowerSync (self-hosted locally in Docker).

## Layout

```
src/app/              Screens (Expo Router)
src/db/               On-phone database schema, sync connection, queries
src/lib/              Supabase client, auth, evidence-file upload queue
src/ui/               Shared UI (checklists, signature pad, photos, sync banner)
src/types/            Generated database types
supabase/migrations/  Schema migrations
supabase/seed.sql     Sample data
supabase/tests/       Database checks (pgTAP)
powersync/            Local PowerSync service config + sync streams
scripts/              PowerSync helper, technician smoke test
docs/                 Briefing and decisions
```

## One-time setup

Prerequisites: Node 22 (`nvm use`), Docker running, JDK 17, Android SDK in `~/Android/Sdk`.

```bash
npm install
cp .env.example .env            # then paste the publishable key from `npx supabase status`
export ANDROID_HOME=$HOME/Android/Sdk
export PATH=$ANDROID_HOME/platform-tools:$PATH
```

## Run locally

```bash
npm run db:start      # Supabase (first run pulls Docker images)
npm run ps:start      # PowerSync sync service
```

After `npm run db:reset`, run `npm run ps:restart` (the reset removes PowerSync's replication slot).

### On an Android phone (USB)

1. On the phone: enable **Developer options** and **USB debugging**, connect by USB and accept the prompt.
2. Check it's visible: `adb devices`
3. Forward the local servers to the phone: `npm run phone:ports` (repeat after reconnecting the cable)
4. Build and install the app: `npm run android` (the first build takes a while)
5. Sign in as `tech@example.com` / `password123`

To test offline: turn on airplane mode **after** signing in, record checks, photos and a handover, then turn it off. The banner shows uploads catching up.

### Management web

With the dev server running (`npm start` or `npm run android`), open http://localhost:8081/admin and sign in as `manager@example.com` / `password123`.

### Checks

```bash
npm run test:db       # database rules (pgTAP)
npm run test:smoke    # technician write path via the real API (creates a throwaway job)
npm run test:admin    # management web data layer (creates and soft-deletes a test job)
npm run typecheck
```

Sample logins (local only, password `password123`): `manager@example.com` (management), `tech@example.com` (technician).

`npx supabase status` prints the local URLs and keys (Studio: http://127.0.0.1:54323).

Everything runs against **local** services. Do not run `supabase link` or anything with `--linked`.
