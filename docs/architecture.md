# Architecture (local development)

Everything below runs on this laptop. The phone reaches it over USB through
`adb reverse` (ports 8081, 54321 and 8080 are forwarded).

```
 ┌──────────────────────────── Android phone (Samsung, dev build) ────────────────────────────┐
 │  Technician / Service Engineer app  (Expo Router, src/app/)                                 │
 │    login ─► job list ─► + New Service Job (draft / start; Edit plan) ─► job ─► checklists /  │
 │             handover (+ documents) / receiving slips                                         │
 │             └► Previous assignments (all records, read-only, online)                        │
 │                                                                                             │
 │   UI reads with useQuery ──►  Local SQLite (op-sqlite)  ◄── writes are saved here first      │
 │                               src/db/schema.ts             (they work offline)               │
 │                                    │   ▲                                                    │
 │               upload queue: one    │   │ download (Sync Streams:                            │
 │               local transaction =  │   │ reference_data + my_jobs)                          │
 │               one apply_changes()  │   │                                                    │
 └────────────────────────────────────┼───┼────────────────────────────────────────────────────┘
          rpc apply_changes(p_ops),   │   │
          as the signed-in user       │   │            adb reverse over USB
          (RLS applies)               ▼   │
 ┌─────────────────────────────────── Laptop (Docker) ─────────────────────────────────────────┐
 │                                                                                             │
 │  Metro dev server :8081  ── serves the app's JavaScript to the phone and the web admin      │
 │                                                                                             │
 │  ┌──────────── Supabase local stack (npx supabase start) :54321 ─────────────┐             │
 │  │  Auth (sign-in, JWT)  Storage (photos, signatures, documents)  REST API    │             │
 │  │                                │                    │                     │             │
 │  │                                ▼                    ▼                     │             │
 │  │  Postgres                                                                  │             │
 │  │   • catalog: component_catalog, equipment_catalog, catalog_accessories     │             │
 │  │   • assets: chair_units, equipment, locations, profiles                    │             │
 │  │   • jobs: assignments (+service_types),    assignment_technicians,         │             │
 │  │           assignment_chair_units, component_checks, assignment_items,      │             │
 │  │           item_accessory_checks, handovers, handover_lines, photos,        │             │
 │  │           service_documents (receiving slips), signed_copies,            │             │
 │  │           assignment_stops (route; save_route() for web edits),            │             │
 │  │           handover_documents, assignment_engineer_changes                  │             │
 │  │   • current_custody view, audit_log, soft deletes (deleted_at)             │             │
 │  │   • RLS + private.* helpers + column-guard triggers                        │             │
 │  │   • logical replication ───────────────┐                                   │             │
 │  └────────────────────────────────────────┼───────────────────────────────────┘             │
 │                                           ▼                                                 │
 │  PowerSync service (Docker) :8080   reads changes, sends each phone only its own jobs       │
 │                                     (powersync/sync-config.yaml)                            │
 └─────────────────────────────────────────────────────────────────────────────────────────────┘
          ▲
          │ supabase-js directly (online only, no local copy)
 ┌────────┴──────────────── Browser: Web admin for management (src/app/admin/) ─────────────────┐
 │  job list ─► new / edit assignment (AssignmentForm) ─► record view, custody                 │
 └─────────────────────────────────────────────────────────────────────────────────────────────┘
```

## The same picture as Mermaid

```mermaid
flowchart TB
  subgraph Phone["Android phone: technician app"]
    UI["Screens (Expo Router)<br/>jobs, New assignment, chair unit, items, handover"]
    SQLite[("Local SQLite<br/>PowerSync client")]
    UI -- "useQuery reads / local writes" --> SQLite
  end

  subgraph Browser["Browser: web admin"]
    Admin["Admin screens<br/>job list, AssignmentForm, record view"]
  end

  subgraph Laptop["Laptop (Docker, local only)"]
    Metro["Metro :8081"]
    subgraph Supa["Supabase local :54321"]
      Auth["Auth"]
      Storage["Storage (photos)"]
      REST["REST API"]
      PG[("Postgres<br/>tables, RLS, triggers,<br/>current_custody, audit_log")]
      REST --> PG
      Storage --> PG
    end
    PS["PowerSync :8080<br/>Sync Streams"]
    PG -- "logical replication" --> PS
  end

  SQLite -- "upload queue (supabase-js, RLS)" --> REST
  PS -- "download my_jobs + reference_data" --> SQLite
  UI -- "sign in" --> Auth
  Admin -- "online reads/writes" --> REST
  Admin -- "sign in" --> Auth
  Metro -. "JS bundle" .-> UI
  Metro -. "JS bundle" .-> Admin
```

## Who can do what (enforced in Postgres by RLS)

| Role | Reads | Writes |
| --- | --- | --- |
| `service_engineer` | Every assignment record (read-only); their own jobs sync to the phone for offline work | Checklists, item work, handovers, photos on jobs they are on (while in progress). Creates their own jobs (creator = responsible engineer), as a draft or started. Edits the plan (stops, Chair Units, items, categories, notes; store only in draft) of any job they are on while draft or in progress. Generates receiving slips, confirms sharing, uploads signed copies and handover documents (also after completion). |
| `admin` | Everything, incl. plan-change history | Creates jobs for any engineer (admin = creator, engineer = assignee), reassigns (kept in `assignment_engineer_changes`), edits, cancels, reopens, verifies slips |

## Checks that prove it

- `npx supabase test db`: the pgTAP files in `supabase/tests/` (Scenario 7, custody, RLS, review changes, New assignment)
- `npm run test:smoke`: the technician write path through supabase-js
- `npm run test:admin`: the admin data layer
- `npm run test:slips`: receiving-slip rules (pure TypeScript, no database)
- `npm run test:maps`: route and maps rules (Google calls mocked)

## Maps (route stops)

- `src/maps/provider.ts` is the only code that calls a maps provider (Google Maps Platform):
  Places API (New) for address search, Geocoding for a dropped pin's address, Routes API for
  distance/time and the route line. The map itself is `expo-maps` on Android (`RouteMap.tsx`)
  and the Maps JavaScript API on the web (`RouteMap.web.tsx`).
- Key: `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env` (and in the Android build via `app.config.ts`).
  No key → "Maps not configured"; stores, Munirka Godown and saved places still work.
- Nothing about a route depends on the provider: stops store their own address/coordinates and
  always point at a saved location, so switching to free services means rewriting one file.
- Planning stops never moves custody; only handovers do.
