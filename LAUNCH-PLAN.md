# Launch and revenue plan

## Release gates

1. Keep the current release in a limited beta while testing permissions with separate accounts and workspaces.
2. Verify database backups and perform a restore into an isolated project. Confirm recovery objectives and record the result.
3. Configure authentication CAPTCHA and rate limits in Supabase. Confirm SMTP delivery, domain authentication, and abuse handling.
4. Set up alert recipients for uptime and application errors. Review logs regularly and rehearse incident response.
5. Review the privacy notice and prepare final terms with the business owner and qualified counsel for the intended markets.
6. Run load tests against a separate staging project. Review database indexes, pagination, email quotas, and function limits.
7. Invite a small group of businesses, collect feedback, and expand gradually.

## Security review status

Workspace isolation and commitment identity checks passed in staging. Stripe sandbox checkout, portal creation, cancellation, and webhook processing were verified. Production checkout and plan enforcement remain disabled.

Production CAPTCHA is currently off. Integrate the chosen CAPTCHA provider's public site key and pass tokens for sign-up, sign-in, and password resets before enabling Supabase CAPTCHA. Review the localhost redirect allowance before public launch. Rotate the previously exposed live Stripe webhook signing secret and update the production Edge Function secret privately.

The repository includes CI checks and a scheduled public-site health check. GitHub Actions must be enabled, and repository notification settings determine who receives failure alerts.

## Monetization hypotheses

Start by interviewing small service businesses about missed follow-ups. Test willingness to pay before introducing charges.

| Proposed tier | Example monthly price | Proposed scope |
| --- | --- | --- |
| Free | $0 | One user, limited active commitments, basic reminders |
| Pro | $9 per workspace | Individual business use, calendar subscriptions and email reminders |
| Team | $29 per workspace | Several seats, invitations, assignments and activity history |

These are experiments in USD, not live prices. Define seat and commitment limits after measuring support and infrastructure costs. Keep existing beta users informed before introducing restrictions.

## Payment implementation

Choose a provider after confirming the business registration and payout country. Check availability, currency, recurring payment support, fees, taxes, refunds, and international payment eligibility. Stripe and regional providers have different country coverage.

Before charging, implement hosted checkout, signed and idempotent webhooks, server-enforced workspace entitlements, cancellation and billing management, failed-payment handling, invoices, and refund support. Never accept card details in A.R.I.S.E. forms. Start in the provider's test environment. Confirm tax and consumer obligations with a qualified adviser.

## Account deletion operations

Requests appear in `arise_private.account_deletion_requests` for the project administrator. Review requests regularly. Confirm identity through the authenticated account, review owned workspaces and shared commitments, agree on ownership transfer or retention, and document the outcome. Account deletion requires a deliberate administrative procedure. Do not delete an owner without reviewing cascading relationships. Set a retention policy and a responsible support contact before wider release.
