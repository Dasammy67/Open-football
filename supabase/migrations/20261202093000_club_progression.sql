alter table public.clubs
  add column experience_points bigint not null default 0
    check (experience_points >= 0);

update public.clubs c
set experience_points = (
  select count(*) * 100
  from public.matches m
  where m.status = 'completed'
    and (m.home_club_id = c.id or m.away_club_id = c.id)
);

create function public.award_match_experience()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.clubs
  set experience_points = experience_points + 100
  where id in (new.home_club_id, new.away_club_id);
  return new;
end;
$$;

revoke all on function public.award_match_experience() from public, anon, authenticated, service_role;

create trigger matches_award_experience_after_completion
  after update of status on public.matches
  for each row
  when (old.status is distinct from new.status and new.status = 'completed')
  execute function public.award_match_experience();
