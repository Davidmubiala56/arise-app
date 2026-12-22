-- Private Stripe subscription state. Existing workspaces retain beta access.
create table arise_private.billing_settings (
  singleton boolean primary key default true check(singleton), enforce_plans boolean not null default false
);
alter table arise_private.billing_settings enable row level security;
revoke all on arise_private.billing_settings from public, anon, authenticated;
insert into arise_private.billing_settings(singleton,enforce_plans) values(true,false);

create table arise_private.billing_accounts (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','pro','team','legacy')),
  status text not null default 'free',
  stripe_customer text unique,
  stripe_subscription text unique,
  checkout_nonce uuid,
  checkout_plan text,
  checkout_expires bigint,
  updated_at timestamptz not null default now()
);
alter table arise_private.billing_accounts enable row level security;
revoke all on arise_private.billing_accounts from public, anon, authenticated;
insert into arise_private.billing_accounts(organization_id,plan,status)
  select id,'legacy','beta' from public.organizations;

create table arise_private.billing_events (
  event_id text primary key, received_at timestamptz not null default now()
);
alter table arise_private.billing_events enable row level security;
revoke all on arise_private.billing_events from public, anon, authenticated;

create function arise_private.billing_access(org uuid, feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is not null and arise_private.team_role(org) is null then false
    when not coalesce((select enforce_plans from arise_private.billing_settings where singleton),false) then true
    else coalesce((select case
    when b.plan='legacy' then true
    when b.status in ('active','trialing') and b.plan='team' then true
    when b.status in ('active','trialing') and b.plan='pro' then feature in ('calendar','reminders')
    else false end from arise_private.billing_accounts b where b.organization_id=org),false) end;
$$;
revoke all on function arise_private.billing_access(uuid,text) from public, anon, authenticated;
grant execute on function arise_private.billing_access(uuid,text) to authenticated;

create function arise_private.billing_status(org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if coalesce(arise_private.team_role(org),'') <> 'owner' then raise exception 'Permission denied'; end if;
  select jsonb_build_object('plan',plan,'status',status,'has_customer',stripe_customer is not null)
    into result from arise_private.billing_accounts where organization_id=org;
  return coalesce(result,'{"plan":"free","status":"free","has_customer":false}'::jsonb);
end $$;

create function arise_private.check_reminder_plan() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_enabled and not arise_private.billing_access(new.organization_id,'reminders') then
    raise exception 'Pro or Team plan required'; end if;
  return new;
end $$;
revoke all on function arise_private.check_reminder_plan() from public, anon, authenticated;
create trigger arise_reminder_plan before insert or update on public.reminder_preferences
  for each row execute function arise_private.check_reminder_plan();

create or replace function arise_private.read_calendar_feed(feed_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name',o.name,'scope',f.scope,'items',coalesce((
    select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'deadline',c.deadline,
      'priority',c.priority,'updated_at',c.updated_at) order by c.deadline,c.id)
    from public.commitments c where c.organization_id=f.organization_id and not c.fulfilled
      and (f.scope='workspace' or c.assigned_to=f.user_id)
  ),'[]'::jsonb))
  from arise_private.calendar_feeds f join public.organizations o on o.id=f.organization_id
  join public.organization_members m on m.organization_id=f.organization_id and m.user_id=f.user_id
  where f.token=feed_token and arise_private.billing_access(f.organization_id,'calendar');
$$;
revoke all on function arise_private.billing_status(uuid) from public, anon, authenticated;
grant execute on function arise_private.billing_status(uuid) to authenticated;
create function public.arise_billing_status(org uuid) returns jsonb language sql set search_path = '' as $$
  select arise_private.billing_status(org);
$$;
revoke all on function public.arise_billing_status(uuid) from public, anon, authenticated;
grant execute on function public.arise_billing_status(uuid) to authenticated;

