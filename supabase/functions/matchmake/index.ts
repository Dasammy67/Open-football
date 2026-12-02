import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import type { Json } from "../../../src/domain/json.ts";
import type { Database, PlayerRow, SquadSelectionRow, TacticsRow } from "../../../src/domain/database.types.ts";
import { FORMATION_REQUIREMENTS, FORMATION_SLOTS, type Formation as DomainFormation, type Position } from "../../../src/domain/player.ts";
import type {
  Formation, MatchEventMetrics, MatchStatistics, SimulationPlayer, SimulationTeam,
  TeamMatchStatistics, TeamSide,
} from "../../../src/simulation/types.ts";
import { createMatch, stepMatch } from "../../../src/simulation/engine.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface MatchmakingResponse {
  status: "waiting" | "completed";
  matchId?: string;
  homeScore?: number;
  awayScore?: number;
}

function jsonResponse(body: MatchmakingResponse | { error: string }, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const formationValues = new Set<Formation>(["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2"]);

function buildTeam(
  club: { id: string; name: string },
  rows: PlayerRow[],
  tactics: TacticsRow,
  selectionRows: SquadSelectionRow[],
  side: TeamSide,
): SimulationTeam {
  if (!formationValues.has(tactics.formation as Formation)) {
    throw new Error(`${club.name} has an unsupported formation.`);
  }
  const formation = tactics.formation as DomainFormation;
  const { starters, substitutes } = chooseSquad(rows, selectionRows, formation, club.name);
  const slots = FORMATION_SLOTS[formation];
  const players = starters.map((player, index): SimulationPlayer => {
    const tacticalSlot = slots[index];
    if (!tacticalSlot || player.position !== tacticalSlot.position) {
      throw new Error(`${player.name} does not match their assigned ${formation} position.`);
    }
    const slotX = tacticalSlot.x / 100;
    return toSimulationPlayer(player, side, side === "home" ? slotX : 1 - slotX, tacticalSlot.y / 100);
  });
  const bench = substitutes.map((player, index): SimulationPlayer => ({
    ...toSimulationPlayer(player, side, side === "home" ? 0.45 : 0.55, 0.1 + index * 0.1),
  }));
  return {
    id: club.id,
    name: club.name,
    formation,
    attackingMentality: tactics.attacking_mentality,
    defensiveMentality: tactics.defensive_mentality,
    pressing: tactics.pressing,
    defensiveLine: tactics.defensive_line,
    passingStyle: tactics.passing_style,
    tempo: tactics.tempo,
    width: tactics.width,
    counterattacking: tactics.counterattacking,
    players,
    substitutes: bench,
    substitutedOut: [],
    substitutionsUsed: 0,
  };
}

function chooseSquad(
  rows: PlayerRow[],
  selectionRows: SquadSelectionRow[],
  formation: DomainFormation,
  clubName: string,
): { starters: PlayerRow[]; substitutes: PlayerRow[] } {
  const playerById = new Map(rows.map((player) => [player.id, player]));
  let starters: PlayerRow[];
  let substitutes: PlayerRow[];
  if (selectionRows.length > 0) {
    starters = selectionRows.filter((selection) => selection.selection_role === "starter")
      .sort((left, right) => left.slot_order - right.slot_order)
      .map((selection) => playerById.get(selection.player_id))
      .filter((player): player is PlayerRow => player !== undefined);
    substitutes = selectionRows.filter((selection) => selection.selection_role === "substitute")
      .sort((left, right) => left.slot_order - right.slot_order)
      .map((selection) => playerById.get(selection.player_id))
      .filter((player): player is PlayerRow => player !== undefined);
    if (starters.length !== 11) throw new Error(`${clubName} has an incomplete saved starting XI. Update the matchday squad.`);
  } else {
    const remaining = new Map(rows.map((player) => [player.id, player]));
    starters = [];
    for (const position of ["GK", "DEF", "MID", "FWD"] satisfies Position[]) {
      const selected = [...remaining.values()]
        .filter((player) => player.position === position)
        .sort(byRating)
        .slice(0, FORMATION_REQUIREMENTS[formation][position]);
      starters.push(...selected);
      for (const player of selected) remaining.delete(player.id);
    }
    substitutes = [...remaining.values()].sort(byRating).slice(0, 7);
  }

  const requirements = FORMATION_REQUIREMENTS[formation];
  const counts = starters.reduce<Record<Position, number>>((result, player) => {
    result[player.position] += 1;
    return result;
  }, { GK: 0, DEF: 0, MID: 0, FWD: 0 });
  if (counts.GK !== requirements.GK || counts.DEF !== requirements.DEF ||
      counts.MID !== requirements.MID || counts.FWD !== requirements.FWD) {
    throw new Error(`${clubName}'s starting XI does not match the ${formation} formation.`);
  }
  if (starters.some((player, index) => player.position !== FORMATION_SLOTS[formation][index]?.position)) {
    throw new Error(`${clubName}'s saved players do not match their assigned formation positions.`);
  }
  return { starters, substitutes };
}

function goalkeeperAttributesFor(player: PlayerRow): NonNullable<SimulationPlayer["goalkeeperAttributes"]> {
  if (player.diving === null || player.reflexes === null || player.handling === null ||
    player.goalkeeper_positioning === null || player.kicking === null) {
    throw new Error(`Goalkeeper ${player.name} has incomplete goalkeeper attributes.`);
  }
  return {
    diving: player.diving,
    reflexes: player.reflexes,
    handling: player.handling,
    positioning: player.goalkeeper_positioning,
    kicking: player.kicking,
  };
}

function toSimulationPlayer(player: PlayerRow, side: TeamSide, x: number, y: number): SimulationPlayer {
  return {
    id: player.id,
    name: player.name,
    side,
    position: player.position,
    x,
    y,
    formationX: x,
    formationY: y,
    preferredRole: player.preferred_role,
    playingStyle: player.playing_style,
    pace: player.pace,
    shooting: player.shooting,
    passing: player.passing,
    dribbling: player.dribbling,
    defending: player.defending,
    physicality: player.physicality,
    stamina: player.stamina,
    strength: player.strength,
    positioning: player.positioning,
    composure: player.composure,
    goalkeeperAttributes: player.position === "GK" ? goalkeeperAttributesFor(player) : null,
  };
}

function byRating(left: PlayerRow, right: PlayerRow): number {
  return right.overall_rating - left.overall_rating;
}

function positions(players: SimulationPlayer[]) {
  return players.map(({ id, x, y }) => ({ id, x, y }));
}

function metricsJson(metrics: MatchEventMetrics): Json {
  return {
    successProbability: metrics.successProbability,
    distance: metrics.distance,
    expectedGoals: metrics.expectedGoals,
    staminaRemaining: metrics.staminaRemaining,
  };
}

function teamStatisticsJson(statistics: TeamMatchStatistics): Json {
  return {
    possessionTicks: statistics.possessionTicks,
    passesAttempted: statistics.passesAttempted,
    passesCompleted: statistics.passesCompleted,
    tacklesAttempted: statistics.tacklesAttempted,
    tacklesWon: statistics.tacklesWon,
    interceptions: statistics.interceptions,
    dribblesAttempted: statistics.dribblesAttempted,
    dribblesCompleted: statistics.dribblesCompleted,
    shots: statistics.shots,
    shotsOnTarget: statistics.shotsOnTarget,
    goals: statistics.goals,
    saves: statistics.saves,
    substitutions: statistics.substitutions,
  };
}

function matchStatisticsJson(statistics: MatchStatistics): Json {
  return {
    score: { home: statistics.score.home, away: statistics.score.away },
    possessionPercent: {
      home: statistics.possessionPercent.home,
      away: statistics.possessionPercent.away,
    },
    home: teamStatisticsJson(statistics.home),
    away: teamStatisticsJson(statistics.away),
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const authHeader = request.headers.get("Authorization");
  const accessToken = authHeader?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse({ error: "Authentication required." }, 401);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Matchmaking is not configured on the server." }, 500);
  }
  const admin = createClient<Database>(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: authError } = await admin.auth.getUser(accessToken);
  if (authError || !userData.user) return jsonResponse({ error: "Your session is invalid or expired." }, 401);

  let matchId: string | null = null;
  try {
    const { data: membership, error: membershipError } = await admin
      .from("club_members")
      .select("club_id")
      .eq("user_id", userData.user.id)
      .order("joined_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) return jsonResponse({ error: "Create or join a club before matchmaking." }, 403);

    const { data: assignedMatchId, error: assignmentError } = await admin.rpc("matchmake_club", {
      p_club_id: membership.club_id,
      p_user_id: userData.user.id,
    });
    if (assignmentError) {
      const expected = assignmentError.message.includes("eleven players") || assignmentError.message.includes("not in the matchmaking queue");
      return jsonResponse({ error: assignmentError.message }, expected ? 409 : 500);
    }
    if (!assignedMatchId) return jsonResponse({ status: "waiting" });
    matchId = assignedMatchId;

    const { data: match, error: matchError } = await admin
      .from("matches")
      .select("id,home_club_id,away_club_id")
      .eq("id", matchId)
      .single();
    if (matchError) throw matchError;

    const [clubsResult, homePlayersResult, awayPlayersResult, homeTacticsResult, awayTacticsResult, homeSelectionResult, awaySelectionResult] = await Promise.all([
      admin.from("clubs").select("id,name").in("id", [match.home_club_id, match.away_club_id]),
      admin.from("players").select("*").eq("club_id", match.home_club_id),
      admin.from("players").select("*").eq("club_id", match.away_club_id),
      admin.from("tactics").select("*").eq("club_id", match.home_club_id).single(),
      admin.from("tactics").select("*").eq("club_id", match.away_club_id).single(),
      admin.from("squad_selections").select("*").eq("club_id", match.home_club_id).order("slot_order", { ascending: true }),
      admin.from("squad_selections").select("*").eq("club_id", match.away_club_id).order("slot_order", { ascending: true }),
    ]);
    if (clubsResult.error) throw clubsResult.error;
    if (homePlayersResult.error) throw homePlayersResult.error;
    if (awayPlayersResult.error) throw awayPlayersResult.error;
    if (homeTacticsResult.error) throw homeTacticsResult.error;
    if (awayTacticsResult.error) throw awayTacticsResult.error;
    if (homeSelectionResult.error) throw homeSelectionResult.error;
    if (awaySelectionResult.error) throw awaySelectionResult.error;

    const homeClub = clubsResult.data.find((club) => club.id === match.home_club_id);
    const awayClub = clubsResult.data.find((club) => club.id === match.away_club_id);
    if (!homeClub || !awayClub) throw new Error("A fixture club could not be loaded.");
    const home = buildTeam(homeClub, homePlayersResult.data, homeTacticsResult.data, homeSelectionResult.data, "home");
    const away = buildTeam(awayClub, awayPlayersResult.data, awayTacticsResult.data, awaySelectionResult.data, "away");
    const homeSnapshot = structuredClone(home);
    const awaySnapshot = structuredClone(away);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    const simulation = createMatch(home, away, seed);
    const frames = [];
    for (let minute = 0; minute < 90; minute += 1) {
      stepMatch(simulation);
      frames.push({
        match_id: matchId,
        minute: simulation.minute,
        ball_x: simulation.ball.x,
        ball_y: simulation.ball.y,
        ball_owner_id: simulation.ball.ownerId,
        home_score: simulation.score.home,
        away_score: simulation.score.away,
        home_positions: positions(simulation.home.players),
        away_positions: positions(simulation.away.players),
      });
    }

    const events = [...simulation.events].reverse().map((event) => ({
      match_id: matchId,
      minute: event.minute,
      event_type: event.type,
      player_id: event.playerId,
      team_id: event.teamId,
      target_player_id: event.targetPlayerId,
      target_player_name: event.targetPlayerName,
      outcome: event.outcome,
      metrics: metricsJson(event.metrics),
      statistics: matchStatisticsJson(event.statistics),
      actor_name: event.playerName,
      team_name: event.teamName,
      commentary: event.detail,
    }));
    const { error: resultError } = await admin.rpc("complete_match", {
      p_match_id: matchId,
      p_home_score: simulation.score.home,
      p_away_score: simulation.score.away,
      p_simulation_seed: seed,
      p_home_snapshot: homeSnapshot,
      p_away_snapshot: awaySnapshot,
      p_events: events,
      p_frames: frames,
    });
    if (resultError) throw resultError;

    return jsonResponse({
      status: "completed",
      matchId,
      homeScore: simulation.score.home,
      awayScore: simulation.score.away,
    });
  } catch (error) {
    if (matchId) {
      const { error: updateError } = await admin.from("matches").update({
        status: "failed",
        completed_at: new Date().toISOString(),
      }).eq("id", matchId);
      if (updateError) console.error("Could not mark failed match", updateError.message);
    }
    console.error("Matchmaking failed", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "The fixture could not be completed." }, 500);
  }
});
