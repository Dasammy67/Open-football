import type {
  MatchEvent, MatchEventOutcome, MatchEventType, MatchState, SimulationPlayer, SimulationTeam,
  TeamMatchStatistics, TeamSide,
} from "./types.ts";

const MATCH_LENGTH = 90;
const DEFAULT_SEED = 0x6d2b79f5;
const FORMATIONS = new Set(["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2"]);
const POSITIONS = new Set(["GK", "DEF", "MID", "FWD"]);

interface EventInput {
  type: MatchEventType;
  player: SimulationPlayer | null;
  team: SimulationTeam | null;
  targetPlayer?: SimulationPlayer | null;
  outcome: MatchEventOutcome;
  detail: string;
  metrics?: MatchEvent["metrics"];
}

function random(state: MatchState): number {
  let value = state.seed | 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  state.seed = value >>> 0 || DEFAULT_SEED;
  return state.seed / 4_294_967_296;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function createTeamStatistics(): TeamMatchStatistics {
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

function copyPlayer(player: SimulationPlayer): SimulationPlayer {
  return {
    ...player,
    goalkeeperAttributes: player.goalkeeperAttributes ? { ...player.goalkeeperAttributes } : null,
  };
}

function copyTeam(team: SimulationTeam): SimulationTeam {
  return {
    ...team,
    players: team.players.map(copyPlayer),
    substitutes: team.substitutes.map(copyPlayer),
    substitutedOut: team.substitutedOut.map(copyPlayer),
  };
}

function validatePlayer(player: SimulationPlayer, side: TeamSide): void {
  const attributes = [
    player.pace, player.shooting, player.passing, player.dribbling, player.defending,
    player.physicality, player.stamina, player.strength, player.positioning, player.composure,
  ];
  if (!player.id || !player.name.trim() || player.side !== side || !POSITIONS.has(player.position) ||
    attributes.some((value) => !Number.isFinite(value) || value < 1 || value > 100) ||
    ![player.x, player.y, player.formationX, player.formationY].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new Error(`Player ${player.name || player.id || "(unknown)"} has invalid simulation data.`);
  }
  if (player.position === "GK") {
    const attributes = player.goalkeeperAttributes;
    if (!attributes || [
      attributes.diving, attributes.reflexes, attributes.handling, attributes.positioning, attributes.kicking,
    ].some((value) => !Number.isFinite(value) || value < 1 || value > 100)) {
      throw new Error(`Goalkeeper ${player.name} has incomplete goalkeeper attributes.`);
    }
  }
}

function validateTeam(team: SimulationTeam, side: TeamSide, usedIds: Set<string>): void {
  if (team.players.length < 2 || !team.players.some((player) => player.position === "GK") ||
    !team.players.some((player) => player.position !== "GK")) {
    throw new Error("Each team needs at least two players, including a goalkeeper and an outfield player.");
  }
  const tactics = [
    team.attackingMentality, team.defensiveMentality, team.pressing, team.defensiveLine,
    team.tempo, team.width,
  ];
  if (!team.id || !team.name.trim() || !FORMATIONS.has(team.formation) ||
    tactics.some((value) => !Number.isFinite(value) || value < 0 || value > 100) ||
    !["short", "mixed", "direct"].includes(team.passingStyle) ||
    typeof team.counterattacking !== "boolean" ||
    team.substitutes.length > 7 || !Number.isInteger(team.substitutionsUsed) ||
    team.substitutionsUsed < 0 || team.substitutionsUsed > 5) {
    throw new Error(`${team.name || "A team"} has invalid simulation data.`);
  }
  for (const player of [...team.players, ...team.substitutes, ...team.substitutedOut]) {
    validatePlayer(player, side);
    if (usedIds.has(player.id)) throw new Error(`Player id ${player.id} occurs more than once in the match.`);
    usedIds.add(player.id);
  }
}

function getPlayer(state: MatchState, id: string | null): SimulationPlayer | undefined {
  if (!id) return undefined;
  return [...state.home.players, ...state.away.players].find((player) => player.id === id);
}

function teamFor(state: MatchState, side: TeamSide): SimulationTeam {
  return side === "home" ? state.home : state.away;
}

function opponentFor(state: MatchState, side: TeamSide): SimulationTeam {
  return side === "home" ? state.away : state.home;
}

function statisticsFor(state: MatchState, side: TeamSide): TeamMatchStatistics {
  return state.statistics[side];
}

function closest(players: SimulationPlayer[], point: { x: number; y: number }): SimulationPlayer {
  if (players.length === 0) throw new Error("A match action requires at least one eligible player.");
  return players.reduce((nearest, player) => distance(player, point) < distance(nearest, point) ? player : nearest);
}

function statisticsSnapshot(state: MatchState): MatchEvent["statistics"] {
  const totalPossession = state.statistics.home.possessionTicks + state.statistics.away.possessionTicks;
  const homePossession = totalPossession === 0
    ? 50
    : Math.round((state.statistics.home.possessionTicks / totalPossession) * 1000) / 10;
  return {
    score: { ...state.score },
    possessionPercent: { home: homePossession, away: 100 - homePossession },
    home: { ...state.statistics.home },
    away: { ...state.statistics.away },
  };
}

function emit(state: MatchState, event: EventInput): void {
  const completeEvent: MatchEvent = {
    id: state.nextEventId,
    minute: state.minute,
    type: event.type,
    playerId: event.player?.id ?? null,
    playerName: event.player?.name ?? "Match officials",
    teamId: event.team?.id ?? null,
    teamName: event.team?.name ?? "Match officials",
    targetPlayerId: event.targetPlayer?.id ?? null,
    targetPlayerName: event.targetPlayer?.name ?? null,
    outcome: event.outcome,
    metrics: event.metrics ?? {},
    statistics: statisticsSnapshot(state),
    detail: event.detail,
  };
  state.events.unshift(completeEvent);
  state.nextEventId += 1;
}

function moveTeam(state: MatchState, team: SimulationTeam, attacking: boolean): void {
  const isHome = team === state.home;
  const direction = isHome ? 1 : -1;
  const widthFactor = (0.12 + team.width * 0.0016) / 0.22;
  const defensiveLineShift = (team.defensiveLine - 50) * 0.0012
    - (team.defensiveMentality - 50) * 0.0008;
  const tempoFactor = 0.85 + team.tempo * 0.003;
  const attackingFactor = attacking ? 0.9 + team.attackingMentality * 0.002 : 1;
  const ownerId = state.ball.ownerId;

  for (const player of team.players) {
    let targetX: number;
    let targetY: number;
    if (player.position === "GK") {
      const goalX = isHome ? 0.035 : 0.965;
      const distanceFromGoal = isHome ? state.ball.x : 1 - state.ball.x;
      const sweeperStep = clamp(0.16 - distanceFromGoal, 0, 0.1);
      targetX = goalX + direction * sweeperStep;
      targetY = clamp(state.ball.y, 0.18, 0.82);
    } else {
      const laneOffset = (player.formationY - 0.5) * widthFactor;
      const ballLaneShift = clamp((state.ball.y - 0.5) * (attacking ? 0.18 : 0.1), -0.12, 0.12);
      targetY = clamp(0.5 + laneOffset + ballLaneShift, 0.04, 0.96);
      if (attacking) {
        const roleAdvance = player.position === "FWD" ? 0.12
          : player.position === "MID" ? 0.045 : -0.035;
        const carrying = player.id === ownerId ? direction * 0.035 : 0;
        targetX = clamp(state.ball.x + direction * roleAdvance + carrying, 0.025, 0.975);
      } else {
        const compacting = clamp((state.ball.x - player.formationX) * 0.18, -0.065, 0.065);
        targetX = clamp(player.formationX + direction * defensiveLineShift + compacting, 0.025, 0.975);
      }
    }

    const speed = (0.004 + team.pressing * 0.00004)
      * (0.65 + player.pace / 100)
      * (0.5 + player.stamina / 200)
      * tempoFactor
      * attackingFactor;
    const oldX = player.x;
    const oldY = player.y;
    player.x += clamp(targetX - player.x, -speed, speed);
    player.y += clamp(targetY - player.y, -speed, speed);
    player.x = clamp(player.x, 0.025, 0.975);
    player.y = clamp(player.y, 0.04, 0.96);
    const distanceCovered = distance({ x: oldX, y: oldY }, player);
    const carryingEffort = ownerId === player.id ? 0.08 : 0;
    const exertion = 0.08 + team.pressing * 0.002 + team.tempo * 0.0003 + distanceCovered * 1.5 + carryingEffort;
    player.stamina = clamp(player.stamina - exertion, 1, 100);
  }
}

function nearestDefender(team: SimulationTeam, player: SimulationPlayer): SimulationPlayer {
  return closest(team.players.filter((candidate) => candidate.position !== "GK"), player);
}

function keeperStrength(goalkeeper: SimulationPlayer): number {
  const attributes = goalkeeper.goalkeeperAttributes;
  if (!attributes) return (goalkeeper.defending * 0.45 + goalkeeper.positioning * 0.55) / 100;
  return (attributes.diving * 0.32 + attributes.reflexes * 0.3
    + attributes.handling * 0.16 + attributes.positioning * 0.22) / 100;
}

function attemptShot(
  state: MatchState,
  attacker: SimulationPlayer,
  team: SimulationTeam,
  opponent: SimulationTeam,
  defender: SimulationPlayer,
  goalDistance: number,
): void {
  const goalkeeper = opponent.players.find((player) => player.position === "GK") ?? opponent.players[0];
  const attackerStats = statisticsFor(state, attacker.side);
  const keeperStats = statisticsFor(state, goalkeeper.side);
  const pressureDistance = distance(defender, attacker);
  const staminaFactor = 0.68 + attacker.stamina * 0.0032;
  const shootingPower = clamp(
    (attacker.shooting * 0.5 + attacker.composure * 0.25 + attacker.positioning * 0.15 + attacker.dribbling * 0.1) / 100
      * staminaFactor,
    0.05,
    1,
  );
  const accuracyChance = clamp(
    0.22 + shootingPower * 0.52 - goalDistance * 0.28 - Math.max(0, 0.14 - pressureDistance) * 0.5,
    0.12,
    0.92,
  );
  const keeperPower = keeperStrength(goalkeeper);
  const goalChance = clamp(0.12 + shootingPower * 0.48 - keeperPower * 0.34 - goalDistance * 0.22, 0.03, 0.64);
  const expectedGoals = Math.round(accuracyChance * goalChance * 1000) / 1000;
  const onTarget = random(state) < accuracyChance;
  const scores = onTarget && random(state) < goalChance;
  attackerStats.shots += 1;
  if (onTarget) attackerStats.shotsOnTarget += 1;

  const goalX = team === state.home ? 0.97 : 0.03;
  state.ball.x = goalX;
  state.ball.y = clamp(0.5 + (random(state) - 0.5) * 0.24, 0.38, 0.62);
  if (scores) {
    if (team === state.home) state.score.home += 1;
    else state.score.away += 1;
    attackerStats.goals += 1;
    state.ball.ownerId = null;
    emit(state, {
      type: "shot",
      player: attacker,
      team,
      targetPlayer: goalkeeper,
      outcome: "success",
      detail: `${attacker.name} puts the shot on target and scores.`,
      metrics: { successProbability: accuracyChance * goalChance, expectedGoals, distance: goalDistance, staminaRemaining: attacker.stamina },
    });
    emit(state, {
      type: "goal",
      player: attacker,
      team,
      targetPlayer: goalkeeper,
      outcome: "success",
      detail: `GOAL! ${attacker.name} finds the net.`,
      metrics: { expectedGoals },
    });
    return;
  }

  if (!onTarget) {
    state.ball.ownerId = null;
    emit(state, {
      type: "shot",
      player: attacker,
      team,
      targetPlayer: goalkeeper,
      outcome: "missed",
      detail: `${attacker.name} shoots but misses the target.`,
      metrics: { successProbability: accuracyChance, expectedGoals, distance: goalDistance, staminaRemaining: attacker.stamina },
    });
    return;
  }

  const saveChance = clamp(0.52 + keeperPower * 0.35 + (1 - shootingPower) * 0.12, 0.5, 0.92);
  const saved = random(state) < saveChance;
  emit(state, {
    type: "shot",
    player: attacker,
    team,
    targetPlayer: goalkeeper,
    outcome: saved ? "saved" : "failure",
    detail: saved
      ? `${attacker.name} shoots on target, but ${goalkeeper.name} gets behind it.`
      : `${attacker.name} tests ${goalkeeper.name}, who cannot hold the rebound.`,
    metrics: { successProbability: accuracyChance * goalChance, expectedGoals, distance: goalDistance, staminaRemaining: attacker.stamina },
  });
  if (saved) {
    keeperStats.saves += 1;
    state.ball.ownerId = goalkeeper.id;
    state.ball.x = goalkeeper.x;
    state.ball.y = goalkeeper.y;
    emit(state, {
      type: "save",
      player: goalkeeper,
      team: opponent,
      targetPlayer: attacker,
      outcome: "success",
      detail: `${goalkeeper.name} makes the save.`,
      metrics: { successProbability: saveChance, staminaRemaining: goalkeeper.stamina },
    });
  } else {
    state.ball.ownerId = null;
  }
}

function attemptTackle(
  state: MatchState,
  carrier: SimulationPlayer,
  defendingTeam: SimulationTeam,
  defender: SimulationPlayer,
): boolean {
  const separation = distance(defender, carrier);
  if (separation >= 0.105) return false;
  const chance = clamp(
    0.08
      + (defender.defending - 50) * 0.004
      + (defender.positioning - 50) * 0.002
      + (defender.physicality - 50) * 0.001
      + defendingTeam.pressing * 0.001
      + (defendingTeam.defensiveMentality - 50) * 0.0008
      - (carrier.dribbling - 50) * 0.003
      - (carrier.strength - 50) * 0.0015
      + (defender.stamina - carrier.stamina) * 0.001,
    0.03,
    0.72,
  );
  const defenderStats = statisticsFor(state, defender.side);
  defenderStats.tacklesAttempted += 1;
  const won = random(state) < chance;
  if (won) {
    defenderStats.tacklesWon += 1;
    state.ball.ownerId = defender.id;
    state.ball.x = defender.x;
    state.ball.y = defender.y;
  }
  emit(state, {
    type: "tackle",
    player: defender,
    team: defendingTeam,
    targetPlayer: carrier,
    outcome: won ? "success" : "failure",
    detail: won
      ? `${defender.name} wins the challenge against ${carrier.name}.`
      : `${carrier.name} resists ${defender.name}'s challenge.`,
    metrics: { successProbability: chance, distance: separation, staminaRemaining: defender.stamina },
  });
  return won;
}

function attemptDribble(
  state: MatchState,
  carrier: SimulationPlayer,
  attackingTeam: SimulationTeam,
  defendingTeam: SimulationTeam,
  defender: SimulationPlayer,
): boolean {
  const separation = distance(defender, carrier);
  const chance = clamp(
    0.42
      + (carrier.dribbling - defender.defending) * 0.004
      + (carrier.pace - defender.pace) * 0.001
      + (carrier.strength - defender.physicality) * 0.001
      + (carrier.stamina - defender.stamina) * 0.001
      - defendingTeam.pressing * 0.0008
      - (defendingTeam.defensiveMentality - 50) * 0.0005,
    0.08,
    0.88,
  );
  const attackerStats = statisticsFor(state, carrier.side);
  attackerStats.dribblesAttempted += 1;
  const success = random(state) < chance;
  if (success) {
    attackerStats.dribblesCompleted += 1;
  } else {
    const defenderStats = statisticsFor(state, defender.side);
    defenderStats.tacklesAttempted += 1;
    defenderStats.tacklesWon += 1;
    state.ball.ownerId = defender.id;
    state.ball.x = defender.x;
    state.ball.y = defender.y;
  }
  emit(state, {
    type: "dribble",
    player: carrier,
    team: attackingTeam,
    targetPlayer: defender,
    outcome: success ? "success" : "intercepted",
    detail: success
      ? `${carrier.name} beats ${defender.name} with the ball.`
      : `${defender.name} stops ${carrier.name}'s attempted dribble.`,
    metrics: { successProbability: chance, distance: separation, staminaRemaining: carrier.stamina },
  });
  if (!success) {
    emit(state, {
      type: "tackle",
      player: defender,
      team: defendingTeam,
      targetPlayer: carrier,
      outcome: "success",
      detail: `${defender.name} wins the ball from ${carrier.name}.`,
      metrics: { successProbability: chance, distance: separation, staminaRemaining: defender.stamina },
    });
  }
  return success;
}

function chooseReceiver(
  carrier: SimulationPlayer,
  team: SimulationTeam,
  passingDistance: number,
): SimulationPlayer {
  const direction = carrier.side === "home" ? 1 : -1;
  const desired = {
    x: clamp(carrier.x + direction * passingDistance, 0.025, 0.975),
    y: carrier.y < 0.5 ? 0.62 : 0.38,
  };
  const candidates = team.players.filter((player) => player.id !== carrier.id);
  return candidates.reduce((best, player) => {
    const adjusted = (candidate: SimulationPlayer) => ({
      x: candidate.x + (candidate.position === "FWD" ? direction * 0.05 : 0),
      y: candidate.y,
    });
    const bonus = (candidate: SimulationPlayer) => candidate.position === "MID" ? 0.025
      : candidate.position === "FWD" ? 0.015 : 0;
    return distance(adjusted(player), desired) - bonus(player)
      < distance(adjusted(best), desired) - bonus(best) ? player : best;
  });
}

function attemptPass(
  state: MatchState,
  carrier: SimulationPlayer,
  attackingTeam: SimulationTeam,
  defendingTeam: SimulationTeam,
): void {
  const passingDistance = attackingTeam.passingStyle === "short" ? 0.16
    : attackingTeam.passingStyle === "direct" ? 0.34 : 0.25;
  const receiver = chooseReceiver(carrier, attackingTeam, passingDistance);
  const nearest = nearestDefender(defendingTeam, carrier);
  const passDistance = distance(carrier, receiver);
  const pressureDistance = distance(carrier, nearest);
  const keeperKicking = carrier.position === "GK" ? carrier.goalkeeperAttributes?.kicking ?? carrier.passing : carrier.passing;
  const passingSkill = carrier.position === "GK" ? carrier.passing * 0.65 + keeperKicking * 0.35 : carrier.passing;
  const styleBonus = attackingTeam.passingStyle === "short" ? 0.11
    : attackingTeam.passingStyle === "direct" ? -0.06 : 0;
  const rangePenalty = Math.max(0, passDistance - passingDistance) * 0.7;
  const pressurePenalty = Math.max(0, 0.16 - pressureDistance) * 1.1;
  const chance = clamp(
    0.24 + passingSkill * 0.005 + carrier.composure * 0.001
      + carrier.stamina * 0.0008 + styleBonus
      + (attackingTeam.tempo - 50) * 0.0007
      - rangePenalty - pressurePenalty,
    0.2,
    0.94,
  );
  const passed = random(state) < chance;
  const interceptionChance = clamp(
    0.26 + nearest.positioning * 0.003 + nearest.defending * 0.002
      + defendingTeam.pressing * 0.001 - passingSkill * 0.0015,
    0.12,
    0.84,
  );
  const intercepted = !passed && random(state) < interceptionChance;
  const passerStats = statisticsFor(state, carrier.side);
  passerStats.passesAttempted += 1;
  if (passed) {
    passerStats.passesCompleted += 1;
    state.ball.ownerId = receiver.id;
    state.ball.x = receiver.x;
    state.ball.y = receiver.y;
  } else if (intercepted) {
    statisticsFor(state, nearest.side).interceptions += 1;
    state.ball.ownerId = nearest.id;
    state.ball.x = nearest.x;
    state.ball.y = nearest.y;
  } else {
    state.ball.ownerId = null;
  }
  emit(state, {
    type: "pass",
    player: carrier,
    team: attackingTeam,
    targetPlayer: receiver,
    outcome: passed ? "success" : intercepted ? "intercepted" : "failure",
    detail: passed
      ? `${carrier.name} finds ${receiver.name} with a pass.`
      : intercepted
        ? `${nearest.name} reads ${carrier.name}'s pass for ${receiver.name}.`
        : `${carrier.name}'s pass to ${receiver.name} goes astray.`,
    metrics: { successProbability: chance, distance: passDistance, staminaRemaining: carrier.stamina },
  });
  if (intercepted) {
    emit(state, {
      type: "interception",
      player: nearest,
      team: defendingTeam,
      targetPlayer: receiver,
      outcome: "success",
      detail: `${nearest.name} intercepts the pass intended for ${receiver.name}.`,
      metrics: { successProbability: interceptionChance, distance: distance(nearest, receiver), staminaRemaining: nearest.stamina },
    });
  }
}

function resolveLooseBall(state: MatchState): void {
  const candidates = [
    ...state.home.players.filter((player) => player.position !== "GK"),
    ...state.away.players.filter((player) => player.position !== "GK"),
  ];
  const scoredCandidates = candidates.map((player) => {
    const playerTeam = teamFor(state, player.side);
    return {
      player,
      distance: distance(player, state.ball),
      score: player.positioning * 0.34 + player.pace * 0.2 + player.composure * 0.1
        + player.stamina * 0.16 + playerTeam.pressing * 0.1 - distance(player, state.ball) * 100 + random(state) * 8,
    };
  });
  const winner = scoredCandidates.reduce((best, current) => current.score > best.score ? current : best);
  statisticsFor(state, winner.player.side).interceptions += 1;
  state.ball.ownerId = winner.player.id;
  state.ball.x = winner.player.x;
  state.ball.y = winner.player.y;
  emit(state, {
    type: "interception",
    player: winner.player,
    team: teamFor(state, winner.player.side),
    outcome: "success",
    detail: `${winner.player.name} wins the loose ball for ${teamFor(state, winner.player.side).name}.`,
    metrics: { distance: winner.distance, staminaRemaining: winner.player.stamina },
  });
}

function maybeSubstitute(state: MatchState, team: SimulationTeam): void {
  if (state.minute < 60 || state.minute % 5 !== 0 || team.substitutionsUsed >= 5 || team.substitutes.length === 0) return;
  const replaceable = team.players.filter((player) => player.stamina <= 55)
    .filter((player) => team.substitutes.some((substitute) => substitute.position === player.position))
    .sort((left, right) => left.stamina - right.stamina);
  const outgoing = replaceable[0];
  if (!outgoing) return;

  const substituteIndex = team.substitutes.findIndex((player) => player.position === outgoing.position);
  const incoming = team.substitutes.splice(substituteIndex, 1)[0];
  const playerIndex = team.players.findIndex((player) => player.id === outgoing.id);
  incoming.x = outgoing.x;
  incoming.y = outgoing.y;
  incoming.formationX = outgoing.formationX;
  incoming.formationY = outgoing.formationY;
  team.players[playerIndex] = incoming;
  team.substitutedOut.push(outgoing);
  team.substitutionsUsed += 1;
  statisticsFor(state, incoming.side).substitutions += 1;
  if (state.ball.ownerId === outgoing.id) {
    state.ball.ownerId = incoming.id;
    state.ball.x = incoming.x;
    state.ball.y = incoming.y;
  }
  emit(state, {
    type: "substitution",
    player: incoming,
    team,
    targetPlayer: outgoing,
    outcome: "success",
    detail: `${incoming.name} replaces ${outgoing.name} for ${team.name}.`,
    metrics: { staminaRemaining: incoming.stamina },
  });
}

function actWithPossession(state: MatchState, carrier: SimulationPlayer): void {
  const attackingTeam = teamFor(state, carrier.side);
  const defendingTeam = opponentFor(state, carrier.side);
  const defender = nearestDefender(defendingTeam, carrier);
  const goalDistance = carrier.side === "home" ? 1 - carrier.x : carrier.x;
  const playerStyle = `${carrier.playingStyle} ${carrier.preferredRole}`.toLowerCase();
  const isDirectRunner = playerStyle.includes("dribbl") || playerStyle.includes("wing") || playerStyle.includes("direct");
  const isPlaymaker = playerStyle.includes("playmaker") || playerStyle.includes("creator") || playerStyle.includes("support");
  const shotChance = clamp(
    0.08 + carrier.shooting * 0.0028 + attackingTeam.attackingMentality * 0.0016
      - carrier.passing * 0.00025 + (playerStyle.includes("poacher") ? 0.08 : 0),
    0.06,
    0.58,
  );
  if (goalDistance < 0.34 && random(state) < shotChance) {
    attemptShot(state, carrier, attackingTeam, defendingTeam, defender, goalDistance);
    return;
  }

  if (attemptTackle(state, carrier, defendingTeam, defender)) return;
  const dribbleIntent = clamp(
    0.14 + (carrier.dribbling - carrier.passing) * 0.003
      + attackingTeam.attackingMentality * 0.001
      + (isDirectRunner ? 0.08 : 0)
      - (isPlaymaker ? 0.06 : 0)
      + Math.max(0, 0.24 - distance(carrier, defender)) * 0.8,
    0.06,
    0.68,
  );
  if (random(state) < dribbleIntent) {
    attemptDribble(state, carrier, attackingTeam, defendingTeam, defender);
    return;
  }
  attemptPass(state, carrier, attackingTeam, defendingTeam);
}

export function createMatch(home: SimulationTeam, away: SimulationTeam, seed = 42): MatchState {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error("Match seed must be an unsigned 32-bit integer.");
  }
  const initialSeed = seed === 0 ? DEFAULT_SEED : seed;
  const homeTeam = copyTeam(home);
  const awayTeam = copyTeam(away);
  if (homeTeam.id === awayTeam.id) throw new Error("A team cannot play itself.");
  const playerIds = new Set<string>();
  validateTeam(homeTeam, "home", playerIds);
  validateTeam(awayTeam, "away", playerIds);

  const state: MatchState = {
    initialSeed,
    seed: initialSeed,
    tick: 0,
    nextEventId: 0,
    minute: 0,
    status: "playing",
    home: homeTeam,
    away: awayTeam,
    ball: { x: 0.5, y: 0.5, ownerId: null },
    score: { home: 0, away: 0 },
    statistics: { home: createTeamStatistics(), away: createTeamStatistics() },
    events: [],
  };
  const kickoff = closest(homeTeam.players.filter((player) => player.position !== "GK"), state.ball);
  state.ball.ownerId = kickoff.id;
  state.ball.x = kickoff.x;
  state.ball.y = kickoff.y;
  emit(state, {
    type: "kickoff",
    player: kickoff,
    team: homeTeam,
    outcome: "success",
    detail: `${homeTeam.name} kick off through ${kickoff.name}.`,
  });
  return state;
}

export function stepMatch(state: MatchState): MatchState {
  if (state.status === "finished") return state;
  state.tick += 1;
  state.minute = Math.min(MATCH_LENGTH, state.minute + 1);
  const owner = getPlayer(state, state.ball.ownerId);
  const previousPossessionSide = owner?.side ?? null;
  if (owner) statisticsFor(state, owner.side).possessionTicks += 1;

  moveTeam(state, state.home, owner?.side === "home");
  moveTeam(state, state.away, owner?.side === "away");
  if (owner) {
    state.ball.x = owner.x;
    state.ball.y = owner.y;
    actWithPossession(state, owner);
  } else {
    resolveLooseBall(state);
  }

  maybeSubstitute(state, state.home);
  maybeSubstitute(state, state.away);

  const newOwner = getPlayer(state, state.ball.ownerId);
  if (newOwner) {
    const newOwnerTeam = teamFor(state, newOwner.side);
    const direction = newOwner.side === "home" ? 1 : -1;
    const styleProgress = newOwnerTeam.passingStyle === "direct" ? 0.004
      : newOwnerTeam.passingStyle === "short" ? -0.002 : 0;
    const counterProgress = newOwnerTeam.counterattacking && previousPossessionSide !== null
      && previousPossessionSide !== newOwner.side ? 0.018 : 0;
    state.ball.x = clamp(
      state.ball.x + direction * (0.004 + newOwnerTeam.tempo * 0.00008 + newOwner.pace * 0.00012
        + styleProgress + counterProgress),
      0.02,
      0.98,
    );
    state.ball.y = clamp(state.ball.y + (0.5 - state.ball.y) * 0.04, 0.03, 0.97);
  }

  if (state.minute >= MATCH_LENGTH) {
    state.status = "finished";
    emit(state, {
      type: "full-time",
      player: null,
      team: null,
      outcome: "neutral",
      detail: `Full time: ${state.home.name} ${state.score.home}–${state.score.away} ${state.away.name}.`,
    });
  }
  return state;
}
