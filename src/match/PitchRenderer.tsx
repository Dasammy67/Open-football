import { Application, Container, Graphics, Text, type Ticker } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import type { MatchEvent, MatchState, SimulationPlayer, SimulationTeam, TeamSide } from "../simulation/types";

interface PitchRendererProps {
  state: MatchState;
}

interface PlayerToken {
  container: Container;
  visual: Container;
  baseScale: number;
  targetX: number;
  targetY: number;
}

interface Point {
  x: number;
  y: number;
}

interface VisualAnimation {
  event: MatchEvent;
  from: Point;
  to: Point;
  elapsed: number;
  duration: number;
}

function pitchRadius(width: number, height: number): number {
  return Math.max(50, Math.min(width, height) * 0.43);
}

function paintPitch(graphics: Graphics, width: number, height: number): void {
  const radius = pitchRadius(width, height);
  const centerX = width / 2;
  const centerY = height / 2;
  const marking = 0x86a878;

  graphics.clear();
  graphics.circle(centerX, centerY, radius).fill(0x1b482f);
  graphics.circle(centerX, centerY, radius).stroke({ color: 0x91b77f, width: 2, alpha: 0.9 });
  graphics.circle(centerX, centerY, radius * 0.94).stroke({ color: 0x72966c, width: 1, alpha: 0.45 });
  graphics.moveTo(centerX - radius * 0.99, centerY).lineTo(centerX + radius * 0.99, centerY)
    .stroke({ color: marking, width: 1.5, alpha: 0.75 });
  graphics.circle(centerX, centerY, radius * 0.14).stroke({ color: marking, width: 1.5, alpha: 0.78 });
  graphics.circle(centerX, centerY, 3).fill(0xc3d3a8);

  graphics.roundRect(centerX - radius * 0.94, centerY - radius * 0.32, radius * 0.26, radius * 0.64, 5)
    .stroke({ color: marking, width: 1.5, alpha: 0.72 });
  graphics.roundRect(centerX + radius * 0.68, centerY - radius * 0.32, radius * 0.26, radius * 0.64, 5)
    .stroke({ color: marking, width: 1.5, alpha: 0.72 });
  graphics.circle(centerX - radius * 0.78, centerY, 2).fill(0xc3d3a8);
  graphics.circle(centerX + radius * 0.78, centerY, 2).fill(0xc3d3a8);
  graphics.roundRect(centerX - radius * 1.06, centerY - radius * 0.13, radius * 0.07, radius * 0.26, 3)
    .stroke({ color: 0xd7e3c9, width: 2, alpha: 0.9 });
  graphics.roundRect(centerX + radius * 0.99, centerY - radius * 0.13, radius * 0.07, radius * 0.26, 3)
    .stroke({ color: 0xd7e3c9, width: 2, alpha: 0.9 });
}

function playerIdentifier(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? name;
}

function tokenScale(width: number, height: number): number {
  return Math.max(0.76, Math.min(1.12, pitchRadius(width, height) / 230));
}

function createPlayerToken(player: SimulationPlayer, shirtNumber: number, scale: number): PlayerToken {
  const container = new Container();
  const visual = new Container();
  const identifierLabel = new Container();
  const color = player.side === "home" ? 0xf0a34a : 0x58a9e8;
  const shadow = new Graphics();
  shadow.circle(0, 2, 13).fill({ color: 0x06100a, alpha: 0.42 });
  visual.addChild(shadow);

  const body = new Graphics();
  body.circle(0, 0, 13).fill(color);
  body.circle(0, 0, 13).stroke({ color: 0xf4f5e9, width: 1.5, alpha: 0.95 });
  body.circle(0, 0, 8).fill(0xf0ead8);
  body.rect(-5, -5, 5, 5).fill(color);
  body.rect(0, 0, 5, 5).fill(color);
  visual.addChild(body);

  const numberLabel = new Text({
    text: String(shirtNumber),
    style: { fontFamily: "Arial", fontSize: 8, fontWeight: "700", fill: 0x162019 },
  });
  numberLabel.anchor.set(0.5);
  numberLabel.position.set(0, 0.5);
  visual.addChild(numberLabel);

  const identifier = playerIdentifier(player.name).slice(0, 12);
  const tagWidth = Math.min(68, Math.max(28, identifier.length * 4.8 + 10));
  const tag = new Graphics();
  tag.roundRect(-tagWidth / 2, 15, tagWidth, 12, 4).fill({ color: 0x101b14, alpha: 0.9 });
  identifierLabel.addChild(tag);
  const nameLabel = new Text({
    text: identifier,
    style: { fontFamily: "Arial", fontSize: 8, fontWeight: "700", fill: 0xf4f5e9 },
  });
  nameLabel.anchor.set(0.5);
  nameLabel.position.set(0, 21);
  identifierLabel.addChild(nameLabel);

  visual.scale.set(scale);
  container.addChild(visual, identifierLabel);
  return { container, visual, baseScale: scale, targetX: 0, targetY: 0 };
}

