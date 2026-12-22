create table arise_private.client_diagnostics (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null check (code in ('window_error','unhandled_rejection')),
  occurred_at timestamptz not null default now()
);
alter table arise_private.client_diagnostics enable row level security;
revoke all on arise_private.client_diagnostics from public, anon, authenticated;
create index client_diagnostics_user_time on arise_private.client_diagnostics(user_id,occurred_at);
create index client_diagnostics_time on arise_private.client_diagnostics(occurred_at);
create function arise_private.report_diagnostic(event_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or event_code not in ('window_error','unhandled_rejection') or event_code is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 1));
  if (select count(*) from arise_private.client_diagnostics
      where user_id=actor and occurred_at>now()-interval '1 hour') >= 20 then return; end if;
  insert into arise_private.client_diagnostics(user_id,code) values(actor,event_code);
end $$;
revoke all on function arise_private.report_diagnostic(text) from public, anon;
grant execute on function arise_private.report_diagnostic(text) to authenticated;
create function public.arise_report_diagnostic(event_code text) returns void
language sql set search_path = '' as $$ select arise_private.report_diagnostic(event_code) $$;
revoke all on function public.arise_report_diagnostic(text) from public, anon;
grant execute on function public.arise_report_diagnostic(text) to authenticated;
select cron.schedule('arise-prune-client-diagnostics','23 3 * * *',
  $job$delete from arise_private.client_diagnostics where occurred_at < now()-interval '30 days'$job$);
