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

## Review changes (2026-12-12)

| # | Decision | Why |
|---|---|---|
| R1 | New condition **Not Available** (`not_available`): the part or item was never there for this unit or store, as distinct from **Missing** (it should be there but is not). Options are shown as Present · Damaged · Not Available · Missing, with Missing right-most | Requested in review. Keeps "never had it" apart from losses. |
| R2 | Tapping the selected condition again deselects it. Component and accessory checks are soft-deleted (`deleted_at`) and count as unchecked again; an item's condition goes back to empty (its note is kept). Handover lines still need a condition | Requested in review. Soft-delete keeps the history in `audit_log` and syncs like any other update. |
| R3 | The assignment form lists **every** Optical Item and Lab Fitting type from the catalog. A type not yet recorded at the store shows "Select", which registers it there on save. Names: "Auto Refractometer", "Semi-Automatic Lens Edger" (HY-6100 detail moved to notes) | Management expected the full lists; replaces W3's "only what is at the store" for display. |
| R4 | Assignments have a **Service Category** (`assignments.service_category`, nullable for older jobs): Installation · Dismantle · Installation & Dismantle · Dismantle & Transport · Dismantle, Transport & Installation · Transport & Installation. On the phone it sets each Chair Unit's work/handling and each item's handling/destination: Installation → install at the store; Dismantle → stays at the store (packed or handed to store staff); Installation & Dismantle → dismantle and re-install at the **same** store (renovation, D4); Dismantle & Transport → to the office (storage) or another site; Dismantle, Transport & Installation → install at another site; Transport & Installation → bring from the office, vehicle or another site and install at the store | Requested in review. One choice instead of per-row settings keeps the phone form short; management can still adjust rows on the web. |
| R5 | New item handling **install** ("Install at this store"): destination must be the job's store. Chair Units never use it (their install is `work`) | Installation jobs need items to end up installed at the store; no existing handling meant that. |
| R6 | Service engineers create assignments on the phone ("+ New assignment"). The job starts at once (in progress) and is assigned to its creator. They may register a Chair Unit or item found on site. Setup rows are insert-only for them and only on jobs they created; jobs from the office stay as the office set them. Works offline (one local transaction, uploaded in order) | Requested in review; consistent with D2 (the engineer decides). |
| R7 | Checklist options are now **Available · Not Available · Repaired/Damaged** (values `present`, `not_available`, `damaged`). **Missing** is no longer offered; old records still show "Missing". The Chair Unit checklist phases are labelled **Dismantle** and **Installation** | Requested in review; replaces the four-option list in R1. |
| R8 | `current_custody` ignores handovers of soft-deleted assignments | A deleted job's records are void. Found because the technician smoke test's deleted job still moved a unit. |

## Roles, assignees and receiving slips (2026-12-16)

