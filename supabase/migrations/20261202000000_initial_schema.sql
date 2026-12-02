create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 40),
  short_name text not null check (char_length(short_name) between 2 and 4),
  created_by uuid not null references auth.users(id) on delete cascade,
  balance bigint not null default 1000000 check (balance between 0 and 9007199254740991),
  created_at timestamptz not null default now(),
  unique (created_by)
);

create table public.club_members (
  club_id uuid not null references public.clubs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'manager' check (role in ('owner', 'manager')),
  joined_at timestamptz not null default now(),
  primary key (club_id, user_id)
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  position text not null check (position in ('GK', 'DEF', 'MID', 'FWD')),
  overall_rating integer not null check (overall_rating between 1 and 100),
  preferred_role text not null,
  playing_style text not null,
  pace integer not null check (pace between 1 and 100),
  shooting integer not null check (shooting between 1 and 100),
  passing integer not null check (passing between 1 and 100),
  dribbling integer not null check (dribbling between 1 and 100),
  defending integer not null check (defending between 1 and 100),
  physicality integer not null check (physicality between 1 and 100),
  stamina integer not null check (stamina between 1 and 100),
  strength integer not null check (strength between 1 and 100),
  positioning integer not null check (positioning between 1 and 100),
  composure integer not null check (composure between 1 and 100),
  created_at timestamptz not null default now()
);

create function public.calculate_player_overall()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.overall_rating = round((
    new.pace + new.shooting + new.passing + new.dribbling + new.defending +
    new.physicality + new.stamina + new.strength + new.positioning + new.composure
  ) / 10.0)::integer;
  return new;
end;
$$;

create trigger players_calculate_overall
  before insert or update on public.players
  for each row execute function public.calculate_player_overall();

create table public.tactics (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  formation text not null default '4-3-3' check (formation in ('4-3-3', '4-4-2', '3-5-2', '4-2-3-1')),
  attacking_mentality integer not null default 50 check (attacking_mentality between 0 and 100),
  pressing integer not null default 50 check (pressing between 0 and 100),
  updated_at timestamptz not null default now()
);

create table public.market_listings (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null unique references public.players(id) on delete cascade,
  seller_club_id uuid not null references public.clubs(id) on delete cascade,
  asking_price bigint not null check (asking_price between 1 and 9007199254740991),
  created_at timestamptz not null default now()
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  home_club_id uuid not null references public.clubs(id),
  away_club_id uuid not null references public.clubs(id),
  home_score integer check (home_score >= 0),
  away_score integer check (away_score >= 0),
  status text not null default 'queued' check (status in ('queued', 'playing', 'completed', 'failed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  simulation_seed bigint,
  home_snapshot jsonb,
  away_snapshot jsonb,
  check (home_club_id <> away_club_id),
  check (simulation_seed is null or simulation_seed between 1 and 4294967295)
);

create table public.match_events (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  minute integer not null check (minute between 0 and 90),
  event_type text not null,
  actor_name text not null,
  team_name text not null,
  commentary text not null,
  created_at timestamptz not null default now()
);

create table public.match_frames (
  match_id uuid not null references public.matches(id) on delete cascade,
  minute integer not null check (minute between 1 and 90),
  ball_x double precision not null check (ball_x between 0 and 1),
  ball_y double precision not null check (ball_y between 0 and 1),
  ball_owner_id text,
  home_score integer not null check (home_score >= 0),
  away_score integer not null check (away_score >= 0),
  home_positions jsonb not null,
  away_positions jsonb not null,
  primary key (match_id, minute)
);

create table public.matchmaking_queue (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  queued_at timestamptz not null default now()
);

create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  format text not null,
  status text not null default 'registration' check (status in ('registration', 'in_progress', 'completed')),
  starts_at timestamptz not null
);

create table public.competition_entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  entered_at timestamptz not null default now(),
  unique (competition_id, club_id)
);

create index players_club_id_idx on public.players(club_id);
create index club_members_user_id_idx on public.club_members(user_id, joined_at);
create index matches_home_club_idx on public.matches(home_club_id, started_at desc);
create index matches_away_club_idx on public.matches(away_club_id, started_at desc);
create index match_events_match_minute_idx on public.match_events(match_id, minute desc, id desc);
create index market_listings_created_idx on public.market_listings(created_at desc);
create index competition_entries_club_idx on public.competition_entries(club_id);

