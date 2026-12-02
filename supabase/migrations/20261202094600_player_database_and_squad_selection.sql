alter table public.players
  add column age smallint,
  add column nationality text,
  add column diving smallint,
  add column reflexes smallint,
  add column handling smallint,
  add column goalkeeper_positioning smallint,
  add column kicking smallint;

update public.players
set age = 18 + floor(random() * 18)::smallint,
    nationality = (array[
      'Argentina', 'Australia', 'Brazil', 'Canada', 'England', 'France', 'Germany', 'Ghana',
      'Japan', 'Mexico', 'Nigeria', 'Portugal', 'Senegal', 'South Korea', 'Spain', 'Sweden'
    ])[1 + floor(random() * 16)::integer],
    diving = case when position = 'GK' then 45 + floor(random() * 51)::smallint end,
    reflexes = case when position = 'GK' then 45 + floor(random() * 51)::smallint end,
    handling = case when position = 'GK' then 45 + floor(random() * 51)::smallint end,
    goalkeeper_positioning = case when position = 'GK' then 45 + floor(random() * 51)::smallint end,
    kicking = case when position = 'GK' then 45 + floor(random() * 51)::smallint end;

alter table public.players
  alter column age set not null,
  alter column nationality set not null,
  add constraint players_age_range check (age between 16 and 45),
  add constraint players_nationality_length check (char_length(btrim(nationality)) between 2 and 60),
  add constraint players_goalkeeper_attributes check (
    (position = 'GK'
      and diving is not null and diving between 1 and 100
      and reflexes is not null and reflexes between 1 and 100
      and handling is not null and handling between 1 and 100
      and goalkeeper_positioning is not null and goalkeeper_positioning between 1 and 100
      and kicking is not null and kicking between 1 and 100)
    or
    (position <> 'GK'
      and diving is null
      and reflexes is null
      and handling is null
      and goalkeeper_positioning is null
      and kicking is null)
  ),
  add constraint players_id_club_id_key unique (id, club_id);

create or replace function public.calculate_player_overall()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  nationalities text[] := array[
    'Argentina', 'Australia', 'Brazil', 'Canada', 'England', 'France', 'Germany', 'Ghana',
    'Japan', 'Mexico', 'Nigeria', 'Portugal', 'Senegal', 'South Korea', 'Spain', 'Sweden'
  ];
begin
  if new.age is null then
    new.age := 18 + floor(random() * 18)::smallint;
  end if;
  if new.nationality is null or char_length(btrim(new.nationality)) < 2 then
    new.nationality := nationalities[1 + floor(random() * array_length(nationalities, 1))::integer];
  else
    new.nationality := btrim(new.nationality);
  end if;

  if new.position = 'GK' then
    new.diving := coalesce(new.diving, 45 + floor(random() * 51)::smallint);
    new.reflexes := coalesce(new.reflexes, 45 + floor(random() * 51)::smallint);
    new.handling := coalesce(new.handling, 45 + floor(random() * 51)::smallint);
    new.goalkeeper_positioning := coalesce(new.goalkeeper_positioning, 45 + floor(random() * 51)::smallint);
    new.kicking := coalesce(new.kicking, 45 + floor(random() * 51)::smallint);
    new.overall_rating := round(
      new.diving * 0.20 + new.reflexes * 0.22 + new.handling * 0.18 +
      new.goalkeeper_positioning * 0.17 + new.kicking * 0.12 + new.composure * 0.05 +
      new.physicality * 0.02 + new.strength * 0.02 + new.stamina * 0.02
    )::integer;
  else
    new.diving := null;
    new.reflexes := null;
    new.handling := null;
    new.goalkeeper_positioning := null;
    new.kicking := null;
    new.overall_rating := round(case new.position
      when 'DEF' then
        new.defending * 0.22 + new.positioning * 0.17 + new.physicality * 0.12 +
        new.strength * 0.11 + new.stamina * 0.10 + new.pace * 0.08 +
        new.passing * 0.08 + new.composure * 0.06 + new.dribbling * 0.04 + new.shooting * 0.02
      when 'MID' then
        new.passing * 0.18 + new.dribbling * 0.14 + new.positioning * 0.12 +
        new.stamina * 0.12 + new.composure * 0.10 + new.pace * 0.09 +
        new.shooting * 0.08 + new.defending * 0.08 + new.physicality * 0.05 + new.strength * 0.04
      else
        new.shooting * 0.22 + new.pace * 0.16 + new.positioning * 0.15 +
        new.dribbling * 0.14 + new.composure * 0.10 + new.physicality * 0.08 +
        new.strength * 0.06 + new.passing * 0.04 + new.stamina * 0.03 + new.defending * 0.02
    end)::integer;
  end if;

  return new;
end;
$$;

update public.players set overall_rating = overall_rating;

create table public.squad_selections (
  club_id uuid not null references public.clubs(id) on delete cascade,
  player_id uuid not null,
  selection_role text not null check (selection_role in ('starter', 'substitute')),
  slot_order smallint not null,
  primary key (club_id, player_id),
  unique (club_id, selection_role, slot_order),
  foreign key (player_id, club_id) references public.players(id, club_id) on delete cascade,
  check (
    (selection_role = 'starter' and slot_order between 1 and 11)
    or (selection_role = 'substitute' and slot_order between 1 and 7)
  )
);

alter table public.squad_selections enable row level security;

create policy "Club members can read their squad selection" on public.squad_selections
  for select to authenticated using (public.is_club_member(club_id));

revoke all on public.squad_selections from anon, authenticated;
grant select on public.squad_selections to authenticated;
grant all on public.squad_selections to service_role;

create function public.save_squad_selection(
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
    when '4-3-3' then required_defenders := 4; required_midfielders := 3; required_forwards := 3;
    when '4-4-2' then required_defenders := 4; required_midfielders := 4; required_forwards := 2;
    when '3-5-2' then required_defenders := 3; required_midfielders := 5; required_forwards := 2;
    when '4-2-3-1' then required_defenders := 4; required_midfielders := 5; required_forwards := 1;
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

revoke all on function public.save_squad_selection(uuid, uuid[], uuid[]) from public;
grant execute on function public.save_squad_selection(uuid, uuid[], uuid[]) to authenticated;
