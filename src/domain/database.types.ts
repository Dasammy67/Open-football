import type { Json } from "./json.ts";
import type { Formation } from "./player.ts";

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type ClubRow = {
  id: string;
  name: string;
  short_name: string;
  created_by: string;
  balance: number;
  experience_points: number;
  ranked_rating: number;
  created_at: string;
};

export type PlayerRow = {
  id: string;
  club_id: string;
  name: string;
  age: number;
  nationality: string;
  position: "GK" | "DEF" | "MID" | "FWD";
  overall_rating: number;
  preferred_role: string;
  playing_style: string;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physicality: number;
  stamina: number;
  strength: number;
  positioning: number;
  composure: number;
  diving: number | null;
  reflexes: number | null;
  handling: number | null;
  goalkeeper_positioning: number | null;
  kicking: number | null;
  created_at: string;
};

export type SquadSelectionRow = {
  club_id: string;
  player_id: string;
  selection_role: "starter" | "substitute";
  slot_order: number;
};

export type TacticsRow = {
  club_id: string;
  formation: Formation;
  attacking_mentality: number;
  defensive_mentality: number;
  pressing: number;
  defensive_line: number;
  passing_style: "short" | "mixed" | "direct";
  tempo: number;
  width: number;
  counterattacking: boolean;
  updated_at: string;
};

export type MarketListingRow = {
  id: string;
  player_id: string;
  seller_club_id: string;
  asking_price: number;
  created_at: string;
};

export type MarketBrowserRow = MarketListingRow & {
  player_name: string;
  player_position: PlayerRow["position"];
  player_overall_rating: number;
  player_preferred_role: string;
  player_playing_style: string;
  seller_name: string;
};

export type MatchRow = {
  id: string;
  home_club_id: string;
  away_club_id: string;
  home_score: number | null;
  away_score: number | null;
  status: "queued" | "playing" | "completed" | "failed";
  match_type: "friendly" | "ranked" | "league" | "knockout";
  competition_id: string | null;
  round_number: number | null;
  bracket_slot: number | null;
  winner_club_id: string | null;
  decision: "score" | "club_rating_tiebreak" | null;
  started_at: string;
  completed_at: string | null;
  simulation_seed: number | null;
  home_snapshot: Json | null;
  away_snapshot: Json | null;
};

export type MatchEventRow = {
  id: number;
  match_id: string;
  minute: number;
  event_type: string;
  player_id: string | null;
  team_id: string | null;
  target_player_id: string | null;
  target_player_name: string | null;
  outcome: string;
  metrics: Json;
  statistics: Json;
  actor_name: string;
  team_name: string;
  commentary: string;
  created_at: string;
};

export type MatchFrameRow = {
  match_id: string;
  minute: number;
  ball_x: number;
  ball_y: number;
  ball_owner_id: string | null;
  home_score: number;
  away_score: number;
  home_positions: Json;
  away_positions: Json;
};

export type MatchmakingQueueRow = {
  club_id: string;
  queue_type: "friendly" | "ranked";
  queued_at: string;
};

export type CompetitionRow = {
  id: string;
  name: string;
  format: string;
  competition_type: "friendly" | "league" | "knockout" | "ranked";
  status: "registration" | "in_progress" | "completed";
  starts_at: string;
  max_entries: number;
  reward_currency: number;
  reward_experience: number;
  current_round: number;
  winner_club_id: string | null;
  completed_at: string | null;
};

export type CompetitionEntryRow = {
  id: string;
  competition_id: string;
  club_id: string;
  entered_at: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  points: number;
  eliminated_round: number | null;
  final_rank: number | null;
  currency_rewarded: number;
  experience_rewarded: number;
};

export type CompetitionStandingRow = Omit<CompetitionEntryRow, "id" | "entered_at"> & {
  club_name: string;
};

export interface Database {
  public: {
    Tables: {
      profiles: Table<
        { id: string; display_name: string | null; created_at: string },
        { id: string; display_name?: string | null }
      >;
      clubs: Table<ClubRow, { name: string; short_name: string }>;
      club_members: Table<
        { club_id: string; user_id: string; role: "owner" | "manager"; joined_at: string },
        { club_id: string; user_id: string; role?: "owner" | "manager" }
      >;
      players: Table<PlayerRow, Omit<PlayerRow, "id" | "created_at">>;
      squad_selections: Table<SquadSelectionRow, SquadSelectionRow>;
      tactics: Table<TacticsRow, Omit<TacticsRow, "updated_at">>;
      market_listings: Table<MarketListingRow, Omit<MarketListingRow, "id" | "created_at">>;
      matches: Table<MatchRow, Omit<MatchRow, "id" | "started_at" | "completed_at">>;
      match_events: Table<MatchEventRow, Omit<MatchEventRow, "id" | "created_at">>;
      match_frames: Table<MatchFrameRow, MatchFrameRow>;
      matchmaking_queue: Table<MatchmakingQueueRow, { club_id: string; queue_type: "friendly" | "ranked" }>;
      competitions: Table<CompetitionRow, Omit<CompetitionRow, "id">>;
      competition_entries: Table<CompetitionEntryRow, Omit<CompetitionEntryRow, "id" | "entered_at">>;
    };
    Views: Record<string, never>;
    Functions: {
      create_club: { Args: { p_name: string; p_short_name: string }; Returns: string };
      recruit_player: { Args: { p_club_id: string }; Returns: string };
      create_market_listing: {
        Args: { p_player_id: string; p_seller_club_id: string; p_asking_price: number };
        Returns: string;
      };
      cancel_market_listing: { Args: { p_listing_id: string }; Returns: undefined };
      buy_market_player: { Args: { p_listing_id: string; p_buyer_club_id: string }; Returns: undefined };
      browse_market: { Args: Record<string, never>; Returns: MarketBrowserRow[] };
      matchmake_club: { Args: { p_club_id: string; p_user_id: string }; Returns: string | null };
      enter_competition: { Args: { p_competition_id: string; p_club_id: string }; Returns: undefined };
      start_competition: { Args: { p_competition_id: string; p_club_id: string }; Returns: undefined };
      browse_competition_standings: {
        Args: { p_competition_id: string };
        Returns: Array<{
          competition_id: string;
          club_id: string;
          club_name: string;
          played: number;
          wins: number;
          draws: number;
          losses: number;
          goals_for: number;
          goals_against: number;
          points: number;
          eliminated_round: number | null;
          final_rank: number | null;
          currency_rewarded: number;
          experience_rewarded: number;
        }>;
      };
      complete_match: {
        Args: {
          p_match_id: string;
          p_home_score: number;
          p_away_score: number;
          p_simulation_seed: number;
          p_home_snapshot: Json;
          p_away_snapshot: Json;
          p_events: Json;
          p_frames: Json;
        };
        Returns: undefined;
      };
      save_squad_selection: {
        Args: { p_club_id: string; p_starter_ids: string[]; p_substitute_ids: string[] };
        Returns: undefined;
      };
      save_tactical_plan: {
        Args: {
          p_club_id: string;
          p_formation: string;
          p_attacking_mentality: number;
          p_defensive_mentality: number;
          p_pressing: number;
          p_defensive_line: number;
          p_passing_style: "short" | "mixed" | "direct";
          p_tempo: number;
          p_width: number;
          p_counterattacking: boolean;
          p_starter_ids: string[];
          p_substitute_ids: string[];
        };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type { Json };
