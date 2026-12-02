import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import type { ReactNode } from "react";
import {
  ArrowDownRight, ArrowUpRight, ArrowUpRightFromSquare, Award, CalendarDays, Check, ChevronRight,
  CircleDollarSign, Flag, GraduationCap, Play, Plus, Search, Shield, ShieldAlert, SlidersHorizontal, Trophy, Users,
} from "lucide-react";
import type {
  ClubRow, CompetitionEntryRow, CompetitionRow, CompetitionStandingRow, MatchEventRow, MatchRow,
  MarketBrowserRow, MatchmakingQueueRow, TacticsRow,
} from "../domain/database.types";
import type { Json } from "../domain/json";
import {
  ATTRIBUTE_LABELS, FORMATION_REQUIREMENTS, FORMATION_SLOTS, GOALKEEPER_ATTRIBUTES,
  GOALKEEPER_ATTRIBUTE_LABELS, PLAYER_ATTRIBUTES, type Formation, type Player, type Position,
} from "../domain/player";
import {
  getSquadSelectionError, getTacticalSlotError, mapPlayerIdsToFormationSlots,
  suggestSquadSelection, type PlayerDataService, type SquadSelection,
} from "../services/playerDataService";
import {
  buyPlayer, cancelListing, enterCompetition, fetchCompetitions, fetchCompetitionEntries,
  fetchCompetitionFixtures, fetchCompetitionStandings, fetchMarket, fetchMatchHistory,
  fetchMatches, fetchQueueEntry, fetchTactics, joinQueue, leaveQueue, listPlayer,
  saveTacticalPlan, startCompetition, updateClub, type GameClient, type MatchHistoryRecord,
} from "../lib/gameData";
import { MatchReplay } from "../match/MatchReplay";
import { readableError } from "./errors";