function createShirtNumbers(home: SimulationTeam, away: SimulationTeam): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const team of [home, away]) {
    [...team.players, ...team.substitutes, ...team.substitutedOut].forEach((player, index) => {
      if (!numbers.has(player.id)) numbers.set(player.id, index + 1);
    });
  }
  return numbers;
}

function targetPoint(x: number, y: number, width: number, height: number): Point {
  const radius = pitchRadius(width, height);
  const centerX = width / 2;
  const centerY = height / 2;
  let dx = (x - 0.5) * radius * 1.55;
  let dy = (y - 0.5) * radius * 1.55;
  const distance = Math.hypot(dx, dy);
  const maxDistance = radius * 0.91;
  if (distance > maxDistance) {
    const scale = maxDistance / distance;
    dx *= scale;
    dy *= scale;
  }
  return { x: centerX + dx, y: centerY + dy };
}

function clampOffset(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

export function PitchRenderer({ state }: PitchRendererProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const stateRef = useRef(state);
  const syncRef = useRef<(nextState: MatchState) => void>(() => undefined);
  const resizeRef = useRef<() => void>(() => undefined);
  const [renderError, setRenderError] = useState("");
  stateRef.current = state;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let initialized = false;
    const tokens = new Map<string, PlayerToken>();
    const eventQueue: MatchEvent[] = [];
    const app = new Application();

    void app.init({
      backgroundColor: 0x10251a,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      resizeTo: host,
    }).then(() => {
      if (cancelled) {
        app.destroy();
        return;
      }
      initialized = true;
      appRef.current = app;
      host.appendChild(app.canvas);
      app.canvas.setAttribute("role", "img");

      const pitch = new Graphics();
      const tokenLayer = new Container();
      const ball = new Container();
      const ballShadow = new Graphics();
      ballShadow.circle(0, 3, 6).fill({ color: 0x050a06, alpha: 0.38 });
      ballShadow.scale.set(1.45, 0.55);
      ball.addChild(ballShadow);
      const ballShape = new Graphics();
      ballShape.circle(0, 0, 5.5).fill(0xf5f2e8);
      ballShape.circle(0, 0, 5.5).stroke({ color: 0x181d19, width: 1.1 });
      ballShape.circle(0, 0, 1.4).fill(0x222923);
      ballShape.circle(-3, -1.5, 1).fill(0x222923);
      ballShape.circle(3, 1.5, 1).fill(0x222923);
      ball.addChild(ballShape);
      app.stage.addChild(pitch, tokenLayer, ball);
      paintPitch(pitch, app.screen.width, app.screen.height);

      const shirtNumbers = createShirtNumbers(stateRef.current.home, stateRef.current.away);
      let currentState = stateRef.current;
      let ballTarget = targetPoint(currentState.ball.x, currentState.ball.y, app.screen.width, app.screen.height);
      let activeAnimation: VisualAnimation | null = null;
      let lastEventId: number | null = null;
      let lastTick: number | null = null;

      const playerPoint = (playerId: string | null): Point | null => {
        if (!playerId) return null;
        const token = tokens.get(playerId);
        return token ? { x: token.targetX, y: token.targetY } : null;
      };
      const goalPoint = (teamId: string | null): Point => {
        const attackingSide: TeamSide | null = teamId === currentState.home.id
          ? "home"
          : teamId === currentState.away.id ? "away" : null;
        const x = attackingSide === "home" ? 0.985 : attackingSide === "away" ? 0.015 : 0.5;
        return targetPoint(x, 0.5, app.screen.width, app.screen.height);
      };
      const createAnimation = (event: MatchEvent): VisualAnimation | null => {
        if (event.type === "full-time") return null;
        const from = { x: ball.x, y: ball.y };
        const actorPoint = playerPoint(event.playerId);
        const targetPlayerPoint = playerPoint(event.targetPlayerId);
        const actualBallTarget = targetPoint(currentState.ball.x, currentState.ball.y, app.screen.width, app.screen.height);
        let to = actualBallTarget;

        switch (event.type) {
          case "kickoff":
          case "interception":
          case "save":
            to = actorPoint ?? actualBallTarget;
            break;
          case "pass":
            to = targetPlayerPoint ?? actualBallTarget;
            break;
          case "dribble":
            to = event.outcome === "success"
              ? actorPoint ?? actualBallTarget
              : targetPlayerPoint ?? actorPoint ?? actualBallTarget;
            break;
          case "tackle":
            to = event.outcome === "success"
              ? actorPoint ?? actualBallTarget
              : targetPlayerPoint ?? actualBallTarget;
            break;
          case "shot":
            to = event.outcome === "saved"
              ? targetPlayerPoint ?? goalPoint(event.teamId)
              : goalPoint(event.teamId);
            break;
          case "goal":
            to = goalPoint(event.teamId);
            break;
          case "substitution":
            break;
        }

        const durations: Record<MatchEvent["type"], number> = {
          kickoff: 300,
          pass: 330,
          dribble: 300,
          tackle: 280,
          interception: 320,
          shot: 420,
          save: 380,
          goal: 620,
          substitution: 340,
          "full-time": 0,
        };
        return { event, from, to, elapsed: 0, duration: durations[event.type] };
      };

      const syncScene = (nextState: MatchState) => {
        currentState = nextState;
        const activePlayers = [...nextState.home.players, ...nextState.away.players];
        const activeIds = new Set(activePlayers.map((player) => player.id));
        const scale = tokenScale(app.screen.width, app.screen.height);

        for (const player of activePlayers) {
          let token = tokens.get(player.id);
          if (!token) {
            const container = createPlayerToken(player, shirtNumbers.get(player.id) ?? 99, scale);
            token = container;
            tokens.set(player.id, token);
            tokenLayer.addChild(container.container);
          }
          token.baseScale = scale;
          token.visual.scale.set(scale);
          const target = targetPoint(player.x, player.y, app.screen.width, app.screen.height);
          token.targetX = target.x;
          token.targetY = target.y;
        }
        for (const [playerId, token] of tokens) {
          if (activeIds.has(playerId)) continue;
          tokenLayer.removeChild(token.container);
          token.container.destroy({ children: true });
          tokens.delete(playerId);
        }

        ballTarget = targetPoint(nextState.ball.x, nextState.ball.y, app.screen.width, app.screen.height);
        const newestEventId = nextState.events.reduce((latest, event) => Math.max(latest, event.id), -1);
        const restarted = lastTick !== null &&
          (nextState.tick < lastTick || (lastEventId !== null && newestEventId < lastEventId));
        if (restarted) {
          eventQueue.length = 0;
          activeAnimation = null;
          lastEventId = newestEventId;
        } else if (lastEventId === null) {
          lastEventId = newestEventId;
        } else {
          const newEvents = nextState.events
            .filter((event) => event.id > lastEventId!)
            .sort((left, right) => left.id - right.id);
          eventQueue.push(...newEvents);
          lastEventId = Math.max(lastEventId, newestEventId);
        }
        lastTick = nextState.tick;

        const homeNames = nextState.home.players.map((player) => player.name).join(", ");
        const awayNames = nextState.away.players.map((player) => player.name).join(", ");
        app.canvas.setAttribute(
          "aria-label",
          `Animated circular football pitch. ${nextState.home.name}: ${homeNames}. ${nextState.away.name}: ${awayNames}.`,
        );
      };
      syncRef.current = syncScene;
      syncScene(stateRef.current);

      app.ticker.add((ticker: Ticker) => {
        const delta = Math.min(ticker.deltaMS, 100);
        const blend = 1 - Math.exp(-delta / 95);
        for (const token of tokens.values()) {
          token.container.x += (token.targetX - token.container.x) * blend;
          token.container.y += (token.targetY - token.container.y) * blend;
          token.visual.position.set(0, 0);
          token.visual.rotation = 0;
          token.visual.scale.set(token.baseScale);
        }

        if (!activeAnimation && eventQueue.length > 0) {
          const event = eventQueue.shift();
          if (event) activeAnimation = createAnimation(event);
        }

        if (activeAnimation) {
          activeAnimation.elapsed += delta;
          const progress = Math.min(1, activeAnimation.elapsed / activeAnimation.duration);
          const eased = progress * progress * (3 - 2 * progress);
          const arc = Math.sin(Math.PI * progress) *
            (activeAnimation.event.type === "pass" ? pitchRadius(app.screen.width, app.screen.height) * 0.055 : 0);
          ball.position.set(
            activeAnimation.from.x + (activeAnimation.to.x - activeAnimation.from.x) * eased,
            activeAnimation.from.y + (activeAnimation.to.y - activeAnimation.from.y) * eased - arc,
          );
          ball.scale.set(activeAnimation.event.type === "goal" ? 1 + Math.sin(Math.PI * progress) * 0.34 : 1);

          const actor = activeAnimation.event.playerId ? tokens.get(activeAnimation.event.playerId) : null;
          const target = activeAnimation.event.targetPlayerId ? tokens.get(activeAnimation.event.targetPlayerId) : null;
          if (actor) {
            const pulse = Math.sin(Math.PI * progress);
            let offsetX = 0;
            let offsetY = 0;
            let rotation = 0;
            if (activeAnimation.event.type === "tackle" && target) {
              offsetX = (target.container.x - actor.container.x) * 0.17;
              offsetY = (target.container.y - actor.container.y) * 0.17;
              rotation = Math.sign(offsetY || offsetX) * 0.24;
            } else if (activeAnimation.event.type === "save") {
              const limit = pitchRadius(app.screen.width, app.screen.height) * 0.12;
              offsetX = clampOffset((activeAnimation.from.x - actor.container.x) * 0.28, limit);
              offsetY = clampOffset((activeAnimation.from.y - actor.container.y) * 0.5, limit);
              rotation = Math.sign(offsetY || offsetX) * 0.58;
            } else if (activeAnimation.event.type === "dribble") {
              offsetY = Math.sin(progress * Math.PI * 2) * 4;
              rotation = Math.sin(progress * Math.PI * 2) * 0.12;
            } else if (activeAnimation.event.type === "shot") {
              rotation = activeAnimation.event.teamId === currentState.home.id ? 0.16 : -0.16;
            }
            actor.visual.position.set(offsetX * pulse, offsetY * pulse);
            actor.visual.rotation = rotation * pulse;
            actor.visual.scale.set(actor.baseScale * (1 + pulse * 0.14));
          }
          if (target && target !== actor) {
            target.visual.scale.set(target.baseScale * (1 + Math.sin(Math.PI * progress) * 0.08));
          }
          if (progress >= 1) {
            ball.position.set(activeAnimation.to.x, activeAnimation.to.y);
            ball.scale.set(1);
            activeAnimation = null;
          }
        } else {
          ball.position.x += (ballTarget.x - ball.position.x) * blend;
          ball.position.y += (ballTarget.y - ball.position.y) * blend;
          ball.scale.set(1);
        }
        ball.rotation += ticker.deltaTime * 0.12;
      });

      resizeRef.current = () => {
        paintPitch(pitch, app.screen.width, app.screen.height);
        syncRef.current(stateRef.current);
      };
    }).catch((reason: unknown) => {
      if (!cancelled) setRenderError(reason instanceof Error ? reason.message : "The match renderer could not be initialized.");
    });

    const observer = new ResizeObserver(() => resizeRef.current());
    observer.observe(host);

    return () => {
      cancelled = true;
      observer.disconnect();
      appRef.current = null;
      syncRef.current = () => undefined;
      resizeRef.current = () => undefined;
      if (initialized) {
        if (app.canvas.parentElement === host) host.removeChild(app.canvas);
        app.destroy();
      }
    };
  }, []);

  useEffect(() => {
    if (appRef.current) syncRef.current(state);
  }, [state]);

  return <div ref={hostRef} className="pitch-canvas" aria-label="Animated overhead football pitch">{renderError && <p className="renderer-error" role="alert">{renderError}</p>}</div>;
}
