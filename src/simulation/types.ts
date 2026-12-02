import type { GoalkeeperAttributes, PlayerAttributes, Position, Formation as PlayerFormation } from "../domain/player.ts";

export type TeamSide = "home" | "away";
export type Formation = PlayerFormation;
export type PassingStyle = "short" | "mixed" | "direct";
export type MatchEventType = "kickoff" | "pass" | "dribble" | "tackle" | "interception" | "shot" | "save" | "goal" | "substitution" | "full-time";
export type MatchEventOutcome = "success" | "failure" | "saved" | "missed" | "intercepted" | "neutral";
export type MatchStatus = "playing" | "finished";

export interface TeamMatchStatistics {
  possessionTicks: number;
  passesAttempted: number;
  passesCompleted: number;
  tacklesAttempted: number;
  tacklesWon: number;
  interceptions: number;
  dribblesAttempted: number;
  dribblesCompleted: number;
  shots: number;
  shotsOnTarget: number;
  goals: number;
  saves: number;
  substitutions: number;
}

export interface MatchStatistics {
  score: { home: number; away: number };
  possessionPercent: { home: number; away: number };
  home: TeamMatchStatistics;
  away: TeamMatchStatistics;
}

export interface MatchEventMetrics {
  successProbability?: number;
  distance?: number;
  expectedGoals?: number;
  staminaRemaining?: number;
}

export interface SimulationPlayer extends PlayerAttributes {
  id: string;
  name: string;
  position: Position;
  side: TeamSide;
  x: number;
  y: number;
  formationX: number;
  formationY: number;
  goalkeeperAttributes: GoalkeeperAttributes | null;
  preferredRole: string;
  playingStyle: string;
}

export interface SimulationTeam {
  id: string;
  name: string;
  formation: Formation;
  attackingMentality: number;
  defensiveMentality: number;
  pressing: number;
  defensiveLine: number;
  passingStyle: PassingStyle;
  tempo: number;
  width: number;
  counterattacking: boolean;
  players: SimulationPlayer[];
  substitutes: SimulationPlayer[];
  substitutedOut: SimulationPlayer[];
  substitutionsUsed: number;
}

export interface MatchEvent {
  id: number;
  minute: number;
  type: MatchEventType;
  playerId: string | null;
  playerName: string;
  teamId: string | null;
  teamName: string;
  targetPlayerId: string | null;
  targetPlayerName: string | null;
  outcome: MatchEventOutcome;
  metrics: MatchEventMetrics;
  statistics: MatchStatistics;
  detail: string;
}

export interface MatchState {
  initialSeed: number;
  seed: number;
  tick: number;
  nextEventId: number;
  minute: number;
  status: MatchStatus;
  home: SimulationTeam;
  away: SimulationTeam;
  ball: { x: number; y: number; ownerId: string | null };
  score: { home: number; away: number };
  statistics: { home: TeamMatchStatistics; away: TeamMatchStatistics };
  events: MatchEvent[];
}
