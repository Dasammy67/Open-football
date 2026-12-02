import type { SupabaseClient } from "@supabase/supabase-js";
import type { Player } from "../domain/player";
import type {
  ClubRow,
  CompetitionEntryRow,
  CompetitionRow,
  CompetitionStandingRow,
  MatchEventRow,
  MatchFrameRow,
  Database,
  MarketBrowserRow,
  MatchRow,
  MatchmakingQueueRow,
  TacticsRow,
} from "../domain/database.types";

export type GameClient = SupabaseClient<Database>;

export interface MatchReplayData {
  match: MatchRow;
  frames: MatchFrameRow[];
  events: MatchEventRow[];
}

export interface MatchHistoryRecord {
  match: MatchRow;
  events: MatchEventRow[];
}

export async function fetchClub(client: GameClient, userId: string): Promise<ClubRow | null> {
  const { data, error } = await client.from("clubs")
    .select("id,name,short_name,created_by,balance,experience_points,ranked_rating,created_at")
    .eq("created_by", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function createClub(client: GameClient, name: string, shortName: string): Promise<string> {
  const { data, error } = await client.rpc("create_club", {
    p_name: name.trim(),
    p_short_name: shortName.trim().toUpperCase(),
  });
  if (error) throw error;
  return data;
}

export async function fetchTactics(client: GameClient, clubId: string): Promise<TacticsRow | null> {
  const { data, error } = await client.from("tactics").select("*").eq("club_id", clubId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveTacticalPlan(
  client: GameClient,
  clubId: string,
  tactics: Omit<TacticsRow, "club_id" | "updated_at">,
  starterIds: string[],
  substituteIds: string[],
): Promise<void> {
  const { error } = await client.rpc("save_tactical_plan", {
    p_club_id: clubId,
    p_formation: tactics.formation,
    p_attacking_mentality: tactics.attacking_mentality,
    p_defensive_mentality: tactics.defensive_mentality,
    p_pressing: tactics.pressing,
    p_defensive_line: tactics.defensive_line,
    p_passing_style: tactics.passing_style,
    p_tempo: tactics.tempo,
    p_width: tactics.width,
    p_counterattacking: tactics.counterattacking,
    p_starter_ids: starterIds,
    p_substitute_ids: substituteIds,
  });
  if (error) throw error;
}

export async function fetchMarket(client: GameClient): Promise<MarketBrowserRow[]> {
  const { data, error } = await client.rpc("browse_market");
  if (error) throw error;
  return data;
}

export async function listPlayer(client: GameClient, player: Player, askingPrice: number): Promise<void> {
  const { error } = await client.rpc("create_market_listing", {
    p_player_id: player.id,
    p_seller_club_id: player.clubId,
    p_asking_price: askingPrice,
  });
  if (error) throw error;
}

export async function cancelListing(client: GameClient, listingId: string): Promise<void> {
  const { error } = await client.rpc("cancel_market_listing", { p_listing_id: listingId });
  if (error) throw error;
}

export async function buyPlayer(client: GameClient, listingId: string, buyerClubId: string): Promise<void> {
  const { error } = await client.rpc("buy_market_player", {
    p_listing_id: listingId,
    p_buyer_club_id: buyerClubId,
  });
  if (error) throw error;
}

export async function fetchQueueEntry(client: GameClient, clubId: string): Promise<MatchmakingQueueRow | null> {
  const { data, error } = await client.from("matchmaking_queue").select("*").eq("club_id", clubId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function joinQueue(client: GameClient, clubId: string, queueType: "friendly" | "ranked"): Promise<void> {
  const { error } = await client.from("matchmaking_queue").insert({ club_id: clubId, queue_type: queueType });
  if (error) throw error;
}

export async function leaveQueue(client: GameClient, clubId: string): Promise<void> {
  const { error } = await client.from("matchmaking_queue").delete().eq("club_id", clubId);
  if (error) throw error;
}

export async function fetchMatches(client: GameClient, clubId: string): Promise<MatchRow[]> {
  const { data, error } = await client
    .from("matches")
    .select("*")
    .or(`home_club_id.eq.${clubId},away_club_id.eq.${clubId}`)
    .order("started_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  return data;
}

export async function fetchMatchHistory(client: GameClient, clubId: string): Promise<MatchHistoryRecord[]> {
  const matches = await fetchMatches(client, clubId);
  if (matches.length === 0) return [];

  const { data, error } = await client.from("match_events")
    .select("*")
    .in("match_id", matches.map((match) => match.id))
    .order("minute", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;

  const eventsByMatch = new Map<string, MatchEventRow[]>();
  for (const event of data) {
    const events = eventsByMatch.get(event.match_id) ?? [];
    events.push(event);
    eventsByMatch.set(event.match_id, events);
  }
  return matches.map((match) => ({ match, events: eventsByMatch.get(match.id) ?? [] }));
}

export async function fetchMatchReplay(client: GameClient, matchId: string): Promise<MatchReplayData> {
  const [matchResult, framesResult, eventsResult] = await Promise.all([
    client.from("matches").select("*").eq("id", matchId).single(),
    client.from("match_frames").select("*").eq("match_id", matchId).order("minute", { ascending: true }),
    client.from("match_events").select("*").eq("match_id", matchId).order("minute", { ascending: false }).order("id", { ascending: false }),
  ]);
  if (matchResult.error) throw matchResult.error;
  if (framesResult.error) throw framesResult.error;
  if (eventsResult.error) throw eventsResult.error;
  return { match: matchResult.data, frames: framesResult.data, events: eventsResult.data };
}

export async function fetchCompetitions(client: GameClient): Promise<CompetitionRow[]> {
  const { data, error } = await client.from("competitions").select("*").order("starts_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function fetchCompetitionEntries(client: GameClient, clubId: string): Promise<CompetitionEntryRow[]> {
  const { data, error } = await client.from("competition_entries").select("*").eq("club_id", clubId);
  if (error) throw error;
  return data;
}

export async function enterCompetition(client: GameClient, competitionId: string, clubId: string): Promise<void> {
  const { error } = await client.rpc("enter_competition", {
    p_competition_id: competitionId,
    p_club_id: clubId,
  });
  if (error) throw error;
}

export async function startCompetition(client: GameClient, competitionId: string, clubId: string): Promise<void> {
  const { error } = await client.rpc("start_competition", {
    p_competition_id: competitionId,
    p_club_id: clubId,
  });
  if (error) throw error;
}

export async function fetchCompetitionStandings(
  client: GameClient,
  competitionId: string,
): Promise<CompetitionStandingRow[]> {
  const { data, error } = await client.rpc("browse_competition_standings", {
    p_competition_id: competitionId,
  });
  if (error) throw error;
  return data;
}

export async function fetchCompetitionFixtures(client: GameClient, clubId: string): Promise<MatchRow[]> {
  const { data, error } = await client.from("matches")
    .select("*")
    .or(`home_club_id.eq.${clubId},away_club_id.eq.${clubId}`)
    .not("competition_id", "is", null)
    .order("round_number", { ascending: true })
    .order("started_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function updateClub(
  client: GameClient,
  clubId: string,
  values: Pick<ClubRow, "name" | "short_name">,
): Promise<void> {
  const { error } = await client.from("clubs").update({
    name: values.name.trim(),
    short_name: values.short_name.trim().toUpperCase(),
  }).eq("id", clubId);
  if (error) throw error;
}

