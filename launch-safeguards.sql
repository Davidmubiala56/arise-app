-- Apply after the team, activity, and calendar setup scripts.
create table arise_private.account_deletion_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','processing','completed'))
);
alter table arise_private.account_deletion_requests enable row level security;
revoke all on arise_private.account_deletion_requests from public, anon, authenticated;

create function arise_private.account_deletion_request(operation text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'Sign in first'; end if;
  if operation='request' then
    insert into arise_private.account_deletion_requests(user_id) values(actor) on conflict do nothing;
  elsif operation='cancel' then
    delete from arise_private.account_deletion_requests where user_id=actor and status='pending';
  elsif operation<>'status' or operation is null then
    raise exception 'Invalid operation';
  end if;
  select jsonb_build_object('status',status,'requested_at',requested_at) into result
    from arise_private.account_deletion_requests where user_id=actor;
  return result;
end $$;
revoke all on function arise_private.account_deletion_request(text) from public, anon;
grant execute on function arise_private.account_deletion_request(text) to authenticated;
create function public.arise_account_deletion_request(operation text)
returns jsonb language sql set search_path = '' as $$
  select arise_private.account_deletion_request(operation);
$$;
revoke all on function public.arise_account_deletion_request(text) from public, anon;
grant execute on function public.arise_account_deletion_request(text) to authenticated;

-- Limit invitation creation even when a workspace manager calls the API directly.
create function arise_private.limit_team_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text, 0));
  if (select count(*) from public.team_invitations i where i.organization_id=new.organization_id
      and i.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Invitation limit reached. Try again in an hour.';
  end if;
  return new;
end $$;
revoke all on function arise_private.limit_team_invites() from public, anon, authenticated;
create trigger arise_limit_team_invites before insert on public.team_invitations
  for each row execute function arise_private.limit_team_invites();
create index if not exists team_invitations_rate_window on public.team_invitations(organization_id,created_at);

-- Cover the foreign keys reported by the database advisor.
create index if not exists commitment_activity_actor_idx on public.commitment_activity(actor_id);
create index if not exists commitments_assigned_user_idx on public.commitments(assigned_to);
create index if not exists reminder_deliveries_org_idx on public.reminder_deliveries(organization_id);
create index if not exists reminder_preferences_org_idx on public.reminder_preferences(organization_id);
create index if not exists team_invitations_inviter_idx on public.team_invitations(invited_by);
