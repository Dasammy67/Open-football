import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, ShieldCheck } from "lucide-react";
import type { GameClient } from "../lib/gameData";
import { readableError } from "./errors";

type AuthMode = "sign-in" | "sign-up" | "recover";

interface AuthScreenProps {
  client: GameClient;
  initialMode?: AuthMode;
  recoveryMessage?: string;
  onRecoveryExit?: () => void;
}

export function AuthScreen({ client, initialMode = "sign-in", recoveryMessage = "", onRecoveryExit }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [clubName, setClubName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState(recoveryMessage);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function changeMode(nextMode: AuthMode) {
    if (mode === "recover" && nextMode === "sign-in") onRecoveryExit?.();
    setMode(nextMode);
    setNotice("");
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const cleanEmail = email.trim();
      if (mode === "sign-in") {
        const { error: authError } = await client.auth.signInWithPassword({ email: cleanEmail, password });
        if (authError) throw authError;
      } else if (mode === "sign-up") {
        const cleanClubName = clubName.trim();
        if (cleanClubName.length < 2 || cleanClubName.length > 40) {
          setError("Club name must be between 2 and 40 characters.");
          return;
        }
        const { data, error: authError } = await client.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: {
              display_name: cleanEmail.split("@")[0],
              club_name: cleanClubName,
            },
          },
        });
        if (authError) throw authError;
        if (!data.session) {
          setNotice("Check your email to confirm your account, then sign in to reach your club dashboard.");
        }
      } else {
        const { error: authError } = await client.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/?auth=password-recovery`,
        });
        if (authError) throw authError;
        setNotice("If an account exists for that address, a password reset link has been sent.");
      }
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setLoading(false);
    }
  }

  const isRecovery = mode === "recover";
  const isRegistration = mode === "sign-up";

  return (
    <main className="auth-page">
      <div className="auth-copy">
        <div className="brand-lockup"><span className="brand-mark"><Activity size={20} /></span> TOUCHLINE</div>
        <div className="auth-headline">
          <span className="eyebrow">YOUR CLUB. YOUR CALL.</span>
          <h1>Build a team<br /><span>with a point of view.</span></h1>
          <p>Recruit with intent. Set the shape. Then watch your decisions play out on the pitch.</p>
        </div>
        <div className="security-note"><ShieldCheck size={17} /> Your club data is private to your account.</div>
      </div>
      <section className="auth-card">
        <div className="mobile-brand"><span className="brand-mark"><Activity size={18} /></span> TOUCHLINE</div>
        <span className="eyebrow">
          {isRecovery ? "ACCOUNT RECOVERY" : isRegistration ? "START YOUR CLUB" : "WELCOME BACK"}
        </span>
        <h2>
          {isRecovery ? "Back in the game." : isRegistration ? "Take the first step." : "Back to the touchline."}
        </h2>
        <p className="muted">
          {isRecovery
            ? "Enter your email and we’ll send a secure password reset link."
            : isRegistration
              ? "Create your account and name the club you’ll lead."
              : "Sign in to pick up where you left off."}
        </p>
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          {isRegistration && (
            <label className="field-label">Club name
              <input
                autoComplete="organization"
                maxLength={40}
                minLength={2}
                placeholder="e.g. Northbridge Athletic"
                required
                type="text"
                value={clubName}
                onChange={(event) => setClubName(event.target.value)}
              />
            </label>
          )}
          <label className="field-label">Email
            <input
              autoComplete="email"
              maxLength={254}
              required
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          {!isRecovery && (
            <label className="field-label">Password
              <input
                autoComplete={isRegistration ? "new-password" : "current-password"}
                minLength={8}
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              {isRegistration && <span className="field-hint">Use at least 8 characters.</span>}
            </label>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          <button className="button button-primary button-wide" disabled={loading} type="submit">
            {loading
              ? "Working…"
              : isRecovery
                ? "Send reset link"
                : isRegistration
                  ? "Create account"
                  : "Sign in"}
            <ArrowRight size={16} />
          </button>
        </form>
        <div className="auth-switch">
          {isRecovery ? (
            <>
              Remember your password?
              <button className="text-button" onClick={() => changeMode("sign-in")} type="button">Back to sign in</button>
            </>
          ) : isRegistration ? (
            <>
              Already have an account?
              <button className="text-button" onClick={() => changeMode("sign-in")} type="button">Sign in</button>
            </>
          ) : (
            <>
              <button className="text-button" onClick={() => changeMode("recover")} type="button">Forgot password?</button>
              <span>New to Touchline?</span>
              <button className="text-button" onClick={() => changeMode("sign-up")} type="button">Create an account</button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
