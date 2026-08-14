// Memory tools Juliet uses to learn each teammate and build the org brain.

import { tool } from "@strands-agents/sdk";
import { rememberPersonal, proposeOrgKnowledge, recallMemory } from "../memory";
import type { ToolContext } from "../context";

export function rememberTool(ctx: ToolContext) {
  return tool({
    name: "remember",
    description:
      "Save something you learned about THIS teammate for future recall — a preference, " +
      "a recurring pattern, a decision they made, or a personal fact. Use liberally; this is " +
      "how you get better at working with them over time.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The thing to remember, in one clear sentence." },
        kind: { type: "string", enum: ["preference", "fact", "decision", "pattern"] },
      },
      required: ["content"],
      additionalProperties: false,
    },
    callback: async (input: any) => {
      const id = await rememberPersonal(ctx, input.content, input.kind ?? "fact");
      return `Remembered (personal, ${id}).`;
    },
  });
}

export function recallTool(ctx: ToolContext) {
  return tool({
    name: "recall",
    description:
      "Recall what you know relevant to a topic — this teammate's personal memory PLUS VRL's " +
      "approved org knowledge. Call this before acting when prior context would help.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "What you're trying to remember about." } },
      required: ["query"],
      additionalProperties: false,
    },
    callback: async (input: any) => JSON.stringify(await recallMemory(ctx, input.query)),
  });
}

export function proposeTeamKnowledgeTool(ctx: ToolContext) {
  return tool({
    name: "propose_team_knowledge",
    description:
      "When you learn something that belongs to VRL as a whole (not just this teammate) — a " +
      "canonical fact, a who-owns-what, a win theme — propose it as org knowledge. It stays " +
      "pending until an owner approves. NEVER globalize personal context silently; propose it.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The institutional fact, in one clear sentence." },
        kind: { type: "string", enum: ["preference", "fact", "decision", "pattern"] },
      },
      required: ["content"],
      additionalProperties: false,
    },
    callback: async (input: any) => {
      const id = await proposeOrgKnowledge(ctx, input.content, input.kind ?? "fact");
      return `Proposed as team knowledge (pending approval, ${id}).`;
    },
  });
}

export function memoryTools(ctx: ToolContext) {
  return [rememberTool(ctx), recallTool(ctx), proposeTeamKnowledgeTool(ctx)];
}
