import type { GameClient } from "../lib/gameData";
import type { PlayerRow, SquadSelectionRow } from "../domain/database.types";
import { FORMATION_REQUIREMENTS, FORMATION_SLOTS, type Formation, type Player, type Position } from "../domain/player";

export interface SquadSelection {
  starterIds: string[];
  substituteIds: string[];
}

export interface PlayerDataService {
  getSquad(clubId: string): Promise<Player[]>;
  recruitPlayer(clubId: string): Promise<string>;
  getSelection(clubId: string): Promise<SquadSelection>;
  saveSelection(clubId: string, selection: SquadSelection): Promise<void>;
}

export function createSupabasePlayerDataService(client: GameClient): PlayerDataService {
  return {
    async getSquad(clubId) {
      const { data, error } = await client
        .from("players")
        .select("*")
        .eq("club_id", clubId)
        .order("overall_rating", { ascending: false });
      if (error) throw error;
      return data.map(toDomainPlayer);
    },

    async recruitPlayer(clubId) {
      const { data, error } = await client.rpc("recruit_player", { p_club_id: clubId });
      if (error) throw error;
      return data;
    },

    async getSelection(clubId) {
      const { data, error } = await client
        .from("squad_selections")
        .select("*")
        .eq("club_id", clubId)
        .order("selection_role", { ascending: true })
        .order("slot_order", { ascending: true });
      if (error) throw error;
      return selectionFromRows(data);
    },

    async saveSelection(clubId, selection) {
      const { error } = await client.rpc("save_squad_selection", {
        p_club_id: clubId,
        p_starter_ids: selection.starterIds,
        p_substitute_ids: selection.substituteIds,
      });
      if (error) throw error;
    },
  };
}

export function suggestSquadSelection(players: Player[], formation: Formation): SquadSelection {
  const remaining = new Map(players.map((player) => [player.id, player]));
  const starterIds: string[] = [];
  const requirements = FORMATION_REQUIREMENTS[formation];

  for (const position of ["GK", "DEF", "MID", "FWD"] satisfies Position[]) {
    const selected = [...remaining.values()]
      .filter((player) => player.position === position)
      .sort((left, right) => right.overallRating - left.overallRating)
      .slice(0, requirements[position]);
    for (const player of selected) {
      starterIds.push(player.id);
      remaining.delete(player.id);
    }
  }

  const substituteIds = [...remaining.values()]
    .sort((left, right) => right.overallRating - left.overallRating)
    .slice(0, 7)
    .map((player) => player.id);

  return { starterIds, substituteIds };
}

export function getSquadSelectionError(
  players: Player[],
  formation: Formation,
  selection: SquadSelection,
): string | null {
  if (selection.starterIds.length !== 11) return "Choose eleven starters before saving your squad.";
  if (selection.substituteIds.length > 7) return "A maximum of seven substitutes can be selected.";

  const allIds = [...selection.starterIds, ...selection.substituteIds];
  if (new Set(allIds).size !== allIds.length) return "A player can only occupy one squad place.";

  const playerById = new Map(players.map((player) => [player.id, player]));
  if (allIds.some((id) => !playerById.has(id))) return "Remove players that are no longer in your squad.";

  const starters: Player[] = [];
  for (const id of selection.starterIds) {
    const player = playerById.get(id);
    if (!player) return "Remove players that are no longer in your squad.";
    starters.push(player);
  }
  const requirements = FORMATION_REQUIREMENTS[formation];
  const actual = starters.reduce<Record<Position, number>>(
    (counts, player) => ({ ...counts, [player.position]: counts[player.position] + 1 }),
    { GK: 0, DEF: 0, MID: 0, FWD: 0 },
  );
  if (actual.GK !== requirements.GK || actual.DEF !== requirements.DEF ||
      actual.MID !== requirements.MID || actual.FWD !== requirements.FWD) {
    return `Your starting XI must match the ${formation} formation.`;
  }
  return null;
}

export function mapPlayerIdsToFormationSlots(players: Player[], playerIds: string[], formation: Formation): string[] {
  const playerById = new Map(players.map((player) => [player.id, player]));
  const remaining = playerIds.filter(Boolean);
  return FORMATION_SLOTS[formation].map((slot) => {
    const index = remaining.findIndex((id) => playerById.get(id)?.position === slot.position);
    return index < 0 ? "" : remaining.splice(index, 1)[0] ?? "";
  });
}

export function getTacticalSlotError(players: Player[], formation: Formation, starterIds: string[]): string | null {
  if (starterIds.length !== FORMATION_SLOTS[formation].length || starterIds.some((id) => !id)) {
    return "Assign a player to every position on the tactical board.";
  }
  if (new Set(starterIds).size !== starterIds.length) return "A player can only fill one starting position.";

  const playerById = new Map(players.map((player) => [player.id, player]));
  for (const [index, slot] of FORMATION_SLOTS[formation].entries()) {
    const playerId = starterIds[index];
    if (!playerId) return "Assign a player to every position on the tactical board.";
    const player = playerById.get(playerId);
    if (!player) return "Remove players that are no longer in your squad.";
    if (player.position !== slot.position) {
      return `${player.name} is a ${player.position} and cannot fill the ${slot.label} position.`;
    }
  }
  return null;
}

function selectionFromRows(rows: SquadSelectionRow[]): SquadSelection {
  return {
    starterIds: rows.filter((row) => row.selection_role === "starter").map((row) => row.player_id),
    substituteIds: rows.filter((row) => row.selection_role === "substitute").map((row) => row.player_id),
  };
}

function toDomainPlayer(row: PlayerRow): Player {
  const goalkeeperAttributes = row.position === "GK"
    ? {
      diving: row.diving ?? 0,
      reflexes: row.reflexes ?? 0,
      handling: row.handling ?? 0,
      positioning: row.goalkeeper_positioning ?? 0,
      kicking: row.kicking ?? 0,
    }
    : null;

  if (row.position === "GK" && Object.values(goalkeeperAttributes ?? {}).some((value) => value < 1 || value > 100)) {
    throw new Error(`Goalkeeper ${row.name} has incomplete goalkeeper attributes.`);
  }

  return {
    id: row.id,
    clubId: row.club_id,
    name: row.name,
    age: row.age,
    nationality: row.nationality,
    position: row.position,
    overallRating: row.overall_rating,
    preferredRole: row.preferred_role,
    playingStyle: row.playing_style,
    pace: row.pace,
    shooting: row.shooting,
    passing: row.passing,
    dribbling: row.dribbling,
    defending: row.defending,
    physicality: row.physicality,
    stamina: row.stamina,
    strength: row.strength,
    positioning: row.positioning,
    composure: row.composure,
    goalkeeperAttributes,
  };
}
