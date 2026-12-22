# Stripe billing

The A.R.I.S.E. billing integration supports hosted subscription checkout, a customer portal, signed subscription webhooks, and owner-only billing controls. It is **disabled by default**. Pro is $9 USD/month and Team is $29 USD/month per workspace.

## Configuration

Use a separate Supabase staging project and Stripe sandbox for end-to-end tests. Never mix test and live Stripe customers in the same database. The deployed return URLs currently point to `https://ariseflow.org/`, so use the Stripe CLI or a staging-specific deployment for checkout testing.

Set these Supabase Edge Function secrets privately. Never commit secret keys or paste them into chat.

| Name | Value |
| --- | --- |
| `STRIPE_MODE` | `live` for production, `test` for isolated staging |
| `STRIPE_SECRET_KEY` | Matching Stripe secret or restricted key (`sk_live_…`, `sk_test_…`, `rk_live_…`, or `rk_test_…`) with the permissions required by billing |
| `STRIPE_WEBHOOK_SECRET` | Signing secret (`whsec_…`) for this endpoint and mode |
| `STRIPE_PRICE_PRO` | Matching recurring price ID for Pro, optional for the configured live catalog |
| `STRIPE_PRICE_TEAM` | Matching recurring price ID for Team, optional for the configured live catalog |
| `STRIPE_BILLING_ENABLED` | `false` until testing and launch approval, then `true` |

In Stripe Workbench, create a webhook destination for `https://elwmtxepgqanjrpgaouq.supabase.co/functions/v1/arise-billing` using snapshot events `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`. Use the endpoint's signing secret. Configure the Stripe customer portal to allow cancellation at the end of the billing period and payment method updates. Avoid enabling arbitrary plan changes unless the two approved prices are explicitly configured.

The checkout endpoint validates workspace ownership and verifies the price amount, currency, interval and mode against Stripe. Webhooks verify the raw-body signature and read the current subscription from Stripe. Stripe customer and subscription IDs remain in the private database schema.

## Launch

1. Test successful checkout, cancellation, failed payment, duplicate webhooks, portal access and unauthorized requests in staging. Configure taxes and legal terms with an adviser before taking payments.
2. Configure production credentials and webhook privately. Verify Stripe delivery and portal access. Keep checkout disabled until ready.
3. The migration preserves existing beta workspaces as `legacy`. Plan enforcement is initially off. When ready to launch, review any workspaces created during beta and grandfather them if appropriate, then set `arise_private.billing_settings.enforce_plans` to true through an administrative SQL session. Enable checkout with `STRIPE_BILLING_ENABLED=true` only after the checks pass.
4. With enforcement on, calendar subscriptions and email reminders require Pro or Team, and new invitations require Team. Existing beta workspaces retain full access. Existing members are not automatically removed on cancellation. Free commitment limits and seat limits are not implemented.

Payment failures remove paid feature access when Stripe reports `past_due` or `unpaid`. A canceled subscription retains access only while Stripe reports it active. Monitor webhook delivery failures and reconcile subscriptions before broad launch.
