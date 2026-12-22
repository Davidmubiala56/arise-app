-- Record commitment activity from this point onward.
create table public.commitment_activity (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  commitment_id uuid not null,
  commitment_title text not null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('created','updated','assigned','completed','reopened','deleted')),
  changed_fields text[] not null default '{}',
  assignee_id uuid,
  occurred_at timestamptz not null default now()
);
create index commitment_activity_workspace_time on public.commitment_activity(organization_id, occurred_at desc, id desc);
create index commitment_activity_commitment_time on public.commitment_activity(organization_id, commitment_id, occurred_at desc, id desc);
alter table public.commitment_activity enable row level security;
revoke all on public.commitment_activity from public, anon, authenticated;
grant select on public.commitment_activity to authenticated;
create policy workspace_activity_read on public.commitment_activity for select to authenticated
  using (public.arise_is_org_member(organization_id));

create function arise_private.record_commitment_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare fields text[];
begin
  if tg_op='DELETE' then
    -- An organization cascade removes its history along with the workspace.
    if exists(select 1 from public.organizations o where o.id=old.organization_id) then
      insert into public.commitment_activity(organization_id,commitment_id,commitment_title,actor_id,action)
      values(old.organization_id,old.id,old.title,auth.uid(),'deleted');
    end if;
    return old;
  elsif tg_op='INSERT' then
    insert into public.commitment_activity(organization_id,commitment_id,commitment_title,actor_id,action,assignee_id)
    values(new.organization_id,new.id,new.title,auth.uid(),'created',new.assigned_to);
    return new;
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.commitment_activity(organization_id,commitment_id,commitment_title,actor_id,action,assignee_id)
    values(new.organization_id,new.id,new.title,auth.uid(),'assigned',new.assigned_to);
  end if;
  if new.fulfilled is distinct from old.fulfilled then
    insert into public.commitment_activity(organization_id,commitment_id,commitment_title,actor_id,action)
    values(new.organization_id,new.id,new.title,auth.uid(),case when new.fulfilled then 'completed' else 'reopened' end);
  end if;
  select array(select k from unnest(array['title','customer_name','deadline','priority','next_step','notes']) as k
    where (to_jsonb(new)->k) is distinct from (to_jsonb(old)->k)) into fields;
  if cardinality(fields)>0 then
    insert into public.commitment_activity(organization_id,commitment_id,commitment_title,actor_id,action,changed_fields)
    values(new.organization_id,new.id,new.title,auth.uid(),'updated',fields);
  end if;
  return new;
end $$;
revoke all on function arise_private.record_commitment_activity() from public, anon, authenticated;
create trigger arise_commitment_activity after insert or update or delete on public.commitments
  for each row execute function arise_private.record_commitment_activity();