| # | Decision | Why |
|---|---|---|
| K1 | Exactly two roles: `admin` and `service_engineer` (enum values renamed from `management` / `technician`; existing profiles keep their role). Helper names `private.is_management()` / `guard_technician_columns` are kept and now mean admin / service engineer | Implementation prompt §2. Renaming the values keeps data; keeping helper names leaves every policy untouched. |
| K2 | `assignments.service_engineer_id` = the engineer responsible for the job, separate from `created_by`. Helpers stay in `assignment_technicians`; the database always adds the responsible engineer to that team (trigger), so RLS and phone sync are unchanged | User chose "service engineer" as the name; a job can still have helpers. |
| K3 | `created_by` is set by the database from the signed-in user and never changes. An engineer can only create a job with themselves as responsible engineer; only an admin can create for someone else or reassign (audit log keeps the history) | No impersonation; creator survives reassignment. |
| K4 | Both roles can view every assignment record, read-only (the database already allowed staff to read). Engineers browse them online on the phone ("Previous assignments"); only their own jobs sync for offline work and only those can be executed | User decision. |
| K5 | The Service Category only fills in defaults on the phone. Each item has its own handling and destination; `assignment_items.origin_location_id` records where it is picked up (null = the job store for older rows), so a job can have several pickup locations. Transport = any destination other than the origin; packed / with store staff = stays at the origin | Prompt §3: the category alone must not decide destinations. |
| K6 | Lab Fittings are never installed or dismantled (database rule). Optical Items get `dismantled_at` / `installed_at`, recorded with buttons like the Chair Unit; slip wording comes from these recorded facts, never from the plan | User chose "record per item"; prompt: do not mention work not performed. |
| K7 | Slip serial numbers are stored (`slip_no` on items and Chair Units), given in slip order (Chair Units, Optical Items, Lab Fittings) when the first slip is generated, unique per assignment, never renumbered. Items recorded Not Available get none and are on no slip. Each physical item is its own line (D1: no quantities) | Same number on pickup and drop slips. |
| K8 | Slips: one **pickup** slip per location items leave from; one **service** slip where work was done but nothing left (e.g. installation only); one **drop** slip per destination listing only what a handover actually delivered there (allocated but undelivered items are left off, with a warning). Lab Fittings sit in their own list below the transport clause. Every slip ends with FOR TITAN EYE PLUS and has no acknowledgement/signature block | Prompt §4. Delivery is proven by handovers, not by a slip. |
| K9 | Wording: dismantled only → "DISMANTLED from"; installed only → "INSTALLED at"; both → "DISMANTLED AND INSTALLED at"; a pickup with no recorded work → "COLLECTED from" (the prompt gives no wording for that case). Several destinations → one line per destination with its serial numbers; items staying are named as remaining | Never imply all items go everywhere. |
| K10 | Dates: pickup/service slips use the job's scheduled date (else start date); drop slips use the delivery handover date. Addresses come from `locations`; a missing address is warned about, never invented | Prompt §4.1. Sample locations still have placeholder addresses. |
| K11 | `service_documents` (one generated PDF; regenerating adds a new version, the original is never changed) and `signed_copies` (one row per page/PDF). Private bucket `documents`, path `<assignment>/<document>/…`. Statuses: generated → shared (engineer confirms) → signed_copy_uploaded (automatic) → verified (admin only). The prompt's `awaiting_signed_copy` is shown as "Shared — awaiting signed copy" rather than a separate status | Prompt §5–6. |
| K12 | Engineers can generate slips, confirm sharing and upload signed copies on jobs they are on while in progress **or completed** (signed copies often come back later), and set only `slip_no` on a completed job. The checklist itself stays locked after completion | Matches D2/D7 without reopening jobs. |
| K13 | PDFs are made on the phone with `expo-print` (A4 HTML), previewed with the system print preview, shared with `expo-sharing` (any app, not only WhatsApp), signed copies taken with the camera, gallery (several pages) or `expo-document-picker` (PDF). All go through the existing pending-files queue; failures stay visible with a retry button | Offline-first; these modules need a new development build. |

## Service Jobs, routes and slip notes (2026-12-16)

| # | Decision | Why |
|---|---|---|
| S1 | "Assignment" is called **Service Job** everywhere users see it; tables keep their names | Wording change only; no data migration risk. |
| S2 | New `assignments.service_types service_type[]` (dismantling, transportation, installation; one or more, stored in execution order). Old `service_category` kept and mapped, marked deprecated | Several categories per job; old rows stay readable. |
| S3 | Execution order Dismantling → Transportation → Installation is enforced in the database (a Chair Unit cannot be installed before it is dismantled, an Optical Item not installed before dismantled) and in the app (install controls locked until dismantled and delivered) | The rule holds even if a client is wrong. |
| S4 | **Munirka Godown** is a permanent location (type company_office, New Delhi, no street address yet). It is offered in From/To and appears on a slip only when a route uses it | User answer; no address invented. |
| S5 | Routes (From → To, several per job) are a phone form construct only. They are saved as each Chair Unit's / item's origin and destination; route details are mandatory when Transportation is chosen | No new table; slips and custody already work from origin/destination. |
| S6 | Chair Unit picker lists units whose current place (latest handover, else registered place) is the store or a route's From place, with "+ ADD NEW CHAIR UNIT" first. Titan Ref ID unique case-insensitively among live units | Prevents duplicates; works offline from synced data. |
| S7 | Optional Additional Notes per slip (`service_documents.notes`), printed in the PDF, fixed once the slip is generated | The PDF is the record; notes must match it. |
| S8 | Installation-only jobs get an "Installation slip" title | Matches the work done. |
| S9 | Phone form rebuilt fully; web admin form only got the Service Job wording and the three category checkboxes | User answer ("Phone now, web minimal"). |

