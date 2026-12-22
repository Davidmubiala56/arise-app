-- Team management for A.R.I.S.E. Run as the database owner.
create schema if not exists arise_private;
revoke all on schema arise_private from public, anon;
grant usage on schema arise_private to authenticated;

update public.organization_members m set role = 'owner'
from public.organizations o where o.id = m.organization_id and o.created_by = m.user_id;
update public.organization_members m set role = 'member'
from public.organizations o where o.id = m.organization_id and o.created_by <> m.user_id
  and m.role not in ('admin', 'member');
alter table public.organization_members add constraint arise_member_role
  check (role in ('owner','admin','member'));
alter table public.commitments add column if not exists assigned_to uuid references auth.users(id) on delete set null;
create index if not exists arise_commitments_assignee on public.commitments(organization_id, assigned_to);

create table public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','member')),
  token text not null unique default (gen_random_uuid()::text || gen_random_uuid()::text),
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.team_invitations enable row level security;
revoke all on public.team_invitations from public, anon, authenticated;
create unique index team_invitation_pending on public.team_invitations(organization_id, lower(email))
  where accepted_at is null and revoked_at is null;

create function arise_private.team_role(org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.organization_members m
  where m.organization_id = org and m.user_id = (select auth.uid());
$$;
revoke all on function arise_private.team_role(uuid) from public, anon;
grant execute on function arise_private.team_role(uuid) to authenticated;

-- Prevent a creator from granting an arbitrary role via the old insert policy.
alter policy "Organization creator can add own membership" on public.organization_members
  with check (user_id = (select auth.uid()) and role = 'owner' and exists (
    select 1 from public.organizations o where o.id = organization_id and o.created_by = (select auth.uid())
  ));

create function arise_private.create_invite(org uuid, address text, invite_role text)
returns text language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); actor_role text; normalized text := lower(trim(address)); result text;
begin
  actor_role := arise_private.team_role(org);
  if actor is null or actor_role is null or actor_role not in ('owner','admin')
    or invite_role not in ('admin','member') or (invite_role = 'admin' and actor_role <> 'owner') then
    raise exception 'Permission denied';
  end if;
  if normalized is null or length(normalized) > 254 or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  if exists (select 1 from public.organization_members m join auth.users u on u.id=m.user_id
    where m.organization_id=org and lower(u.email)=normalized) then
    raise exception 'This person is already a team member';
  end if;
  update public.team_invitations set revoked_at=now()
    where organization_id=org and lower(email)=normalized and accepted_at is null and revoked_at is null;
  insert into public.team_invitations(organization_id,email,role,invited_by)
    values(org,normalized,invite_role,actor) returning token into result;
  return result;
end $$;

create function arise_private.invite_details(invite_token text)
returns table(email text, workspace_name text, role text)
language sql stable security definer set search_path = '' as $$
  select i.email, o.name, i.role from public.team_invitations i
  join public.organizations o on o.id=i.organization_id
  where i.token=invite_token and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()
    and arise_private.team_role(i.organization_id) in ('owner','admin');
$$;

create function arise_private.accept_invite(invite_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); verified_email text; inv public.team_invitations%rowtype;
begin
  if actor is null then raise exception 'Sign in first'; end if;
  select lower(u.email) into verified_email from auth.users u
    where u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null;
  select * into inv from public.team_invitations i where i.token=invite_token for update;
  if not found or verified_email is null or inv.email <> verified_email or inv.revoked_at is not null
    or inv.accepted_at is not null or inv.expires_at <= now() then
    raise exception 'Invitation is invalid, expired, or belongs to another email';
  end if;
  insert into public.organization_members(organization_id,user_id,role)
    values(inv.organization_id,actor,inv.role) on conflict (organization_id,user_id) do nothing;
  update public.team_invitations set accepted_at=now() where id=inv.id;
  return inv.organization_id;
end $$;

create function arise_private.my_workspaces()
returns table(id uuid, name text, role text)
language sql stable security definer set search_path = '' as $$
  select o.id,o.name,m.role from public.organization_members m join public.organizations o on o.id=m.organization_id
  where m.user_id=(select auth.uid()) order by o.name;
$$;

