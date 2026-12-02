alter table public.match_events
  add column player_id text,
  add column team_id text,
  add column target_player_id text,
  add column target_player_name text,
  add column outcome text not null default 'neutral'
    check (outcome in ('success', 'failure', 'saved', 'missed', 'intercepted', 'neutral')),
  add column metrics jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metrics) = 'object'),
  add column statistics jsonb not null default '{}'::jsonb
    check (jsonb_typeof(statistics) = 'object'),
  add constraint match_events_target_player_check
    check ((target_player_id is null) = (target_player_name is null));

create or replace function public.complete_match(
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
  if p_simulation_seed is null or p_simulation_seed not between 1 and 4294967295 then
    raise exception 'Match seed must be an unsigned 32-bit integer';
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
  if exists (
    select 1
    from jsonb_to_recordset(p_events) as ev(
      minute integer,
      event_type text,
      player_id text,
      team_id text,
      target_player_id text,
      target_player_name text,
      outcome text,
      metrics jsonb,
      statistics jsonb,
      actor_name text,
      team_name text,
      commentary text
    )
    where ev.minute is null
      or ev.minute not between 0 and 90
      or ev.event_type is null
      or ev.event_type not in ('kickoff', 'pass', 'dribble', 'tackle', 'interception', 'shot', 'save', 'goal', 'substitution', 'full-time')
      or nullif(btrim(ev.actor_name), '') is null
      or nullif(btrim(ev.team_name), '') is null
      or nullif(btrim(ev.commentary), '') is null
      or ev.outcome is null
      or ev.outcome not in ('success', 'failure', 'saved', 'missed', 'intercepted', 'neutral')
      or coalesce(jsonb_typeof(ev.metrics), '') <> 'object'
      or coalesce(jsonb_typeof(ev.statistics), '') <> 'object'
      or (ev.event_type <> 'full-time' and (ev.player_id is null or ev.team_id is null))
      or ((ev.target_player_id is null) <> (ev.target_player_name is null))
  ) then
    raise exception 'A match event has invalid structured data';
  end if;
  if not exists (
    select 1
    from jsonb_to_recordset(p_events) as ev(minute integer, event_type text)
    where ev.event_type = 'full-time' and ev.minute = 90
  ) then
    raise exception 'A completed match must include a full-time event';
  end if;

  insert into public.match_events (
    match_id, minute, event_type, player_id, team_id, target_player_id, target_player_name,
    outcome, metrics, statistics, actor_name, team_name, commentary
  )
  select p_match_id, ev.minute, ev.event_type, ev.player_id, ev.team_id,
         ev.target_player_id, ev.target_player_name, ev.outcome, ev.metrics,
         ev.statistics, ev.actor_name, ev.team_name, ev.commentary
  from jsonb_to_recordset(p_events) as ev(
    minute integer,
    event_type text,
    player_id text,
    team_id text,
    target_player_id text,
    target_player_name text,
    outcome text,
    metrics jsonb,
    statistics jsonb,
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
