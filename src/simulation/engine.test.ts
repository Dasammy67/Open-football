import { describe, expect, it } from "vitest";
import { createMatch, stepMatch } from "./engine";
import type { SimulationTeam } from "./types";

function createTeam(id: string, name: string, side: "home" | "away"): SimulationTeam {
  return {
    id,
    name,
    formation: "4-3-3",
    attackingMentality: 55,
    defensiveMentality: 50,
    pressing: 50,
    defensiveLine: 50,
    passingStyle: "mixed",
    tempo: 50,
    width: 50,
    counterattacking: true,
    players: [
      { id: `${id}-gk`, name: `${name} Keeper`, position: "GK", side, x: side === "home" ? 0.05 : 0.95, y: 0.5, formationX: side === "home" ? 0.05 : 0.95, formationY: 0.5, preferredRole: "Sweeper Keeper", playingStyle: "Composed", pace: 60, shooting: 20, passing: 60, dribbling: 30, defending: 75, physicality: 70, stamina: 90, strength: 70, positioning: 80, composure: 75, goalkeeperAttributes: { diving: 82, reflexes: 84, handling: 80, positioning: 80, kicking: 70 } },
      { id: `${id}-fw`, name: `${name} Forward`, position: "FWD", side, x: side === "home" ? 0.72 : 0.28, y: 0.5, formationX: side === "home" ? 0.72 : 0.28, formationY: 0.5, preferredRole: "Advanced Forward", playingStyle: "Direct", pace: 80, shooting: 82, passing: 55, dribbling: 75, defending: 30, physicality: 65, stamina: 80, strength: 68, positioning: 78, composure: 75, goalkeeperAttributes: null },
    ],
    substitutes: [],
    substitutedOut: [],
    substitutionsUsed: 0,
  };
}

