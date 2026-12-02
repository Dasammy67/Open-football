export const PLAYER_ATTRIBUTES = [
  "pace",
  "shooting",
  "passing",
  "dribbling",
  "defending",
  "physicality",
  "stamina",
  "strength",
  "positioning",
  "composure",
] as const;

export const GOALKEEPER_ATTRIBUTES = [
  "diving",
  "reflexes",
  "handling",
  "positioning",
  "kicking",
] as const;

export type PlayerAttribute = (typeof PLAYER_ATTRIBUTES)[number];
export type GoalkeeperAttribute = (typeof GOALKEEPER_ATTRIBUTES)[number];
export type Position = "GK" | "DEF" | "MID" | "FWD";
export type Formation = "4-3-3" | "4-4-2" | "4-2-3-1" | "3-5-2" | "5-3-2";

export const FORMATION_REQUIREMENTS: Record<Formation, Record<Position, number>> = {
  "4-3-3": { GK: 1, DEF: 4, MID: 3, FWD: 3 },
  "4-4-2": { GK: 1, DEF: 4, MID: 4, FWD: 2 },
  "4-2-3-1": { GK: 1, DEF: 4, MID: 5, FWD: 1 },
  "3-5-2": { GK: 1, DEF: 3, MID: 5, FWD: 2 },
  "5-3-2": { GK: 1, DEF: 5, MID: 3, FWD: 2 },
};

export interface TacticalSlot {
  id: string;
  label: string;
  position: Position;
  x: number;
  y: number;
}

function slot(id: string, label: string, position: Position, x: number, y: number): TacticalSlot {
  return { id, label, position, x, y };
}

const goalkeeperSlot = slot("GK", "GK", "GK", 11, 50);
const fourDefenders = [
  slot("LB", "LB", "DEF", 26, 18),
  slot("LCB", "LCB", "DEF", 26, 39),
  slot("RCB", "RCB", "DEF", 26, 61),
  slot("RB", "RB", "DEF", 26, 82),
];

export const FORMATION_SLOTS: Record<Formation, TacticalSlot[]> = {
  "4-3-3": [
    goalkeeperSlot, ...fourDefenders,
    slot("LCM", "LCM", "MID", 49, 29),
    slot("CM", "CM", "MID", 49, 50),
    slot("RCM", "RCM", "MID", 49, 71),
    slot("LW", "LW", "FWD", 75, 20),
    slot("ST", "ST", "FWD", 75, 50),
    slot("RW", "RW", "FWD", 75, 80),
  ],
  "4-4-2": [
    goalkeeperSlot, ...fourDefenders,
    slot("LM", "LM", "MID", 47, 17),
    slot("LCM", "LCM", "MID", 47, 39),
    slot("RCM", "RCM", "MID", 47, 61),
    slot("RM", "RM", "MID", 47, 83),
    slot("LST", "LST", "FWD", 75, 38),
    slot("RST", "RST", "FWD", 75, 62),
  ],
  "4-2-3-1": [
    goalkeeperSlot, ...fourDefenders,
    slot("LDM", "LDM", "MID", 43, 38),
    slot("RDM", "RDM", "MID", 43, 62),
    slot("LAM", "LAM", "MID", 63, 22),
    slot("CAM", "CAM", "MID", 63, 50),
    slot("RAM", "RAM", "MID", 63, 78),
    slot("ST", "ST", "FWD", 81, 50),
  ],
  "3-5-2": [
    goalkeeperSlot,
    slot("LCB", "LCB", "DEF", 26, 31),
    slot("CB", "CB", "DEF", 26, 50),
    slot("RCB", "RCB", "DEF", 26, 69),
    slot("LWB", "LWB", "MID", 43, 14),
    slot("LCM", "LCM", "MID", 46, 32),
    slot("CM", "CM", "MID", 46, 50),
    slot("RCM", "RCM", "MID", 46, 68),
    slot("RWB", "RWB", "MID", 43, 86),
    slot("LST", "LST", "FWD", 75, 38),
    slot("RST", "RST", "FWD", 75, 62),
  ],
  "5-3-2": [
    goalkeeperSlot,
    slot("LWB", "LWB", "DEF", 26, 12),
    slot("LCB", "LCB", "DEF", 26, 31),
    slot("CB", "CB", "DEF", 26, 50),
    slot("RCB", "RCB", "DEF", 26, 69),
    slot("RWB", "RWB", "DEF", 26, 88),
    slot("LCM", "LCM", "MID", 50, 29),
    slot("CM", "CM", "MID", 50, 50),
    slot("RCM", "RCM", "MID", 50, 71),
    slot("LST", "LST", "FWD", 75, 38),
    slot("RST", "RST", "FWD", 75, 62),
  ],
};

