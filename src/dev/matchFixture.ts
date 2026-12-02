import type { SimulationPlayer, SimulationTeam } from "../simulation/types";

const names = {
  home: ["Elliot Ward", "Milo Varga", "Jonas Mercer", "Tariq Vale", "Ruben Solis", "Cai Rowan", "Noah Bell", "Luca Duran", "Amir Sato", "Theo Quinn", "Dario Silva"],
  away: ["Finn Calder", "Rafi Costa", "Ivo Marin", "Kian Brooks", "Omar Flynn", "Ezra Park", "Mika Torres", "Arlo Dean", "Sami Costa", "Leon Hayes", "Nico James"],
};

const positions: SimulationPlayer["position"][] = ["GK", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "FWD", "FWD"];
const lanes = [0.5, 0.2, 0.4, 0.6, 0.8, 0.18, 0.4, 0.6, 0.82, 0.38, 0.62];
const lines = [0.035, 0.23, 0.25, 0.25, 0.23, 0.45, 0.48, 0.48, 0.45, 0.72, 0.76];

function playersFor(side: "home" | "away"): SimulationPlayer[] {
  return names[side].map((name, index) => {
    const position = positions[index];
    const defender = position === "DEF" || position === "GK";
    return {
      id: `${side}-${index + 1}`,
      name,
      side,
      position,
      x: side === "home" ? lines[index] : 1 - lines[index],
      y: lanes[index],
      formationX: side === "home" ? lines[index] : 1 - lines[index],
      formationY: lanes[index],
      preferredRole: position === "FWD" ? "Advanced Forward" : position === "MID" ? "Playmaker" : position === "GK" ? "Sweeper Keeper" : "Full Back",
      playingStyle: defender ? "Steady" : "Progressive",
      pace: 62 + (index * 7) % 31,
      shooting: position === "FWD" ? 77 + (index * 3) % 19 : 38 + (index * 5) % 35,
      passing: position === "MID" ? 72 + (index * 3) % 23 : 48 + (index * 7) % 37,
      dribbling: position === "FWD" ? 74 + (index * 5) % 20 : 49 + (index * 4) % 32,
      defending: defender ? 73 + (index * 5) % 23 : 35 + (index * 3) % 36,
      physicality: 61 + (index * 5) % 30,
      stamina: 76 + (index * 3) % 23,
      strength: 59 + (index * 7) % 34,
      positioning: 64 + (index * 4) % 29,
      composure: 61 + (index * 6) % 32,
      goalkeeperAttributes: position === "GK"
        ? { diving: 76 + (index * 3) % 19, reflexes: 76 + (index * 5) % 19, handling: 73 + (index * 4) % 21, positioning: 70 + (index * 7) % 25, kicking: 64 + (index * 6) % 30 }
        : null,
    };
  });
}

function substitutesFor(side: "home" | "away"): SimulationPlayer[] {
  const names = side === "home"
    ? ["Kai Ward", "Mason Varga", "Jude Mercer", "Rian Vale", "Ari Solis", "Evan Rowan", "Remy Bell"]
    : ["Leo Calder", "Nico Costa", "Ilan Marin", "Zane Brooks", "Owen Flynn", "Eli Park", "Milo Torres"];
  const benchPositions: SimulationPlayer["position"][] = ["GK", "DEF", "DEF", "MID", "MID", "FWD", "FWD"];
  return names.map((name, index) => {
    const position = benchPositions[index];
    return {
      id: `${side}-sub-${index + 1}`,
      name,
      side,
      position,
      x: side === "home" ? 0.45 : 0.55,
      y: 0.1 + index * 0.1,
      formationX: side === "home" ? 0.45 : 0.55,
      formationY: 0.1 + index * 0.1,
      preferredRole: position === "GK" ? "Shot Stopper" : position === "FWD" ? "Poacher" : position === "MID" ? "Box-to-Box" : "Centre Back",
      playingStyle: "Composed",
      pace: 62 + (index * 7) % 31,
      shooting: 55 + (index * 5) % 35,
      passing: 58 + (index * 3) % 33,
      dribbling: 57 + (index * 5) % 34,
      defending: 55 + (index * 7) % 36,
      physicality: 61 + (index * 5) % 30,
      stamina: 90,
      strength: 59 + (index * 7) % 34,
      positioning: 64 + (index * 4) % 29,
      composure: 61 + (index * 6) % 32,
      goalkeeperAttributes: position === "GK"
        ? { diving: 80, reflexes: 82, handling: 79, positioning: 78, kicking: 72 }
        : null,
    };
  });
}

export function createDevelopmentFixture(): { home: SimulationTeam; away: SimulationTeam } {
  return {
    home: {
      id: "fixture-home",
      name: "Northbridge Athletic",
      formation: "4-4-2",
      attackingMentality: 57,
      defensiveMentality: 50,
      pressing: 58,
      defensiveLine: 55,
      passingStyle: "mixed",
      tempo: 55,
      width: 58,
      counterattacking: true,
      players: playersFor("home"),
      substitutes: substitutesFor("home"),
      substitutedOut: [],
      substitutionsUsed: 0,
    },
    away: {
      id: "fixture-away",
      name: "Harbor City",
      formation: "4-4-2",
      attackingMentality: 53,
      defensiveMentality: 56,
      pressing: 50,
      defensiveLine: 48,
      passingStyle: "mixed",
      tempo: 52,
      width: 48,
      counterattacking: true,
      players: playersFor("away"),
      substitutes: substitutesFor("away"),
      substitutedOut: [],
      substitutionsUsed: 0,
    },
  };
}
