alter table public.clubs
  add column ranked_rating integer not null default 1000
    check (ranked_rating between 100 and 4000);

alter table public.competitions
  add column competition_type text not null default 'league'
    check (competition_type in ('friendly', 'league', 'knockout', 'ranked')),
  add column max_entries smallint not null default 8
    check (max_entries between 2 and 16),
  add column reward_currency bigint not null default 0
    check (reward_currency between 0 and 1000000000),
  add column reward_experience bigint not null default 0
    check (reward_experience between 0 and 1000000000),
  add column current_round smallint not null default 0
    check (current_round between 0 and 15),
  add column winner_club_id uuid references public.clubs(id),
  add column completed_at timestamptz;

update public.competitions
set competition_type = case
  when lower(format) like '%knockout%' or lower(format) like '%cup%' then 'knockout'
  when lower(format) like '%ranked%' then 'ranked'
  when lower(format) like '%friendly%' then 'friendly'
  else 'league'
end;

alter table public.competition_entries
  add column played integer not null default 0 check (played >= 0),
  add column wins integer not null default 0 check (wins >= 0),
  add column draws integer not null default 0 check (draws >= 0),
  add column losses integer not null default 0 check (losses >= 0),
  add column goals_for integer not null default 0 check (goals_for >= 0),
  add column goals_against integer not null default 0 check (goals_against >= 0),
  add column points integer not null default 0 check (points >= 0),
  add column eliminated_round smallint check (eliminated_round between 1 and 15),
  add column final_rank smallint check (final_rank between 1 and 16),
  add column currency_rewarded bigint not null default 0 check (currency_rewarded >= 0),
  add column experience_rewarded bigint not null default 0 check (experience_rewarded >= 0);

alter table public.matches
  add column match_type text not null default 'friendly'
    check (match_type in ('friendly', 'ranked', 'league', 'knockout')),
  add column competition_id uuid references public.competitions(id),
  add column round_number smallint check (round_number between 1 and 15),
  add column bracket_slot smallint check (bracket_slot between 1 and 16),
  add column winner_club_id uuid references public.clubs(id),
  add column decision text check (decision in ('score', 'club_rating_tiebreak')),
  add constraint matches_competition_fields_check check (
    (match_type in ('league', 'knockout')
      and competition_id is not null
      and round_number is not null
      and bracket_slot is not null)
    or
    (match_type in ('friendly', 'ranked')
      and competition_id is null
      and round_number is null
      and bracket_slot is null)
  ),
  add constraint matches_winner_must_participate_check check (
    winner_club_id is null or winner_club_id in (home_club_id, away_club_id)
  );

update public.matches
set winner_club_id = case
  when home_score > away_score then home_club_id
  when away_score > home_score then away_club_id
  else null
end
where status = 'completed';

alter table public.matchmaking_queue
  add column queue_type text not null default 'friendly'
    check (queue_type in ('friendly', 'ranked'));

create index matches_competition_round_idx
  on public.matches(competition_id, round_number, bracket_slot, status)
  where competition_id is not null;
create unique index matches_competition_slot_unique
  on public.matches(competition_id, round_number, bracket_slot)
  where competition_id is not null;