describe("simulation engine", () => {
  it("generates reproducible match events for a fixed seed", () => {
    const first = createMatch(createTeam("h", "Home", "home"), createTeam("a", "Away", "away"), 17);
    const second = createMatch(createTeam("h", "Home", "home"), createTeam("a", "Away", "away"), 17);

    for (let minute = 0; minute < 90; minute += 1) {
      stepMatch(first);
      stepMatch(second);
    }

    expect(first.score).toEqual(second.score);
    expect(first.events).toEqual(second.events);
    expect(first.status).toBe("finished");
  });

  it("rejects teams that cannot produce meaningful player actions", () => {
    expect(() => createMatch(createTeam("h", "Home", "home"), {
      ...createTeam("a", "Away", "away"),
      players: [],
    })).toThrow("Each team needs at least two players");
    expect(() => createMatch(createTeam("h", "Home", "home"), createTeam("a", "Away", "away"), -1))
      .toThrow("unsigned 32-bit integer");
  });

  it("keeps the input squads immutable while recording complete event data", () => {
    const home = createTeam("h", "Home", "home");
    const away = createTeam("a", "Away", "away");
    const originalX = home.players[1].x;
    const match = createMatch(home, away, 9);
    for (let minute = 0; minute < 90; minute += 1) stepMatch(match);

    expect(home.players[1].x).toBe(originalX);
    expect(match.initialSeed).toBe(9);
    expect(match.events.length).toBeGreaterThan(1);
    const homeStats = match.statistics.home;
    const awayStats = match.statistics.away;
    expect(homeStats.passesAttempted + awayStats.passesAttempted).toBeGreaterThan(0);
    expect(homeStats.dribblesAttempted + awayStats.dribblesAttempted).toBeGreaterThan(0);
    expect(homeStats.tacklesAttempted + awayStats.tacklesAttempted).toBeGreaterThan(0);
    expect(homeStats.interceptions + awayStats.interceptions).toBeGreaterThan(0);
    expect(homeStats.shots + awayStats.shots).toBeGreaterThan(0);
    expect(homeStats.saves + awayStats.saves).toBeGreaterThan(0);
    expect(homeStats.goals).toBe(match.score.home);
    expect(awayStats.goals).toBe(match.score.away);
    for (const event of match.events) {
      expect(event.minute).toBeGreaterThanOrEqual(0);
      expect(event.minute).toBeLessThanOrEqual(90);
      expect(event.playerName.length).toBeGreaterThan(0);
      expect(event.teamName.length).toBeGreaterThan(0);
      expect(event.outcome).toMatch(/^(success|failure|saved|missed|intercepted|neutral)$/);
      expect(event.statistics.score.home).toBeGreaterThanOrEqual(0);
      expect(event.statistics.score.away).toBeGreaterThanOrEqual(0);
      expect(event.statistics.possessionPercent.home + event.statistics.possessionPercent.away).toBe(100);
      if (event.type !== "full-time") {
        expect(event.playerId).not.toBeNull();
        expect(event.teamId).not.toBeNull();
      }
      expect(event.targetPlayerId === null).toBe(event.targetPlayerName === null);
    }
    expect(match.events.some((event) => event.type === "dribble")).toBe(true);
  });

  it("uses stamina and formation-slot anchors to change player movement", () => {
    const highStaminaHome = createTeam("h", "Home", "home");
    const lowStaminaHome = createTeam("h", "Home", "home");
    highStaminaHome.players[1].stamina = 100;
    lowStaminaHome.players[1].stamina = 20;
    const highStamina = createMatch(highStaminaHome, createTeam("a", "Away", "away"), 7);
    const lowStamina = createMatch(lowStaminaHome, createTeam("a", "Away", "away"), 7);
    stepMatch(highStamina);
    stepMatch(lowStamina);
    expect(highStamina.home.players[1].x).not.toBe(lowStamina.home.players[1].x);

    const threeBackAway = createTeam("a", "Away", "away");
    const fourBackAway = createTeam("a", "Away", "away");
    threeBackAway.formation = "3-5-2";
    fourBackAway.formation = "4-3-3";
    for (const team of [threeBackAway, fourBackAway]) {
      team.players[1].position = "DEF";
      team.players[1].y = 0.27;
    }
    threeBackAway.players[1].formationY = 0.31;
    fourBackAway.players[1].formationY = 0.18;
    const threeBack = createMatch(createTeam("h", "Home", "home"), threeBackAway, 7);
    const fourBack = createMatch(createTeam("h", "Home", "home"), fourBackAway, 7);
    stepMatch(threeBack);
    stepMatch(fourBack);
    expect(threeBack.away.players[1].y).not.toBe(fourBack.away.players[1].y);
  });

  it("applies mentality, pressing, line, width, tempo, and passing style to play", () => {
    const cautious = createTeam("h", "Home", "home");
    const aggressive = createTeam("h", "Home", "home");
    cautious.players[1].x = 0.54;
    cautious.players[1].formationX = 0.54;
    aggressive.players[1].x = 0.54;
    aggressive.players[1].formationX = 0.54;
    cautious.attackingMentality = 0;
    aggressive.attackingMentality = 100;
    const cautiousMatch = createMatch(cautious, createTeam("a", "Away", "away"), 17);
    const aggressiveMatch = createMatch(aggressive, createTeam("a", "Away", "away"), 17);
    stepMatch(cautiousMatch);
    stepMatch(aggressiveMatch);
    expect(cautiousMatch.home.players[1].x).not.toBe(aggressiveMatch.home.players[1].x);

    const lowPress = createTeam("h", "Home", "home");
    const highPress = createTeam("h", "Home", "home");
    lowPress.pressing = 0;
    highPress.pressing = 100;
    lowPress.tempo = 0;
    highPress.tempo = 100;
    const lowPressMatch = createMatch(lowPress, createTeam("a", "Away", "away"), 17);
    const highPressMatch = createMatch(highPress, createTeam("a", "Away", "away"), 17);
    stepMatch(lowPressMatch);
    stepMatch(highPressMatch);
    expect(lowPressMatch.home.players[1].x).not.toBe(highPressMatch.home.players[1].x);
    expect(lowPressMatch.home.players[1].stamina).toBeGreaterThan(highPressMatch.home.players[1].stamina);

    const deepAway = createTeam("a", "Away", "away");
    const highLineAway = createTeam("a", "Away", "away");
    for (const team of [deepAway, highLineAway]) {
      team.players[1].x = 0.5;
      team.players[1].formationX = 0.5;
    }
    deepAway.defensiveLine = 0;
    highLineAway.defensiveLine = 100;
    const deepMatch = createMatch(createTeam("h", "Home", "home"), deepAway, 17);
    const highLineMatch = createMatch(createTeam("h", "Home", "home"), highLineAway, 17);
    stepMatch(deepMatch);
    stepMatch(highLineMatch);
    expect(deepMatch.away.players[1].x).not.toBe(highLineMatch.away.players[1].x);

    const narrow = createTeam("h", "Home", "home");
    const wide = createTeam("h", "Home", "home");
    for (const team of [narrow, wide]) {
      team.players[1].y = 0.8;
      team.players[1].formationY = 0.8;
    }
    narrow.width = 0;
    wide.width = 100;
    const narrowMatch = createMatch(narrow, createTeam("a", "Away", "away"), 17);
    const wideMatch = createMatch(wide, createTeam("a", "Away", "away"), 17);
    stepMatch(narrowMatch);
    stepMatch(wideMatch);
    expect(narrowMatch.home.players[1].y).not.toBe(wideMatch.home.players[1].y);

    const shortPassing = createTeam("h", "Home", "home");
    const directPassing = createTeam("h", "Home", "home");
    for (const team of [shortPassing, directPassing]) {
      team.players[1].x = 0.5;
      team.players[1].formationX = 0.5;
      team.players[1].passing = 100;
      team.players[1].composure = 100;
    }
    shortPassing.passingStyle = "short";
    directPassing.passingStyle = "direct";
    const shortMatch = createMatch(shortPassing, createTeam("a", "Away", "away"), 17);
    const directMatch = createMatch(directPassing, createTeam("a", "Away", "away"), 17);
    stepMatch(shortMatch);
    stepMatch(directMatch);
    expect(shortMatch.ball.x).not.toBe(directMatch.ball.x);
  });

  it("uses the counterattacking instruction after possession changes", () => {
    function runCounterattack(counterattacking: boolean) {
      const home = createTeam("h", "Home", "home");
      const away = createTeam("a", "Away", "away");
      home.players[1].x = 0.5;
      home.players[1].formationX = 0.5;
      home.players[1].dribbling = 1;
      home.players[1].strength = 1;
      home.players[1].physicality = 1;
      away.players[1].x = 0.5;
      away.players[1].formationX = 0.5;
      away.players[1].defending = 100;
      away.counterattacking = counterattacking;
      const match = createMatch(home, away, 7);
      match.ball.ownerId = home.players[1].id;
      match.ball.x = 0.5;
      match.ball.y = 0.5;
      stepMatch(match);
      return match;
    }

    const counterattack = runCounterattack(true);
    const settledPlay = runCounterattack(false);
    expect(counterattack.events.some((event) => event.type === "tackle")).toBe(true);
    expect(settledPlay.events.some((event) => event.type === "tackle")).toBe(true);
    expect(counterattack.ball.x).toBeLessThan(settledPlay.ball.x);
  });

  it("reports the real player name in generated commentary", () => {
    const match = createMatch(createTeam("h", "Home", "home"), createTeam("a", "Away", "away"), 1);
    for (let minute = 0; minute < 30; minute += 1) stepMatch(match);

    expect(match.events.every((event) => event.detail.length > 0 && event.playerName.length > 0)).toBe(true);
    expect(match.events.some((event) => event.playerName.includes("Forward") || event.playerName.includes("Keeper"))).toBe(true);
  });

  it("autonomously replaces fatigued players with position-matched substitutes", () => {
    const home = createTeam("h", "Home", "home");
    home.players[1].stamina = 70;
    home.substitutes.push({ ...home.players[1], id: "h-fresh-forward", name: "Home Fresh Forward", stamina: 100 });
    const match = createMatch(home, createTeam("a", "Away", "away"), 17);
    for (let minute = 0; minute < 90; minute += 1) stepMatch(match);

    expect(match.home.players.some((player) => player.id === "h-fresh-forward")).toBe(true);
    expect(match.home.substitutionsUsed).toBe(1);
    expect(match.events.some((event) => event.type === "substitution" && event.detail.includes("Home Forward"))).toBe(true);
  });
});
