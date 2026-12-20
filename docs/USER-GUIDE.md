# Titan Eye+ Service: how to install and use

There is no server. Each phone (and the office PC's browser) keeps its own
jobs. Jobs move between people as **job files** sent on WhatsApp, Gmail,
Drive or Quick Share.

## 1. Install

| Who | Install |
|---|---|
| Technician | `TitanEye-Technician-v1.0.0.apk` on the phone |
| Admin / Technician | `TitanEye-Admin-Technician-v1.0.0.apk` on the phone |
| Admin | `TitanEye-Admin-v1.0.0.apk` on the phone, and/or the website on the PC |

**Phone:** open the APK file you received → if asked, allow
"Install unknown apps" for that app (WhatsApp, Files…) → **Install**.
If an older test version of "Titan Eye+" is on the phone, uninstall it first.

**PC (Admin):** open **https://titan-eye-admin.titan-eye-service.workers.dev/**
in Chrome or Edge. Bookmark it. Use the same browser every time; the jobs
are stored in that browser. **Never clear this site's data or cookies.**

Sign in with your own ID and password (the app works offline after that).

## 2. Daily work

- **New service job:** anyone can create one. Only Admin and
  Admin/Technician can assign a job to another engineer.
- Work through the job as usual: checklist, photos, handovers, signatures,
  receiving slips. Everything saves on the device immediately.

## 3. Sending and receiving jobs

Home screen → **Send & receive jobs**.

**Send:** tick the jobs (or **Select not sent**) → **Send** → choose WhatsApp,
Gmail, Drive or Quick Share. On the PC the file is downloaded; attach it in
WhatsApp Web or email. Photos, signatures and slips are inside the file.

**Receive:** save the job file you got → **Open a job file** → check the
preview → **Import**.

- A job you already have is only updated where the file has **newer** work.
  Nothing on your device is deleted, and opening the same file twice is safe.
- Labels on each job: *Not sent yet*, *Sent*, *Received*, *Changed since…*
  The home screen shows how many jobs are not sent yet.

Send your jobs **at the end of every day**. Until a job is sent, it exists
only on that one device.

## 4. Good habits

- Keep the phone's date and time on **automatic** (newer work wins by time).
- If a phone is lost or reset, its unsent jobs are lost: send daily.
- Forgot a password? The admin sets a new one, and that app is rebuilt and
  reinstalled.

## 5. For the person who builds the apps

- Release key: `~/titan-eye-release-key/` (keystore + `signing.properties`).
  **Keep a backup copy somewhere safe.** Without it the installed apps can
  never be updated.
- Change a login: `npm run profile:set`
- Build the three APKs: `npm run build:apks` → `dist/apk/`
- Update the website: `npm run deploy:web` (logged in with `npx wrangler login`)
- To update the apps, raise `version` and `android.versionCode` in `app.json`,
  rebuild, and install the new APK over the old one (data is kept).
