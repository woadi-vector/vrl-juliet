// Extract Juliet's plain-text reply from a Strands AgentResult.
//
// `AgentResult.lastMessage` is a Message whose `content` is an array of blocks
// (text, reasoning, toolUse, …). `AgentResult.toString()` works but also folds
// in reasoning blocks with a "💭 Reasoning" prefix; for a chat reply we want
// only the assistant's text blocks.

import type { AgentResult } from "@strands-agents/sdk";

export function replyText(res: AgentResult): string {
  const parts: string[] = [];
  for (const block of res.lastMessage?.content ?? []) {
    if ((block as { type?: string }).type === "textBlock") {
      const t = (block as { text?: string }).text;
      if (t) parts.push(t);
    }
  }
  const text = parts.join("").trim();
  return text || res.toString().trim();
}
