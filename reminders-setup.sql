-- Apply once to the A.R.I.S.E. Supabase project.
create table if not exists public.reminder_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email_enabled boolean not null default false,
  primary key (user_id, organization_id)
);
alter table public.reminder_preferences enable row level security;
revoke all on public.reminder_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.reminder_preferences to authenticated;
grant select on public.reminder_preferences to service_role;
create policy reminder_preferences_own on public.reminder_preferences
  for all to authenticated
  using (user_id = (select auth.uid()) and public.arise_is_org_member(organization_id))
  with check (user_id = (select auth.uid()) and public.arise_is_org_member(organization_id));

create table if not exists public.reminder_deliveries (
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  digest_date date not null,
  provider_id text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, organization_id, digest_date)
);
alter table public.reminder_deliveries enable row level security;
revoke all on public.reminder_deliveries from public, anon, authenticated;
grant select, insert, update on public.reminder_deliveries to service_role;

create or replace function public.arise_reminder_batch()
returns table(user_id uuid, organization_id uuid, email text, workspace_name text, items jsonb)
language sql security definer set search_path = '' as $$
  select p.user_id, p.organization_id, u.email::text, o.name::text, d.items
  from public.reminder_preferences p
  join auth.users u on u.id = p.user_id and u.email_confirmed_at is not null and u.deleted_at is null
  join public.organizations o on o.id = p.organization_id
  join public.organization_members m on m.organization_id = p.organization_id and m.user_id = p.user_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object('title', c.title, 'deadline', c.deadline,
      'customer', c.customer_name) order by c.deadline) as items
    from public.commitments c
    where c.organization_id = p.organization_id and not c.fulfilled
      and c.deadline <= ((now() at time zone 'UTC')::date + 3)
  ) d
  where p.email_enabled and u.email is not null and d.items is not null;
$$;
revoke all on function public.arise_reminder_batch() from public, anon, authenticated;
grant execute on function public.arise_reminder_batch() to service_role;

create or replace function public.arise_verify_reminder_secret(candidate text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets
    where name = 'arise_reminder_cron_secret' and decrypted_secret = candidate);
$$;
revoke all on function public.arise_verify_reminder_secret(text) from public, anon, authenticated;
grant execute on function public.arise_verify_reminder_secret(text) to service_role;

do $$ begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'arise_reminder_cron_secret') then
    perform vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'arise_reminder_cron_secret');
  end if;
end $$;