type SectionId = "overview" | "squad" | "tactics" | "market" | "matchmaking" | "history" | "competitions" | "settings";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function PageHeader({ kicker, title, description, action }: { kicker: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-header"><div><span className="eyebrow">{kicker}</span><h1>{title}</h1><p className="muted">{description}</p></div>{action}</div>;
}

function Alert({ error, success }: { error?: string; success?: string }) {
  if (error) return <p className="form-error inline-alert" role="alert">{error}</p>;
  if (success) return <p className="form-success inline-alert" role="status">{success}</p>;
  return null;
}

function LoadingLine() {
  return <div className="loading-line"><span /> Loading secure club data…</div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><span className="empty-icon"><Shield size={18} /></span><strong>{title}</strong><p>{text}</p></div>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFormation(value: string): value is Formation {
  return value === "4-3-3" || value === "4-4-2" || value === "4-2-3-1" || value === "3-5-2" || value === "5-3-2";
}

function isPassingStyle(value: string): value is TacticalSettings["passing_style"] {
  return value === "short" || value === "mixed" || value === "direct";
}

export function DashboardPage({ client, club, playerData, onNavigate }: { client: GameClient; club: ClubRow; playerData: PlayerDataService; onNavigate: (section: SectionId) => void }) {
  const [players, setPlayers] = useState<Player[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [competitions, setCompetitions] = useState<CompetitionRow[]>([]);
  const [entries, setEntries] = useState<CompetitionEntryRow[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      playerData.getSquad(club.id),
      fetchMatches(client, club.id),
      fetchCompetitions(client),
      fetchCompetitionEntries(client, club.id),
    ]).then(([nextPlayers, nextMatches, nextCompetitions, nextEntries]) => {
      if (!active) return;
      setPlayers(nextPlayers);
      setMatches(nextMatches);
      setCompetitions(nextCompetitions);
      setEntries(nextEntries);
      setReady(true);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(readableError(reason));
      setReady(true);
    });
    return () => { active = false; };
  }, [client, club.id, playerData]);

  const completedMatches = matches.filter((match) => match.status === "completed");
  const upcomingFixtures = matches
    .filter((match) => match.status === "queued" || match.status === "playing")
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
    .slice(0, 3);
  const recentMatches = completedMatches.slice(0, 3);
  const orderedPlayers = [...players].sort((a, b) => b.overallRating - a.overallRating);
  const clubRating = averageRating(orderedPlayers);
  const squadStrength = averageRating(orderedPlayers.slice(0, 11));
  const level = Math.floor(club.experience_points / 1000) + 1;
  const levelExperience = club.experience_points % 1000;
  const enteredIds = new Set(entries.map((entry) => entry.competition_id));
  const enteredCompetitions = competitions
    .filter((competition) => enteredIds.has(competition.id))
    .sort((a, b) => {
      const priority = { in_progress: 0, registration: 1, completed: 2 };
      return priority[a.status] - priority[b.status] || a.starts_at.localeCompare(b.starts_at);
    });

  return (
    <div className="page-content">
      <PageHeader kicker="CLUB OPERATIONS / DASHBOARD" title={club.name} description="Your club, your matchday plan. Build your squad and take the next fixture." />
      {error && <Alert error={error} />}
      <section className="dashboard-match-hero">
        <div className="dashboard-match-copy">
          <span className="eyebrow">MATCHDAY STARTS HERE</span>
          <h2>Ready to take<br />the touchline?</h2>
          <p>Your tactics set the plan. The simulation takes it to the pitch.</p>
          <div className="dashboard-hero-actions">
            <button className="button button-play" onClick={() => onNavigate("matchmaking")}><Play size={16} fill="currentColor" /> PLAY MATCH</button>
            <button className="button button-hero-secondary" onClick={() => onNavigate("tactics")}>Set formation <ChevronRight size={15} /></button>
          </div>
        </div>
        <div className="overview-crest" aria-label={`${club.name} club badge`}><span>{club.short_name}</span><small>EST. {new Date(club.created_at).getFullYear()}</small></div>
        <div className="hero-grain" />
      </section>

      <div className="club-metric-grid">
        <article className="club-metric-card">
          <span className="stat-label"><Shield size={15} /> CLUB OVERALL</span>
          <strong>{ready && !error ? clubRating ?? "—" : "—"}<small>OVR</small></strong>
          <span className="metric-caption">{!ready ? "Loading squad…" : error ? "Rating unavailable" : players.length ? `Average rating · ${players.length} players` : "Recruit players to earn a rating"}</span>
        </article>
        <article className="club-metric-card club-level-card">
          <span className="stat-label"><Award size={15} /> CLUB LEVEL</span>
          <strong>LV. {level}</strong>
          <div className="level-progress" role="progressbar" aria-label="Experience to next club level" aria-valuenow={levelExperience} aria-valuemin={0} aria-valuemax={1000}>
            <span style={{ width: `${levelExperience / 10}%` }} />
          </div>
          <span className="metric-caption">{levelExperience.toLocaleString()} / 1,000 XP to level {level + 1}</span>
        </article>
        <article className="club-metric-card">
          <span className="stat-label"><Users size={15} /> SQUAD STRENGTH</span>
          <strong>{ready && !error ? squadStrength ?? "—" : "—"}<small>OVR</small></strong>
          <span className="metric-caption">{!ready ? "Loading squad…" : error ? "Squad strength unavailable" : `${Math.min(players.length, 11)} of 11 starting places rated`}</span>
        </article>
        <article className="club-metric-card">
          <span className="stat-label"><CircleDollarSign size={15} /> AVAILABLE CURRENCY</span>
          <strong className="currency-value">{money.format(club.balance)}</strong>
          <span className="metric-caption">Club transfer budget</span>
        </article>
      </div>

      <div className="dashboard-section-grid">
        <section className="dashboard-panel surface-card">
          <div className="dashboard-panel-heading">
            <div><span className="eyebrow">RECENT RESULTS</span><h2>Last on the pitch</h2></div>
            <button className="link-button" onClick={() => onNavigate("history")}>Match history <ArrowUpRight size={14} /></button>
          </div>
          {!ready ? <LoadingLine /> : error ? <div className="dashboard-empty">Match results are unavailable.</div> : recentMatches.length === 0 ? (
            <div className="dashboard-empty">
              <span>No completed matches yet.</span>
              <button className="link-button" onClick={() => onNavigate("matchmaking")}>Play your first match <ArrowUpRight size={14} /></button>
            </div>
          ) : (
            <div className="dashboard-fixture-list">
              {recentMatches.map((match) => {
                const isHome = match.home_club_id === club.id;
                const ownScore = isHome ? match.home_score : match.away_score;
                const opponentScore = isHome ? match.away_score : match.home_score;
                const outcome = ownScore === null || opponentScore === null ? "—" : ownScore > opponentScore ? "W" : ownScore < opponentScore ? "L" : "D";
                return (
                  <div className="dashboard-fixture-row" key={match.id}>
                    <span className={`result-mark result-${outcome.toLowerCase()}`}>{outcome}</span>
                    <div className="fixture-copy">
                      <strong>{opponentClubName(match, club.id)}</strong>
                      <small>{new Date(match.started_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {isHome ? "Home" : "Away"}</small>
                    </div>
                    <strong className="fixture-score">{ownScore ?? "—"} <span>—</span> {opponentScore ?? "—"}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="dashboard-panel surface-card">
          <div className="dashboard-panel-heading">
            <div><span className="eyebrow">UPCOMING FIXTURES</span><h2>Next on the calendar</h2></div>
            <CalendarDays size={18} className="subtle-icon" />
          </div>
          {!ready ? <LoadingLine /> : error ? <div className="dashboard-empty">Fixture data is unavailable.</div> : upcomingFixtures.length === 0 ? (
            <div className="dashboard-empty">
              <span>No fixtures scheduled. Find an opponent to get started.</span>
              <button className="link-button" onClick={() => onNavigate("matchmaking")}>Open matchday desk <ArrowUpRight size={14} /></button>
            </div>
          ) : (
            <div className="dashboard-fixture-list">
              {upcomingFixtures.map((match) => {
                const isHome = match.home_club_id === club.id;
                return (
                  <div className="dashboard-fixture-row" key={match.id}>
                    <span className={`fixture-state fixture-${match.status}`}><Flag size={14} /></span>
                    <div className="fixture-copy">
                      <strong>{opponentClubName(match, club.id)}</strong>
                      <small>{new Date(match.started_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {isHome ? "Home" : "Away"}</small>
                    </div>
                    <span className={`status-pill status-${match.status}`}>{match.status === "playing" ? "Live" : "Queued"}</span>
                  </div>
                );
              })}
            </div>
          )}
          <button className="link-button dashboard-panel-link" onClick={() => onNavigate("matchmaking")}>Go to matchmaking <ArrowUpRight size={14} /></button>
        </section>
      </div>

      <div className="dashboard-section-grid">
        <section className="dashboard-panel surface-card">
          <div className="dashboard-panel-heading">
            <div><span className="eyebrow">TOURNAMENT PROGRESS</span><h2>Your competitions</h2></div>
            <Trophy size={18} className="subtle-icon" />
          </div>
          {!ready ? <LoadingLine /> : error ? <div className="dashboard-empty">Tournament progress is unavailable.</div> : enteredCompetitions.length === 0 ? (
            <div className="dashboard-empty">
              <span>{entries.length ? "Tournament details for your entry are unavailable." : "You haven't entered a tournament yet."}</span>
              <button className="link-button" onClick={() => onNavigate("competitions")}>Browse tournaments <ArrowUpRight size={14} /></button>
            </div>
          ) : (
            <div className="tournament-progress-list">
              {enteredCompetitions.slice(0, 3).map((competition) => (
                <div className="tournament-progress-row" key={competition.id}>
                  <span className={`tournament-stage stage-${competition.status}`}><Trophy size={15} /></span>
                  <div className="fixture-copy">
                    <strong>{competition.name}</strong>
                    <small>{competition.status === "registration" ? "Entry confirmed" : competition.status === "in_progress" ? "Competition in progress" : "Competition completed"} · {new Date(competition.starts_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small>
                  </div>
                  <span className={`status-pill status-${competition.status}`}>{competition.status.replace("_", " ")}</span>
                </div>
              ))}
            </div>
          )}
          <button className="link-button dashboard-panel-link" onClick={() => onNavigate("competitions")}>View tournaments <ArrowUpRight size={14} /></button>
        </section>

        <section className="dashboard-panel tutorial-panel">
          <div className="dashboard-panel-heading">
            <div><span className="eyebrow">NEW TO THE TOUCHLINE?</span><h2>Three steps to matchday</h2></div>
            <GraduationCap size={19} className="subtle-icon" />
          </div>
          <div className="tutorial-steps">
            <button className="tutorial-step" onClick={() => onNavigate("squad")}>
              <span>01</span><div><strong>Build your squad</strong><small>Recruit at least 11 players, including a goalkeeper.</small></div><ChevronRight size={15} />
            </button>
            <button className="tutorial-step" onClick={() => onNavigate("tactics")}>
              <span>02</span><div><strong>Choose your formation</strong><small>Set your shape and tune your team's approach.</small></div><ChevronRight size={15} />
            </button>
            <button className="tutorial-step" onClick={() => onNavigate("matchmaking")}>
              <span>03</span><div><strong>Play the match</strong><small>Set the strategy; the simulation controls the players.</small></div><ChevronRight size={15} />
            </button>
          </div>
        </section>
      </div>
      <div className="privacy-strip"><Shield size={14} /> Club ratings, fixtures, and tournament entries use your saved club data. Official completed matches earn 100 XP toward the next level.</div>
    </div>
  );
}

function averageRating(players: Player[]): number | null {
  if (players.length === 0) return null;
  return Math.round(players.reduce((total, player) => total + player.overallRating, 0) / players.length);
}

function opponentClubName(match: MatchRow, clubId: string): string {
  const opponentSnapshot = match.home_club_id === clubId ? match.away_snapshot : match.home_snapshot;
  if (isRecord(opponentSnapshot) && typeof opponentSnapshot.name === "string") return opponentSnapshot.name;
  return "Opponent";
}

export function SquadPage({ client, club, playerData, onClubUpdated, onNavigate }: { client: GameClient; club: ClubRow; playerData: PlayerDataService; onClubUpdated: () => void; onNavigate: (section: SectionId) => void }) {
  const [players, setPlayers] = useState<Player[]>([]);
  const [formation, setFormation] = useState<Formation>("4-3-3");
  const [selection, setSelection] = useState<SquadSelection>({ starterIds: [], substituteIds: [] });
  const [positionFilter, setPositionFilter] = useState<Position | "ALL">("ALL");
  const [profile, setProfile] = useState<Player | null>(null);
  const [ready, setReady] = useState(false);
  const [recruiting, setRecruiting] = useState(false);
  const [savingSelection, setSavingSelection] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    void Promise.all([
      playerData.getSquad(club.id),
      playerData.getSelection(club.id),
      fetchTactics(client, club.id),
    ]).then(([nextPlayers, savedSelection, tactics]) => {
      if (!active) return;
      const nextFormation = tactics && isFormation(tactics.formation) ? tactics.formation : "4-3-3";
      setPlayers(nextPlayers);
      setFormation(nextFormation);
      setSelection(savedSelection.starterIds.length || savedSelection.substituteIds.length
        ? savedSelection
        : suggestSquadSelection(nextPlayers, nextFormation));
      setReady(true);
    }).catch((reason: unknown) => {
      if (active) { setError(readableError(reason)); setReady(true); }
    });
    return () => { active = false; };
  }, [client, club.id, playerData, reloadKey]);

  async function recruit() {
    setError("");
    setSuccess("");
    setRecruiting(true);
    try {
      await playerData.recruitPlayer(club.id);
      setSuccess("Recruitment complete. Your new player has been added to the squad.");
      setReloadKey((value) => value + 1);
      onClubUpdated();
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setRecruiting(false);
    }
  }

  function chooseStarter(player: Player) {
    setError("");
    setSuccess("");
    if (selection.starterIds.includes(player.id)) {
      setSelection({ ...selection, starterIds: selection.starterIds.filter((id) => id !== player.id) });
      return;
    }
    const requiredAtPosition = FORMATION_REQUIREMENTS[formation][player.position];
    const currentAtPosition = selection.starterIds
      .filter((id) => players.find((candidate) => candidate.id === id)?.position === player.position);
    if (currentAtPosition.length < requiredAtPosition) {
      setSelection({
        starterIds: [...selection.starterIds, player.id],
        substituteIds: selection.substituteIds.filter((id) => id !== player.id),
      });
      return;
    }

    const replacedId = currentAtPosition[currentAtPosition.length - 1];
    setSelection({
      starterIds: selection.starterIds.map((id) => id === replacedId ? player.id : id),
      substituteIds: selection.substituteIds.includes(player.id)
        ? selection.substituteIds.map((id) => id === player.id ? replacedId : id)
        : selection.substituteIds.length < 7
          ? [...selection.substituteIds, replacedId]
          : selection.substituteIds,
    });
  }

  function chooseSubstitute(player: Player) {
    setError("");
    setSuccess("");
    if (selection.substituteIds.includes(player.id)) {
      setSelection({ ...selection, substituteIds: selection.substituteIds.filter((id) => id !== player.id) });
      return;
    }
    if (selection.substituteIds.length >= 7) {
      setError("A maximum of seven substitutes can be selected.");
      return;
    }
    setSelection({
      starterIds: selection.starterIds.filter((id) => id !== player.id),
      substituteIds: [...selection.substituteIds, player.id],
    });
  }

  async function saveSelection() {
    const starterIds = mapPlayerIdsToFormationSlots(players, selection.starterIds, formation);
    const validationError = getSquadSelectionError(players, formation, selection)
      ?? getTacticalSlotError(players, formation, starterIds);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError("");
    setSuccess("");
    setSavingSelection(true);
    try {
      await playerData.saveSelection(club.id, { ...selection, starterIds });
      setSuccess("Your starting XI and substitute bench have been saved.");
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setSavingSelection(false);
    }
  }

  async function removePlayer(player: Player) {
    if (!window.confirm(`Remove ${player.name} from the squad? This action cannot be undone.`)) return;
    setError("");
    setSuccess("");
    const { error: deleteError } = await client.from("players").delete().eq("id", player.id);
    if (deleteError) setError(readableError(deleteError));
    else {
      setSuccess(`${player.name} was removed from the squad.`);
      setReloadKey((value) => value + 1);
    }
  }

  const selectionError = getSquadSelectionError(players, formation, selection);
  const visiblePlayers = positionFilter === "ALL"
    ? players
    : players.filter((player) => player.position === positionFilter);
  const playerById = new Map(players.map((player) => [player.id, player]));
  const starters = selection.starterIds.map((id) => playerById.get(id)).filter((player): player is Player => !!player);
  const substitutes = selection.substituteIds.map((id) => playerById.get(id)).filter((player): player is Player => !!player);

  return (
    <div className="page-content">
      <PageHeader kicker="CLUB OPERATIONS / SQUAD" title="The people behind the plan." description={`Recruit players, inspect their profiles, and set your matchday squad. ${players.length} of 25 squad places are filled.`} action={<button className="button button-primary" disabled={recruiting || players.length >= 25 || club.balance < 75000} onClick={() => void recruit()}><Plus size={16} /> {recruiting ? "Scouting…" : "Scout & recruit"}</button>} />
      <Alert error={error} success={success} />
      {!ready ? <LoadingLine /> : players.length === 0 ? (
        <EmptyState title="A clean sheet to start." text="Scout your first player. Recruitment is generated and charged by the database, so player attributes and club funds cannot be set by the browser." />
      ) : (
        <>
          <section className="squad-selection-grid" aria-label="Matchday squad selection">
            <article className="surface-card squad-selection-panel">
              <div className="section-title-row"><div><span className="eyebrow">MATCHDAY SQUAD</span><h2>Starting XI <small>{starters.length}/11</small></h2></div><span className="formation-tag">{formation}</span></div>
              <div className="squad-selection-list">
                {starters.map((player) => <SquadSelectionRow key={player.id} player={player} onRemove={() => chooseStarter(player)} />)}
                {starters.length === 0 && <p className="muted">Choose players from the roster below.</p>}
              </div>
            </article>
            <article className="surface-card squad-selection-panel">
              <div className="section-title-row"><div><span className="eyebrow">MATCHDAY SQUAD</span><h2>Substitutes <small>{substitutes.length}/7</small></h2></div><span className="formation-tag">BENCH</span></div>
              <div className="squad-selection-list">
                {substitutes.map((player) => <SquadSelectionRow key={player.id} player={player} onRemove={() => chooseSubstitute(player)} />)}
                {substitutes.length === 0 && <p className="muted">Add up to seven substitutes from your roster.</p>}
              </div>
            </article>
          </section>
          {selectionError && <p className="form-error inline-alert" role="alert">{selectionError}</p>}
          <div className="squad-builder-actions">
            <p className="muted">The starting XI must match your saved {formation} formation. Substitutions during matches are handled autonomously.</p>
            <div className="button-row">
              {selectionError && <button className="button button-secondary" onClick={() => onNavigate("tactics")}>Review formation</button>}
              <button className="button button-primary" disabled={savingSelection || !!selectionError} onClick={() => void saveSelection()}>{savingSelection ? "Saving squad…" : "Save matchday squad"} <Check size={15} /></button>
            </div>
          </div>
          <div className="position-filter-row" aria-label="Filter players by position">
            {(["ALL", "GK", "DEF", "MID", "FWD"] as const).map((position) => <button key={position} className={`filter-chip ${positionFilter === position ? "active" : ""}`} aria-pressed={positionFilter === position} onClick={() => setPositionFilter(position)}>{position === "ALL" ? "All positions" : position}</button>)}
          </div>
          <section className="player-grid">
            {visiblePlayers.map((player) => <PlayerCard
              key={player.id}
              player={player}
              isStarter={selection.starterIds.includes(player.id)}
              isSubstitute={selection.substituteIds.includes(player.id)}
              onViewProfile={() => setProfile(player)}
              onStarter={() => chooseStarter(player)}
              onSubstitute={() => chooseSubstitute(player)}
              onRemove={() => void removePlayer(player)}
            />)}
          </section>
          {profile && <PlayerProfile player={profile} onClose={() => setProfile(null)} />}
        </>
      )}
      <div className="privacy-strip"><Shield size={14} /> Recruitment costs {money.format(75000)} per player; the squad limit is 25. Player attributes are calculated and saved by the database.</div>
    </div>
  );
}

function SquadSelectionRow({ player, onRemove }: { player: Player; onRemove: () => void }) {
  return <div className="squad-selection-row"><span className="position-chip">{player.position}</span><span className="squad-selection-name"><strong>{player.name}</strong><small>{player.preferredRole}</small></span><b className="squad-selection-rating">{player.overallRating}</b><button className="subtle-action" aria-label={`Remove ${player.name} from selection`} onClick={onRemove}>Remove</button></div>;
}

function PlayerCard({ player, isStarter, isSubstitute, onViewProfile, onStarter, onSubstitute, onRemove }: {
  player: Player;
  isStarter: boolean;
  isSubstitute: boolean;
  onViewProfile: () => void;
  onStarter: () => void;
  onSubstitute: () => void;
  onRemove: () => void;
}) {
  const topStats = useMemo(() => [...PLAYER_ATTRIBUTES].sort((a, b) => player[b] - player[a]).slice(0, 3), [player]);
  return (
    <article className="player-card">
      <div className="player-card-top"><span className="position-chip">{player.position}</span><button className="subtle-action" onClick={onRemove}>Remove</button></div>
      <div className="player-rating">{player.overallRating}<small>OVR</small></div>
      <h3>{player.name}</h3>
      <p className="player-role">{player.age} · {player.nationality}</p>
      <p className="player-role">{player.preferredRole} <span>·</span> {player.playingStyle}</p>
      <div className="player-stat-list">{topStats.map((attribute) => <span key={attribute}><b>{player[attribute]}</b> {ATTRIBUTE_LABELS[attribute].slice(0, 3).toUpperCase()}</span>)}</div>
      <div className="player-card-foot"><span>PACE <b>{player.pace}</b></span><span>STAM <b>{player.stamina}</b></span><span>COMP <b>{player.composure}</b></span></div>
      <div className="player-card-actions">
        <button className={`button ${isStarter ? "button-primary" : "button-secondary"}`} aria-pressed={isStarter} onClick={onStarter}>{isStarter ? "Remove from XI" : "Add to XI"}</button>
        <button className={`button ${isSubstitute ? "button-primary" : "button-secondary"}`} aria-pressed={isSubstitute} onClick={onSubstitute}>{isSubstitute ? "On bench" : "Add to bench"}</button>
      </div>
      <button className="link-button player-profile-link" onClick={onViewProfile}>Player profile <ChevronRight size={14} /></button>
    </article>
  );
}

function PlayerProfile({ player, onClose }: { player: Player; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="surface-card player-profile-modal" role="dialog" aria-modal="true" aria-labelledby="player-profile-title">
        <div className="section-title-row"><div><span className="eyebrow">PLAYER PROFILE · {player.position}</span><h2 id="player-profile-title">{player.name}</h2></div><button className="icon-button" aria-label="Close player profile" onClick={onClose}>×</button></div>
        <p className="player-profile-meta">{player.age} years · {player.nationality} · {player.preferredRole} · {player.playingStyle}</p>
        <div className="player-profile-rating">{player.overallRating}<small> OVERALL</small></div>
        <div className="player-profile-attributes">
          {PLAYER_ATTRIBUTES.map((attribute) => <span key={attribute}>{ATTRIBUTE_LABELS[attribute]}<b>{player[attribute]}</b></span>)}
          {player.goalkeeperAttributes && GOALKEEPER_ATTRIBUTES.map((attribute) => <span key={attribute}>
            {GOALKEEPER_ATTRIBUTE_LABELS[attribute]}<b>{player.goalkeeperAttributes?.[attribute]}</b>
          </span>)}
        </div>
        <button className="button button-secondary" onClick={onClose}>Close profile</button>
      </section>
    </div>
  );
}

type TacticalSettings = Omit<TacticsRow, "club_id" | "updated_at">;

const DEFAULT_TACTICS: TacticalSettings = {
  formation: "4-3-3",
  attacking_mentality: 50,
  defensive_mentality: 50,
  pressing: 50,
  defensive_line: 50,
  passing_style: "mixed",
  tempo: 50,
  width: 50,
  counterattacking: true,
};

const FORMATIONS: Formation[] = ["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "5-3-2"];

export function TacticsPage({ client, club, playerData }: { client: GameClient; club: ClubRow; playerData: PlayerDataService }) {
  const [tactics, setTactics] = useState<TacticalSettings>(DEFAULT_TACTICS);
  const [players, setPlayers] = useState<Player[]>([]);
  const [selection, setSelection] = useState<SquadSelection>({ starterIds: [], substituteIds: [] });
  const [assignments, setAssignments] = useState<string[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchTactics(client, club.id),
      playerData.getSquad(club.id),
      playerData.getSelection(club.id),
    ]).then(([savedTactics, squad, savedSelection]) => {
      if (!active) return;
      const formation = savedTactics && isFormation(savedTactics.formation) ? savedTactics.formation : "4-3-3";
      const nextTactics: TacticalSettings = {
        ...DEFAULT_TACTICS,
        ...(savedTactics ? {
          attacking_mentality: savedTactics.attacking_mentality,
          defensive_mentality: savedTactics.defensive_mentality,
          pressing: savedTactics.pressing,
          defensive_line: savedTactics.defensive_line,
          passing_style: savedTactics.passing_style,
          tempo: savedTactics.tempo,
          width: savedTactics.width,
          counterattacking: savedTactics.counterattacking,
        } : {}),
        formation,
      };
      const savedIds = savedSelection.starterIds.length || savedSelection.substituteIds.length
        ? savedSelection.starterIds
        : suggestSquadSelection(squad, formation).starterIds;
      const nextAssignments = mapPlayerIdsToFormationSlots(squad, savedIds, formation);
      setTactics(nextTactics);
      setPlayers(squad);
      setAssignments(nextAssignments);
      setSelection({
        starterIds: nextAssignments,
        substituteIds: savedSelection.starterIds.length || savedSelection.substituteIds.length
          ? savedSelection.substituteIds
          : suggestSquadSelection(squad, formation).substituteIds,
      });
      setReady(true);
    }).catch((reason: unknown) => {
      if (active) { setError(readableError(reason)); setReady(true); }
    });
    return () => { active = false; };
  }, [client, club.id, playerData]);

  function chooseFormation(formation: Formation) {
    const candidates = [...new Set([
      ...assignments.filter(Boolean),
      ...selection.substituteIds,
      ...[...players].sort((left, right) => right.overallRating - left.overallRating).map((player) => player.id),
    ])];
    const nextAssignments = mapPlayerIdsToFormationSlots(players, candidates, formation);
    const assigned = new Set(nextAssignments.filter(Boolean));
    setTactics((current) => ({ ...current, formation }));
    setAssignments(nextAssignments);
    setSelection({
      starterIds: nextAssignments,
      substituteIds: candidates.filter((id) => !assigned.has(id)).slice(0, 7),
    });
    setSelectedPlayerId("");
    setError("");
    setSuccess("");
  }

  function assignPlayer(playerId: string, slotIndex: number) {
    const slot = FORMATION_SLOTS[tactics.formation][slotIndex];
    const player = players.find((candidate) => candidate.id === playerId);
    if (!slot || !player) return;
    if (player.position !== slot.position) {
      setError(`${player.name} is a ${player.position} and cannot fill the ${slot.label} position.`);
      return;
    }

    const previousIndex = assignments.indexOf(playerId);
    const displacedId = assignments[slotIndex] ?? "";
    if (previousIndex === slotIndex) return;
    const nextAssignments = [...assignments];
    nextAssignments[slotIndex] = playerId;
    if (previousIndex >= 0) nextAssignments[previousIndex] = displacedId;

    const nextBench = selection.substituteIds.filter((id) => id !== playerId);
    if (previousIndex < 0 && displacedId && nextBench.length < 7 && !nextBench.includes(displacedId)) {
      nextBench.push(displacedId);
    }
    setAssignments(nextAssignments);
    setSelection({ starterIds: nextAssignments, substituteIds: nextBench });
    setSelectedPlayerId("");
    setError("");
    setSuccess("");
  }

  function addToBench(playerId: string) {
    if (selection.substituteIds.includes(playerId)) {
      setSelection({ ...selection, substituteIds: selection.substituteIds.filter((id) => id !== playerId) });
      setError("");
      return;
    }
    if (selection.substituteIds.length >= 7) {
      setError("A maximum of seven substitutes can be selected.");
      return;
    }
    const slotIndex = assignments.indexOf(playerId);
    const nextAssignments = [...assignments];
    if (slotIndex >= 0) nextAssignments[slotIndex] = "";
    setAssignments(nextAssignments);
    setSelection({
      starterIds: nextAssignments,
      substituteIds: [...selection.substituteIds, playerId],
    });
    setSelectedPlayerId("");
    setError("");
  }

  function handlePlayerDrop(event: DragEvent<HTMLElement>, slotIndex: number) {
    event.preventDefault();
    assignPlayer(event.dataTransfer.getData("text/player-id") || selectedPlayerId, slotIndex);
  }

  function handleBenchDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const playerId = event.dataTransfer.getData("text/player-id") || selectedPlayerId;
    if (playerId) addToBench(playerId);
  }

  const slotError = getTacticalSlotError(players, tactics.formation, assignments);
  const selectionError = getSquadSelectionError(players, tactics.formation, {
    starterIds: assignments,
    substituteIds: selection.substituteIds,
  });
  const saveError = slotError ?? selectionError;
  const playersById = new Map(players.map((player) => [player.id, player]));

  async function save() {
    if (saveError) {
      setError(saveError);
      return;
    }
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      await saveTacticalPlan(client, club.id, tactics, assignments, selection.substituteIds);
      setSuccess("Tactics and player assignments saved together.");
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-content">
      <PageHeader kicker="CLUB OPERATIONS / FORMATION" title="Set the shape. Call the plan." description="Assign your players to formation slots and tune the instructions the match engine will follow." />
      <Alert error={error} success={success} />
      {!ready ? <LoadingLine /> : (
        <div className="tactical-management-layout">
          <section className="tactical-board-column">
            <article className="surface-card tactical-formation-panel">
              <div className="section-title-row"><div><span className="eyebrow">TEAM SHAPE</span><h2>Choose your formation</h2></div><span className="formation-tag">{tactics.formation}</span></div>
              <div className="formation-grid">
                {FORMATIONS.map((formation) => (
                  <button aria-pressed={tactics.formation === formation} className={`formation-choice ${tactics.formation === formation ? "selected" : ""}`} key={formation} onClick={() => chooseFormation(formation)}>
                    <FormationDiagram formation={formation} /><strong>{formation}</strong>
                  </button>
                ))}
              </div>
              <div className="tactical-editor-grid">
                <section>
                  <div className="tactical-pitch-instructions"><strong>Drag players onto slots</strong><span>Touchscreen: select a player, then tap a compatible slot.</span></div>
                  <div className="tactical-pitch" onDragOver={(event) => event.preventDefault()}>
                    <div className="tactical-pitch-halfline" />
                    <div className="tactical-pitch-circle" />
                    <div className="tactical-goal tactical-goal-left" />
                    <div className="tactical-goal tactical-goal-right" />
                    {FORMATION_SLOTS[tactics.formation].map((slot, index) => {
                      const playerId = assignments[index] ?? "";
                      const player = playersById.get(playerId);
                      return <button
                        key={slot.id}
                        className={`tactical-slot ${player ? "filled" : "empty"} ${selectedPlayerId === playerId && player ? "picked" : ""}`}
                        style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
                        aria-label={`${slot.label}: ${player?.name ?? "empty"}${player ? `, ${player.position}` : ""}`}
                        draggable={!!player}
                        onDragStart={(event) => {
                          if (!player) return;
                          event.dataTransfer.setData("text/player-id", player.id);
                          event.dataTransfer.effectAllowed = "move";
                          setSelectedPlayerId(player.id);
                        }}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => handlePlayerDrop(event, index)}
                        onClick={() => selectedPlayerId ? assignPlayer(selectedPlayerId, index) : player && setSelectedPlayerId(player.id)}
                      >
                        <span className="tactical-slot-token">{player ? player.overallRating : "+"}</span>
                        <strong>{player?.name ?? `Open ${slot.label}`}</strong>
                        <small>{slot.label}</small>
                      </button>;
                    })}
                  </div>
                  {slotError && <p className="form-error tactical-validation" role="alert">{slotError}</p>}
                </section>
                <section className="tactical-roster-panel">
                  <div className="section-title-row"><div><span className="eyebrow">CLUB PLAYERS</span><h2>Available squad</h2></div><span className="event-count">{players.length} players</span></div>
                  <div className="tactical-player-list">
                    {players.filter((player) => !assignments.includes(player.id)).map((player) => {
                      const isSubstitute = selection.substituteIds.includes(player.id);
                      return <article
                        className={`tactical-player-option ${selectedPlayerId === player.id ? "selected" : ""}`}
                        key={player.id}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/player-id", player.id);
                          event.dataTransfer.effectAllowed = "move";
                          setSelectedPlayerId(player.id);
                        }}
                      >
                        <button className="tactical-player-select" aria-pressed={selectedPlayerId === player.id} onClick={() => setSelectedPlayerId(player.id)}>
                          <span className="position-chip">{player.position}</span>
                          <span><strong>{player.name}</strong><small>{player.preferredRole} · {player.overallRating} OVR</small></span>
                        </button>
                        <button className="subtle-action" onClick={() => addToBench(player.id)}>{isSubstitute ? "Remove" : "Bench"}</button>
                      </article>;
                    })}
                    {players.every((player) => assignments.includes(player.id)) && <p className="muted">Every squad player is assigned to the pitch.</p>}
                  </div>
                  <div className="tactical-bench-drop" onDragOver={(event) => event.preventDefault()} onDrop={handleBenchDrop}>
                    <div className="section-title-row"><strong>Substitutes</strong><span>{selection.substituteIds.length}/7</span></div>
                    <p>Drop a player here to add them to the bench.</p>
                    <div className="tactical-bench-list">
                      {selection.substituteIds.map((id) => {
                        const player = playersById.get(id);
                        return player ? <span className="tactical-bench-player" key={id}><b>{player.position}</b>{player.name}<button aria-label={`Remove ${player.name} from substitutes`} onClick={() => addToBench(id)}>×</button></span> : null;
                      })}
                    </div>
                  </div>
                </section>
              </div>
            </article>
          </section>
          <aside className="surface-card tactical-controls">
            <div className="section-title-row"><div><span className="eyebrow">MATCH INSTRUCTIONS</span><h2>On the touchline</h2></div><SlidersHorizontal size={17} className="subtle-icon" /></div>
            <RangeControl label="Attacking mentality" value={tactics.attacking_mentality} description="Cautious build-up" highDescription="Front-foot attack" onChange={(value) => setTactics((current) => ({ ...current, attacking_mentality: value }))} />
            <RangeControl label="Defensive mentality" value={tactics.defensive_mentality} description="Hold shape" highDescription="Protect the lead" onChange={(value) => setTactics((current) => ({ ...current, defensive_mentality: value }))} />
            <RangeControl label="Pressing intensity" value={tactics.pressing} description="Regroup" highDescription="Hunt the ball" onChange={(value) => setTactics((current) => ({ ...current, pressing: value }))} />
            <RangeControl label="Defensive line" value={tactics.defensive_line} description="Deep block" highDescription="High line" onChange={(value) => setTactics((current) => ({ ...current, defensive_line: value }))} />
            <label className="field-label">Passing style<select value={tactics.passing_style} onChange={(event) => {
              const style = event.currentTarget.value;
              if (isPassingStyle(style)) setTactics((current) => ({ ...current, passing_style: style }));
            }}>
              <option value="short">Short · retain possession</option><option value="mixed">Mixed · balanced distribution</option><option value="direct">Direct · seek forward runs</option>
            </select></label>
            <RangeControl label="Tempo" value={tactics.tempo} description="Patient" highDescription="Fast" onChange={(value) => setTactics((current) => ({ ...current, tempo: value }))} />
            <RangeControl label="Width" value={tactics.width} description="Narrow" highDescription="Wide" onChange={(value) => setTactics((current) => ({ ...current, width: value }))} />
            <label className="counterattack-toggle"><input type="checkbox" checked={tactics.counterattacking} onChange={(event) => setTactics((current) => ({ ...current, counterattacking: event.target.checked }))} /><span><strong>Counterattack</strong><small>Break quickly after winning possession.</small></span></label>
            {saveError && <p className="form-error tactical-validation" role="alert">{saveError}</p>}
            <button className="button button-primary button-wide" disabled={saving || !!saveError} onClick={() => void save()}>{saving ? "Saving match plan…" : "Save tactical plan"} <Check size={15} /></button>
            <p className="tactical-save-note">Your formation, player slots and instructions are saved together and used by the autonomous match simulation.</p>
          </aside>
        </div>
      )}
    </div>
  );
}

function FormationDiagram({ formation }: { formation: Formation }) {
  const slots = FORMATION_SLOTS[formation];
  const groups = ["DEF", "MID", "FWD"].map((position) => slots.filter((slot) => slot.position === position).length);
  return <div className="formation-diagram">{groups.map((count, row) => <div className="formation-row" key={`${row}-${count}`}>{Array.from({ length: count }, (_, index) => <i key={index} />)}</div>)}</div>;
}

function RangeControl({ label, value, description, highDescription, onChange }: { label: string; value: number; description: string; highDescription: string; onChange: (value: number) => void }) {
  return (
    <label className="range-control"><span className="range-title">{label}<b>{value}</b></span>
      <input type="range" min={0} max={100} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <span className="range-ends"><small>{description}</small><small>{highDescription}</small></span>
    </label>
  );
}

export function MarketPage({ client, club, playerData, onClubUpdated }: { client: GameClient; club: ClubRow; playerData: PlayerDataService; onClubUpdated: () => void }) {
  const [listings, setListings] = useState<MarketBrowserRow[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [askingPrice, setAskingPrice] = useState("");
  const [search, setSearch] = useState("");
  const [positionFilter, setPositionFilter] = useState<"ALL" | Position>("ALL");
  const [minimumRating, setMinimumRating] = useState("");
  const [maximumRating, setMaximumRating] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const ownPlayerIds = useMemo(() => new Set(listings.filter((listing) => listing.seller_club_id === club.id).map((listing) => listing.player_id)), [listings, club.id]);
  const availablePlayers = players.filter((player) => !ownPlayerIds.has(player.id) && !selectedPlayerIds.has(player.id));
  const minimum = minimumRating ? Number(minimumRating) : 1;
  const maximum = maximumRating ? Number(maximumRating) : 100;
  const invalidRatingRange = !Number.isInteger(minimum) || !Number.isInteger(maximum)
    || minimum < 1 || maximum > 100 || minimum > maximum;
  const filteredListings = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return listings.filter((listing) =>
      (!query || listing.player_name.toLocaleLowerCase().includes(query))
      && (positionFilter === "ALL" || listing.player_position === positionFilter)
      && listing.player_overall_rating >= minimum
      && listing.player_overall_rating <= maximum,
    );
  }, [listings, search, positionFilter, minimum, maximum]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchMarket(client),
      playerData.getSquad(club.id),
      playerData.getSelection(club.id),
    ]).then(([market, squad, selection]) => {
      if (!active) return;
      setListings(market);
      setPlayers(squad);
      setSelectedPlayerIds(new Set([...selection.starterIds, ...selection.substituteIds]));
      setReady(true);
    }).catch((reason: unknown) => {
      if (active) { setError(readableError(reason)); setReady(true); }
    });
    return () => { active = false; };
  }, [client, club.id, playerData, reloadKey]);

  async function submitListing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const player = players.find((candidate) => candidate.id === playerId);
    const price = Number(askingPrice);
    if (!player || !Number.isSafeInteger(price) || price < 1) {
      setError("Choose a player and enter a positive whole-number asking price.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await listPlayer(client, player, price);
      setSuccess(`${player.name} is now listed for ${money.format(price)}.`);
      setPlayerId("");
      setAskingPrice("");
      setReloadKey((value) => value + 1);
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(listing: MarketBrowserRow) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await cancelListing(client, listing.id);
      setSuccess(`${listing.player_name}'s listing has been withdrawn.`);
      setReloadKey((value) => value + 1);
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function purchase(listing: MarketBrowserRow) {
    if (players.length >= 25) {
      setError("The buying club has reached the twenty-five player squad limit.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await buyPlayer(client, listing.id, club.id);
      setSuccess(`${listing.player_name} has joined ${club.name}. The transfer was settled by the database.`);
      setReloadKey((value) => value + 1);
      onClubUpdated();
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-content">
      <PageHeader kicker="COMPETE / TRANSFER MARKET" title="Find the missing piece." description="Browse player listings from other clubs or put a member of your squad up for transfer." action={<span className="balance-badge"><CircleDollarSign size={16} /> {money.format(club.balance)}</span>} />
      <Alert error={error} success={success} />
      <form className="surface-card listing-form" onSubmit={(event) => void submitListing(event)}>
        <div><span className="eyebrow">SELLER&apos;S DESK</span><h2>List one of your players</h2><p className="muted">Listings and completed transfers are validated by the database. A player must be outside your matchday squad, and sale proceeds are credited only when another club buys them.</p></div>
        <div className="listing-fields">
          <label className="field-label">Squad player<select value={playerId} onChange={(event) => setPlayerId(event.target.value)} required><option value="">Select a reserve player</option>{availablePlayers.map((player) => <option key={player.id} value={player.id}>{player.name} · {player.position} · {player.overallRating} OVR</option>)}</select></label>
          <label className="field-label">Asking price<input type="number" min={1} step={1} value={askingPrice} onChange={(event) => setAskingPrice(event.target.value)} required placeholder="250000" /></label>
          <button className="button button-primary" disabled={busy || !availablePlayers.length || players.length <= 11}><Plus size={15} /> List player</button>
        </div>
        {ready && (!availablePlayers.length || players.length <= 11) && <span className="field-hint">{players.length <= 11 ? "Keep at least eleven players at your club before listing a player." : "You need an unlisted reserve player outside the matchday XI and bench."}</span>}
      </form>
      <div className="section-title-row market-heading"><div><span className="eyebrow">LIVE LISTINGS</span><h2>Available players</h2></div><span className="event-count">{ready ? `${filteredListings.length} / ${listings.length} listed` : "— listed"}</span></div>
      <div className="market-filter-bar">
        <label className="market-search"><Search size={16} /><input type="search" aria-label="Search players by name" maxLength={60} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by player name" /></label>
        <label className="field-label">Position<select value={positionFilter} onChange={(event) => setPositionFilter(event.target.value as "ALL" | Position)}><option value="ALL">All positions</option><option value="GK">Goalkeeper</option><option value="DEF">Defender</option><option value="MID">Midfielder</option><option value="FWD">Forward</option></select></label>
        <label className="field-label">Min OVR<input type="number" min={1} max={100} value={minimumRating} onChange={(event) => setMinimumRating(event.target.value)} placeholder="1" /></label>
        <label className="field-label">Max OVR<input type="number" min={1} max={100} value={maximumRating} onChange={(event) => setMaximumRating(event.target.value)} placeholder="100" /></label>
      </div>
      {invalidRatingRange && <p className="form-error inline-alert" role="alert">Ratings must be whole numbers from 1 to 100, with the minimum no greater than the maximum.</p>}
      {!ready ? <LoadingLine /> : listings.length === 0 ? <EmptyState title="No players on the market." text="There are no active transfer listings yet. Listings appear here when a club manager puts a player up for sale." /> : invalidRatingRange || filteredListings.length === 0 ? <EmptyState title="No matching players." text="Try another name, position, or overall-rating range." /> : (
        <div className="market-grid">
          {filteredListings.map((listing) => {
            const ownListing = listing.seller_club_id === club.id;
            return <article className="market-card" key={listing.id}>
              <div className="market-card-top"><span className="position-chip">{listing.player_position}</span><span className="market-ovr">{listing.player_overall_rating}<small>OVR</small></span></div>
              <h3>{listing.player_name}</h3><p className="player-role">{listing.player_preferred_role} <span>·</span> {listing.player_playing_style}</p>
              <div className="market-seller">FROM <b>{listing.seller_name}</b></div>
              <div className="market-price">{money.format(listing.asking_price)}</div>
              {ownListing ? <button className="button button-secondary button-wide" disabled={busy} onClick={() => void withdraw(listing)}>Withdraw listing <ArrowDownRight size={14} /></button> : <button className="button button-secondary button-wide" disabled={busy || club.balance < listing.asking_price || players.length >= 25} onClick={() => void purchase(listing)}>{players.length >= 25 ? "Squad is full" : club.balance < listing.asking_price ? "Insufficient funds" : "Buy player"} <ArrowUpRightFromSquare size={14} /></button>}
            </article>;
          })}
        </div>
      )}
      <div className="privacy-strip"><ShieldAlert size={14} /> Only player details explicitly listed for transfer are shown to other managers.</div>
    </div>
  );
}

export function MatchmakingPage({ client, club, playerData, onClubUpdated, initialQueueType, onQueueTypeChange }: {
  client: GameClient;
  club: ClubRow;
  playerData: PlayerDataService;
  onClubUpdated: () => void;
  initialQueueType: "friendly" | "ranked";
  onQueueTypeChange: (queueType: "friendly" | "ranked") => void;
}) {
  const [entry, setEntry] = useState<MatchmakingQueueRow | null>(null);
  const [ready, setReady] = useState(false);
  const [eligibilityError, setEligibilityError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [queueType, setQueueType] = useState(initialQueueType);
  const [matchMessage, setMatchMessage] = useState("");
  const [matchId, setMatchId] = useState("");
  const [scheduledFixture, setScheduledFixture] = useState<MatchRow | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchQueueEntry(client, club.id),
      playerData.getSquad(club.id),
      playerData.getSelection(club.id),
      fetchTactics(client, club.id),
      fetchCompetitionFixtures(client, club.id),
      fetchCompetitions(client),
    ]).then(([queueEntry, players, savedSelection, tactics, fixtures, competitions]) => {
      if (!active) return;
      setEntry(queueEntry);
      setQueueType(queueEntry?.queue_type ?? initialQueueType);
      const currentRounds = new Map(competitions
        .filter((competition) => competition.status === "in_progress")
        .map((competition) => [competition.id, competition.current_round]));
      setScheduledFixture(fixtures.find((fixture) =>
        (fixture.status === "queued" || fixture.status === "failed") &&
        fixture.competition_id !== null &&
        fixture.round_number === currentRounds.get(fixture.competition_id),
      ) ?? null);
      if (!tactics || !isFormation(tactics.formation)) {
        setEligibilityError("Save a supported formation before entering the queue.");
      } else {
        const selection = savedSelection.starterIds.length || savedSelection.substituteIds.length
          ? savedSelection
          : suggestSquadSelection(players, tactics.formation);
        setEligibilityError(
          getSquadSelectionError(players, tactics.formation, selection)
          ?? getTacticalSlotError(players, tactics.formation, selection.starterIds)
          ?? "",
        );
      }
      setReady(true);
    }).catch((reason: unknown) => {
      if (active) { setError(readableError(reason)); setReady(true); }
    });
    return () => { active = false; };
  }, [client, club.id, playerData, initialQueueType, reloadKey]);

  function chooseQueueType(nextQueueType: "friendly" | "ranked") {
    setQueueType(nextQueueType);
    onQueueTypeChange(nextQueueType);
  }

  async function updateQueue(action: "join" | "leave") {
    if (action === "join" && eligibilityError) {
      setError(eligibilityError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (action === "join") {
        await joinQueue(client, club.id, queueType);
        setEntry({ club_id: club.id, queue_type: queueType, queued_at: new Date().toISOString() });
      } else {
        await leaveQueue(client, club.id);
        setEntry(null);
      }
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function findOpponent() {
    if (eligibilityError) {
      setError(eligibilityError);
      return;
    }
    setBusy(true);
    setError("");
    setMatchMessage("");
    try {
      const { data, error: invokeError } = await client.functions.invoke<{
        status: "waiting" | "completed";
        matchId?: string;
      }>("matchmake");
      if (invokeError) {
        if ("context" in invokeError && invokeError.context instanceof Response) {
          const responseBody: unknown = await invokeError.context.clone().json();
          if (isRecord(responseBody) && typeof responseBody.error === "string") {
            throw new Error(responseBody.error);
          }
        }
        throw invokeError;
      }
      if (!data) throw new Error("The matchmaking service returned no response.");
      if (data.status === "completed" && data.matchId) {
        setEntry(null);
        onClubUpdated();
        setMatchId(data.matchId);
      } else if (data.status === "waiting") {
        setMatchMessage("No eligible opponent is waiting yet. Your request remains in the queue; try again later.");
      } else {
        throw new Error("The matchmaking service returned an unsupported status.");
      }
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusy(false);
    }
  }

  if (matchId) return <MatchReplay client={client} matchId={matchId} onExit={() => {
    setMatchId("");
    setReloadKey((value) => value + 1);
  }} />;

  return (
    <div className="page-content">
      <PageHeader kicker="COMPETE / MATCHMAKING" title="Ready for the next fixture?" description="Choose a friendly or ranked fixture. The server pairs clubs from the matching queue and records every completed result." action={queueType === "ranked" ? <span className="balance-badge"><Trophy size={15} /> RATING {club.ranked_rating}</span> : undefined} />
      <Alert error={error} />
      {matchMessage && <p className="form-success inline-alert" role="status">{matchMessage}</p>}
      {eligibilityError && <p className="form-error inline-alert" role="alert">Matchday squad needed: {eligibilityError} Save an eligible XI and bench on the Squad page before joining.</p>}
      <div className="queue-type-picker" role="group" aria-label="Match type">
        <button className={`queue-type-option ${queueType === "friendly" ? "selected" : ""}`} aria-pressed={queueType === "friendly"} disabled={busy || !!entry} onClick={() => chooseQueueType("friendly")}><Users size={17} /><span><b>Friendly</b><small>Practice match · no ranked rating changes</small></span></button>
        <button className={`queue-type-option ${queueType === "ranked" ? "selected" : ""}`} aria-pressed={queueType === "ranked"} disabled={busy || !!entry} onClick={() => chooseQueueType("ranked")}><Trophy size={17} /><span><b>Ranked</b><small>Rating {club.ranked_rating} · compete on the ladder</small></span></button>
      </div>
      <section className="queue-card">
        <div className={`queue-status-mark ${entry ? "queued" : ""}`}><Flag size={22} /></div>
        <div className="queue-copy"><span className="eyebrow">{entry ? `${entry.queue_type.toUpperCase()} QUEUE ACTIVE` : "MATCHDAY DESK"}</span><h2>{entry ? "Your club is on the list." : queueType === "ranked" ? "Climb the ranked ladder." : "The friendly fixture list is open."}</h2>
          <p>{entry ? `Waiting since ${new Date(entry.queued_at).toLocaleString()}. You can withdraw your request at any time.` : queueType === "ranked" ? "Ranked results adjust your club rating using a server-validated Elo update." : "Friendly matches are recorded without changing your ranked rating."}</p>
        </div>
        {!ready ? <LoadingLine /> : <div className="queue-actions">
          {scheduledFixture && <p className="scheduled-fixture-note"><Trophy size={14} /> Tournament round {scheduledFixture.round_number} fixture ready. It will be played before open matchmaking.</p>}
          {(entry || scheduledFixture) && <button className="button button-primary" disabled={busy || !!eligibilityError} onClick={() => void findOpponent()}>{busy ? "Checking…" : scheduledFixture ? "Play next fixture" : "Find opponent"} <ArrowUpRight size={15} /></button>}
          {!scheduledFixture && <button className={`button ${entry ? "button-secondary" : "button-primary"}`} disabled={busy || (!entry && !!eligibilityError)} onClick={() => void updateQueue(entry ? "leave" : "join")}>{busy ? "Updating…" : entry ? "Leave queue" : queueType === "ranked" ? "Join ranked queue" : "Join friendly queue"} {entry ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}</button>}
        </div>}
      </section>
      <div className="integrity-note"><ShieldAlert size={17} /><div><strong>Match assignment and results are server-authoritative.</strong><p>The trusted matchmaking function pairs eligible clubs, uses your saved starting XI and substitutes, simulates the match autonomously, and stores the official result and replay frames.</p></div></div>
    </div>
  );
}

interface MatchReportTeamStats {
  shots: number;
  shotsOnTarget: number;
  passesAttempted: number;
  passesCompleted: number;
  tacklesAttempted: number;
  tacklesWon: number;
  interceptions: number;
  dribblesAttempted: number;
  dribblesCompleted: number;
  saves: number;
}

interface MatchReportStatistics {
  possessionHome: number;
  possessionAway: number;
  home: MatchReportTeamStats;
  away: MatchReportTeamStats;
}

function readReportTeamStats(value: unknown): MatchReportTeamStats | null {
  if (!isRecord(value)) return null;
  const statistic = (key: string) => {
    const entry = value[key];
    return typeof entry === "number" && Number.isSafeInteger(entry) && entry >= 0 ? entry : null;
  };
  const shots = statistic("shots");
  const shotsOnTarget = statistic("shotsOnTarget");
  const passesAttempted = statistic("passesAttempted");
  const passesCompleted = statistic("passesCompleted");
  const tacklesAttempted = statistic("tacklesAttempted");
  const tacklesWon = statistic("tacklesWon");
  const interceptions = statistic("interceptions");
  const dribblesAttempted = statistic("dribblesAttempted");
  const dribblesCompleted = statistic("dribblesCompleted");
  const saves = statistic("saves");
  if (shots === null || shotsOnTarget === null || passesAttempted === null || passesCompleted === null ||
    tacklesAttempted === null || tacklesWon === null || interceptions === null || dribblesAttempted === null ||
    dribblesCompleted === null || saves === null) return null;
  return {
    shots, shotsOnTarget, passesAttempted, passesCompleted, tacklesAttempted, tacklesWon,
    interceptions, dribblesAttempted, dribblesCompleted, saves,
  };
}

function readReportStatistics(events: MatchEventRow[]): MatchReportStatistics | null {
  const finalEvent = events.find((event) => event.event_type === "full-time");
  if (!finalEvent || !isRecord(finalEvent.statistics)) return null;
  const possession = finalEvent.statistics.possessionPercent;
  if (!isRecord(possession) || typeof possession.home !== "number" || typeof possession.away !== "number" ||
    !Number.isFinite(possession.home) || !Number.isFinite(possession.away) ||
    possession.home < 0 || possession.home > 100 || possession.away < 0 || possession.away > 100) return null;
  const home = readReportTeamStats(finalEvent.statistics.home);
  const away = readReportTeamStats(finalEvent.statistics.away);
  if (!home || !away) return null;
  return { possessionHome: possession.home, possessionAway: possession.away, home, away };
}

function snapshotClubName(snapshot: Json | null): string | null {
  return isRecord(snapshot) && typeof snapshot.name === "string" ? snapshot.name : null;
}

function formatGoals(events: MatchEventRow[], teamId: string): string {
  const scorers = events
    .filter((event) => event.event_type === "goal" && event.team_id === teamId)
    .sort((left, right) => left.minute - right.minute || left.id - right.id)
    .map((event) => `${event.actor_name} ${event.minute}'`);
  return scorers.length ? scorers.join(", ") : "No goals";
}

function MatchReport({ record, homeName, awayName }: {
  record: MatchHistoryRecord;
  homeName: string;
  awayName: string;
}) {
  const statistics = readReportStatistics(record.events);
  const highlights = record.events
    .filter((event) => ["goal", "shot", "save", "substitution"].includes(event.event_type))
    .sort((left, right) => left.minute - right.minute || left.id - right.id)
    .slice(0, 10);
  return (
    <details className="match-report">
      <summary>Match report & statistics</summary>
      <div className="match-report-content">
        <div className="report-goals">
          <strong>Goalscorers</strong>
          <p><b>{homeName}</b> · {formatGoals(record.events, record.match.home_club_id)}</p>
          <p><b>{awayName}</b> · {formatGoals(record.events, record.match.away_club_id)}</p>
        </div>
        {statistics ? <div className="report-statistics">
          <div className="report-stat-row report-stat-heading"><span>Match statistics</span><b>{homeName}</b><b>{awayName}</b></div>
          <div className="report-stat-row"><span>Possession</span><b>{statistics.possessionHome}%</b><b>{statistics.possessionAway}%</b></div>
          <div className="report-stat-row"><span>Shots on target</span><b>{statistics.home.shotsOnTarget} / {statistics.home.shots}</b><b>{statistics.away.shotsOnTarget} / {statistics.away.shots}</b></div>
          <div className="report-stat-row"><span>Passes completed</span><b>{statistics.home.passesCompleted} / {statistics.home.passesAttempted}</b><b>{statistics.away.passesCompleted} / {statistics.away.passesAttempted}</b></div>
          <div className="report-stat-row"><span>Tackles won</span><b>{statistics.home.tacklesWon} / {statistics.home.tacklesAttempted}</b><b>{statistics.away.tacklesWon} / {statistics.away.tacklesAttempted}</b></div>
          <div className="report-stat-row"><span>Dribbles completed</span><b>{statistics.home.dribblesCompleted} / {statistics.home.dribblesAttempted}</b><b>{statistics.away.dribblesCompleted} / {statistics.away.dribblesAttempted}</b></div>
          <div className="report-stat-row"><span>Interceptions · saves</span><b>{statistics.home.interceptions} · {statistics.home.saves}</b><b>{statistics.away.interceptions} · {statistics.away.saves}</b></div>
        </div> : <p className="muted">Detailed statistics are unavailable for this legacy result.</p>}
        <div className="report-highlights"><strong>Key moments</strong>
          {highlights.length ? highlights.map((event) => <p key={event.id}><span>{event.minute}&apos;</span> {event.commentary}</p>) : <p>No recorded key moments.</p>}
        </div>
      </div>
    </details>
  );
}

export function HistoryPage({ client, club }: { client: GameClient; club: ClubRow }) {
  const [records, setRecords] = useState<MatchHistoryRecord[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [selectedMatchId, setSelectedMatchId] = useState("");
  useEffect(() => {
    let active = true;
    void fetchMatchHistory(client, club.id).then((data) => {
      if (active) { setRecords(data); setReady(true); }
    }).catch((reason: unknown) => {
      if (active) { setError(readableError(reason)); setReady(true); }
    });
    return () => { active = false; };
  }, [client, club.id]);

  if (selectedMatchId) {
    return <MatchReplay client={client} matchId={selectedMatchId} onExit={() => setSelectedMatchId("")} />;
  }

  return (
    <div className="page-content">
      <PageHeader kicker="COMPETE / MATCH HISTORY" title="The record speaks." description="Official results, opponents, goalscorers and match reports saved for your club." />
      <Alert error={error} />
      {!ready ? <LoadingLine /> : records.length === 0 ? <EmptyState title="No matches recorded." text="Completed results and match reports appear here after the trusted match service saves a fixture." /> : (
        <div className="history-list">{records.map((record) => {
          const { match } = record;
          const home = match.home_club_id === club.id;
          const opponentId = home ? match.away_club_id : match.home_club_id;
          const ownScore = home ? match.home_score : match.away_score;
          const opponentScore = home ? match.away_score : match.home_score;
          const homeName = snapshotClubName(match.home_snapshot) ?? (home ? club.name : `Club ${match.home_club_id.slice(0, 8)}`);
          const awayName = snapshotClubName(match.away_snapshot) ?? (home ? `Club ${opponentId.slice(0, 8)}` : club.name);
          const opponentName = snapshotClubName(home ? match.away_snapshot : match.home_snapshot) ?? `Club ${opponentId.slice(0, 8)}`;
          return <article className="history-record" key={match.id}>
            <div className="history-row">
              <div className="history-date"><span>{new Date(match.started_at).toLocaleDateString()}</span><small>{new Date(match.started_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></div>
              <span className="history-home">{home ? club.name : opponentName}</span>
              <strong className="history-score">{match.status === "completed" ? `${ownScore ?? "–"} — ${opponentScore ?? "–"}` : "vs"}</strong>
              <span className="history-away">{home ? opponentName : club.name}</span>
              <span className={`status-pill status-${match.status}`}>{match.status}</span>
              <span className="history-match-type">{match.match_type}</span>
            </div>
            {match.status === "completed" && <MatchReport record={record} homeName={homeName} awayName={awayName} />}
            {match.status === "completed" && <button className="subtle-action replay-link history-replay-link" onClick={() => setSelectedMatchId(match.id)}>Open full replay</button>}
          </article>;
        })}</div>
      )}
    </div>
  );
}

export function CompetitionPage({ client, club, onPlayMode, onClubUpdated }: {
  client: GameClient;
  club: ClubRow;
  onPlayMode: (queueType: "friendly" | "ranked") => void;
  onClubUpdated: () => void;
}) {
  const [competitions, setCompetitions] = useState<CompetitionRow[]>([]);
  const [entries, setEntries] = useState<CompetitionEntryRow[]>([]);
  const [standingsByCompetition, setStandingsByCompetition] = useState<Record<string, CompetitionStandingRow[]>>({});
  const [fixtures, setFixtures] = useState<MatchRow[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedCompetitionId, setSelectedCompetitionId] = useState("");
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const enteredIds = useMemo(() => new Set(entries.map((entry) => entry.competition_id)), [entries]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchCompetitions(client),
      fetchCompetitionEntries(client, club.id),
      fetchCompetitionFixtures(client, club.id),
    ]).then(async ([nextCompetitions, nextEntries, nextFixtures]) => {
      const standings = await Promise.all(nextCompetitions.map(async (competition) => [
        competition.id,
        await fetchCompetitionStandings(client, competition.id),
      ] as const));
      if (!active) return;
      setCompetitions(nextCompetitions);
      setEntries(nextEntries);
      setFixtures(nextFixtures);
      setStandingsByCompetition(Object.fromEntries(standings));
      setSelectedCompetitionId((current) =>
        nextCompetitions.some((competition) => competition.id === current)
          ? current
          : nextCompetitions.find((competition) => nextEntries.some((entry) => entry.competition_id === competition.id))?.id
            ?? nextCompetitions[0]?.id
            ?? "",
      );
      setReady(true);
    }).catch((reason: unknown) => {
      if (active) { setError(readableError(reason)); setReady(true); }
    });
    return () => { active = false; };
  }, [client, club.id, reloadKey]);

  async function enter(competition: CompetitionRow) {
    setBusyId(competition.id);
    setError("");
    try {
      await enterCompetition(client, competition.id, club.id);
      setReloadKey((value) => value + 1);
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusyId("");
    }
  }

  async function start(competition: CompetitionRow) {
    setBusyId(competition.id);
    setError("");
    try {
      await startCompetition(client, competition.id, club.id);
      setReloadKey((value) => value + 1);
      onClubUpdated();
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setBusyId("");
    }
  }

  if (selectedMatchId) {
    return <MatchReplay client={client} matchId={selectedMatchId} onExit={() => setSelectedMatchId("")} />;
  }

  const selectedCompetition = competitions.find((competition) => competition.id === selectedCompetitionId) ?? null;
  const selectedStandings = selectedCompetition ? standingsByCompetition[selectedCompetition.id] ?? [] : [];
  const selectedFixtures = fixtures.filter((fixture) => fixture.competition_id === selectedCompetitionId);
  const nextFixture = selectedCompetition && selectedCompetition.status === "in_progress"
    ? selectedFixtures.find((fixture) =>
      (fixture.status === "queued" || fixture.status === "failed") &&
      fixture.round_number === selectedCompetition.current_round,
    )
    : undefined;
  const winnerName = selectedCompetition?.winner_club_id
    ? selectedStandings.find((standing) => standing.club_id === selectedCompetition.winner_club_id)?.club_name
    : undefined;

  return (
    <div className="page-content">
      <PageHeader kicker="COMPETE / TOURNAMENTS" title="A season worth chasing." description="Enter a league or knockout cup, follow official standings and play each fixture through the autonomous match engine." action={nextFixture ? <button className="button button-primary" onClick={() => onPlayMode("friendly")}>Play next fixture <Play size={14} fill="currentColor" /></button> : undefined} />
      <Alert error={error} />
      {!ready ? <LoadingLine /> : competitions.length === 0 ? <EmptyState title="No competitions scheduled." text="Official competitions will appear here when they are created by the competition service. No sample tournaments are shown as live events." /> : (
        <>
          <div className="competition-list">{competitions.map((competition) => {
            const entered = enteredIds.has(competition.id);
            const standings = standingsByCompetition[competition.id] ?? [];
            const isSelected = selectedCompetitionId === competition.id;
            return <article className={`competition-card ${isSelected ? "selected" : ""}`} key={competition.id}>
              <button className="competition-select" aria-pressed={isSelected} onClick={() => setSelectedCompetitionId(competition.id)}>
                <span className="competition-mark"><Award size={20} /></span>
                <span className="competition-copy"><span className="eyebrow">{competition.format} · {competition.status.replace("_", " ")}</span><strong>{competition.name}</strong><small>{standings.length}/{competition.max_entries} clubs · starts {new Date(competition.starts_at).toLocaleDateString()}</small></span>
              </button>
              {entered ? <span className="entered-badge"><Check size={15} /> Registered</span> : competition.status === "registration" ? <button className="button button-secondary" disabled={busyId === competition.id} onClick={() => void enter(competition)}>{busyId === competition.id ? "Entering…" : "Enter club"} <ChevronRight size={15} /></button> : <span className="status-pill status-completed">Registration closed</span>}
            </article>;
          })}</div>
          {selectedCompetition && <section className="surface-card competition-detail">
            <div className="section-title-row"><div><span className="eyebrow">{selectedCompetition.competition_type.toUpperCase()} · {selectedCompetition.status.replace("_", " ")}</span><h2>{selectedCompetition.name}</h2></div><span className="competition-round-tag">{selectedCompetition.status === "in_progress" ? `ROUND ${selectedCompetition.current_round}` : `${selectedStandings.length} CLUBS`}</span></div>
            <p className="competition-reward">Prize: {money.format(selectedCompetition.reward_currency)} for the winner · {selectedCompetition.reward_experience.toLocaleString()} XP participation reward</p>
            {selectedCompetition.status === "registration" && enteredIds.has(selectedCompetition.id) && (
              <div className="competition-action-row">
                <span className="field-hint">{new Date(selectedCompetition.starts_at).getTime() > Date.now() ? `Registration is open. Competition starts ${new Date(selectedCompetition.starts_at).toLocaleString()}.` : `${selectedStandings.length} registered clubs · at least two are required to start.`}</span>
                <button className="button button-primary" disabled={busyId === selectedCompetition.id || new Date(selectedCompetition.starts_at).getTime() > Date.now() || selectedStandings.length < 2} onClick={() => void start(selectedCompetition)}>{busyId === selectedCompetition.id ? "Preparing fixtures…" : "Start competition"} <Flag size={14} /></button>
              </div>
            )}
            {selectedCompetition.status === "in_progress" && <div className="competition-action-row">
              <span className="field-hint">{nextFixture ? `Your next fixture is ready for round ${nextFixture.round_number}.` : "Your next fixture will appear when the current round advances."}</span>
              {nextFixture && <button className="button button-primary" onClick={() => onPlayMode("friendly")}>Play next fixture <Play size={14} fill="currentColor" /></button>}
            </div>}
            {selectedCompetition.status === "completed" && <p className="competition-winner"><Trophy size={15} /> Winner: <b>{winnerName ?? "Club"}</b></p>}
            <div className="competition-detail-grid">
              <section className="competition-standings">
                <div className="section-title-row"><div><span className="eyebrow">LEADERBOARD</span><h3>Competition standings</h3></div></div>
                {selectedStandings.length ? <div className="standings-table-wrap"><table className="standings-table">
                  <thead><tr><th>#</th><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead>
                  <tbody>{selectedStandings.map((standing, index) => <tr className={standing.club_id === club.id ? "own-standing" : ""} key={standing.club_id}>
                    <td>{standing.final_rank ?? index + 1}</td><th scope="row">{standing.club_name}</th><td>{standing.played}</td><td>{standing.wins}</td><td>{standing.draws}</td><td>{standing.losses}</td><td>{standing.goals_for - standing.goals_against}</td><td><b>{standing.points}</b></td>
                  </tr>)}</tbody>
                </table></div> : <EmptyState title="No registered clubs yet." text="Club standings appear here after managers enter this competition." />}
                {selectedCompetition.status === "completed" && selectedStandings.find((standing) => standing.club_id === club.id)?.currency_rewarded ? <p className="field-hint reward-received">Your club was awarded {money.format(selectedStandings.find((standing) => standing.club_id === club.id)?.currency_rewarded ?? 0)} and {selectedStandings.find((standing) => standing.club_id === club.id)?.experience_rewarded.toLocaleString()} XP.</p> : null}
              </section>
              <section className="competition-fixtures">
                <div className="section-title-row"><div><span className="eyebrow">FIXTURE LOG</span><h3>Your competition matches</h3></div></div>
                {selectedFixtures.length ? <div className="competition-fixture-list">{selectedFixtures.map((fixture) => {
                  const homeName = snapshotClubName(fixture.home_snapshot) ?? (fixture.home_club_id === club.id ? club.name : `Club ${fixture.home_club_id.slice(0, 8)}`);
                  const awayName = snapshotClubName(fixture.away_snapshot) ?? (fixture.away_club_id === club.id ? club.name : `Club ${fixture.away_club_id.slice(0, 8)}`);
                  return <article className="competition-fixture" key={fixture.id}>
                    <span className="fixture-round">R{fixture.round_number}</span>
                    <div className="fixture-teams"><strong>{homeName}</strong><span>{fixture.status === "completed" ? `${fixture.home_score} — ${fixture.away_score}` : "vs"}</span><strong>{awayName}</strong></div>
                    <span className={`status-pill status-${fixture.status}`}>{fixture.status}</span>
                    {fixture.status === "completed" && <button className="subtle-action" onClick={() => setSelectedMatchId(fixture.id)}>Replay</button>}
                  </article>;
                })}</div> : <p className="muted">Your club has no fixtures in this competition yet.</p>}
              </section>
            </div>
          </section>}
        </>
      )}
      <div className="privacy-strip"><Shield size={14} /> Entries, fixtures, standings and rewards are validated by PostgreSQL; match results are settled only by the trusted simulation service.</div>
    </div>
  );
}

export function SettingsPage({ client, club, onUpdated }: { client: GameClient; club: ClubRow; onUpdated: () => Promise<void> }) {
  const [name, setName] = useState(club.name);
  const [shortName, setShortName] = useState(club.short_name);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      await updateClub(client, club.id, { name, short_name: shortName });
      await onUpdated();
      setSuccess("Club profile saved.");
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-content">
      <PageHeader kicker="MANAGE / CLUB SETTINGS" title="The details on the badge." description="Update your club's public name and abbreviation. Access remains restricted to your club members." />
      <Alert error={error} success={success} />
      <form className="surface-card settings-form" onSubmit={(event) => void submit(event)}>
        <span className="eyebrow">CLUB PROFILE</span>
        <div className="settings-identity"><span className="club-crest large">{club.short_name}</span><div><h2>{club.name}</h2><p>Founded {new Date(club.created_at).toLocaleDateString()}</p></div></div>
        <div className="form-grid form-grid-two">
          <label className="field-label">Club name<input maxLength={40} minLength={2} value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label className="field-label">Abbreviation<input maxLength={4} minLength={2} value={shortName} onChange={(event) => setShortName(event.target.value.toUpperCase())} required /></label>
        </div>
        <div className="settings-save-row"><span className="field-hint">Club account balance: <b>{money.format(club.balance)}</b></span><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Save changes"} <Check size={15} /></button></div>
      </form>
      <div className="integrity-note"><Shield size={17} /><div><strong>Your account owns this club.</strong><p>Sign-in and data access are handled by Supabase Auth and PostgreSQL row-level security. Sensitive keys never belong in the browser.</p></div></div>
    </div>
  );
}
