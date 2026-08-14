// Shared types for the Juliet agent service.
//
// These mirror the contract already used across Juliet's existing tool modules
// (src/lib/agent/*.server.ts) so those files drop in unchanged.

export type ToolContext = {
  /** owner_user_id — every tool scopes its queries to this. */
  userId: string;
  /** active workspace. */
  workspaceId: string;
};

export type ToolDefinition = {
  schema: {
    type: "function";
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>; // JSON Schema
    };
  };
  execute: (args: any, ctx: ToolContext) => Promise<unknown>;
};
