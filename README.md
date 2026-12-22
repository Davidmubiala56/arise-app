# A.R.I.S.E.

**Accountability · Reliability · Insight · Service · Execution**

A.R.I.S.E. is a lightweight customer follow-through workspace for small businesses. It keeps promises, due dates, priorities, customer context, and next actions together so teams can spot overdue work and deliver reliably.

## What is included

- Email/password signup and sign-in through Supabase Auth.
- A business workspace with organization-scoped records.
- Commitment creation, editing, completion, and deletion.
- Customer overview assembled from tracked commitments.
- Search, status filters, deadline sorting, urgency cues, and a summary dashboard.
- Basic completion and priority insights.
- In-app deadline reminders and optional daily email digests.
- Team invitations, workspace switching, owner/admin/member roles, and commitment assignments.
- Workspace and per-commitment activity history for creation, edits, assignments, completion, reopening, and deletion.
- Monthly deadline calendar with a selected-day agenda, overdue list, and assignment and status filters.
- Private, revocable iCalendar subscriptions for Google Calendar and Outlook.
- Account data exports, deletion requests, and privacy information.
- Automated application checks, scheduled public health checks, and limited error diagnostics.
- Responsive layout and a progressive web app manifest/service worker for installation and app-shell caching.

## Set up the database

1. Open the Supabase project connected in `supabase.js`.
2. Open **SQL Editor**, paste `supabase-setup.sql`, and run it.
3. In Supabase Auth, enable email/password. If email confirmation is enabled, confirm the signup email before signing in.
4. Serve this folder from localhost or HTTPS. For example, open it in VS Code and run a local static server/Live Server on `index.html`. PWA install and service workers require localhost or HTTPS; opening the file directly will not enable them.

The SQL creates the organization and commitment tables, indexes, `updated_at` trigger, and row-level security policies. Those policies restrict commitment access to authenticated members of the matching organization. Apply `team-setup.sql` once to enable team management.

## Configure Supabase

`supabase.js` contains the Supabase URL and browser publishable key. The publishable key is intended for client use; row-level security is the access boundary. Never replace it with a service-role/secret key. If deploying to a different Supabase project, replace both values with that project's URL and publishable key.

## Current product limits

Customers are derived from commitment records. File attachments and billing are not yet included. Calendar subscriptions are read-only. The service worker caches the app shell only. Live customer data still requires a connection.

## Launch preparation

Apply `launch-safeguards.sql` and `diagnostics-setup.sql` after the other setup scripts. Run `node --test tests/*.test.cjs` with Node 24. The SQL in `tests/security-checks.sql` verifies workspace isolation with rolled-back sample writes and requires two isolated workspaces. Run it in staging.

Apply `commitment-integrity.sql` after `team-setup.sql` to prevent changes to a commitment's identity, creator, workspace, and creation time.

## Turnstile authentication protection

Create a Cloudflare Turnstile widget for `ariseflow.org` and any other hostname that serves the app. Set its public site key in `captcha.js` as `ARISE_TURNSTILE_SITE_KEY` and deploy the frontend. Keep the secret key private in Supabase Authentication → Attack Protection, select Turnstile, and enable CAPTCHA. Test sign-up, sign-in, and password reset after enabling it. The app runs without CAPTCHA while the site key is empty, so leave the Supabase toggle off until the frontend is configured. See the [Supabase CAPTCHA guide](https://supabase.com/docs/guides/auth/auth-captcha).

The browser SDK is vendored in `vendor/` with its license. Version 2.121.0 was extracted from the official npm package after verifying its SHA-512 integrity.

See `LAUNCH-PLAN.md` for release gates, billing proposals, and account deletion operations. The account deletion button creates a request for administrative review.

## Team management

Deploy `supabase/functions/arise-send-invitation` with JWT gateway verification disabled. The function validates the caller's Supabase session and checks workspace permissions before sending through the existing `RESEND_API_KEY` secret. Owners can invite and manage admins and members. Admins can invite members. Invitations expire after seven days and require the invited, confirmed email account. Members can work on commitments in their workspace. Owners can remove members and change roles. Invitation links can also be shared securely if email fails.

## Activity history

Apply `activity-setup.sql` after `team-setup.sql`. Database triggers record future commitment changes. Workspace members can read their own workspace's history and cannot modify it through the app API. Edit records list changed field names without storing note contents. Existing changes are not backfilled.

## Calendar subscriptions

Apply `calendar-sync-setup.sql` and deploy `supabase/functions/arise-calendar-feed` with JWT verification disabled. The feed authenticates using a private, unguessable subscription token and checks current workspace membership. Users create, replace, and revoke their own links in Calendar → Google / Outlook. Open commitments are included by default only when assigned to the user. An explicit workspace option includes all open commitments. Changing scope replaces the link.

Subscriptions are read-only. Google and Outlook decide when to refresh. Editing events in those calendars does not change A.R.I.S.E. Treat the URL as a secret and revoke it if shared accidentally.

## Deadline email reminders

Apply `reminders-setup.sql`, deploy `supabase/functions/arise-deadline-reminders` with JWT verification disabled, then apply `reminders-schedule.sql` for the configured project. The function authenticates scheduled requests with a secret stored in Supabase Vault. Set `RESEND_API_KEY` in Supabase Edge Function secrets using a sending key restricted to `ariseflow.org`. Never put this key in client files or Git.

Each member can opt in under Reminders. The hourly schedule sends at most one digest per workspace per UTC day, starting at 08:00 UTC, when open commitments are overdue or due within three days. Failed sends are retried on later hourly runs. No email is sent before the key is configured or without opt-in.
