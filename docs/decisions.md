# Design decisions

Short log of decisions and why. Source of truth for business rules: [briefing.md](briefing.md).

## Tooling

| # | Decision | Why |
|---|---|---|
| T1 | Node 22 (see `.nvmrc`), installed via nvm | Current Expo SDK needs Node ≥ 20.19; the machine had 18.19. |
| T2 | Routes live in `src/app/`, shared code in `src/` | Current Expo Router template default; fighting it buys nothing. |
| T3 | Web export uses `"output": "static"` | Management web screens are a static SPA talking to Supabase; no Node server to host. |
| T4 | Supabase CLI pinned as a dev dependency | Everyone runs the same CLI version via `npx supabase`. |
| T5 | Local Supabase only in Phase 1 | No remote project is linked or touched. |

## Domain (answers from kickoff review, 2026-12-10)

| # | Decision | Why |
|---|---|---|
| D1 | Optical Items and Lab Fittings are tracked as physical `equipment` records with **no serial number**; identified by type + store + optional free-text label | Titan Eye+ items carry no serials, but "where is this item now?" still needs a stable identity per physical item. |
| D2 | The assigned service engineer (technician) may mark an assignment `completed` | Business decision: the engineer on site decides. Management can still reopen/cancel. |
| D3 | **Junction Box is a separate Optical Item** (catalog now has 8 Optical Items + 9 Lab Fittings = 17) | It may travel with the Phoropter or with the Projector Vision Chart depending on the situation, so it needs its own handling and destination. Phoropter is marked as normally paired with a Junction Box so the app can prompt. |
| D4 | Dismantling and reinstallation may be one assignment (`both`) or two separate assignments weeks apart | Store renovation = reinstall in the same place later; otherwise installed wherever needed. Custody history links them via handovers, not via the assignment. |
| D5 | Handling options: `transport`, `company_storage`, `packed_at_store`, `leave_with_store_staff`. An item not selected is not involved | Replaces "not involved" per review: items left at the store are either packed or handed to store staff. |
| D6 | Handover from/to Titan Eye+ staff records name, signature, store stamp (photo) and date/time | Business confirmed this is sufficient; no employee ID or designation. |

## Schema (Phase 1)

| # | Decision | Why |
|---|---|---|
| S1 | Catalogs (15 components, 17 items, HY-6100 accessories) are inserted by a **migration**, with uuids = `md5(code)` | Production needs them, not just local seed; deterministic ids mean every device and environment agrees. `seed.sql` holds only sample data. |
| S2 | Chair Unit sits in `equipment_catalog` with `handled_separately = true`; a trigger stops it being registered as an `equipment` row | Keeps the briefing's list of 7 Optical Items intact while the unit is managed only through `assignment_chair_units`. |
| S3 | Current location / custodian are **derived** (view `current_custody`) from the latest custody-moving handover line, falling back to the registered location | One source of truth; no mutable "current_location" columns for offline devices to conflict over. |
| S4 | Location type `company_vehicle` added | Transport uses our own vehicle; items in transit are held by our technician "in the vehicle", which the custody view can show. |
| S5 | Handover `to_location` = where the receiver now holds the items | Makes the custody view a simple "latest handover" lookup. Leaving items with store staff = handover from the store to the same store. |
| S6 | `packed_at_store` items need no handover; they stay in Titan Eye+'s custody at their registered store | Nothing changes hands. Items left **with staff** get a signed handover. |
| S7 | Chair Unit `handling` only for `work = dismantle`; for install/both the destination is the install site | An installed unit has no other handling outcome; a dismantle-only unit can be transported, stored, packed or left with staff. |
| S8 | `dismantled_at` / `installed_at` on `assignment_chair_units`; assignment `completed` changes neither | Completion ≠ installed (briefing principle 8). |
| S9 | Handling/destination rules enforced in triggers: `company_storage` → company office; `packed_at_store` / `leave_with_store_staff` → the assignment store; `transport` → elsewhere | Catches data-entry mistakes at the database, regardless of client. |
| S10 | Assignment ↔ technicians via `assignment_technicians` | RLS needs "assigned to them"; more than one technician can go on a job. |
| S11 | Technician limits = RLS (which rows) + column-guard triggers (which columns): items → `condition`, `condition_note`; Chair Unit → `dismantled_at`, `installed_at`; assignment → `status` (to completed only) | RLS is row-level; management-only fields (handling, destination) need column protection. |
| S12 | RLS helpers live in schema `private` (not exposed by the API), `security definer` | Avoids RLS recursion on `profiles` and keeps helpers out of the public RPC surface. |
| S13 | New auth users always get a `technician` profile; role is never read from sign-up metadata | Nobody can self-register as management. |
| S14 | Postgres enums for fixed value sets | Generated TS types become unions. Trade-off: adding a value needs a migration (acceptable at this scale). |
| S15 | Soft-delete aware uniqueness (partial unique indexes `where deleted_at is null`) | Soft deletes must not block re-adding a row. |
| S16 | `audit_log` via one generic trigger on every domain table, readable by management only | Who changed what and when, with old/new row as JSON. |
| S17 | Storage buckets `photos` and `signatures` (stamps too) are private: staff read/upload, management update/delete | Evidence should not be overwritten from the field. |
| S18 | Checks are pgTAP tests in `supabase/tests/` (`npx supabase test db`) | Repeatable, rolled back, run after every change. |

