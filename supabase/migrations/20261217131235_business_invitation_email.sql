-- Return invitation delivery details only to an authorized manager.
-- The browser receives only an invitation ID; the one-time token stays server-side.
create or replace function public.mt_get_business_invitation_email(p_invitation_id uuid)
returns table (
  invitation_id uuid,
  email text,
  role text,
  invite_token uuid,
  expires_at timestamptz,
  business_name text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_business_id uuid;
  v_actor_role text;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select i.business_id into v_business_id
  from private.mt_business_invitations i
  where i.invitation_id=p_invitation_id
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at>now();

  if v_business_id is null then
    raise exception 'Invitation is unavailable' using errcode = '42501';
  end if;

  v_actor_role := private.mt_business_role(v_business_id);
  if v_actor_role is null or v_actor_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  return query
  select i.invitation_id,i.email,i.role,i.invite_token,i.expires_at,b.name
  from private.mt_business_invitations i
  join public.mt_businesses b on b.id=i.business_id
  where i.invitation_id=p_invitation_id
    and i.business_id=v_business_id
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at>now();
end
$$;

revoke all on function public.mt_get_business_invitation_email(uuid) from public,anon;
grant execute on function public.mt_get_business_invitation_email(uuid) to authenticated;