create function public.is_club_member(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.club_members
    where club_id = target_club_id and user_id = auth.uid()
  );
$$;

create function public.create_club(p_name text, p_short_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_club_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if char_length(trim(p_name)) not between 2 and 40 then
    raise exception 'Club name must be between 2 and 40 characters';
  end if;
  if char_length(trim(p_short_name)) not between 2 and 4 then
    raise exception 'Club abbreviation must be between 2 and 4 characters';
  end if;

  insert into public.clubs (name, short_name, created_by)
  values (trim(p_name), upper(trim(p_short_name)), auth.uid())
  returning id into new_club_id;

  insert into public.club_members (club_id, user_id, role)
  values (new_club_id, auth.uid(), 'owner');

  insert into public.tactics (club_id) values (new_club_id);
  return new_club_id;
end;
$$;

create function public.recruit_player(p_club_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  available_balance bigint;
  generated_position text;
  generated_name text;
  generated_role text;
  generated_style text;
  player_id uuid;
  position_roll double precision;
  first_names text[] := array['Ari', 'Tomas', 'Jules', 'Niko', 'Idris', 'Ruben', 'Mika', 'Leon', 'Sami', 'Elias', 'Cai', 'Noah', 'Amir', 'Luca', 'Theo', 'Ezra'];
  last_names text[] := array['Mercer', 'Vale', 'Brooks', 'Rowan', 'Flynn', 'Marin', 'Solis', 'Calder', 'Duran', 'Park', 'Hayes', 'Varga', 'Quinn', 'Silva', 'Torres', 'Dean'];
begin
  if auth.uid() is null or not public.is_club_member(p_club_id) then
    raise exception 'You are not a member of this club';
  end if;

  select balance into available_balance
  from public.clubs
  where id = p_club_id
  for update;
  if not found then
    raise exception 'Club not found';
  end if;
  if (select count(*) from public.players where club_id = p_club_id) >= 25 then
    raise exception 'The squad limit is twenty-five players';
  end if;
  if available_balance < 75000 then
    raise exception 'Insufficient funds to complete a recruitment';
  end if;

  update public.clubs set balance = balance - 75000 where id = p_club_id;
  if not exists (select 1 from public.players where club_id = p_club_id and position = 'GK') then
    generated_position := 'GK';
  else
    position_roll := random();
    generated_position := case
      when position_roll < 0.1 then 'GK'
      when position_roll < 0.43 then 'DEF'
      when position_roll < 0.76 then 'MID'
      else 'FWD'
    end;
  end if;
  generated_name :=
    first_names[1 + floor(random() * array_length(first_names, 1))::integer] || ' ' ||
    last_names[1 + floor(random() * array_length(last_names, 1))::integer];
  generated_role := case generated_position
    when 'GK' then (array['Sweeper Keeper', 'Line Keeper'])[1 + floor(random() * 2)::integer]
    when 'DEF' then (array['Centre Back', 'Full Back', 'Ball-playing Defender'])[1 + floor(random() * 3)::integer]
    when 'MID' then (array['Playmaker', 'Holding Midfielder', 'Box-to-box Midfielder'])[1 + floor(random() * 3)::integer]
    else (array['Advanced Forward', 'Winger', 'Pressing Forward'])[1 + floor(random() * 3)::integer]
  end;
  generated_style := (array['Composed', 'Direct', 'Technical', 'Aggressive', 'Creative', 'Steady'])[1 + floor(random() * 6)::integer];

  insert into public.players (
    club_id, name, position, overall_rating, preferred_role, playing_style,
    pace, shooting, passing, dribbling, defending, physicality, stamina, strength, positioning, composure
  ) values (
    p_club_id,
    generated_name,
    generated_position,
    50,
    generated_role,
    generated_style,
    case when generated_position = 'GK' then 30 + floor(random() * 51)::integer else 45 + floor(random() * 51)::integer end,
    case when generated_position = 'FWD' then 60 + floor(random() * 36)::integer
         when generated_position = 'GK' then 15 + floor(random() * 40)::integer
         else 30 + floor(random() * 51)::integer end,
    case when generated_position = 'MID' then 60 + floor(random() * 36)::integer else 40 + floor(random() * 51)::integer end,
    case when generated_position in ('MID', 'FWD') then 50 + floor(random() * 41)::integer else 35 + floor(random() * 51)::integer end,
    case when generated_position = 'DEF' then 60 + floor(random() * 36)::integer
         when generated_position = 'GK' then 55 + floor(random() * 40)::integer
         else 30 + floor(random() * 51)::integer end,
    45 + floor(random() * 46)::integer,
    50 + floor(random() * 46)::integer,
    case when generated_position in ('DEF', 'GK') then 55 + floor(random() * 41)::integer else 45 + floor(random() * 51)::integer end,
    case when generated_position = 'GK' then 65 + floor(random() * 31)::integer else 50 + floor(random() * 46)::integer end,
    45 + floor(random() * 51)::integer
  )
  returning id into player_id;

  return player_id;
end;
$$;

create function public.buy_market_player(p_listing_id uuid, p_buyer_club_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  listing public.market_listings%rowtype;
begin
  if not public.is_club_member(p_buyer_club_id) then
    raise exception 'You are not a member of the buying club';
  end if;

  select * into listing
  from public.market_listings
  where id = p_listing_id
  for update;

  if not found then
    raise exception 'This listing is no longer available';
  end if;
  if listing.seller_club_id = p_buyer_club_id then
    raise exception 'A club cannot buy its own player';
  end if;
  if not exists (select 1 from public.clubs where id = p_buyer_club_id and balance >= listing.asking_price) then
    raise exception 'Insufficient club funds';
  end if;

  update public.clubs set balance = balance - listing.asking_price where id = p_buyer_club_id;
  update public.clubs set balance = balance + listing.asking_price where id = listing.seller_club_id;
  update public.players
  set club_id = p_buyer_club_id
  where id = listing.player_id and club_id = listing.seller_club_id;
  if not found then
    raise exception 'The listed player is no longer owned by the seller';
  end if;
  delete from public.market_listings where id = listing.id;
end;
$$;

create function public.browse_market()
returns table (
  id uuid,
  player_id uuid,
  seller_club_id uuid,
  asking_price bigint,
  created_at timestamptz,
  player_name text,
  player_position text,
  player_overall_rating integer,
  player_preferred_role text,
  player_playing_style text,
  seller_name text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.id, l.player_id, l.seller_club_id, l.asking_price, l.created_at,
         p.name, p.position, p.overall_rating, p.preferred_role, p.playing_style, c.name
  from public.market_listings l
  join public.players p on p.id = l.player_id
  join public.clubs c on c.id = l.seller_club_id
  order by l.created_at desc;
$$;

create function public.matchmake_club(p_club_id uuid, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  opponent_club_id uuid;
  new_match_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Trusted matchmaking service required';
  end if;
  if not exists (
    select 1 from public.club_members
    where club_id = p_club_id and user_id = p_user_id
  ) then
    raise exception 'You are not a member of this club';
  end if;
  perform 1 from public.matchmaking_queue where club_id = p_club_id for update;
  if not found then
    raise exception 'Your club is not in the matchmaking queue';
  end if;
  if (select count(*) from public.players where club_id = p_club_id) < 11
     or not exists (select 1 from public.players where club_id = p_club_id and position = 'GK') then
    raise exception 'Register at least eleven players, including a goalkeeper, before matchmaking';
  end if;

  select q.club_id into opponent_club_id
  from public.matchmaking_queue q
  where q.club_id <> p_club_id
    and (select count(*) from public.players p where p.club_id = q.club_id) >= 11
    and exists (select 1 from public.players p where p.club_id = q.club_id and p.position = 'GK')
  order by q.queued_at asc
  limit 1
  for update of q skip locked;

  if opponent_club_id is null then
    return null;
  end if;

  delete from public.matchmaking_queue where club_id in (p_club_id, opponent_club_id);
  if random() < 0.5 then
    insert into public.matches (home_club_id, away_club_id, status)
    values (p_club_id, opponent_club_id, 'playing')
    returning id into new_match_id;
  else
    insert into public.matches (home_club_id, away_club_id, status)
    values (opponent_club_id, p_club_id, 'playing')
    returning id into new_match_id;
  end if;
  return new_match_id;
end;
$$;

create function public.complete_match(
  p_match_id uuid,
  p_home_score integer,
  p_away_score integer,
  p_simulation_seed bigint,
  p_home_snapshot jsonb,
  p_away_snapshot jsonb,
  p_events jsonb,
  p_frames jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_match public.matches%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Trusted match service required';
  end if;
  select * into current_match
  from public.matches
  where id = p_match_id
  for update;
  if not found or current_match.status <> 'playing' then
    raise exception 'This fixture is not available for completion';
  end if;
  if coalesce(jsonb_typeof(p_events), '') <> 'array'
     or coalesce(jsonb_typeof(p_frames), '') <> 'array'
     or coalesce(jsonb_typeof(p_home_snapshot), '') <> 'object'
     or coalesce(jsonb_typeof(p_away_snapshot), '') <> 'object' then
    raise exception 'Match snapshots, events, or frames have an invalid shape';
  end if;
  if jsonb_array_length(p_frames) <> 90 then
    raise exception 'A completed fixture must include all ninety match frames';
  end if;
  if not exists (
    select 1
    from jsonb_to_recordset(p_frames) as ff(minute integer, home_score integer, away_score integer)
    where ff.minute = 90
      and ff.home_score = p_home_score
      and ff.away_score = p_away_score
  ) then
    raise exception 'The final frame does not match the official result';
  end if;

  insert into public.match_events (match_id, minute, event_type, actor_name, team_name, commentary)
  select p_match_id, ev.minute, ev.event_type, ev.actor_name, ev.team_name, ev.commentary
  from jsonb_to_recordset(p_events) as ev(
    minute integer,
    event_type text,
    actor_name text,
    team_name text,
    commentary text
  );

  insert into public.match_frames (
    match_id, minute, ball_x, ball_y, ball_owner_id,
    home_score, away_score, home_positions, away_positions
  )
  select p_match_id, f.minute, f.ball_x, f.ball_y, f.ball_owner_id,
         f.home_score, f.away_score, f.home_positions, f.away_positions
  from jsonb_to_recordset(p_frames) as f(
    minute integer,
    ball_x double precision,
    ball_y double precision,
    ball_owner_id text,
    home_score integer,
    away_score integer,
    home_positions jsonb,
    away_positions jsonb
  );

  update public.matches
  set status = 'completed',
      completed_at = now(),
      home_score = p_home_score,
      away_score = p_away_score,
      simulation_seed = p_simulation_seed,
      home_snapshot = p_home_snapshot,
      away_snapshot = p_away_snapshot
  where id = p_match_id;
end;
$$;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''));
  return new;
end;
$$;

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger tactics_updated_at
  before update on public.tactics
  for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.clubs enable row level security;
alter table public.club_members enable row level security;
alter table public.players enable row level security;
alter table public.tactics enable row level security;
alter table public.market_listings enable row level security;
alter table public.matches enable row level security;
alter table public.match_events enable row level security;
alter table public.match_frames enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.competitions enable row level security;
alter table public.competition_entries enable row level security;

create policy "Profiles can be read by their owner" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "Profiles can be updated by their owner" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "Club members can read their club" on public.clubs
  for select to authenticated using (public.is_club_member(id));
create policy "Club owners can update their club" on public.clubs
  for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

create policy "Club members can read memberships" on public.club_members
  for select to authenticated using (public.is_club_member(club_id));

create policy "Club members can read players" on public.players
  for select to authenticated using (public.is_club_member(club_id));
create policy "Club members can remove players" on public.players
  for delete to authenticated using (public.is_club_member(club_id));

create policy "Club members can read tactics" on public.tactics
  for select to authenticated using (public.is_club_member(club_id));
create policy "Club members can update tactics" on public.tactics
  for update to authenticated using (public.is_club_member(club_id)) with check (public.is_club_member(club_id));

create policy "Authenticated users can browse listings" on public.market_listings
  for select to authenticated using (true);
create policy "Club members can list their players" on public.market_listings
  for insert to authenticated with check (
    public.is_club_member(seller_club_id) and
    exists (select 1 from public.players p where p.id = player_id and p.club_id = seller_club_id)
  );
create policy "Seller members can remove listings" on public.market_listings
  for delete to authenticated using (public.is_club_member(seller_club_id));

create policy "Match participants can read matches" on public.matches
  for select to authenticated using (
    public.is_club_member(home_club_id) or public.is_club_member(away_club_id)
  );
create policy "Match participants can read match events" on public.match_events
  for select to authenticated using (
    exists (
      select 1 from public.matches m
      where m.id = match_id and
        (public.is_club_member(m.home_club_id) or public.is_club_member(m.away_club_id))
    )
  );
create policy "Match participants can read match frames" on public.match_frames
  for select to authenticated using (
    exists (
      select 1 from public.matches m
      where m.id = match_id and
        (public.is_club_member(m.home_club_id) or public.is_club_member(m.away_club_id))
    )
  );

create policy "Club members can read their queue entry" on public.matchmaking_queue
  for select to authenticated using (public.is_club_member(club_id));
create policy "Club members can join the queue" on public.matchmaking_queue
  for insert to authenticated with check (public.is_club_member(club_id));
create policy "Club members can leave the queue" on public.matchmaking_queue
  for delete to authenticated using (public.is_club_member(club_id));

create policy "Authenticated users can view competitions" on public.competitions
  for select to authenticated using (true);
create policy "Authenticated users can view competition entries" on public.competition_entries
  for select to authenticated using (true);
create policy "Club members can enter their club" on public.competition_entries
  for insert to authenticated with check (
    public.is_club_member(club_id) and
    exists (select 1 from public.competitions c where c.id = competition_id and c.status = 'registration')
  );
create policy "Club members can withdraw their entry" on public.competition_entries
  for delete to authenticated using (public.is_club_member(club_id));

revoke all on function public.create_club(text, text) from public;
grant execute on function public.create_club(text, text) to authenticated;
revoke all on function public.recruit_player(uuid) from public;
grant execute on function public.recruit_player(uuid) to authenticated;
revoke all on function public.buy_market_player(uuid, uuid) from public;
grant execute on function public.buy_market_player(uuid, uuid) to authenticated;
revoke all on function public.browse_market() from public;
grant execute on function public.browse_market() to authenticated;
revoke all on function public.matchmake_club(uuid, uuid) from public;
grant execute on function public.matchmake_club(uuid, uuid) to service_role;
revoke all on function public.complete_match(uuid, integer, integer, bigint, jsonb, jsonb, jsonb, jsonb) from public;
grant execute on function public.complete_match(uuid, integer, integer, bigint, jsonb, jsonb, jsonb, jsonb) to service_role;
revoke all on function public.is_club_member(uuid) from public;
grant execute on function public.is_club_member(uuid) to authenticated;

grant usage on schema public to authenticated;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
revoke all on public.clubs from anon, authenticated;
grant select on public.clubs to authenticated;
grant update (name, short_name) on public.clubs to authenticated;
revoke all on public.club_members from anon, authenticated;
grant select on public.club_members to authenticated;
revoke all on public.players from anon, authenticated;
grant select, delete on public.players to authenticated;
revoke all on public.tactics from anon, authenticated;
grant select on public.tactics to authenticated;
grant update (formation, attacking_mentality, pressing) on public.tactics to authenticated;
revoke all on public.market_listings from anon, authenticated;
grant select, insert, delete on public.market_listings to authenticated;
revoke all on public.matches, public.match_events, public.match_frames from anon, authenticated;
grant select on public.matches, public.match_events, public.match_frames to authenticated;
revoke all on public.matchmaking_queue from anon, authenticated;
grant select, delete on public.matchmaking_queue to authenticated;
grant insert (club_id) on public.matchmaking_queue to authenticated;
revoke all on public.competitions from anon, authenticated;
grant select on public.competitions to authenticated;
revoke all on public.competition_entries from anon, authenticated;
grant select, delete on public.competition_entries to authenticated;
grant insert (competition_id, club_id) on public.competition_entries to authenticated;

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
