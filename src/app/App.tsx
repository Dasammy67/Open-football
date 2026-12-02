import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Activity, AlertTriangle, RotateCw } from "lucide-react";
import { AuthScreen } from "./AuthScreen";
import { ClubSetup } from "./ClubSetup";
import { ClubWorkspace } from "./ClubWorkspace";
import { PasswordRecoveryScreen } from "./PasswordRecoveryScreen";
import { MatchDemo } from "../match/MatchDemo";
import { fetchClub, type GameClient } from "../lib/gameData";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import type { ClubRow } from "../domain/database.types";
import { readableError } from "./errors";

export function App() {
  const [showDevelopmentMatch, setShowDevelopmentMatch] = useState(false);
  if (!isSupabaseConfigured || !supabase) {
    if (showDevelopmentMatch && import.meta.env.DEV) {
      return <MatchDemo onExit={() => setShowDevelopmentMatch(false)} />;
    }
    return <SetupScreen onOpenDemo={() => setShowDevelopmentMatch(true)} />;
  }
  return <ConnectedApp client={supabase} />;
}

function ConnectedApp({ client }: { client: GameClient }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [passwordRecovery, setPasswordRecovery] = useState(
    () => new URLSearchParams(window.location.search).get("auth") === "password-recovery",
  );
  const [club, setClub] = useState<ClubRow | null>(null);
  const [clubReady, setClubReady] = useState(false);
  const [clubError, setClubError] = useState("");

  useEffect(() => {
    let active = true;
    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setSessionError(readableError(error));
      setSession(data.session);
      setSessionReady(true);
    }).catch((reason: unknown) => {
      if (!active) return;
      setSessionError(readableError(reason));
      setSessionReady(true);
    });
    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setSessionReady(true);
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
      if (event === "SIGNED_OUT") setPasswordRecovery(false);
      setClub(null);
      setClubReady(false);
      setClubError("");
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  useEffect(() => {
    let active = true;
    if (!session?.user.id) {
      setClub(null);
      setClubReady(false);
      return () => { active = false; };
    }
    setClubReady(false);
    setClubError("");
    void fetchClub(client, session.user.id).then((result) => {
      if (active) {
        setClub(result);
        setClubReady(true);
      }
    }).catch((reason: unknown) => {
      if (active) {
        setClubError(readableError(reason));
        setClubReady(true);
      }
    });
    return () => { active = false; };
  }, [client, session?.user.id]);

  if (!sessionReady) return <LoadingScreen label="Connecting securely…" />;
  if (sessionError) {
    return <ProblemScreen message={sessionError} onRetry={() => window.location.reload()} />;
  }
  if (!session) {
    return (
      <AuthScreen
        client={client}
        initialMode={passwordRecovery ? "recover" : "sign-in"}
        recoveryMessage={passwordRecovery ? "That reset link may have expired. Request a new one below." : ""}
        onRecoveryExit={() => {
          window.history.replaceState({}, "", window.location.pathname);
          setPasswordRecovery(false);
        }}
      />
    );
  }
  if (passwordRecovery) {
    return (
      <PasswordRecoveryScreen
        client={client}
        onComplete={() => {
          window.history.replaceState({}, "", window.location.pathname);
          setPasswordRecovery(false);
        }}
      />
    );
  }
  if (!clubReady) return <LoadingScreen label="Loading your club…" />;
  if (clubError) return <ProblemScreen message={clubError} onRetry={() => window.location.reload()} />;
  if (!club) return <ClubSetup client={client} onCreated={() => {
    setClubReady(false);
    setClubError("");
    void fetchClub(client, session.user.id).then((result) => {
      setClub(result);
      setClubReady(true);
    }).catch((reason: unknown) => {
      setClubError(readableError(reason));
      setClubReady(true);
    });
  }} />;
  return <ClubWorkspace client={client} club={club} userEmail={session.user.email ?? ""} />;
}

function SetupScreen({ onOpenDemo }: { onOpenDemo: () => void }) {
  return (
    <main className="setup-page">
      <section className="setup-card setup-card-wide">
        <div className="brand-lockup"><span className="brand-mark"><Activity size={19} /></span> TOUCHLINE</div>
        <span className="eyebrow">ONE LAST THING BEFORE KICK-OFF</span>
        <h1>Connect your<br /><span>club headquarters.</span></h1>
        <p className="muted">Add your Supabase project credentials to enable real sign-in and persistent club data. No local or sample account is presented as production data.</p>
        <div className="setup-steps">
          <div><span>01</span><p>Create a Supabase project and run the SQL migration in <code>supabase/migrations</code>.</p></div>
          <div><span>02</span><p>Copy <code>.env.example</code> to <code>.env.local</code>, then set the project URL and public anon key.</p></div>
          <div><span>03</span><p>Restart the development server. Keep service-role keys out of browser configuration.</p></div>
        </div>
        <div className="inline-status"><AlertTriangle size={16} /> Supabase is not configured in this environment.</div>
        {import.meta.env.DEV && <button className="button button-secondary button-wide" onClick={onOpenDemo}>Open development match preview</button>}
      </section>
    </main>
  );
}

function LoadingScreen({ label }: { label: string }) {
  return <div className="loading-screen"><span className="brand-mark"><Activity size={18} /></span><span>{label}</span></div>;
}

function ProblemScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="setup-page">
      <section className="setup-card">
        <div className="brand-lockup"><span className="brand-mark"><Activity size={19} /></span> TOUCHLINE</div>
        <span className="eyebrow">CONNECTION ISSUE</span>
        <h1>We couldn't load<br /><span>your club data.</span></h1>
        <p className="form-error" role="alert">{message}</p>
        <button className="button button-primary" onClick={onRetry}><RotateCw size={15} /> Try again</button>
      </section>
    </main>
  );
}

