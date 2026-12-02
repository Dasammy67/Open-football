import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Pause, Play, RotateCcw, ShieldCheck } from "lucide-react";
import type { Json } from "../domain/json";
import type {
  Formation, MatchEvent, MatchEventOutcome, MatchEventType, MatchState, PassingStyle,
  SimulationPlayer, SimulationTeam, TeamMatchStatistics, TeamSide,
} from "../simulation/types";
import type { GameClient, MatchReplayData } from "../lib/gameData";
import { fetchMatchReplay } from "../lib/gameData";
import { readableError } from "../app/errors";
import { PitchRenderer } from "./PitchRenderer";

interface MatchReplayProps {
  client: GameClient;
  matchId: string;
  onExit: () => void;
}

const positions = new Set(["GK", "DEF", "MID", "FWD"]);
const formations = new Set<Formation>(["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2"]);
const passingStyles = new Set<PassingStyle>(["short", "mixed", "direct"]);
const eventTypes = new Set<MatchEventType>(["kickoff", "pass", "dribble", "tackle", "interception", "shot", "save", "goal", "substitution", "full-time"]);
const eventOutcomes = new Set<MatchEventOutcome>(["success", "failure", "saved", "missed", "intercepted", "neutral"]);

function blankTeamStatistics(): TeamMatchStatistics {
  return {
    possessionTicks: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    tacklesAttempted: 0,
    tacklesWon: 0,
    interceptions: 0,
    dribblesAttempted: 0,
    dribblesCompleted: 0,
    shots: 0,
    shotsOnTarget: 0,
    goals: 0,
    saves: 0,
    substitutions: 0,
  };
}

function blankEventStatistics(): MatchEvent["statistics"] {
  return {
    score: { home: 0, away: 0 },
    possessionPercent: { home: 50, away: 50 },
    home: blankTeamStatistics(),
    away: blankTeamStatistics(),
  };
}

function readTeamStatistics(value: Json | undefined): TeamMatchStatistics | null {
  if (!isRecord(value)) return null;
  const fields = [
    "possessionTicks", "passesAttempted", "passesCompleted", "tacklesAttempted", "tacklesWon",
    "interceptions", "dribblesAttempted", "dribblesCompleted", "shots", "shotsOnTarget", "goals",
    "saves", "substitutions",
  ] as const;
  const values = fields.map((field) => numberInRange(value[field], 0, 100000));
  if (!values.every((entry): entry is number => entry !== null && Number.isInteger(entry))) return null;
  return {
    possessionTicks: values[0],
    passesAttempted: values[1],
    passesCompleted: values[2],
    tacklesAttempted: values[3],
    tacklesWon: values[4],
    interceptions: values[5],
    dribblesAttempted: values[6],
    dribblesCompleted: values[7],
    shots: values[8],
    shotsOnTarget: values[9],
    goals: values[10],
    saves: values[11],
    substitutions: values[12],
  };
}

function readEventStatistics(value: Json): MatchEvent["statistics"] | null {
  if (!isRecord(value) || !isRecord(value.score) || !isRecord(value.possessionPercent)) return null;
  const homeScore = numberInRange(value.score.home, 0, 1000);
  const awayScore = numberInRange(value.score.away, 0, 1000);
  const homePossession = numberInRange(value.possessionPercent.home, 0, 100);
  const awayPossession = numberInRange(value.possessionPercent.away, 0, 100);
  const home = readTeamStatistics(value.home);
  const away = readTeamStatistics(value.away);
  if (homeScore === null || awayScore === null || homePossession === null || awayPossession === null || !home || !away) return null;
  return {
    score: { home: homeScore, away: awayScore },
    possessionPercent: { home: homePossession, away: awayPossession },
    home,
    away,
  };
}

function readEventMetrics(value: Json): MatchEvent["metrics"] {
  if (!isRecord(value)) return {};
  const metrics: MatchEvent["metrics"] = {};
  const successProbability = numberInRange(value.successProbability, 0, 1);
  const distance = numberInRange(value.distance, 0, 2);
  const expectedGoals = numberInRange(value.expectedGoals, 0, 1);
  const staminaRemaining = numberInRange(value.staminaRemaining, 0, 100);
  if (successProbability !== null) metrics.successProbability = successProbability;
  if (distance !== null) metrics.distance = distance;
  if (expectedGoals !== null) metrics.expectedGoals = expectedGoals;
  if (staminaRemaining !== null) metrics.staminaRemaining = staminaRemaining;
  return metrics;
}

