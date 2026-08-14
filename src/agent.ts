// Juliet, rebuilt as a Strands agent.
//
// The whole point: her ~55 existing tools are REUSED via the adapter, not
// rewritten. Drop her src/lib/agent/*.server.ts modules into src/lib/agent/
// here (they already export `tools: ToolDefinition[]` from tools.server.ts),
// then add the two new tools: escalate + place_call.

import { Agent, BedrockModel } from "@strands-agents/sdk";
import { adaptTools } from "./adapter";
import { escalateTool } from "./tools/escalate";
import { placeCallTool } from "./tools/place-call";
import { memoryTools } from "./tools/memory";
import { notifyTool } from "./tools/notify";
import { findOpportunitiesTool } from "./tools/opportunities";
import { buildSystemPrompt } from "./prompt";
import type { ToolContext } from "./context";

// Juliet's existing aggregate export — her ~56 re-homed tools, reused unchanged.
import { tools as julietTools } from "./lib/agent/tools.server";

export function buildJuliet(ctx: ToolContext) {
  const model = new BedrockModel({
    modelId: process.env.JULIET_MODEL_ID ?? "us.anthropic.claude-sonnet-5",
    region: process.env.AWS_REGION ?? "us-east-2",
    // Auth: the Bedrock SDK reads AWS_BEARER_TOKEN_BEDROCK from the env natively
    // (API-key/bearer auth), and otherwise falls back to the standard AWS
    // credential chain. Do NOT pass `apiKey` here — that adds a second
    // Authorization header and collides with the SDK's, breaking the request.
  });

  return new Agent({
    model,
    // NOTE: confirm the exact option name for the system prompt in the installed
    // @strands-agents/sdk version (systemPrompt). See CLAUDE.md "Verify".
    // Built fresh here (not at module load) so the injected "now" date is the
    // real current time in America/Chicago — this is what stops the model from
    // stamping the wrong year on relative due dates.
    systemPrompt: buildSystemPrompt(),
    tools: [
      ...adaptTools(julietTools, ctx), // reused, unchanged
      escalateTool(ctx), // decision surface
      placeCallTool(ctx), // CALL-E voice
      ...memoryTools(ctx), // remember / recall / propose_team_knowledge
      notifyTool(ctx), // out-of-band nudge
      findOpportunitiesTool(ctx), // SAM / SBIR / Grants discovery
    ],
    printer: false,
  });
}
