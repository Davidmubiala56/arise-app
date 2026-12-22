create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('arise-deadline-reminders', '15 * * * *', $job$
  select net.http_post(
    url := 'https://elwmtxepgqanjrpgaouq.supabase.co/functions/v1/arise-deadline-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-arise-cron-secret', (select decrypted_secret from vault.decrypted_secrets
        where name = 'arise_reminder_cron_secret' limit 1)),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
$job$);