create or replace function public.create_market_listing(
  p_player_id uuid,
  p_seller_club_id uuid,
  p_asking_price bigint
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_owner_id uuid;
  listing_id uuid;
begin
  if auth.uid() is null or not public.is_club_member(p_seller_club_id) then
    raise exception 'You are not a member of the selling club';
  end if;
  if p_asking_price is null or p_asking_price not between 1 and 9007199254740991 then
    raise exception 'Asking price must be a positive whole-number amount';
  end if;

  perform 1 from public.clubs where id = p_seller_club_id for update;
  select club_id into current_owner_id
  from public.players
  where id = p_player_id
  for update;
  if not found or current_owner_id <> p_seller_club_id then
    raise exception 'The selected player does not belong to this club';
  end if;
  if (select count(*) from public.players where club_id = p_seller_club_id) <= 11 then
    raise exception 'Keep at least eleven players in the club before selling';
  end if;
  if exists (select 1 from public.squad_selections where player_id = p_player_id) then
    raise exception 'Remove the player from the matchday squad before listing';
  end if;
  if exists (select 1 from public.matchmaking_queue where club_id = p_seller_club_id)
     or exists (
       select 1 from public.matches
       where status in ('queued', 'playing')
         and p_seller_club_id in (home_club_id, away_club_id)
     ) then
    raise exception 'A player cannot be listed while the club has an active fixture request';
  end if;

  insert into public.market_listings (player_id, seller_club_id, asking_price)
  values (p_player_id, p_seller_club_id, p_asking_price)
  returning id into listing_id;
  return listing_id;
end;
$$;

create or replace function public.cancel_market_listing(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  listing public.market_listings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  select * into listing
  from public.market_listings
  where id = p_listing_id
  for update;
  if not found then
    raise exception 'This listing is no longer available';
  end if;
  if not public.is_club_member(listing.seller_club_id) then
    raise exception 'You are not a member of the selling club';
  end if;

  delete from public.market_listings where id = listing.id;
end;
$$;

create or replace function public.buy_market_player(p_listing_id uuid, p_buyer_club_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  listing public.market_listings%rowtype;
  current_owner_id uuid;
begin
  if auth.uid() is null or not public.is_club_member(p_buyer_club_id) then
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

  perform 1
  from public.clubs
  where id in (p_buyer_club_id, listing.seller_club_id)
  order by id
  for update;

  if (select count(*) from public.players where club_id = p_buyer_club_id) >= 25 then
    raise exception 'The buying club has reached the twenty-five player squad limit';
  end if;
  if (select count(*) from public.players where club_id = listing.seller_club_id) <= 11 then
    raise exception 'The selling club must retain at least eleven players';
  end if;
  if exists (select 1 from public.squad_selections where player_id = listing.player_id) then
    raise exception 'The listed player is currently selected for a match';
  end if;
  if exists (
    select 1
    from public.matchmaking_queue
    where club_id in (p_buyer_club_id, listing.seller_club_id)
  ) or exists (
    select 1
    from public.matches
    where status in ('queued', 'playing')
      and (p_buyer_club_id in (home_club_id, away_club_id)
        or listing.seller_club_id in (home_club_id, away_club_id))
  ) then
    raise exception 'A transfer cannot settle while either club has an active fixture request';
  end if;

  update public.clubs
  set balance = balance - listing.asking_price
  where id = p_buyer_club_id and balance >= listing.asking_price;
  if not found then
    raise exception 'Insufficient club funds';
  end if;

  update public.clubs
  set balance = balance + listing.asking_price
  where id = listing.seller_club_id
    and balance <= 9007199254740991 - listing.asking_price;
  if not found then
    raise exception 'The selling club balance cannot accept this payment';
  end if;

  update public.players
  set club_id = p_buyer_club_id
  where id = listing.player_id and club_id = listing.seller_club_id
  returning club_id into current_owner_id;
  if not found or current_owner_id <> p_buyer_club_id then
    raise exception 'The listed player is no longer owned by the seller';
  end if;

  delete from public.market_listings where id = listing.id;
end;
$$;

create or replace function public.prevent_selecting_listed_player()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.market_listings where player_id = new.player_id) then
    raise exception 'A listed player cannot be selected for a match';
  end if;
  return new;
end;
$$;

create trigger squad_selection_rejects_listed_players
  before insert or update on public.squad_selections
  for each row execute function public.prevent_selecting_listed_player();

create or replace function public.enter_competition(p_competition_id uuid, p_club_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  competition public.competitions%rowtype;
begin
  if auth.uid() is null or not public.is_club_member(p_club_id) then
    raise exception 'You are not a member of this club';
  end if;

  select * into competition
  from public.competitions
  where id = p_competition_id
  for update;
  if not found then
    raise exception 'This competition is not available';
  end if;
  if competition.competition_type not in ('league', 'knockout') then
    raise exception 'This competition type uses matchmaking rather than tournament entry';
  end if;
  if competition.status <> 'registration' then
    raise exception 'Registration for this competition is closed';
  end if;
  if exists (
    select 1 from public.competition_entries
    where competition_id = p_competition_id and club_id = p_club_id
  ) then
    raise exception 'This club is already registered';
  end if;
  if (select count(*) from public.competition_entries where competition_id = p_competition_id)
     >= competition.max_entries then
    raise exception 'This competition has reached its entry limit';
  end if;
  if (select count(*) from public.players where club_id = p_club_id) < 11
     or not exists (select 1 from public.players where club_id = p_club_id and position = 'GK') then
    raise exception 'Register at least eleven players, including a goalkeeper, before entering';
  end if;

  insert into public.competition_entries (competition_id, club_id)
  values (p_competition_id, p_club_id);
end;
$$;

create or replace function public.start_competition(p_competition_id uuid, p_club_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  competition public.competitions%rowtype;
  club_order uuid[];
  next_order uuid[];
  entrant_count integer;
  round_count integer;
  round_index integer;
  slot_index integer;
  first_club uuid;
  second_club uuid;
  pair_slot integer;
begin
  if auth.uid() is null or not public.is_club_member(p_club_id) then
    raise exception 'You are not a member of this club';
  end if;

  select * into competition
  from public.competitions
  where id = p_competition_id
  for update;
  if not found or competition.status <> 'registration' then
    raise exception 'This competition is no longer accepting a start request';
  end if;
  if competition.starts_at > now() then
    raise exception 'This competition has not reached its start time';
  end if;
  if competition.competition_type not in ('league', 'knockout') then
    raise exception 'This competition type does not use a tournament bracket';
  end if;
  if not exists (
    select 1 from public.competition_entries
    where competition_id = p_competition_id and club_id = p_club_id
  ) then
    raise exception 'Only a registered club can start this competition';
  end if;

  select array_agg(club_id order by entered_at, club_id)
  into club_order
  from public.competition_entries
  where competition_id = p_competition_id;
  entrant_count := cardinality(club_order);
  if entrant_count < 2 then
    raise exception 'At least two clubs must register before starting';
  end if;
  if entrant_count > competition.max_entries then
    raise exception 'This competition has more entrants than its configured limit';
  end if;
  if competition.competition_type = 'knockout'
     and entrant_count not in (2, 4, 8, 16) then
    raise exception 'Knockout competitions require 2, 4, 8, or 16 entrants';
  end if;
  if exists (
    select 1
    from public.competition_entries e
    where e.competition_id = p_competition_id
      and (
        (select count(*) from public.players p where p.club_id = e.club_id) < 11
        or not exists (select 1 from public.players p where p.club_id = e.club_id and p.position = 'GK')
      )
  ) then
    raise exception 'Every registered club must have at least eleven players and a goalkeeper';
  end if;

  if competition.competition_type = 'league' then
    if mod(entrant_count, 2) = 1 then
      club_order := array_append(club_order, null::uuid);
    end if;
    round_count := cardinality(club_order) - 1;
    for round_index in 1..round_count loop
      for slot_index in 1..(cardinality(club_order) / 2) loop
        first_club := club_order[slot_index];
        second_club := club_order[cardinality(club_order) - slot_index + 1];
        if first_club is not null and second_club is not null then
          pair_slot := slot_index;
          if mod(round_index + slot_index, 2) = 0 then
            insert into public.matches (
              home_club_id, away_club_id, status, match_type, competition_id, round_number, bracket_slot
            ) values (
              first_club, second_club, 'queued', 'league', p_competition_id, round_index, pair_slot
            );
          else
            insert into public.matches (
              home_club_id, away_club_id, status, match_type, competition_id, round_number, bracket_slot
            ) values (
              second_club, first_club, 'queued', 'league', p_competition_id, round_index, pair_slot
            );
          end if;
        end if;
      end loop;
      next_order := array[club_order[1], club_order[cardinality(club_order)]];
      for slot_index in 2..(cardinality(club_order) - 1) loop
        next_order := array_append(next_order, club_order[slot_index]);
      end loop;
      club_order := next_order;
    end loop;
  else
    for slot_index in 1..(entrant_count / 2) loop
      insert into public.matches (
        home_club_id, away_club_id, status, match_type, competition_id, round_number, bracket_slot
      ) values (
        club_order[slot_index * 2 - 1],
        club_order[slot_index * 2],
        'queued',
        'knockout',
        p_competition_id,
        1,
        slot_index
      );
    end loop;
  end if;

  delete from public.matchmaking_queue q
  where exists (
    select 1
    from public.competition_entries e
    where e.competition_id = p_competition_id and e.club_id = q.club_id
  );

  update public.competitions
  set status = 'in_progress', current_round = 1
  where id = p_competition_id and status = 'registration';
end;
$$;

create or replace function public.browse_competition_standings(p_competition_id uuid)
returns table (
  competition_id uuid,
  club_id uuid,
  club_name text,
  played integer,
  wins integer,
  draws integer,
  losses integer,
  goals_for integer,
  goals_against integer,
  points integer,
  eliminated_round smallint,
  final_rank smallint,
  currency_rewarded bigint,
  experience_rewarded bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.competition_id, e.club_id, c.name, e.played, e.wins, e.draws, e.losses,
         e.goals_for, e.goals_against, e.points, e.eliminated_round, e.final_rank,
         e.currency_rewarded, e.experience_rewarded
  from public.competition_entries e
  join public.clubs c on c.id = e.club_id
  where e.competition_id = p_competition_id
    and auth.uid() is not null
  order by e.final_rank nulls last, e.points desc,
           (e.goals_for - e.goals_against) desc, e.goals_for desc, c.name;
$$;

create or replace function public.resolve_match_winner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status <> 'completed' or old.status = 'completed' then
    return new;
  end if;
  if new.home_score is null or new.away_score is null then
    raise exception 'A completed fixture must have a final score';
  end if;

  if new.home_score > new.away_score then
    new.winner_club_id := new.home_club_id;
    new.decision := 'score';
  elsif new.away_score > new.home_score then
    new.winner_club_id := new.away_club_id;
    new.decision := 'score';
  elsif new.match_type = 'knockout' then
    select c.id into new.winner_club_id
    from public.clubs c
    where c.id in (new.home_club_id, new.away_club_id)
    order by c.ranked_rating desc, c.id
    limit 1;
    new.decision := 'club_rating_tiebreak';
  else
    new.winner_club_id := null;
    new.decision := null;
  end if;
  return new;
end;
$$;

create trigger matches_resolve_winner_before_completion
  before update of status on public.matches
  for each row
  when (old.status is distinct from new.status and new.status = 'completed')
  execute function public.resolve_match_winner();

create or replace function public.finish_competition(p_competition_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  competition public.competitions%rowtype;
  winner_id uuid;
  entry record;
  current_balance bigint;
  current_experience bigint;
  awarded_currency bigint;
  awarded_experience bigint;
begin
  select * into competition
  from public.competitions
  where id = p_competition_id
  for update;
  if not found or competition.status <> 'in_progress' then
    raise exception 'This competition cannot be settled';
  end if;

  if competition.competition_type = 'league' then
    with ranked_entries as (
      select e.id,
             row_number() over (
               order by e.points desc,
                        (e.goals_for - e.goals_against) desc,
                        e.goals_for desc,
                        e.club_id
             )::smallint as final_rank
      from public.competition_entries e
      where e.competition_id = p_competition_id
    )
    update public.competition_entries e
    set final_rank = ranked_entries.final_rank
    from ranked_entries
    where e.id = ranked_entries.id;

    select club_id into winner_id
    from public.competition_entries
    where competition_id = p_competition_id and final_rank = 1;
  else
    select winner_club_id into winner_id
    from public.matches
    where competition_id = p_competition_id
      and round_number = competition.current_round
      and status = 'completed'
    order by bracket_slot
    limit 1;
    if winner_id is null then
      raise exception 'The final knockout fixture has no resolved winner';
    end if;

    update public.competition_entries
    set final_rank = case
      when club_id = winner_id then 1
      when eliminated_round = competition.current_round then 2
      else competition.current_round - eliminated_round + 2
    end
    where competition_id = p_competition_id;
  end if;

  if winner_id is null then
    raise exception 'This competition has no eligible winner';
  end if;

  update public.competitions
  set status = 'completed', winner_club_id = winner_id, completed_at = now()
  where id = p_competition_id and status = 'in_progress';
  if not found then
    raise exception 'This competition has already been settled';
  end if;

  for entry in
    select e.id, e.club_id, e.final_rank
    from public.competition_entries e
    where e.competition_id = p_competition_id
    order by e.club_id
    for update
  loop
    select c.balance, c.experience_points
    into current_balance, current_experience
    from public.clubs c
    where c.id = entry.club_id
    for update;
    if not found then
      raise exception 'A registered club no longer exists';
    end if;

    awarded_currency := case
      when entry.final_rank = 1
        then least(competition.reward_currency, 9007199254740991 - current_balance)
      else 0
    end;
    awarded_experience := least(
      competition.reward_experience,
      greatest(0, 9223372036854775807 - current_experience)
    );

    update public.clubs
    set balance = balance + awarded_currency,
        experience_points = experience_points + awarded_experience
    where id = entry.club_id;
    update public.competition_entries
    set currency_rewarded = awarded_currency,
        experience_rewarded = awarded_experience
    where id = entry.id;
  end loop;
end;
$$;

create or replace function public.advance_competition_after_match()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  competition public.competitions%rowtype;
  home_points integer;
  away_points integer;
  winners uuid[];
  next_round smallint;
  pair_index integer;
  home_rating integer;
  away_rating integer;
  expected_home double precision;
  score_home double precision;
  rating_delta integer;
begin
  if new.status <> 'completed' or old.status = 'completed' then
    return new;
  end if;

  if new.match_type = 'ranked' then
    perform 1
    from public.clubs
    where id in (new.home_club_id, new.away_club_id)
    order by id
    for update;

    select ranked_rating into home_rating
    from public.clubs where id = new.home_club_id;
    select ranked_rating into away_rating
    from public.clubs where id = new.away_club_id;
    expected_home := 1.0 / (1.0 + power(10.0, (away_rating - home_rating)::double precision / 400.0));
    score_home := case
      when new.home_score > new.away_score then 1.0
      when new.home_score = new.away_score then 0.5
      else 0.0
    end;
    rating_delta := round(32 * (score_home - expected_home))::integer;
    update public.clubs
    set ranked_rating = greatest(100, least(4000, ranked_rating + rating_delta))
    where id = new.home_club_id;
    update public.clubs
    set ranked_rating = greatest(100, least(4000, ranked_rating - rating_delta))
    where id = new.away_club_id;
  end if;

  if new.competition_id is null then
    return new;
  end if;

  select * into competition
  from public.competitions
  where id = new.competition_id
  for update;
  if not found or competition.status <> 'in_progress' then
    raise exception 'The completed fixture is not part of an active competition';
  end if;

  if competition.competition_type = 'league' then
    home_points := case
      when new.home_score > new.away_score then 3
      when new.home_score = new.away_score then 1
      else 0
    end;
    away_points := case
      when new.away_score > new.home_score then 3
      when new.home_score = new.away_score then 1
      else 0
    end;
  else
    home_points := case when new.winner_club_id = new.home_club_id then 3 else 0 end;
    away_points := case when new.winner_club_id = new.away_club_id then 3 else 0 end;
  end if;

  update public.competition_entries
  set played = played + 1,
      wins = wins + case when new.winner_club_id = new.home_club_id then 1 else 0 end,
      draws = draws + case when new.match_type = 'league' and new.home_score = new.away_score then 1 else 0 end,
      losses = losses + case when new.winner_club_id = new.away_club_id
        or (new.match_type = 'league' and new.home_score < new.away_score) then 1 else 0 end,
      goals_for = goals_for + new.home_score,
      goals_against = goals_against + new.away_score,
      points = points + home_points
  where competition_id = new.competition_id and club_id = new.home_club_id;
  if not found then
    raise exception 'The home club is not registered in this competition';
  end if;

  update public.competition_entries
  set played = played + 1,
      wins = wins + case when new.winner_club_id = new.away_club_id then 1 else 0 end,
      draws = draws + case when new.match_type = 'league' and new.home_score = new.away_score then 1 else 0 end,
      losses = losses + case when new.winner_club_id = new.home_club_id
        or (new.match_type = 'league' and new.away_score < new.home_score) then 1 else 0 end,
      goals_for = goals_for + new.away_score,
      goals_against = goals_against + new.home_score,
      points = points + away_points
  where competition_id = new.competition_id and club_id = new.away_club_id;
  if not found then
    raise exception 'The away club is not registered in this competition';
  end if;

  if competition.competition_type = 'knockout' then
    if new.winner_club_id is null then
      raise exception 'A knockout fixture must resolve to one winner';
    end if;
    update public.competition_entries
    set eliminated_round = new.round_number
    where competition_id = new.competition_id
      and club_id in (new.home_club_id, new.away_club_id)
      and club_id <> new.winner_club_id;
  end if;

  if exists (
    select 1 from public.matches
    where competition_id = new.competition_id
      and round_number = competition.current_round
      and status <> 'completed'
  ) then
    return new;
  end if;

  if competition.competition_type = 'league' then
    if exists (
      select 1 from public.matches
      where competition_id = new.competition_id
        and round_number = competition.current_round + 1
    ) then
      update public.competitions
      set current_round = current_round + 1
      where id = new.competition_id;
    else
      perform public.finish_competition(new.competition_id);
    end if;
  else
    select array_agg(winner_club_id order by bracket_slot)
    into winners
    from public.matches
    where competition_id = new.competition_id
      and round_number = competition.current_round
      and status = 'completed';
    if cardinality(winners) = 1 then
      perform public.finish_competition(new.competition_id);
    else
      next_round := competition.current_round + 1;
      for pair_index in 1..(cardinality(winners) / 2) loop
        insert into public.matches (
          home_club_id, away_club_id, status, match_type, competition_id, round_number, bracket_slot
        ) values (
          winners[pair_index * 2 - 1],
          winners[pair_index * 2],
          'queued',
          'knockout',
          new.competition_id,
          next_round,
          pair_index
        );
      end loop;
      update public.competitions
      set current_round = next_round
      where id = new.competition_id;
    end if;
  end if;

  return new;
end;
$$;

create trigger matches_advance_progression_after_completion
  after update of status on public.matches
  for each row
  when (old.status is distinct from new.status and new.status = 'completed')
  execute function public.advance_competition_after_match();

create or replace function public.matchmake_club(p_club_id uuid, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  opponent_club_id uuid;
  new_match_id uuid;
  requested_queue_type text;
  has_queue_entry boolean;
  competition_match public.matches%rowtype;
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

  select queue_type into requested_queue_type
  from public.matchmaking_queue
  where club_id = p_club_id
  for update;
  has_queue_entry := found;

  if exists (
    select 1 from public.matches
    where status = 'playing'
      and p_club_id in (home_club_id, away_club_id)
  ) then
    raise exception 'Your club already has a fixture in progress';
  end if;
  if (select count(*) from public.players where club_id = p_club_id) < 11
     or not exists (select 1 from public.players where club_id = p_club_id and position = 'GK') then
    raise exception 'Register at least eleven players, including a goalkeeper, before matchmaking';
  end if;

  select m.* into competition_match
  from public.matches m
  join public.competitions c on c.id = m.competition_id
  where m.status in ('queued', 'failed')
    and c.status = 'in_progress'
    and m.round_number = c.current_round
    and p_club_id in (m.home_club_id, m.away_club_id)
  order by m.round_number, m.bracket_slot, m.started_at
  limit 1
  for update of m skip locked;
  if found then
    update public.matches
    set status = 'playing', started_at = now(), completed_at = null
    where id = competition_match.id
    returning id into new_match_id;
    return new_match_id;
  end if;

  if not has_queue_entry then
    raise exception 'Your club is not in the matchmaking queue or awaiting a competition fixture';
  end if;

  select q.club_id into opponent_club_id
  from public.matchmaking_queue q
  where q.club_id <> p_club_id
    and q.queue_type = requested_queue_type
    and (select count(*) from public.players p where p.club_id = q.club_id) >= 11
    and exists (select 1 from public.players p where p.club_id = q.club_id and p.position = 'GK')
    and not exists (
      select 1 from public.matches active_match
      where active_match.status = 'playing'
        and q.club_id in (active_match.home_club_id, active_match.away_club_id)
    )
    and not exists (
      select 1
      from public.matches scheduled_match
      join public.competitions scheduled_competition on scheduled_competition.id = scheduled_match.competition_id
      where scheduled_match.status in ('queued', 'failed')
        and scheduled_competition.status = 'in_progress'
        and scheduled_match.round_number = scheduled_competition.current_round
        and q.club_id in (scheduled_match.home_club_id, scheduled_match.away_club_id)
    )
  order by q.queued_at asc
  limit 1
  for update of q skip locked;

  if opponent_club_id is null then
    return null;
  end if;

  delete from public.matchmaking_queue where club_id in (p_club_id, opponent_club_id);
  if random() < 0.5 then
    insert into public.matches (home_club_id, away_club_id, status, match_type)
    values (p_club_id, opponent_club_id, 'playing', requested_queue_type)
    returning id into new_match_id;
  else
    insert into public.matches (home_club_id, away_club_id, status, match_type)
    values (opponent_club_id, p_club_id, 'playing', requested_queue_type)
    returning id into new_match_id;
  end if;
  return new_match_id;
end;
$$;

insert into public.competitions (
  name, format, status, starts_at, competition_type, max_entries, reward_currency, reward_experience
)
select 'Touchline Open League - Season 1', 'Round-robin League', 'registration', now(),
       'league', 8, 250000, 500
where not exists (
  select 1 from public.competitions where name = 'Touchline Open League - Season 1'
);

insert into public.competitions (
  name, format, status, starts_at, competition_type, max_entries, reward_currency, reward_experience
)
select 'Touchline Knockout Cup - Season 1', 'Knockout Cup', 'registration', now(),
       'knockout', 8, 400000, 750
where not exists (
  select 1 from public.competitions where name = 'Touchline Knockout Cup - Season 1'
);

drop policy if exists "Club members can list their players" on public.market_listings;
drop policy if exists "Seller members can remove listings" on public.market_listings;
revoke insert, delete on public.market_listings from anon, authenticated;

drop policy if exists "Club members can enter their club" on public.competition_entries;
drop policy if exists "Club members can withdraw their entry" on public.competition_entries;
revoke insert, delete on public.competition_entries from anon, authenticated;

revoke insert on public.matchmaking_queue from authenticated;
grant insert (club_id, queue_type) on public.matchmaking_queue to authenticated;

revoke all on function public.create_market_listing(uuid, uuid, bigint) from public, anon;
grant execute on function public.create_market_listing(uuid, uuid, bigint) to authenticated;
revoke all on function public.cancel_market_listing(uuid) from public, anon;
grant execute on function public.cancel_market_listing(uuid) to authenticated;
revoke all on function public.buy_market_player(uuid, uuid) from public, anon;
grant execute on function public.buy_market_player(uuid, uuid) to authenticated;
revoke all on function public.enter_competition(uuid, uuid) from public, anon;
grant execute on function public.enter_competition(uuid, uuid) to authenticated;
revoke all on function public.start_competition(uuid, uuid) from public, anon;
grant execute on function public.start_competition(uuid, uuid) to authenticated;
revoke all on function public.browse_competition_standings(uuid) from public, anon;
grant execute on function public.browse_competition_standings(uuid) to authenticated;
revoke all on function public.finish_competition(uuid) from public, anon, authenticated;
revoke all on function public.resolve_match_winner() from public, anon, authenticated, service_role;
revoke all on function public.advance_competition_after_match() from public, anon, authenticated, service_role;
revoke all on function public.prevent_selecting_listed_player() from public, anon, authenticated, service_role;
revoke all on function public.matchmake_club(uuid, uuid) from public, anon, authenticated;
grant execute on function public.matchmake_club(uuid, uuid) to service_role;
