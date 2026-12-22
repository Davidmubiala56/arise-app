# Operating A.R.I.S.E.

## Health and incidents

GitHub Actions runs application checks on pushes and pull requests. The public health workflow checks the website and calendar endpoint every six hours. Enable Actions and subscribe to workflow failure notifications. Add an independent uptime service and a named responder before a wider launch.

Review Supabase logs, advisors, usage, and quotas in the dashboard. The private diagnostics table contains fixed error codes only. An administrator can inspect daily counts with:

```sql
select date_trunc('day', occurred_at) as day, code, count(*)
from arise_private.client_diagnostics
where occurred_at > now() - interval '7 days'
group by 1,2 order by 1 desc,2;
```

The daily cron job removes diagnostic records older than 30 days. Review pending deletion requests in `arise_private.account_deletion_requests` and follow the ownership review in `LAUNCH-PLAN.md`.

## Recovery drill

1. Verify the current backup schedule and retention in Supabase.
2. Restore a backup into an isolated staging project using the supported recovery workflow.
3. Check authentication, workspace isolation, commitments, and activity in staging.
4. Record the recovery time and any missing data. Keep production untouched during the drill.

## Release procedure

Run the Node checks and the staging SQL security checks before release. Verify signup, confirmation, password reset, invitation acceptance, reminder delivery, and calendar subscriptions with dedicated test accounts. Review the GitHub Pages deployment and roll back to the previous known-good commit if necessary.

Configure authentication CAPTCHA and rate limits in Supabase, verify backup recovery, and set a support contact before expanding the beta. These dashboard settings and operational ownership require an administrator.
