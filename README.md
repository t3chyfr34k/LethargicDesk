# Lethargic Desk

Your work. Your space. Your control. A local-first personal workspace by Lethargic Labs.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A modern browser with IndexedDB support

## Run on Windows

```powershell
npm install
npm run dev
```

`npm run dev` starts the app. Open the local URL printed by Vite.

The app uses IndexedDB as a responsive local cache and Supabase for authenticated workspace access and realtime cross-device sync. There is no offline sign-in path; configure Supabase before running the app for normal use. The automated browser suite uses a dedicated e2e Vite mode without real credentials.

## Build and preview

```powershell
npm run build
npm run preview
```

## Deploy to Render

This repository includes a Render Blueprint for the Node service that serves the Vite app and its authenticated profile API. In Render, create a Blueprint from the repository and set these environment variables in the service settings:

- `NEXT_PUBLIC_SUPABASE_URL`: your Supabase project URL.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the project's publishable key (legacy anon key also works).
- `MONGODB_URI`: the MongoDB connection string. Keep it server-side; the Vite build does not expose it.
- `MONGODB_DB`: optional database name override; by default the database named in `MONGODB_URI` is used.
- `ADMIN_PASSCDIIN`: a strong administrator password, stored only in the Node service environment.
- `SUPABASE_SERVICE_ROLE_KEY`: required for administrator access to all Supabase accounts and synced workspace records. Store it only in the server environment; never use a `VITE_` or `NEXT_PUBLIC_` prefix.

Only the Supabase URL and publishable key are embedded in the public browser bundle. Never expose a Supabase secret/service-role key, administrator password, or MongoDB URI in frontend variables. Username signup still uses the Supabase `username-auth` Edge Function with its server-side service-role secret. The API verifies each Supabase access token before writing contact details to MongoDB. Render uses `/health` as its liveness check.

Workspace records continue to sync through Supabase and remain cached in browser IndexedDB. Signup contact profiles are stored in MongoDB under `user_profiles`, keyed by the authenticated Supabase user ID. Configure MongoDB Atlas network access for Render's outbound connections and set an appropriately scoped database user. The local CalDAV companion and shared company membership are not hosted by this service. Verify Supabase Auth URL allowlists, RLS policies, MongoDB backups, and the deployed signup function before production use.

## Data and backups

Use the export icon in the top bar to download a versioned JSON backup. Visit **Settings → Security** to import a backup. Import validates the file before writing and merges records by ID; keep a separate backup before restoring. Browser storage can be cleared by browser settings, so export backups regularly.

## Development

```powershell
npm run test
```

## Browser tests

Install Playwright's Chromium browser once, then run the end-to-end UI suite:

```powershell
npx playwright install chromium
npm run test:e2e
```

The suite starts a local Vite server on port 4173 in an isolated e2e mode without Supabase credentials and uses isolated Chromium contexts. It exercises every enabled navigation page, workspace creation and switching, CRUD and validation paths, project checklists, attendance and timer lifecycles, attendance date edits and bulk ranges with weekday/date exclusions, preference persistence, backups, mobile navigation, and AI proposal approval using mocked provider responses. It does not prove live Supabase synchronization or every possible input/internal logic branch.

Dexie schema versions and local repositories are in `src/lib/database.ts`. Components use the repository layer for persisted data. Shared calculations and validation live in `src/lib/logic.ts`.

## Supabase live sync

1. Copy `.env.example` to `.env` and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and the server-only `MONGODB_URI`. Never add the MongoDB URI or a Supabase service-role key to a `VITE_` or `NEXT_PUBLIC_` variable.
2. In the Supabase SQL Editor, apply migrations `001` through `005` in order. MongoDB stores signup contact details; no Supabase profile migration is required for those fields.
3. Deploy `supabase/functions/username-auth` with `npx supabase functions deploy username-auth --no-verify-jwt`. Keep the service-role key in the Edge Function environment only.
4. Run `npm run dev`. New sign-ups provide name, username, mobile number, contact email, password, and password confirmation. The API verifies the Supabase session and stores contact details in MongoDB. Username remains the sign-in identifier; email verification/login is not enabled yet. After account creation, the user chooses Personal or creates a company workspace in the workspace chooser.

