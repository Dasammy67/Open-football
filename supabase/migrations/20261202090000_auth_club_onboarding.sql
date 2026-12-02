create or replace function public.provision_user_club(
  p_user_id uuid,
  p_email text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing_club_id uuid;
  club_name text;
  club_short_name text;
  new_club_id uuid;
begin
  if p_user_id is null then
    raise exception 'User id is required to provision a club';
  end if;

  select id into existing_club_id
  from public.clubs
  where created_by = p_user_id;
  if found then
    return existing_club_id;
  end if;

  if coalesce(p_metadata, '{}'::jsonb) ? 'club_name' then
    club_name := btrim(p_metadata ->> 'club_name');
  else
    club_name := nullif(btrim(split_part(coalesce(p_email, ''), '@', 1)), '');
    club_name := left(coalesce(club_name, 'New Manager'), 35) || ' FC';
  end if;

  if club_name is null or char_length(club_name) not between 2 and 40 then
    raise exception 'Club name must be between 2 and 40 characters';
  end if;

  club_short_name := upper(left(regexp_replace(club_name, '[^[:alnum:]]', '', 'g'), 4));
  if char_length(club_short_name) < 2 then
    club_short_name := 'FC';
  end if;

  insert into public.clubs (name, short_name, created_by)
  values (club_name, club_short_name, p_user_id)
  returning id into new_club_id;

  insert into public.club_members (club_id, user_id, role)
  values (new_club_id, p_user_id, 'owner');

  insert into public.tactics (club_id)
  values (new_club_id);

  return new_club_id;
end;
$$;

revoke all on function public.provision_user_club(uuid, text, jsonb) from public, anon, authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;

  perform public.provision_user_club(new.id, new.email, new.raw_user_meta_data);
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

insert into public.profiles (id, display_name)
select u.id, nullif(u.raw_user_meta_data ->> 'display_name', '')
from auth.users u
on conflict (id) do nothing;

do $$
declare
  existing_user record;
begin
  for existing_user in
    select u.id, u.email, u.raw_user_meta_data
    from auth.users u
    where not exists (
      select 1 from public.clubs c where c.created_by = u.id
    )
  loop
    perform public.provision_user_club(
      existing_user.id,
      existing_user.email,
      existing_user.raw_user_meta_data
    );
  end loop;
end;
$$;

do $$
begin
  if exists (
    select 1
    from auth.users u
    left join public.clubs c on c.created_by = u.id
    where c.id is null
  ) then
    raise exception 'Every auth user must have an associated club after onboarding';
  end if;
end;
$$;
