import { useState, type FormEvent } from "react";
import { agentConfigured, chatWithJuliet } from "../lib/agent";
import { juliet } from "../lib/juliet-mood";
import { Section, Card } from "../components/ui";

// On-demand chat with the AgentCore-hosted core agent. Hidden entirely until the
// endpoint is configured, so the Command Center never looks broken without it.
// Safe for the demo account too: the runtime derives the workspace from the caller,
// so a demo Ask only ever reads the demo tenant (see src/agentcore.ts).
export function AskJuliet() {
  const [prompt, setPrompt] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!agentConfigured()) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setBusy(true);
    setError(null);
    juliet.thinking();
    try {
      const r = await chatWithJuliet(prompt.trim());
      setReply(r);
      juliet.say(r);
    } catch (err) {
      setError((err as Error).message);
      juliet.idle();
    }
    setBusy(false);
  }

  return (
    <Section title="Ask Juliet">
      <Card>
        <form onSubmit={submit} style={{ display: "flex", gap: 8 }}>
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about your week, proposals, deadlines…"
            style={{
              flex: 1,
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "8px 11px",
              fontSize: 13,
              fontFamily: "inherit",
              outline: "none",
            }}
          />
          <button type="submit" className="btn approve" disabled={busy}>
            {busy ? "…" : "Ask"}
          </button>
        </form>
        {error && <div className="d-ctx" style={{ color: "var(--red)", marginBottom: 0 }}>{error}</div>}
        {reply && <div className="d-ctx" style={{ marginTop: 10, marginBottom: 0, whiteSpace: "pre-wrap" }}>{reply}</div>}
      </Card>
    </Section>
  );
}
