import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, ShieldCheck } from "lucide-react";
import type { GameClient } from "../lib/gameData";
import { createClub } from "../lib/gameData";
import { readableError } from "./errors";

interface ClubSetupProps {
  client: GameClient;
  onCreated: () => void;
}

export function ClubSetup({ client, onCreated }: ClubSetupProps) {
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await createClub(client, name, shortName);
      onCreated();
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="setup-page">
      <section className="setup-card">
        <div className="brand-lockup"><span className="brand-mark"><Activity size={19} /></span> TOUCHLINE</div>
        <span className="eyebrow">FIRST, THE FOUNDATIONS</span>
        <h1>Give your club<br /><span>a name to stand for.</span></h1>
        <p className="muted">Your club is private to your account. You can update its profile later.</p>
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <label className="field-label">Club name
            <input maxLength={40} minLength={2} placeholder="e.g. Northbridge Athletic" value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label className="field-label">Club abbreviation
            <input autoCapitalize="characters" maxLength={4} minLength={2} placeholder="e.g. NBA" value={shortName} onChange={(event) => setShortName(event.target.value.toUpperCase())} required />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary button-wide" disabled={saving} type="submit">
            {saving ? "Creating club…" : "Create my club"} <ArrowRight size={16} />
          </button>
        </form>
        <p className="privacy-caption"><ShieldCheck size={15} /> Club creation is saved securely to your account.</p>
      </section>
    </main>
  );
}
