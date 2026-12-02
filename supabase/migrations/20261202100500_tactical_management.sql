alter table public.tactics
  drop constraint if exists tactics_formation_check,
  add column defensive_mentality smallint not null default 50 check (defensive_mentality between 0 and 100),
  add column defensive_line smallint not null default 50 check (defensive_line between 0 and 100),
  add column passing_style text not null default 'mixed' check (passing_style in ('short', 'mixed', 'direct')),
  add column tempo smallint not null default 50 check (tempo between 0 and 100),
  add column width smallint not null default 50 check (width between 0 and 100),
  add column counterattacking boolean not null default true,
  add constraint tactics_formation_check
    check (formation in ('4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2'));

revoke update (formation, attacking_mentality, pressing) on public.tactics from authenticated;

create or replace function public.save_squad_selection(
  p_club_id uuid,
  p_starter_ids uuid[],
  p_substitute_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  starter_ids uuid[] := coalesce(p_starter_ids, array[]::uuid[]);
  substitute_ids uuid[] := coalesce(p_substitute_ids, array[]::uuid[]);
  current_formation text;
  required_defenders integer;
  required_midfielders integer;
  required_forwards integer;
  goalkeeper_count integer;
  defender_count integer;
  midfielder_count integer;
  forward_count integer;
  valid_substitute_count integer;
  unique_player_count integer;
  expected_positions text[];
  actual_positions text[];
begin
  if auth.uid() is null or not public.is_club_member(p_club_id) then
    raise exception 'You are not a member of this club';
  end if;
  if cardinality(starter_ids) <> 11 then
    raise exception 'Select exactly eleven starters before saving';
  end if;
  if cardinality(substitute_ids) > 7 then
    raise exception 'A maximum of seven substitutes can be selected';
  end if;
  if array_position(starter_ids, null) is not null or array_position(substitute_ids, null) is not null then
    raise exception 'Squad selections cannot contain empty player ids';
  end if;

  select count(distinct selected.player_id) into unique_player_count
  from unnest(starter_ids || substitute_ids) as selected(player_id);
  if unique_player_count <> cardinality(starter_ids) + cardinality(substitute_ids) then
    raise exception 'A player cannot occupy more than one squad selection';
  end if;

  select formation into current_formation
  from public.tactics
  where club_id = p_club_id;
  if not found then
    raise exception 'Club formation could not be loaded';
  end if;

  case current_formation
    when '4-3-3' then
      required_defenders := 4; required_midfielders := 3; required_forwards := 3;
      expected_positions := array['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD'];
    when '4-4-2' then
      required_defenders := 4; required_midfielders := 4; required_forwards := 2;
      expected_positions := array['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'];
    when '4-2-3-1' then
      required_defenders := 4; required_midfielders := 5; required_forwards := 1;
      expected_positions := array['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'MID', 'FWD'];
    when '3-5-2' then
      required_defenders := 3; required_midfielders := 5; required_forwards := 2;
      expected_positions := array['GK', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'];
    when '5-3-2' then
      required_defenders := 5; required_midfielders := 3; required_forwards := 2;
      expected_positions := array['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD'];
    else raise exception 'Unsupported club formation';
  end case;

  select
    count(*) filter (where position = 'GK'),
    count(*) filter (where position = 'DEF'),
    count(*) filter (where position = 'MID'),
    count(*) filter (where position = 'FWD')
  into goalkeeper_count, defender_count, midfielder_count, forward_count
  from public.players
  where club_id = p_club_id and id = any(starter_ids);
  if goalkeeper_count <> 1
    or defender_count <> required_defenders
    or midfielder_count <> required_midfielders
    or forward_count <> required_forwards then
    raise exception 'Starting players must match the selected formation';
  end if;
  select array_agg(player.position order by selected.slot_order)
  into actual_positions
  from unnest(starter_ids) with ordinality as selected(player_id, slot_order)
  join public.players player on player.id = selected.player_id and player.club_id = p_club_id;
  if actual_positions is distinct from expected_positions then
    raise exception 'Each starter must match the position of their tactical slot';
  end if;

  select count(*) into valid_substitute_count
  from public.players
  where club_id = p_club_id and id = any(substitute_ids);
  if valid_substitute_count <> cardinality(substitute_ids) then
    raise exception 'Every substitute must belong to this club';
  end if;

  delete from public.squad_selections where club_id = p_club_id;
  insert into public.squad_selections (club_id, player_id, selection_role, slot_order)
  select p_club_id, selected.player_id, 'starter', selected.slot_order::smallint
  from unnest(starter_ids) with ordinality as selected(player_id, slot_order);

  insert into public.squad_selections (club_id, player_id, selection_role, slot_order)
  select p_club_id, selected.player_id, 'substitute', selected.slot_order::smallint
  from unnest(substitute_ids) with ordinality as selected(player_id, slot_order);
end;
$$;

create function public.save_tactical_plan(
  p_club_id uuid,
  p_formation text,
  p_attacking_mentality integer,
  p_defensive_mentality integer,
  p_pressing integer,
  p_defensive_line integer,
  p_passing_style text,
  p_tempo integer,
  p_width integer,
  p_counterattacking boolean,
  p_starter_ids uuid[],
  p_substitute_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_club_member(p_club_id) then
    raise exception 'You are not a member of this club';
  end if;
  if p_formation not in ('4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2') then
    raise exception 'Unsupported formation';
  end if;

  update public.tactics
  set formation = p_formation,
      attacking_mentality = p_attacking_mentality,
      defensive_mentality = p_defensive_mentality,
      pressing = p_pressing,
      defensive_line = p_defensive_line,
      passing_style = p_passing_style,
      tempo = p_tempo,
      width = p_width,
      counterattacking = p_counterattacking,
      updated_at = now()
  where club_id = p_club_id;
  if not found then
    raise exception 'Club tactics could not be loaded';
  end if;

  perform public.save_squad_selection(p_club_id, p_starter_ids, p_substitute_ids);
end;
$$;

revoke all on function public.save_tactical_plan(uuid, text, integer, integer, integer, integer, text, integer, integer, boolean, uuid[], uuid[]) from public;
grant execute on function public.save_tactical_plan(uuid, text, integer, integer, integer, integer, text, integer, integer, boolean, uuid[], uuid[]) to authenticated;