Row Level Security limits cloud records and files to the signed-in user. Each record is scoped by both account ID and workspace ID. Personal and each company workspace use separate IndexedDB databases; workspace metadata and pending deletion queues are also namespaced per account on the device. Signing into a different account does not show the previous account's cached data. Company workspaces are private to the account that created them; shared company membership is not enabled. Only username/password sign-in is available when Supabase is configured. Do not put service-role credentials in the browser.

## Current scope

Personal and company workspaces are selected after sign-in and can be switched from the sidebar. Each workspace uses a local cache and syncs tasks, projects, notes, knowledge articles, files, bookmarks, attendance, timers and preferences to the authenticated Supabase account. Attendance records support individual date/time edits and bulk date ranges with excluded weekdays and explicit exception dates. Company role history and start/end dates appear with calendar tenure and live daily worked time on the dashboard. The AI Assistant is available for setup with a provider and API key supplied by the user. Calendar event creation, editing, deletion and daily/weekday/weekly repetition are implemented. Third-party integration navigation and routes are temporarily hidden; their source files are retained. Social sign-in is not included.

## AI workspace access

The AI Assistant can use selected task, project, and note summaries from the active workspace. Each collection is off until selected. When you send a message, the selected data and prompt go directly to the AI provider configured by you; files, attendance, bookmarks, credentials, and other workspaces are not included. The assistant can propose creating or updating tasks and notes, completing a task, or creating a project. Each proposal is validated against the active workspace and requires your explicit **Apply** action before it is saved. The assistant has no direct database, filesystem, or general application-control access.

## Username authentication setup

Username accounts use Supabase Auth for password hashing and sessions. The app never stores or sends plaintext passwords to a database table. Supabase Auth uses an internal, non-deliverable address for its email identifier; users only enter usernames in the app.

Before username sign-up works on a Supabase project, apply the database migration and deploy the Edge Function:

```sh
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
npx supabase functions deploy username-auth --no-verify-jwt
```

The project reference is the subdomain in the Supabase project URL. The Edge Function uses the platform-provided `SUPABASE_SERVICE_ROLE_KEY` server-side. Keep it in server-side environment settings only, never in a `VITE_` or `NEXT_PUBLIC_` variable. Sign-in uses Supabase Auth directly and does not require the Edge Function. Usernames are 3–24 lowercase letters, numbers, dots, underscores, or hyphens; passwords must be 12–128 characters and include at least one letter and one number.

## Public holidays in Calendar

The Calendar loads the selected year's public holidays from the Nager.Date API, lets each signed-in account/workspace choose a country, and shades Saturdays and Sundays. Existing attendance entries marked as company holidays or leave also appear in the calendar. Country availability follows Nager.Date's supported-country list; if a country is not provided, the calendar keeps showing weekends and manually recorded company holidays. Holiday data requires an internet connection and is not copied into Supabase.

## Signup device details and administrator logs

Before account creation, the signup page tells users which technical details are collected. On successful signup the server records the request IP address and timestamp; the browser sends its detected browser name/version, operating system/version, device category, language, and timezone. These details are stored with the user's MongoDB profile and are visible only in the protected administrator console. The IP address comes from the hosting request proxy; no IP geolocation lookup or hardware fingerprint is performed.

The administrator log records API request method/route/status and duration, server start/shutdown and unhandled errors, browser exceptions, authentication outcomes, and workspace record create/update/delete activity by collection. It deliberately excludes passwords, access tokens, task titles, notes, and record payloads. MongoDB stores events in `admin_event_logs` with a 180-day TTL. If MongoDB is unavailable, the server keeps a bounded in-memory log buffer until restart; the console indicates this mode. Configure `MONGODB_URI` and `ADMIN_PASSCDIIN` in the server environment. To let the console enumerate Supabase Auth accounts and synced Supabase records, also configure `SUPABASE_SERVICE_ROLE_KEY` server-side only.
