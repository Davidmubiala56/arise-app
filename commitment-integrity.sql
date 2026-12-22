-- Preserve commitment identity and workspace ownership after creation.
create or replace function arise_private.preserve_commitment_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.user_id is distinct from old.user_id
    or new.created_at is distinct from old.created_at then
    raise exception 'Commitment identity cannot be changed' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function arise_private.preserve_commitment_identity() from public, anon, authenticated;
drop trigger if exists arise_commitment_identity on public.commitments;
create trigger arise_commitment_identity before update on public.commitments
  for each row execute function arise_private.preserve_commitment_identity();
