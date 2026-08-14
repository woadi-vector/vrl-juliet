// The reuse bridge.
//
// Juliet already has ~55 working tools shaped as { schema.function, execute }.
// Strands' tool() accepts a plain JSON Schema for inputSchema, so each existing
// ToolDefinition converts 1:1 — no rewrite. We close over ToolContext (which
// Strands' callback signature doesn't carry) and JSON-stringify object results
// (Strands callbacks return a string).

import { tool } from "@strands-agents/sdk";
import type { ToolContext, ToolDefinition } from "./context";

export function adaptTool(def: ToolDefinition, ctx: ToolContext) {
  return tool({
    name: def.schema.function.name,
    description: def.schema.function.description,
    // Strands accepts plain JSON Schema objects here (or a zod schema).
    inputSchema: def.schema.function.parameters as any,
    callback: async (input: unknown) => {
      const result = await def.execute(input as any, ctx);
      return typeof result === "string" ? result : JSON.stringify(result);
    },
  });
}

export function adaptTools(defs: ToolDefinition[], ctx: ToolContext) {
  return defs.map((d) => adaptTool(d, ctx));
}
