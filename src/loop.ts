// The autonomous background sweep — the entry point the scheduler invokes
// (AWS EventBridge on AgentCore, or cron locally). This is what makes Juliet
// "run quietly in the background and only ping you when there's a real decision."

import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { buildJuliet } from "./agent";
import { replyText } from "./reply";
import { resolveApprovedDecisions } from "./resume";
import type { ToolContext } from "./context";

/** True when this module is the process entry point (cross-platform, incl. Windows). */
function isMain(url: string): boolean {
  return !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url);
}

const SWEEP_PROMPT = `It's your scheduled sweep. Steps:
1. recall relevant context for anything you act on.
2. Review open + overdue tasks, today's/tomorrow's calendar, proposal deadlines, and inbox triage. Do everything routine and safely reversible (draft replies, create/snooze tasks, prep the day).
3. find_opportunities for VRL's focus areas (SDVOSB, autonomic regulation); flag genuinely good fits with a near deadline.
4. For anything needing Jason's judgment — including a strong new opportunity or a call worth placing — escalate_to_jason AND notify him if it's time-sensitive. Do NOT place phone calls unless a decision is already approved.
5. remember anything you learned about how Jason works. If it's institutional (belongs to all of VRL), propose_team_knowledge instead of globalizing it silently.
Finish with a one-line summary of what you did, escalated, and found.`;

export async function runBackgroundSweep(ctx: ToolContext): Promise<string> {
  // First, carry out anything Jason already approved since the last sweep.
  const resolved = await resolveApprovedDecisions(ctx);
  if (resolved.length) {
    console.log(`Resolved ${resolved.length} approved decision(s):`);
    resolved.forEach((r) => console.log("  - " + r));
  }

  const juliet = buildJuliet(ctx);
  const res = await juliet.invoke(SWEEP_PROMPT);
  const summary = replyText(res) || "(no summary)";
  return resolved.length
    ? `Carried out ${resolved.length} approved decision(s). ${summary}`
    : summary;
}

// Local/cron entry: `tsx src/loop.ts`
if (isMain(import.meta.url)) {
  const ctx: ToolContext = {
    userId: process.env.JULIET_USER_ID!,
    workspaceId: process.env.JULIET_WORKSPACE_ID!,
  };
  runBackgroundSweep(ctx)
    .then((s) => {
      console.log(s);
      process.exit(0);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
