import { useMemo, useState } from "react";
import {
  Activity, ArrowLeftRight, Award, BarChart3, ClipboardList, Flag,
  LayoutDashboard, LogOut, Settings2, Shield, SlidersHorizontal, Users,
} from "lucide-react";
import type { ClubRow } from "../domain/database.types";
import type { GameClient } from "../lib/gameData";
import { createSupabasePlayerDataService } from "../services/playerDataService";
import { readableError } from "./errors";
import { signOut } from "../lib/auth";
import { CompetitionPage, DashboardPage, HistoryPage, MarketPage, MatchmakingPage, SettingsPage, SquadPage, TacticsPage } from "./ClubSections";
import { MatchDemo } from "../match/MatchDemo";

type Section = "overview" | "squad" | "tactics" | "market" | "matchmaking" | "history" | "competitions" | "settings";

interface ClubWorkspaceProps {
  client: GameClient;
  club: ClubRow;
  userEmail: string;
}

const navigation: { id: Section; label: string; icon: typeof LayoutDashboard; group: string }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, group: "CLUB" },
  { id: "squad", label: "Squad", icon: Users, group: "CLUB" },
  { id: "tactics", label: "Formation", icon: SlidersHorizontal, group: "CLUB" },
  { id: "market", label: "Transfers", icon: ArrowLeftRight, group: "COMPETE" },
  { id: "matchmaking", label: "Matchmaking", icon: Flag, group: "COMPETE" },
  { id: "history", label: "Match history", icon: ClipboardList, group: "COMPETE" },
  { id: "competitions", label: "Tournaments", icon: Award, group: "COMPETE" },
  { id: "settings", label: "Settings", icon: Settings2, group: "MANAGE" },
];

export function ClubWorkspace({ client, club: initialClub, userEmail }: ClubWorkspaceProps) {
  const playerData = useMemo(() => createSupabasePlayerDataService(client), [client]);
  const [club, setClub] = useState(initialClub);
  const [section, setSection] = useState<Section>("overview");
  const [matchQueueType, setMatchQueueType] = useState<"friendly" | "ranked">("friendly");
  const [showDevelopmentMatch, setShowDevelopmentMatch] = useState(false);
  const [workspaceError, setWorkspaceError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  async function refreshClub() {
    const { data, error } = await client.from("clubs")
      .select("id,name,short_name,created_by,balance,experience_points,ranked_rating,created_at")
      .eq("id", club.id)
      .single();
    if (error) throw error;
    setClub(data);
  }

  async function handleSignOut() {
    setWorkspaceError("");
    setSigningOut(true);
    try {
      await signOut(client);
    } catch (reason) {
      setWorkspaceError(readableError(reason));
    } finally {
      setSigningOut(false);
    }
  }

  if (showDevelopmentMatch) return <MatchDemo onExit={() => setShowDevelopmentMatch(false)} />;

  const selectedLabel = navigation.find((item) => item.id === section)?.label ?? "Overview";
  return (
    <div className="workspace">
      <aside className="sidebar">
        <a className="brand-lockup" href="/" aria-label="Touchline home"><span className="brand-mark"><Activity size={19} /></span> TOUCHLINE</a>
        <div className="club-chip"><span className="club-crest">{club.short_name}</span><span className="club-chip-copy"><strong>{club.name}</strong><small>CLUB MANAGER</small></span></div>
        <nav className="side-nav" aria-label="Club navigation">
          {(["CLUB", "COMPETE", "MANAGE"] as const).map((group) => (
            <div className="nav-group" key={group}>
              <span className="nav-group-label">{group}</span>
              {navigation.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => (
                <button className={`nav-item ${section === id ? "active" : ""}`} key={id} onClick={() => setSection(id)}>
                  <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
                  {id === "overview" && <span className="nav-live-dot" />}
                </button>
              ))}
            </div>
          ))}
          {import.meta.env.DEV && <button className="nav-item dev-nav-item" onClick={() => setShowDevelopmentMatch(true)}><Activity size={17} /><span>Match preview</span><span className="dev-nav-tag">DEV</span></button>}
        </nav>
        <div className="sidebar-bottom">
          {workspaceError && <p className="form-error compact-error" role="alert">{workspaceError}</p>}
          <div className="account-row"><div className="avatar">{userEmail.slice(0, 1).toUpperCase()}</div><span className="account-email">{userEmail}</span></div>
          <button className="signout-button" disabled={signingOut} onClick={() => void handleSignOut()}><LogOut size={15} /> {signingOut ? "Signing out…" : "Sign out"}</button>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark"><Activity size={17} /></span> TOUCHLINE</div>
          <div className="breadcrumb"><span>CLUB OPERATIONS</span><b>/</b>{selectedLabel}</div>
          <div className="topbar-right"><span className="secure-indicator"><Shield size={14} /> PRIVATE CLUB</span><span className="topbar-avatar">{club.short_name}</span></div>
        </header>
        <nav className="mobile-nav" aria-label="Mobile club navigation">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button aria-current={section === id ? "page" : undefined} className={section === id ? "active" : ""} key={id} onClick={() => setSection(id)}>
              <Icon size={16} /><span>{label}</span>
            </button>
          ))}
          {import.meta.env.DEV && <button onClick={() => setShowDevelopmentMatch(true)}><Activity size={16} /><span>Match preview · Dev</span></button>}
        </nav>
        <main className="content-area">
          {section === "overview" && <DashboardPage client={client} club={club} playerData={playerData} onNavigate={setSection} />}
          {section === "squad" && <SquadPage client={client} club={club} playerData={playerData} onNavigate={setSection} onClubUpdated={() => void refreshClub().catch((reason: unknown) => setWorkspaceError(readableError(reason)))} />}
          {section === "tactics" && <TacticsPage client={client} club={club} playerData={playerData} />}
          {section === "market" && <MarketPage client={client} club={club} playerData={playerData} onClubUpdated={() => void refreshClub().catch((reason: unknown) => setWorkspaceError(readableError(reason)))} />}
          {section === "matchmaking" && <MatchmakingPage client={client} club={club} playerData={playerData} initialQueueType={matchQueueType} onQueueTypeChange={setMatchQueueType} onClubUpdated={() => void refreshClub().catch((reason: unknown) => setWorkspaceError(readableError(reason)))} />}
          {section === "history" && <HistoryPage client={client} club={club} />}
          {section === "competitions" && <CompetitionPage client={client} club={club} onPlayMode={(queueType) => { setMatchQueueType(queueType); setSection("matchmaking"); }} onClubUpdated={() => void refreshClub().catch((reason: unknown) => setWorkspaceError(readableError(reason)))} />}
          {section === "settings" && <SettingsPage client={client} club={club} onUpdated={refreshClub} />}
          {import.meta.env.DEV && <div className="dev-footer"><BarChart3 size={14} /> Match preview uses labelled development fixtures only.</div>}
        </main>
      </div>
    </div>
  );
}
