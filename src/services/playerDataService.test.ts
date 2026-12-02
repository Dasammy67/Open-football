import { describe, expect, it } from "vitest";
import type { Formation, Player, PlayerAttributes, Position } from "../domain/player";
import {
  getSquadSelectionError, getTacticalSlotError, mapPlayerIdsToFormationSlots, suggestSquadSelection,
} from "./playerDataService";

const attributes: PlayerAttributes = {
  pace: 65,
  shooting: 65,
  passing: 65,
  dribbling: 65,
  defending: 65,
  physicality: 65,
  stamina: 65,
  strength: 65,
  positioning: 65,
  composure: 65,
};

function player(id: string, position: Position, overallRating: number): Player {
  return {
    id,
    clubId: "club-1",
    name: id,
    age: 24,
    nationality: "England",
    position,
    overallRating,
    preferredRole: "All-rounder",
    playingStyle: "Composed",
    ...attributes,
    goalkeeperAttributes: position === "GK"
      ? { diving: 65, reflexes: 65, handling: 65, positioning: 65, kicking: 65 }
      : null,
  };
}

describe("squad selection", () => {
  const squad = [
    player("gk-1", "GK", 90),
    ...Array.from({ length: 7 }, (_, index) => player(`def-${index}`, "DEF", 70 + index)),
    ...Array.from({ length: 5 }, (_, index) => player(`mid-${index}`, "MID", 70 + index)),
    ...Array.from({ length: 5 }, (_, index) => player(`fwd-${index}`, "FWD", 70 + index)),
  ];

  it("suggests the highest-rated formation-compatible XI and up to seven substitutes", () => {
    const selection = suggestSquadSelection(squad, "4-3-3");
    const selected = new Map(squad.map((candidate) => [candidate.id, candidate]));
    const starters = selection.starterIds.map((id) => selected.get(id)).filter((candidate) => candidate !== undefined);

    expect(selection.starterIds).toHaveLength(11);
    expect(selection.substituteIds).toHaveLength(7);
    expect(new Set([...selection.starterIds, ...selection.substituteIds]).size).toBe(18);
    expect(starters.filter((candidate) => candidate.position === "DEF").map((candidate) => candidate.overallRating))
      .toEqual([76, 75, 74, 73]);
    expect(getSquadSelectionError(squad, "4-3-3", selection)).toBeNull();
  });

  it("rejects lineups that violate formation quotas or reuse a player", () => {
    const selection = suggestSquadSelection(squad, "4-3-3");
    const forwardSubstitute = selection.substituteIds.find((id) => squad.find((candidate) => candidate.id === id)?.position === "FWD");
    const mismatched = {
      ...selection,
      starterIds: selection.starterIds.map((id, index) => index === 1 ? forwardSubstitute ?? id : id),
      substituteIds: selection.substituteIds.filter((id) => id !== forwardSubstitute),
    };
    expect(getSquadSelectionError(squad, "4-3-3", mismatched)).toContain("match the 4-3-3 formation");

    const duplicate = {
      ...selection,
      substituteIds: [selection.starterIds[0], ...selection.substituteIds.slice(1)],
    };
    expect(getSquadSelectionError(squad, "4-3-3", duplicate)).toContain("one squad place");
  });

  it.each<Formation>(["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2"])("maps a valid XI into every %s slot", (formation) => {
    const selection = suggestSquadSelection(squad, formation);
    const assignments = mapPlayerIdsToFormationSlots(squad, selection.starterIds, formation);
    expect(assignments).toHaveLength(11);
    expect(getSquadSelectionError(squad, formation, { ...selection, starterIds: assignments })).toBeNull();
    expect(getTacticalSlotError(squad, formation, assignments)).toBeNull();
  });

  it("rejects a player assigned to a slot outside their position", () => {
    const selection = suggestSquadSelection(squad, "4-3-3");
    const assignments = mapPlayerIdsToFormationSlots(squad, selection.starterIds, "4-3-3");
    expect(getTacticalSlotError(squad, "4-3-3", assignments)).toBeNull();

    const mismatched = [...assignments];
    mismatched[1] = "mid-1";
    expect(getTacticalSlotError(squad, "4-3-3", mismatched)).toContain("cannot fill the LB position");
  });
});