export interface PlayerAttributes {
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
}

export interface GoalkeeperAttributes {
  diving: number;
  reflexes: number;
  handling: number;
  positioning: number;
  kicking: number;
}

export interface Player extends PlayerAttributes {
  id: string;
  clubId: string;
  name: string;
  age: number;
  nationality: string;
  position: Position;
  overallRating: number;
  preferredRole: string;
  playingStyle: string;
  goalkeeperAttributes: GoalkeeperAttributes | null;
}

interface PositionWeights {
  outfield: Partial<Record<PlayerAttribute, number>>;
  goalkeeper?: Partial<Record<GoalkeeperAttribute, number>>;
}

const overallWeights: Record<Position, PositionWeights> = {
  GK: {
    outfield: { composure: 0.05, physicality: 0.02, strength: 0.02, stamina: 0.02 },
    goalkeeper: { diving: 0.2, reflexes: 0.22, handling: 0.18, positioning: 0.17, kicking: 0.12 },
  },
  DEF: {
    outfield: {
      defending: 0.22, positioning: 0.17, physicality: 0.12, strength: 0.11, stamina: 0.1,
      pace: 0.08, passing: 0.08, composure: 0.06, dribbling: 0.04, shooting: 0.02,
    },
  },
  MID: {
    outfield: {
      passing: 0.18, dribbling: 0.14, positioning: 0.12, stamina: 0.12, composure: 0.1,
      pace: 0.09, shooting: 0.08, defending: 0.08, physicality: 0.05, strength: 0.04,
    },
  },
  FWD: {
    outfield: {
      shooting: 0.22, pace: 0.16, positioning: 0.15, dribbling: 0.14, composure: 0.1,
      physicality: 0.08, strength: 0.06, passing: 0.04, stamina: 0.03, defending: 0.02,
    },
  },
};

export function calculateOverallRating(
  position: Position,
  attributes: PlayerAttributes,
  goalkeeperAttributes: GoalkeeperAttributes | null = null,
): number {
  const weights = overallWeights[position];
  let score = PLAYER_ATTRIBUTES.reduce(
    (total, attribute) => total + attributes[attribute] * (weights.outfield[attribute] ?? 0),
    0,
  );
  if (position === "GK") {
    if (!goalkeeperAttributes) throw new Error("Goalkeepers require goalkeeper-specific attributes.");
    score += GOALKEEPER_ATTRIBUTES.reduce(
      (total, attribute) => total + goalkeeperAttributes[attribute] * (weights.goalkeeper?.[attribute] ?? 0),
      0,
    );
  }
  return Math.round(score);
}

export const ATTRIBUTE_LABELS: Record<PlayerAttribute, string> = {
  pace: "Pace",
  shooting: "Shooting",
  passing: "Passing",
  dribbling: "Dribbling",
  defending: "Defending",
  physicality: "Physicality",
  stamina: "Stamina",
  strength: "Strength",
  positioning: "Positioning",
  composure: "Composure",
};

export const GOALKEEPER_ATTRIBUTE_LABELS: Record<GoalkeeperAttribute, string> = {
  diving: "Diving",
  reflexes: "Reflexes",
  handling: "Handling",
  positioning: "Goalkeeper positioning",
  kicking: "Kicking",
};
