// The frame around every screen: header, tabs and the waiting indicator.
import { useEffect, useState } from "react";

export type Backend = "checking" | "ready" | "demo" | "off";
type Tab = "home" | "page" | "progress";

const STATUS: Record<Backend, string> = { checking: "Connecting…", ready: "Connected", demo: "Demo mode", off: "Not connected" };

export function Header(props: { backend: Backend; tab: Tab; hasPage: boolean; onTab: (tab: Tab) => void; onExpand?: () => void }) {
  const tabs: [Tab, string][] = [["home", "Home"], ["page", "This page"], ["progress", "Progress"]];
  return (
    <header>
      <div className="brand">
        <strong>LearnLayer</strong>
        <span className={`pill ${props.backend}`}>{STATUS[props.backend]}</span>
        {props.onExpand && <button className="link" title="Open in a full tab" aria-label="Open in a full tab" onClick={props.onExpand}>⤢</button>}
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={props.tab === id} disabled={id !== "home" && !props.hasPage} onClick={() => props.onTab(id)}>
            {label}
          </button>
        ))}
      </div>
    </header>
  );
}

/** Says what is happening and for how long, with a way out. */
export function Busy({ label, onCancel }: { label: string; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [label]);
  return (
    <div className="busy" role="status">
      <span className="spinner" />
      <div>
        <strong>{label}</strong> <span className="muted">{seconds}s</span>
        {seconds >= 15 && <div className="muted">Free Gemini is slow or busy right now. This can take a minute or two.</div>}
      </div>
      <button onClick={onCancel}>Cancel</button>
    </div>
  );
}