## Route stops — "Add Stop" (2026-12-16)

| # | Decision | Why |
|---|---|---|
| R1 | New table `assignment_stops` (seq, stop_type pickup/drop/both, location, address, coordinates, Place ID, where the coordinates came from, planned leg distance/time to the next stop). Chair Units and items get `pickup_stop_id` / `drop_stop_id` | Ordered multi-stop routes like Porter/Uber, with per-stop equipment records. |
| R2 | Every stop points at a saved location. A Google address or a dropped pin that is not already saved becomes a location of type `other` (engineers may add only that type; the same Google Place ID is saved once) | Handovers, custody and slips keep working unchanged (user answer). |
| R3 | Origin/destination of an allocated row are taken from its stops by a trigger; changing a stop's place moves its allocated rows' destination with it | One source of truth; existing rules (company storage → company place, etc.) still apply. |
| R4 | Whole-route rules are checked at commit (deferred): unique stop numbers, one stop per place per job (use "Pickup & Drop" for both), pickup before drop, stop types fit the allocation. A stop with equipment allocated cannot be removed | Lets a reorder be saved in one go; one stop per place means a slip per place is a slip per stop. |
| R5 | **Planning never changes custody.** Custody still comes only from recorded handovers (tested in SQL and both smoke tests) | Requirement. |
| R6 | ~~After creation only an admin changes the route~~ — superseded by U2 (2026-12-17): engineers on the job may edit the plan, route included, while it is a draft or in progress. Admins still use `save_route()` on the web | Management decides destinations (kickoff); avoids half-saved routes. |
| R7 | Existing jobs were given stops from their current origins/destinations (pickup-only places first, then both, then drop-only) | Old jobs keep working and show their route. |
| R8 | Maps provider: Google (Places API (New) autocomplete + details, Routes API, Geocoding for pins, Maps SDK for Android, Maps JavaScript API on web), all behind `src/maps/provider.ts`; key `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env`. Without a key: "Maps not configured", saved places still work | User answer (Google now, switchable to free services later by replacing one file). |
| R9 | Route distance/time are calculated only when the user presses the button, and saved on the stops; reordering or changing a place clears them | Keeps API use (and cost) tiny; figures never silently stale. |
| R10 | Coordinates record their source (`google`, `pin`, `manual`). Google's terms may limit how long Google-derived coordinates are kept; pins and Place IDs are ours to keep | So a later clean-up or provider switch is easy. |
| R11 | Phone map: `expo-maps` (Google) with numbered marker images 1–12; web: Maps JavaScript API with numbered labels. Offline the phone still lists the route, stops and allocations from synced data; search, map tiles and routing need the network | Expo module preferred (AGENTS.md); offline-first. |
| R12 | Slips: titles name the stop ("Pickup slip — Stop 1: …") and are listed in route order | Separate slips per relevant stop. |
| R13 | Web admin form has the same stop editor (user answer: full editor on web) | User answer. |

## Unified Service Job, handovers and history (2026-12-17)

