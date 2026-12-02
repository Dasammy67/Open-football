import { describe, expect, it } from "vitest";
import {
  calculateOverallRating, FORMATION_REQUIREMENTS, FORMATION_SLOTS, type Formation,
  type GoalkeeperAttributes, type PlayerAttributes, type Position,
} from "./player";

const evenAttributes: PlayerAttributes = {
  pace: 50,
  shooting: 50,
  passing: 50,
  dribbling: 50,
  defending: 50,
  physicality: 50,
  stamina: 50,
  strength: 50,
  positioning: 50,
  composure: 50,
};

const evenGoalkeeperAttributes: GoalkeeperAttributes = {
  diving: 50,
  reflexes: 50,
  handling: 50,
  positioning: 50,
  kicking: 50,
};

describe("position-weighted player ratings", () => {
  it.each<Position>(["GK", "DEF", "MID", "FWD"])("normalizes the %s rating weights", (position) => {
    const goalkeeper = position === "GK" ? evenGoalkeeperAttributes : null;
    expect(calculateOverallRating(position, evenAttributes, goalkeeper)).toBe(50);
  });

  describe("formation slots", () => {
    it.each<Formation>(["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2"])("defines eleven position-valid slots for %s", (formation) => {
      const slots = FORMATION_SLOTS[formation];
      expect(slots).toHaveLength(11);
      expect(new Set(slots.map((slot) => slot.id)).size).toBe(11);
      for (const position of ["GK", "DEF", "MID", "FWD"] as const) {
        expect(slots.filter((slot) => slot.position === position)).toHaveLength(FORMATION_REQUIREMENTS[formation][position]);
      }
    });
  });

  it("weights goalkeeper-specific attributes in goalkeeper ratings", () => {
    expect(calculateOverallRating("GK", evenAttributes, { ...evenGoalkeeperAttributes, reflexes: 100 })).toBe(61);
  });

  it("rejects goalkeepers without their position-specific attributes", () => {
    expect(() => calculateOverallRating("GK", evenAttributes)).toThrow("Goalkeepers require goalkeeper-specific attributes");
  });
});
