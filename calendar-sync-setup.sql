-- Private, revocable iCalendar subscriptions.
create table arise_private.calendar_feeds (
  organization_id uuid not null,
  user_id uuid not null,
  token text not null unique default (gen_random_uuid()::text || gen_random_uuid()::text),
  scope text not null default 'mine' check (scope in ('mine','workspace')),
  created_at timestamptz not null default now(),
  primary key (organization_id,user_id),
  foreign key (organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
alter table arise_private.calendar_feeds enable row level security;
revoke all on arise_private.calendar_feeds from public, anon, authenticated;

create function arise_private.manage_calendar_feed(org uuid, operation text, requested_scope text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); feed arise_private.calendar_feeds%rowtype;
begin
  if actor is null or not exists(select 1 from public.organization_members m
    where m.organization_id=org and m.user_id=actor) then raise exception 'Permission denied'; end if;
  if operation not in ('get','create','rotate','revoke') or operation is null then raise exception 'Invalid operation'; end if;
  if operation='revoke' then
    delete from arise_private.calendar_feeds where organization_id=org and user_id=actor;
    return null;
  end if;
  if operation in ('create','rotate') then
    if requested_scope is null or requested_scope not in ('mine','workspace') then raise exception 'Invalid scope'; end if;
    insert into arise_private.calendar_feeds(organization_id,user_id,scope) values(org,actor,requested_scope)
    on conflict (organization_id,user_id) do update set
      token=case when operation='rotate' or calendar_feeds.scope<>excluded.scope then excluded.token else calendar_feeds.token end,
      scope=excluded.scope;
  end if;
  select * into feed from arise_private.calendar_feeds f where f.organization_id=org and f.user_id=actor;
  if not found then return null; end if;
  return jsonb_build_object('token',feed.token,'scope',feed.scope);
end $$;
create function arise_private.read_calendar_feed(feed_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name',o.name,'scope',f.scope,'items',coalesce((
    select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'deadline',c.deadline,
      'priority',c.priority,'updated_at',c.updated_at) order by c.deadline,c.id)
    from public.commitments c where c.organization_id=f.organization_id and not c.fulfilled
      and (f.scope='workspace' or c.assigned_to=f.user_id)
  ),'[]'::jsonb))
  from arise_private.calendar_feeds f
  join public.organizations o on o.id=f.organization_id
  join public.organization_members m on m.organization_id=f.organization_id and m.user_id=f.user_id
  where f.token=feed_token;
$$;
revoke all on function arise_private.manage_calendar_feed(uuid,text,text), arise_private.read_calendar_feed(text)
  from public, anon, authenticated;
grant execute on function arise_private.manage_calendar_feed(uuid,text,text) to authenticated;
grant usage on schema arise_private to service_role;
grant execute on function arise_private.read_calendar_feed(text) to service_role;

create function public.arise_calendar_link(org uuid, operation text, requested_scope text default 'mine')
returns jsonb language sql set search_path = '' as $$
  select arise_private.manage_calendar_feed(org,operation,requested_scope);
$$;
create function public.arise_calendar_feed(feed_token text)
returns jsonb language sql set search_path = '' as $$ select arise_private.read_calendar_feed(feed_token); $$;
revoke all on function public.arise_calendar_link(uuid,text,text), public.arise_calendar_feed(text) from public, anon, authenticated;
grant execute on function public.arise_calendar_link(uuid,text,text) to authenticated;
grant execute on function public.arise_calendar_feed(text) to service_role;