create function arise_private.team_members(org uuid)
returns table(user_id uuid, email text, role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if arise_private.team_role(org) is null then raise exception 'Permission denied'; end if;
  return query select m.user_id, u.email::text, m.role from public.organization_members m
    join auth.users u on u.id=m.user_id where m.organization_id=org order by m.created_at;
end $$;

create function arise_private.pending_invites(org uuid)
returns table(id uuid, email text, role text, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(arise_private.team_role(org),'') not in ('owner','admin') then raise exception 'Permission denied'; end if;
  return query select i.id,i.email,i.role,i.expires_at from public.team_invitations i
    where i.organization_id=org and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()
    order by i.created_at desc;
end $$;

create function arise_private.revoke_invite(org uuid, invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(arise_private.team_role(org),'') not in ('owner','admin') then raise exception 'Permission denied'; end if;
  update public.team_invitations set revoked_at=now() where organization_id=org and id=invite_id
    and accepted_at is null and revoked_at is null;
end $$;

create function arise_private.manage_member(org uuid, member_id uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(arise_private.team_role(org),'') <> 'owner' or member_id=auth.uid() or
    not exists (select 1 from public.organizations o where o.id=org and o.created_by<>member_id)
    then raise exception 'Permission denied'; end if;
  if new_role is null then
    update public.commitments set assigned_to=null where organization_id=org and assigned_to=member_id;
    delete from public.organization_members where organization_id=org and user_id=member_id;
  elsif new_role in ('admin','member') then
    update public.organization_members set role=new_role where organization_id=org and user_id=member_id;
  else raise exception 'Invalid role'; end if;
end $$;

create function arise_private.validate_assignee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and (new.organization_id<>old.organization_id or new.user_id<>old.user_id) then
    raise exception 'Commitment ownership cannot be changed';
  end if;
  if new.assigned_to is not null and not exists (select 1 from public.organization_members m
    where m.organization_id=new.organization_id and m.user_id=new.assigned_to) then
    raise exception 'Assignee must be a workspace member';
  end if;
  return new;
end $$;
create trigger arise_validate_assignee before insert or update on public.commitments
  for each row execute function arise_private.validate_assignee();

-- Only authenticated callers can use the checked operations. The public wrappers
-- run with caller privileges; privileged implementations stay outside the API schema.
revoke all on all functions in schema arise_private from public, anon;
grant execute on function arise_private.team_role(uuid), arise_private.create_invite(uuid,text,text),
  arise_private.invite_details(text), arise_private.accept_invite(text), arise_private.my_workspaces(),
  arise_private.team_members(uuid), arise_private.pending_invites(uuid), arise_private.revoke_invite(uuid,uuid),
  arise_private.manage_member(uuid,uuid,text) to authenticated;
create function public.arise_create_invite(org uuid, address text, invite_role text) returns text
language sql set search_path = '' as $$ select arise_private.create_invite(org,address,invite_role) $$;
create function public.arise_invite_details(invite_token text)
returns table(email text, workspace_name text, role text)
language sql set search_path = '' as $$ select * from arise_private.invite_details(invite_token) $$;
create function public.arise_accept_invite(invite_token text) returns uuid
language sql set search_path = '' as $$ select arise_private.accept_invite(invite_token) $$;
create function public.arise_my_workspaces() returns table(id uuid,name text,role text)
language sql set search_path = '' as $$ select * from arise_private.my_workspaces() $$;
create function public.arise_team_members(org uuid) returns table(user_id uuid,email text,role text)
language sql set search_path = '' as $$ select * from arise_private.team_members(org) $$;
create function public.arise_pending_invites(org uuid) returns table(id uuid,email text,role text,expires_at timestamptz)
language sql set search_path = '' as $$ select * from arise_private.pending_invites(org) $$;
create function public.arise_revoke_invite(org uuid, invite_id uuid) returns void
language sql set search_path = '' as $$ select arise_private.revoke_invite(org,invite_id) $$;
create function public.arise_manage_member(org uuid, member_id uuid, new_role text) returns void
language sql set search_path = '' as $$ select arise_private.manage_member(org,member_id,new_role) $$;
revoke all on function public.arise_create_invite(uuid,text,text), public.arise_invite_details(text),
  public.arise_accept_invite(text), public.arise_my_workspaces(), public.arise_team_members(uuid),
  public.arise_pending_invites(uuid), public.arise_revoke_invite(uuid,uuid),
  public.arise_manage_member(uuid,uuid,text) from public, anon;
grant execute on function public.arise_create_invite(uuid,text,text), public.arise_invite_details(text),
  public.arise_accept_invite(text), public.arise_my_workspaces(), public.arise_team_members(uuid),
  public.arise_pending_invites(uuid), public.arise_revoke_invite(uuid,uuid),
  public.arise_manage_member(uuid,uuid,text) to authenticated;
