-- A.R.I.S.E. database setup for Supabase SQL Editor.
-- Run once for a new project. The browser client is intentionally limited by RLS.

create extension if not exists pgcrypto;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 160),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 180),
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  deadline date not null,
  priority text not null default 'Medium' check (priority in ('High','Medium','Low')),
  fulfilled boolean not null default false,
  next_step text check (next_step is null or char_length(next_step) <= 180),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Keep this setup usable as an upgrade over the original FlowPilot tables too.
alter table public.organizations add column if not exists created_by uuid references auth.users(id) on delete cascade;
alter table public.commitments add column if not exists next_step text;
alter table public.commitments add column if not exists notes text;
alter table public.commitments add column if not exists created_at timestamptz not null default now();
alter table public.commitments add column if not exists updated_at timestamptz not null default now();
alter table public.organizations alter column created_by set default auth.uid();
alter table public.commitments alter column user_id set default auth.uid();

create index if not exists commitments_org_deadline_idx on public.commitments (organization_id, deadline);
create index if not exists commitments_user_id_idx on public.commitments (user_id);
create index if not exists organization_members_user_idx on public.organization_members (user_id);
create unique index if not exists organization_members_organization_id_user_id_key
  on public.organization_members (organization_id, user_id);
create index if not exists organizations_created_by_idx on public.organizations (created_by);

create or replace function public.arise_is_org_member(check_org uuid)
returns boolean language sql security invoker stable set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = check_org and m.user_id = (select auth.uid())
  );
$$;

-- This membership lookup is safe as the caller: organization_members exposes
-- only the caller's own membership row through RLS. Avoid SECURITY DEFINER.
revoke all on function public.arise_is_org_member(uuid) from public, anon;
grant execute on function public.arise_is_org_member(uuid) to authenticated;

-- If the optional RLS event-trigger helper exists in this project, prevent
-- browser roles from calling it directly. The event trigger remains attached.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

create or replace function public.arise_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists commitments_touch_updated_at on public.commitments;
create trigger commitments_touch_updated_at before update on public.commitments
for each row execute function public.arise_touch_updated_at();

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.commitments enable row level security;

-- Remove legacy policies from the first FlowPilot schema. In particular, the
-- old organization read policy queried organization_members directly while
-- membership inserts read organizations, which made RLS recurse.
drop policy if exists "Owners and members can view organizations" on public.organizations;
drop policy if exists "Users can create organizations" on public.organizations;
drop policy if exists "Business members can view commitments" on public.commitments;
drop policy if exists "Business members can add commitments" on public.commitments;
drop policy if exists "Business members can update commitments" on public.commitments;
drop policy if exists "Business members can delete commitments" on public.commitments;
drop policy if exists "Members can read their organizations" on public.organizations;
create policy "Members can read their organizations" on public.organizations
for select to authenticated using (created_by = (select auth.uid()) or public.arise_is_org_member(id));

drop policy if exists "Authenticated users create their own organization" on public.organizations;
create policy "Authenticated users create their own organization" on public.organizations
for insert to authenticated with check (created_by = (select auth.uid()));

drop policy if exists "Owners can update organizations" on public.organizations;
create policy "Owners can update organizations" on public.organizations
for update to authenticated
using ((select auth.uid()) = created_by)
with check ((select auth.uid()) = created_by);

-- Remove any earlier membership policies first. Older versions often checked
-- membership by querying this same table, which causes infinite RLS recursion.
do $$
declare policy_row record;
begin
  for policy_row in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'organization_members'
  loop
    execute format('drop policy %I on public.organization_members', policy_row.policyname);
  end loop;
end $$;

create policy "Users can read their own membership" on public.organization_members
for select to authenticated using (user_id = (select auth.uid()));

create policy "Organization creator can add own membership" on public.organization_members
for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.organizations o where o.id = organization_id and o.created_by = (select auth.uid())
  )
);

drop policy if exists "Business members can view commitments" on public.commitments;
drop policy if exists "Business members can add commitments" on public.commitments;
drop policy if exists "Business members can update commitments" on public.commitments;
drop policy if exists "Business members can delete commitments" on public.commitments;
drop policy if exists "Members can read commitments" on public.commitments;
create policy "Members can read commitments" on public.commitments
for select to authenticated using (public.arise_is_org_member(organization_id));

drop policy if exists "Members can add commitments" on public.commitments;
create policy "Members can add commitments" on public.commitments
for insert to authenticated with check (user_id = (select auth.uid()) and public.arise_is_org_member(organization_id));

drop policy if exists "Members can update commitments" on public.commitments;
create policy "Members can update commitments" on public.commitments
for update to authenticated using (public.arise_is_org_member(organization_id))
with check (public.arise_is_org_member(organization_id));

drop policy if exists "Members can delete commitments" on public.commitments;
create policy "Members can delete commitments" on public.commitments
for delete to authenticated using (public.arise_is_org_member(organization_id));

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.organizations, public.organization_members, public.commitments to authenticated;
