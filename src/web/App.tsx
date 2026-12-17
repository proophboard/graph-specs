import { useEffect, useState } from "react";
import type { ServerEvent, SpecDocument, SpecSummary } from "../shared/types";

export function App() {
  const [specs, setSpecs] = useState<SpecSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [doc, setDoc] = useState<SpecDocument | null>(null);
  const [version, setVersion] = useState(0); // bumped on file changes

  // Live updates via WebSocket.
  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onmessage = (e) => {
      const event = JSON.parse(e.data) as ServerEvent;
      if (event.type === "changed") setVersion((v) => v + 1);
    };
    return () => ws.close();
  }, []);

  useEffect(() => {
    fetch("/api/specs").then((r) => r.json()).then(setSpecs);
  }, [version]);

  useEffect(() => {
    if (!selected) return setDoc(null);
    fetch(`/api/specs/${selected}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setDoc);
  }, [selected, version]);

  return (
    <div className="layout">
      <nav>
        <h1>graph-specs</h1>
        <ul>
          {specs.map((s) => (
            <li key={s.path}>
              <button
                className={s.path === selected ? "active" : ""}
                onClick={() => setSelected(s.path)}
              >
                {s.path}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main>
        {doc ? <pre>{doc.content}</pre> : <p>Select a spec.</p>}
      </main>
    </div>
  );
}