-- Service-only operations. The Edge Function validates the owner before reserving.
create function public.arise_billing_reserve(org uuid, requested_plan text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b arise_private.billing_accounts%rowtype; stamp bigint := floor(extract(epoch from now()));
begin
  if requested_plan not in ('pro','team') or requested_plan is null then raise exception 'Invalid plan'; end if;
  insert into arise_private.billing_accounts(organization_id) values(org) on conflict do nothing;
  select * into b from arise_private.billing_accounts where organization_id=org for update;
  if b.plan='legacy' or b.status not in ('free','canceled','incomplete_expired') then
    raise exception 'Subscription already exists';
  end if;
  if b.checkout_expires is null or b.checkout_expires <= stamp+1800 then
    update arise_private.billing_accounts set checkout_nonce=gen_random_uuid(), checkout_plan=requested_plan,
      checkout_expires=stamp+7200, updated_at=now() where organization_id=org returning * into b;
  elsif b.checkout_plan <> requested_plan then
    raise exception 'Another checkout is pending';
  end if;
  return jsonb_build_object('customer',b.stripe_customer,'nonce',b.checkout_nonce,'expires',b.checkout_expires);
end $$;

create function public.arise_billing_customer(org uuid, customer_id text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare result text;
begin
  if customer_id is not null then
    if customer_id !~ '^cus_[A-Za-z0-9]+$' then raise exception 'Invalid customer'; end if;
    update arise_private.billing_accounts set stripe_customer=coalesce(stripe_customer,customer_id), updated_at=now()
      where organization_id=org;
  end if;
  select stripe_customer into result from arise_private.billing_accounts where organization_id=org;
  return result;
end $$;

create function public.arise_billing_event(event_id text, org uuid, customer_id text, subscription_id text,
  subscription_status text, subscription_plan text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b arise_private.billing_accounts%rowtype; inserted text;
begin
  if subscription_plan not in ('pro','team') or subscription_plan is null or
     subscription_status not in ('active','trialing','past_due','unpaid','canceled','incomplete','incomplete_expired','paused')
     or subscription_status is null then raise exception 'Invalid subscription'; end if;
  select * into b from arise_private.billing_accounts where organization_id=org for update;
  if not found or b.stripe_customer is distinct from customer_id or b.plan='legacy' then
    raise exception 'Unknown customer';
  end if;
  insert into arise_private.billing_events values(event_id,now()) on conflict do nothing returning billing_events.event_id into inserted;
  if inserted is null then return false; end if;
  if b.stripe_subscription is not null and b.stripe_subscription <> subscription_id
    and b.status not in ('free','canceled','incomplete_expired') then return false; end if;
  update arise_private.billing_accounts set stripe_subscription=subscription_id, status=subscription_status,
    plan=case when subscription_status in ('active','trialing') then subscription_plan else 'free' end,
    checkout_nonce=null, checkout_plan=null, checkout_expires=null, updated_at=now() where organization_id=org;
  return true;
end $$;
revoke all on function public.arise_billing_reserve(uuid,text), public.arise_billing_customer(uuid,text),
  public.arise_billing_event(text,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.arise_billing_reserve(uuid,text), public.arise_billing_customer(uuid,text),
  public.arise_billing_event(text,uuid,text,text,text,text) to service_role;

-- Enforce paid features at the database boundary. Existing beta workspaces are grandfathered.
create or replace function public.arise_create_invite(org uuid, address text, invite_role text) returns text
language plpgsql set search_path = '' as $$
begin
  if not arise_private.billing_access(org,'team') then raise exception 'Team plan required'; end if;
  return arise_private.create_invite(org,address,invite_role);
end $$;
create or replace function public.arise_calendar_link(org uuid, operation text, requested_scope text default 'mine') returns jsonb
language plpgsql set search_path = '' as $$
begin
  if operation in ('create','rotate') and not arise_private.billing_access(org,'calendar') then
    raise exception 'Pro or Team plan required'; end if;
  return arise_private.manage_calendar_feed(org,operation,requested_scope);
end $$;

create or replace function public.arise_reminder_batch()
returns table(user_id uuid, organization_id uuid, email text, workspace_name text, items jsonb)
language sql security definer set search_path = '' as $$
  select p.user_id, p.organization_id, u.email::text, o.name::text, d.items
  from public.reminder_preferences p
  join auth.users u on u.id=p.user_id and u.email_confirmed_at is not null and u.deleted_at is null
  join public.organizations o on o.id=p.organization_id
  join public.organization_members m on m.organization_id=p.organization_id and m.user_id=p.user_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object('title',c.title,'deadline',c.deadline,
      'customer',c.customer_name) order by c.deadline) as items
    from public.commitments c where c.organization_id=p.organization_id and not c.fulfilled
      and c.deadline <= ((now() at time zone 'UTC')::date + 3)
  ) d
  where p.email_enabled and u.email is not null and d.items is not null
    and arise_private.billing_access(p.organization_id,'reminders');
$$;