| # | Decision | Why |
|---|---|---|
| U1 | One Service Job holds the plan (categories, store, stops, Chair Units, items and their allocation) and the actual record (checklists, dismantled/installed times, handovers, slips). On the phone a new job is **Save as draft** or **Save & start**; **Edit plan** reopens the same form filled in | Prompt §1; no second record type. |
| U2 | Any engineer on the job may edit the plan while it is a draft or in progress, including admin-made drafts. The Assigned Store can change during plan editing, including after Start. Only admins reassign the engineer or change the job/row identity (`assignment_id`, `equipment_id`, `chair_unit_id`) — `private.guard_engineer_columns` (work columns \| plan columns) | User answers: "Plan stays editable after Start", "Also admin-made drafts". |
| U3 | A Chair Unit or item that already has a handover in the job cannot be removed from the plan (23514) | Keeps actual records attached to a planned row. |
| U4 | Rows the engineer did not touch keep the handling the admin set; a row is rewritten only when its allocation, its stops or the job's categories/store/"after dismantling" change | Avoids silently replacing office decisions. |
| U5 | Planned vs actual: plan rows are current values; every plan change is in `audit_log` (web shows "Plan changes after the job started", admin only); the actual record is handovers, checks and timestamps. The web record shows both side by side | Prompt §1 "separate planned and actual execution records", without duplicating rows. |
| U6 | The phone uploads each local transaction with one `apply_changes(p_ops)` call (security invoker, whitelist of tables, so RLS and triggers apply as before). Route rules are checked at commit, so a reorder or swap uploads as a whole. Falls back to row-by-row if the function is missing | Offline multi-row plan edits must not fail half-way. |
| U7 | Handovers no longer ask for receiver name, signatures or store stamp. They keep from/to place, parties, lines with condition, notes, and **supporting documents** (`handover_documents`: PDF/JPEG/PNG in the `documents` bucket under `<job>/handovers/<handover>/`). When the engineer receives into the company vehicle, the receiver is their profile, and custody shows that name | Prompt §2; user answer "Any supporting document". |
| U8 | Old handovers' signatures, stamps and receiver names are **hidden** in phone and web, not deleted (columns and files kept) | User answered "remove"; deletion is irreversible, so only on explicit confirmation. |
| U9 | Receiving slips: generated from the job, shared with any app; the signed/stamped photo or PDF is uploaded as a signed copy, kept separate from the generated PDF. A slip records the job, its place and — drop slips, and pickup slips once the handover leaving that place exists — the handover. Additional Notes are optional for every slip kind and the section is left out when empty. Slips print "Service Engineer: name" above FOR TITAN EYE PLUS | Prompt §3–5. |
| U10 | Technician details: a job an engineer creates gets them as creator and responsible engineer (shown on the form with their ID — profiles have no staff code, so the ID is the first 8 characters of their profile id). An admin-created job records the admin as creator and the chosen engineer as assignee. `assignment_engineer_changes` (written by trigger, backfilled from the audit log) keeps every change of responsible engineer; phone and web show it | Prompt §5. |

## Equipment asset tags (2026-12-17)

| # | Decision | Why |
|---|---|---|
| E4 | Optional **asset tag / serial** (`equipment.label`, until now unused) can be typed when editing or registering. Engineers may change only the tag of an equipment record (trigger `equipment_guard_engineer`, 42501 otherwise); admins anything. Tags are not unique in the database, so offline uploads cannot fail on them — the app warns about repeats. A typed tag stops the B / C flow from silently reusing a record that has a different tag | User answer "Also add a label field". |

## Later (not Phase 1)

- App should prompt for a Junction Box when a Phoropter is selected (`equipment_catalog.paired_with_code`).
- Assignment-level "review" step for management (e.g. `reviewed_at`), if a separate sign-off is wanted after the engineer completes.
- Storage object paths could be namespaced by assignment id and checked in storage policies.
- Photos taken on another phone show as "On server"; viewing them needs a signed-URL download (Phase 3/5).
- Production: HTTPS endpoints, release signing, app distribution (EAS or sideload), PowerSync hosting (P2).
- Profiles have no staff/employee code; the engineer "ID" shown is derived from the profile id (U10). Add a `staff_code` column if a real employee number is wanted.
- Admin screen to edit locations (store addresses) — slips print whatever address is stored.
- Receiving slips are generated on the phone only; the web shows and verifies them.
- Saved stores have no map coordinates yet; a pin can be set on a stop. An admin "edit locations" screen would let stores get permanent coordinates.
- More than 12 stops: markers 13+ use the plain pin (titles still numbered).

- Consider Supabase's experimental parallel local stack (`SUPABASE_EXPERIMENTAL_STACK=1`) — needs re-init of `supabase/config.jsonc`; not adopted without your say-so.