function isRecord(value: Json | undefined): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberInRange(value: Json | undefined, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function readTeam(value: Json | null, side: TeamSide): SimulationTeam | null {
  if (!isRecord(value)) return null;
  const {
    id, name, formation, attackingMentality, defensiveMentality, pressing, defensiveLine,
    passingStyle, tempo, width, counterattacking, players, substitutes, substitutedOut, substitutionsUsed,
  } = value;
  if (typeof id !== "string" || typeof name !== "string" || typeof formation !== "string" ||
    !formations.has(formation as Formation) || !Array.isArray(players)) return null;
  const attack = numberInRange(attackingMentality, 0, 100);
  const defense = defensiveMentality === undefined ? 50 : numberInRange(defensiveMentality, 0, 100);
  const press = numberInRange(pressing, 0, 100);
  const line = defensiveLine === undefined ? 50 : numberInRange(defensiveLine, 0, 100);
  const teamTempo = tempo === undefined ? 50 : numberInRange(tempo, 0, 100);
  const teamWidth = width === undefined ? 50 : numberInRange(width, 0, 100);
  const teamPassingStyle = passingStyle === undefined ? "mixed" : passingStyle;
  const teamCounterattacking = counterattacking === undefined ? true : counterattacking;
  if (attack === null || defense === null || press === null || line === null || teamTempo === null ||
    teamWidth === null || typeof teamPassingStyle !== "string" ||
    !passingStyles.has(teamPassingStyle as PassingStyle) || typeof teamCounterattacking !== "boolean") return null;
  const parsedPlayers = readPlayers(players, side);
  const parsedSubstitutes = substitutes === undefined ? [] : Array.isArray(substitutes) ? readPlayers(substitutes, side) : null;
  const parsedSubstitutedOut = substitutedOut === undefined ? [] : Array.isArray(substitutedOut) ? readPlayers(substitutedOut, side) : null;
  const parsedSubstitutionsUsed = substitutionsUsed === undefined ? 0 : numberInRange(substitutionsUsed, 0, 5);
  if (!parsedPlayers || parsedPlayers.length !== 11 || !parsedPlayers.some((player) => player.position === "GK") ||
    !parsedSubstitutes || !parsedSubstitutedOut || parsedSubstitutionsUsed === null) return null;
  return {
    id,
    name,
    formation: formation as Formation,
    attackingMentality: attack,
    defensiveMentality: defense,
    pressing: press,
    defensiveLine: line,
    passingStyle: teamPassingStyle as PassingStyle,
    tempo: teamTempo,
    width: teamWidth,
    counterattacking: teamCounterattacking,
    players: parsedPlayers,
    substitutes: parsedSubstitutes,
    substitutedOut: parsedSubstitutedOut,
    substitutionsUsed: parsedSubstitutionsUsed,
  };
}

function readPlayers(value: Json[], side: TeamSide): SimulationPlayer[] | null {
  const result: SimulationPlayer[] = [];
  for (const rawPlayer of value) {
    if (!isRecord(rawPlayer)) return null;
    const { id, name, position, preferredRole, playingStyle, side: playerSide } = rawPlayer;
    if (typeof id !== "string" || typeof name !== "string" || typeof position !== "string" ||
      !positions.has(position) || typeof preferredRole !== "string" || typeof playingStyle !== "string" || playerSide !== side) return null;
    const x = numberInRange(rawPlayer.x, 0, 1);
    const y = numberInRange(rawPlayer.y, 0, 1);
    const formationX = rawPlayer.formationX === undefined ? x : numberInRange(rawPlayer.formationX, 0, 1);
    const formationY = rawPlayer.formationY === undefined ? y : numberInRange(rawPlayer.formationY, 0, 1);
    const pace = numberInRange(rawPlayer.pace, 1, 100);
    const shooting = numberInRange(rawPlayer.shooting, 1, 100);
    const passing = numberInRange(rawPlayer.passing, 1, 100);
    const dribbling = numberInRange(rawPlayer.dribbling, 1, 100);
    const defending = numberInRange(rawPlayer.defending, 1, 100);
    const physicality = numberInRange(rawPlayer.physicality, 1, 100);
    const stamina = numberInRange(rawPlayer.stamina, 1, 100);
    const strength = numberInRange(rawPlayer.strength, 1, 100);
    const positioning = numberInRange(rawPlayer.positioning, 1, 100);
    const composure = numberInRange(rawPlayer.composure, 1, 100);
    if (x === null || y === null || formationX === null || formationY === null || pace === null || shooting === null || passing === null ||
      dribbling === null || defending === null || physicality === null || stamina === null ||
      strength === null || positioning === null || composure === null) return null;
    const goalkeeperAttributes = position === "GK"
      ? readGoalkeeperAttributes(rawPlayer.goalkeeperAttributes, { defending, passing, positioning })
      : null;
    if (position === "GK" && !goalkeeperAttributes) return null;
    result.push({
      id,
      name,
      position: position as SimulationPlayer["position"],
      side,
      preferredRole,
      playingStyle,
      x,
      y,
      formationX,
      formationY,
      pace,
      shooting,
      passing,
      dribbling,
      defending,
      physicality,
      stamina,
      strength,
      positioning,
      composure,
      goalkeeperAttributes,
    });
  }
  return result;
}

function readGoalkeeperAttributes(
  value: Json | undefined,
  legacy: { defending: number; passing: number; positioning: number },
): SimulationPlayer["goalkeeperAttributes"] {
  if (!isRecord(value)) {
    return {
      diving: legacy.defending,
      reflexes: legacy.defending,
      handling: legacy.defending,
      positioning: legacy.positioning,
      kicking: legacy.passing,
    };
  }
  const diving = numberInRange(value.diving, 1, 100);
  const reflexes = numberInRange(value.reflexes, 1, 100);
  const handling = numberInRange(value.handling, 1, 100);
  const positioning = numberInRange(value.positioning, 1, 100);
  const kicking = numberInRange(value.kicking, 1, 100);
  return diving === null || reflexes === null || handling === null || positioning === null || kicking === null
    ? null
    : { diving, reflexes, handling, positioning, kicking };
}

function readPlayerPositions(value: Json, team: SimulationTeam): Map<string, { x: number; y: number }> | null {
  if (!Array.isArray(value)) return null;
  const result = new Map<string, { x: number; y: number }>();
  for (const rawPosition of value) {
    if (!isRecord(rawPosition) || typeof rawPosition.id !== "string") return null;
    const x = numberInRange(rawPosition.x, 0, 1);
    const y = numberInRange(rawPosition.y, 0, 1);
    if (x === null || y === null) return null;
    result.set(rawPosition.id, { x, y });
  }
  const rosterIds = new Set([...team.players, ...team.substitutes, ...team.substitutedOut].map((player) => player.id));
  if (result.size !== 11 || [...result.keys()].some((id) => !rosterIds.has(id))) return null;
  return result;
}

function buildFrameState(data: MatchReplayData, index: number, home: SimulationTeam, away: SimulationTeam): MatchState | null {
  const frame = data.frames[index];
  if (!frame) return null;
  if (index === data.frames.length - 1 &&
    (frame.home_score !== data.match.home_score || frame.away_score !== data.match.away_score)) return null;
  const homePositions = readPlayerPositions(frame.home_positions, home);
  const awayPositions = readPlayerPositions(frame.away_positions, away);
  const seed = data.match.simulation_seed;
  if (!homePositions || !awayPositions || seed === null || !Number.isSafeInteger(seed)) return null;
  const homePlayers = playersAtPositions(home, homePositions);
  const awayPlayers = playersAtPositions(away, awayPositions);
  if (!homePlayers || !awayPlayers) return null;
  const relevantEvents = data.events.filter((event) => event.minute <= frame.minute);
  if (relevantEvents.some((event) => !eventTypes.has(event.event_type as MatchEventType))) return null;
  const events: MatchEvent[] = relevantEvents.map((event) => ({
      id: event.id,
      minute: event.minute,
      type: event.event_type as MatchEventType,
      playerId: event.player_id,
      playerName: event.actor_name,
      teamId: event.team_id,
      teamName: event.team_name,
      targetPlayerId: event.target_player_id,
      targetPlayerName: event.target_player_name,
      outcome: eventOutcomes.has(event.outcome as MatchEventOutcome) ? event.outcome as MatchEventOutcome : "neutral",
      metrics: readEventMetrics(event.metrics),
      statistics: readEventStatistics(event.statistics) ?? blankEventStatistics(),
      detail: event.commentary,
    }));
  const latestStatistics = events[0]?.statistics ?? blankEventStatistics();
  return {
    initialSeed: seed,
    seed,
    tick: frame.minute,
    nextEventId: events.length,
    minute: frame.minute,
    status: frame.minute >= 90 ? "finished" : "playing",
    home: { ...home, players: homePlayers },
    away: { ...away, players: awayPlayers },
    ball: { x: frame.ball_x, y: frame.ball_y, ownerId: frame.ball_owner_id },
    score: { home: frame.home_score, away: frame.away_score },
    statistics: { home: latestStatistics.home, away: latestStatistics.away },
    events,
  };
}

function playersAtPositions(
  team: SimulationTeam,
  positionsById: Map<string, { x: number; y: number }>,
): SimulationPlayer[] | null {
  const roster = new Map([...team.players, ...team.substitutes, ...team.substitutedOut].map((player) => [player.id, player]));
  const players: SimulationPlayer[] = [];
  for (const [id, position] of positionsById) {
    const player = roster.get(id);
    if (!player) return null;
    players.push({ ...player, ...position });
  }
  return players.length === 11 && players.some((player) => player.position === "GK") ? players : null;
}

export function MatchReplay({ client, matchId, onExit }: MatchReplayProps) {
  const [data, setData] = useState<MatchReplayData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    void fetchMatchReplay(client, matchId).then((result) => {
      if (!active) return;
      if (result.match.status !== "completed" || result.frames.length === 0) {
        setLoadError("This match does not have a completed, replayable result.");
      } else {
        setData(result);
        setFrameIndex(0);
        setPlaying(true);
      }
      setLoading(false);
    }).catch((reason: unknown) => {
      if (active) {
        setLoadError(readableError(reason));
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [client, matchId]);

  const home = useMemo(() => data ? readTeam(data.match.home_snapshot, "home") : null, [data]);
  const away = useMemo(() => data ? readTeam(data.match.away_snapshot, "away") : null, [data]);
  const state = useMemo(() => data && home && away ? buildFrameState(data, frameIndex, home, away) : null, [data, frameIndex, home, away]);

  useEffect(() => {
    if (!playing || !data || frameIndex >= data.frames.length - 1) {
      if (data && frameIndex >= data.frames.length - 1) setPlaying(false);
      return;
    }
    const timer = window.setInterval(() => setFrameIndex((value) => Math.min(value + 1, data.frames.length - 1)), 350);
    return () => window.clearInterval(timer);
  }, [data, frameIndex, playing]);

  if (loading) return <div className="loading-screen"><span className="brand-mark"><span className="brand-dot" /></span>Loading official match replay…</div>;
  if (loadError || !data || !state || !home || !away) {
    return <section className="surface-card replay-error"><p className="form-error" role="alert">{loadError || "Stored match frames could not be read."}</p><button className="button button-secondary" onClick={onExit}><ArrowLeft size={15} /> Back</button></section>;
  }

  const events = data.events.filter((event) => event.minute <= state.minute).slice(0, 12);
  const finished = frameIndex === data.frames.length - 1;
  return (
    <div className="match-demo-page replay-page">
      <header className="demo-header">
        <div className="demo-header-left"><button className="icon-button" aria-label="Back to match history" onClick={onExit}><ArrowLeft size={18} /></button><div className="brand-lockup"><span className="brand-mark"><span className="brand-dot" /></span> TOUCHLINE <span className="demo-tag">OFFICIAL MATCH REPLAY</span></div></div>
        <div className="demo-warning official-replay-note"><ShieldCheck size={15} /> Server-simulated result · Match {matchId.slice(0, 8).toUpperCase()}</div>
      </header>
      <div className="match-layout">
        <section className="match-main">
          <div className="match-scoreboard">
            <div className="match-team-label home">{home.name}<small>{home.formation}</small></div>
            <div className="score-block"><span className="score-numbers">{state.score.home}<i>:</i>{state.score.away}</span><span className={`match-clock ${!finished ? "live" : ""}`}>{finished ? "FULL TIME" : `${String(state.minute).padStart(2, "0")}:00`}</span></div>
            <div className="match-team-label away">{away.name}<small>{away.formation}</small></div>
          </div>
          <div className="pitch-frame"><PitchRenderer state={state} /></div>
          <div className="match-controls">
            <div className="match-state-copy">{finished ? "Official final result." : `Match replay · ${frameIndex + 1} of ${data.frames.length}`}</div>
            <div className="button-row">
              <button className="button button-secondary" onClick={() => { setFrameIndex(0); setPlaying(false); }}><RotateCcw size={15} /> Restart</button>
              <button className="button button-primary" disabled={finished} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={15} /> : <Play size={15} />} {playing ? "Pause" : "Resume"}</button>
            </div>
          </div>
        </section>
        <aside className="match-sidebar">
          <div className="panel-heading"><div><span className="eyebrow">OFFICIAL COMMENTARY</span><h2>Match feed</h2></div><span className="event-count">{data.events.length} events</span></div>
          <div className="commentary-list" aria-live="polite">
            {events.map((event) => <article className={`commentary-item ${event.event_type === "goal" ? "commentary-goal" : ""}`} key={event.id}>
              <span className="commentary-minute">{event.minute}&apos;</span><div><strong>{event.actor_name}</strong><p>{event.commentary}</p></div>
            </article>)}
          </div>
          <p className="fixture-disclaimer">This replay uses the match frames, event feed, and final score saved by the trusted server-side simulation.</p>
        </aside>
      </div>
    </div>
  );
}
