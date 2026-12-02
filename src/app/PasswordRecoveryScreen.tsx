import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, ShieldCheck } from "lucide-react";
import type { GameClient } from "../lib/gameData";
import { readableError } from "./errors";

interface PasswordRecoveryScreenProps {
  client: GameClient;
  onComplete: () => void;
}

export function PasswordRecoveryScreen({ client, onComplete }: PasswordRecoveryScreenProps) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;
      onComplete();
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="setup-page">
      <section className="setup-card auth-card">
        <div className="brand-lockup"><span className="brand-mark"><Activity size={19} /></span> TOUCHLINE</div>
        <span className="eyebrow">SECURE YOUR ACCOUNT</span>
        <h2>Choose a new password.</h2>
        <p className="muted">Set a new password to get back to your club dashboard.</p>
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <label className="field-label">New password
            <input
              autoComplete="new-password"
              minLength={8}
              required
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <span className="field-hint">Use at least 8 characters.</span>
          </label>
          <label className="field-label">Confirm new password
            <input
              autoComplete="new-password"
              minLength={8}
              required
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary button-wide" disabled={saving} type="submit">
            {saving ? "Updating password…" : "Update password"} <ArrowRight size={16} />
          </button>
        </form>
        <p className="privacy-caption"><ShieldCheck size={15} /> Reset links are time-limited and single-use.</p>
      </section>
    </main>
  );
}
