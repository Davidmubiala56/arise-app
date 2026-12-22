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
- Responsive layout and a progressive web app manifest/service worker for installation and app-shell caching.

## Set up the database

1. Open the Supabase project connected in `supabase.js`.
2. Open **SQL Editor**, paste `supabase-setup.sql`, and run it.
3. In Supabase Auth, enable email/password. If email confirmation is enabled, confirm the signup email before signing in.
4. Serve this folder from localhost or HTTPS. For example, open it in VS Code and run a local static server/Live Server on `index.html`. PWA install and service workers require localhost or HTTPS; opening the file directly will not enable them.

The SQL creates the organization and commitment tables, indexes, `updated_at` trigger, and row-level security policies. Those policies restrict commitment access to authenticated members of the matching organization. The included frontend currently creates one owner workspace per account; team invitations and roles beyond initial ownership are not yet exposed in the UI.

## Configure Supabase

`supabase.js` contains the Supabase URL and browser publishable key. The publishable key is intended for client use; row-level security is the access boundary. Never replace it with a service-role/secret key. If deploying to a different Supabase project, replace both values with that project's URL and publishable key.

## Current product limits

This version is a working foundation, not a full CRM. Customers are derived from commitment records. Team invitations, file attachments, audit trails, billing, and external calendar integration are not yet included. The service worker caches the app shell only. Live customer data still requires a connection.

## Deadline email reminders

Apply `reminders-setup.sql`, deploy `supabase/functions/arise-deadline-reminders` with JWT verification disabled, then apply `reminders-schedule.sql` for the configured project. The function authenticates scheduled requests with a secret stored in Supabase Vault. Set `RESEND_API_KEY` in Supabase Edge Function secrets using a sending key restricted to `ariseflow.org`. Never put this key in client files or Git.

Each member can opt in under Reminders. The hourly schedule sends at most one digest per workspace per UTC day, starting at 08:00 UTC, when open commitments are overdue or due within three days. Failed sends are retried on later hourly runs. No email is sent before the key is configured or without opt-in.