## Phase 2: technician Android app (2026-12-11)

| # | Decision | Why |
|---|---|---|
| D7 | The assigned technician starts a job (`draft → in_progress`, "Start job"); `started_at` / `started_by` recorded. Technicians can only move draft→in_progress→completed | Business decision at Phase 2 kickoff. |
| P1 | Offline sync with **PowerSync**; Postgres publication `powersync` lists synced tables explicitly | Built for Supabase. Listing tables keeps `audit_log` and future server-only tables off phones. |
| P2 | Locally, PowerSync runs self-hosted in Docker on the Supabase network (`powersync/`), with bucket storage in a separate `powersync_storage` database. **Production hosting (PowerSync Cloud vs self-hosted) is still open**: decide before the field trial | No extra MongoDB container on a RAM-limited machine. |
| P3 | Each phone downloads reference data (catalogs, locations, units, equipment, staff names) plus only the jobs it is assigned to (Sync Streams) | Keeps phone data small and limited to the technician's own work. |
| P4 | When the server rejects a change (e.g. job already completed), the uploader saves it to a local `upload_errors` table and shows a red banner. It is never silently dropped | PowerSync's sample code discards rejected writes. For service evidence, losing data silently is not acceptable. |
| P5 | Photos, signatures and stamps go through our own small upload queue (`pending_files`), not PowerSync's attachments helper | The helper's React Native storage package is marked alpha / "not for production". |
| P6 | Signatures are stored as SVG vector files (`signatures/<handover>/giver.svg`), stamps as JPEG photos in the same private bucket | Tiny files, sharp at any size for future PDF reports. No extra native drawing library needed. |
| P7 | Handover screen starts from presets (collect / leave with staff / deliver / company storage) built from management's handling decisions. Damaged or missing components are added automatically. Everything stays editable | Fewer taps on site, and still matches whatever actually happened. |
| P8 | "Review & complete" lists gaps (unchecked components, no handover, missing signatures) as warnings but does not block | Decision D2: the engineer on site decides. |
| P9 | Native-only code lives in `*.native.ts` files with web stubs. Web shows a notice until Phase 3 | The same codebase still exports to web for management screens. |
| P10 | Sign-out clears the phone's local database, after a warning | Phones may be shared between technicians. |
| P11 | Local Supabase has Realtime and Analytics turned off (`supabase/config.jsonc`) | Saves ~750 MB RAM. PowerSync replaces Realtime. |
| P12 | Phone reaches the dev machine over USB via `adb reverse` (localhost:54321 / 8080 / 8081) | No Wi-Fi or IP setup, and works in debug builds over plain HTTP. |

## Phase 3: thin web admin (2026-12-11)

| # | Decision | Why |
|---|---|---|
| W1 | Management screens are web routes under `/admin` in the same Expo app. On web, `/` redirects there. Only `management` profiles get in | One codebase (decided stack). Technicians see a notice on web. |
| W2 | The web reads and writes Supabase directly (online), with no PowerSync | Office staff are online. RLS already gives management full access. |
| W3 | Items on offer for an assignment = what is **currently** at the store according to `current_custody`. Management can register a new item or Chair Unit on the spot | No serials (D1). Items get registered when first used, at the store they are at. |
| W4 | The form applies the same handling→destination rules as the database (storage → office; packed / left with staff → the store; transport → another site) and fills fixed destinations automatically | Prevents a save being rejected half-way. The database still enforces the rules (backstop). |
| W5 | Saving is a sequence of upserts with client uuids (no single transaction). Rows removed in the form are soft-deleted | supabase-js has no transactions. Re-saving repairs a partial save. An RPC can replace this later if needed. |
| W6 | Management can edit a job that is in progress (changes reach the phone on next sync), cancel a draft or in-progress job, reopen a completed one, and restore a cancelled one as draft | Management decides destinations (briefing §7) and may need to correct a closed record. |
| W7 | Evidence (photos, signatures, stamps) is shown through 1-hour signed URLs | Buckets stay private. |
| W8 | The record page ends with "Where is it now" from `current_custody` | Makes principle 8 visible: a completed job does not mean everything was installed or returned. |

## Later (not Phase 1)

- App should prompt for a Junction Box when a Phoropter is selected (`equipment_catalog.paired_with_code`).
- Consider blocking `completed` until every handover has both signatures, once offline sync ordering is known (signature uploads may arrive after the status change).
- Assignment-level "review" step for management (e.g. `reviewed_at`), if a separate sign-off is wanted after the engineer completes.
- Storage object paths could be namespaced by assignment id and checked in storage policies.
- Photos taken on another phone show as "On server"; viewing them needs a signed-URL download (Phase 3/5).
- Production: HTTPS endpoints, release signing, app distribution (EAS or sideload), PowerSync hosting (P2).
- Technician cannot add an unplanned item found on site; today they tell the office. Could add "report extra item" later.

- Consider Supabase's experimental parallel local stack (`SUPABASE_EXPERIMENTAL_STACK=1`) — needs re-init of `supabase/config.jsonc`; not adopted without your say-so.
