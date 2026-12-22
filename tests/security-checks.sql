-- Run as database owner in a staging project with two isolated workspaces.
-- All sample writes are rolled back inside the exception block.
do $$
declare actor uuid; own_org uuid; other_org uuid; item uuid; original_role text:=current_user; n bigint;
begin
  select a.user_id,a.organization_id,b.organization_id into actor,own_org,other_org
  from public.organization_members a join public.organization_members b on a.organization_id<>b.organization_id
  where not exists(select 1 from public.organization_members x
    where x.user_id=a.user_id and x.organization_id=b.organization_id) limit 1;
  if actor is null then raise exception 'Two isolated workspaces are required'; end if;
  begin
    perform set_config('request.jwt.claim.sub',actor::text,true);
    perform set_config('role','authenticated',true);
    select count(*) into n from public.organizations where id=own_org;
    if n<>1 then raise exception 'Own workspace is unavailable'; end if;
    select count(*) into n from public.organizations where id=other_org;
    if n<>0 then raise exception 'Cross-workspace organization exposure'; end if;
    select count(*) into n from public.commitments where organization_id=other_org;
    if n<>0 then raise exception 'Cross-workspace commitment exposure'; end if;
    select count(*) into n from public.commitment_activity where organization_id=other_org;
    if n<>0 then raise exception 'Cross-workspace activity exposure'; end if;
    insert into public.commitments(organization_id,user_id,title,customer_name,deadline)
      values(own_org,actor,'Security verification','Verification',current_date) returning id into item;
    update public.commitments set title='Security verification updated',assigned_to=actor,fulfilled=true where id=item;
    begin
      update public.commitments set organization_id=other_org where id=item;
      raise exception 'Commitment workspace change unexpectedly succeeded';
    exception when check_violation then
      if SQLERRM <> 'Commitment identity cannot be changed' then raise; end if;
    end;
    begin
      update public.commitments set user_id=gen_random_uuid() where id=item;
      raise exception 'Commitment creator change unexpectedly succeeded';
    exception when check_violation then
      if SQLERRM <> 'Commitment identity cannot be changed' then raise; end if;
    end;
    delete from public.commitments where id=item;
    select count(distinct action) into n from public.commitment_activity where commitment_id=item;
    if n<>5 then raise exception 'Activity events missing'; end if;
    begin
      insert into public.commitments(organization_id,user_id,title,customer_name,deadline)
        values(other_org,actor,'Cross-workspace verification','Verification',current_date);
      raise exception 'Cross-workspace insert unexpectedly succeeded';
    exception when insufficient_privilege then null;
    end;
    perform set_config('role',original_role,true);
    raise exception using errcode='Z0001',message='Rollback verification';
  exception when sqlstate 'Z0001' then null;
  end;
end $$;
