import { useEffect, useState } from "react";
import { ArrowLeft, Pause, Play, RotateCcw, ShieldAlert } from "lucide-react";
import { createDevelopmentFixture } from "../dev/matchFixture";
import { createMatch, stepMatch } from "../simulation/engine";
import type { MatchState } from "../simulation/types";
import { PitchRenderer } from "./PitchRenderer";

interface MatchDemoProps {
  onExit?: () => void;
}

function newFixture(): MatchState {
  const teams = createDevelopmentFixture();
  return createMatch(teams.home, teams.away, 20261202);
}

export function MatchDemo({ onExit }: MatchDemoProps) {
  const [match, setMatch] = useState(newFixture);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing || match.status === "finished") return;
    const timer = window.setInterval(() => {
      setMatch((current) => stepMatch(structuredClone(current)));
    }, 650);
    return () => window.clearInterval(timer);
  }, [match.status, playing]);

  function reset() {
    setPlaying(false);
    setMatch(newFixture());
  }

  return (
    <main className="match-demo-page">
      <header className="demo-header">
        <div className="demo-header-left">
          {onExit && <button className="icon-button" aria-label="Back to setup" onClick={onExit}><ArrowLeft size={18} /></button>}
          <div className="brand-lockup"><span className="brand-mark"><span className="brand-dot" /></span> TOUCHLINE <span className="demo-tag">DEVELOPMENT FIXTURE</span></div>
        </div>
        <div className="demo-warning"><ShieldAlert size={15} /> Fictional test data. Not a saved or competitive match.</div>
      </header>

      <div className="match-layout">
        <section className="match-main">
          <div className="match-scoreboard">
            <div className="match-team-label home">{match.home.name}<small>{match.home.formation}</small></div>
            <div className="score-block">
              <span className="score-numbers">{match.score.home}<i>:</i>{match.score.away}</span>
              <span className={`match-clock ${match.status === "playing" ? "live" : ""}`}>
                {match.status === "finished" ? "FULL TIME" : `${String(match.minute).padStart(2, "0")}:00`}
              </span>
            </div>
            <div className="match-team-label away">{match.away.name}<small>{match.away.formation}</small></div>
          </div>
          <div className="pitch-frame"><PitchRenderer state={match} /></div>
          <div className="match-controls">
            <div className="match-state-copy">{match.status === "finished" ? "The final whistle." : playing ? "The match is in play." : "Ready when you are."}</div>
            <div className="button-row">
              <button className="button button-secondary" onClick={reset}><RotateCcw size={15} /> Reset</button>
              <button className="button button-primary" disabled={match.status === "finished"} onClick={() => setPlaying(!playing)}>
                {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? "Pause" : "Kick off"}
              </button>
            </div>
          </div>
        </section>

        <aside className="match-sidebar">
          <div className="panel-heading"><div><span className="eyebrow">FROM THE TOUCHLINE</span><h2>Match feed</h2></div><span className="event-count">{match.events.length} events</span></div>
          <div className="commentary-list" aria-live="polite">
            {match.events.slice(0, 12).map((event) => (
              <article className={`commentary-item ${event.type === "goal" ? "commentary-goal" : ""}`} key={event.id}>
                <span className="commentary-minute">{event.minute}&apos;</span>
                <div><strong>{event.playerName}</strong><p>{event.detail}</p></div>
              </article>
            ))}
          </div>
          <p className="fixture-disclaimer">This standalone preview uses explicitly labelled development fixtures. It does not create a club, change player records, or save match results.</p>
        </aside>
      </div>
    </main>
  );
}
