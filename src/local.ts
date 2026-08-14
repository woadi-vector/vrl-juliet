// Local chat harness — talk to Juliet from the terminal without the UI.
// Useful for development and for recording the demo fallback if AgentCore
// deploy is flaky. `tsx src/local.ts "what's on my plate this week?"`

import { buildJuliet } from "./agent";
import { replyText } from "./reply";
import type { ToolContext } from "./context";

async function main() {
  const prompt = process.argv.slice(2).join(" ") || "Give me my week ahead.";
  const ctx: ToolContext = {
    userId: process.env.JULIET_USER_ID!,
    workspaceId: process.env.JULIET_WORKSPACE_ID!,
  };
  const juliet = buildJuliet(ctx);
  const res = await juliet.invoke(prompt);
  console.log("\n" + (replyText(res) || "(no reply)") + "\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
