# CLAUDE.md — build brief for Juliet-on-Strands

You're helping Jason rebuild **Juliet**, his executive assistant, on the **Strands Agents SDK** (TypeScript). This file is your north star. Read it before making changes.

## Mission

Juliet is an autonomous EA for **Vector Research Labs** — an SDVOSB running federal proposals on autonomic-regulation systems. She handles the repetitive judgment-light work in the background (tasks, calendar, Gmail triage, CRM/pipeline, documents, proposals, deadlines) and **only surfaces when there's a real decision**. She can also place real phone calls via CALL-E.

This one codebase is the engine for **two hackathon submissions** (same deadline, Sep 14, 2026):
- **AWS "Agents for Humans"** (Professional Agents track) — Juliet the Strands agent, ideally deployed on Bedrock AgentCore, with a live demo link. Needs: public repo, MIT license (done), README (done), architecture diagram (`docs/architecture.html`), ≤5-min demo video, AWS Builder ID.
- **CALL-E: Your Code Is Calling** — the phone capability (`src/tools/place-call.ts`) contributed to `CALLE-AI/awesome-phone-call-agents` as a skill, with its own ~3-min video. This is a *different artifact*, not a re-submission.

## Golden rule: reuse, don't rewrite

Juliet already has **~55 working tools** in `src/lib/agent/*.server.ts`, each shaped `{ schema: { function: { name, description, parameters } }, execute(args, ctx) }`, aggregated as `export const tools: ToolDefinition[]` in `tools.server.ts`. Strands' `tool()` accepts plain JSON Schema, so `src/adapter.ts` converts them 1:1. **Do not rewrite these tools.** The job is to re-home them under the Strands agent loop.

## Architecture

- **UI**: stays on **Lovable** (React) — do not move it. It reads/writes Supabase.
- **Data**: **Supabase** — Juliet's existing tables + two new ones (`supabase/decisions.sql`): `decisions` (escalations) and `call_logs`.
- **Agent**: **Strands** `Agent` + `BedrockModel` (Claude), tools = adapted existing + `escalate_to_jason` + `place_call`. Entry points: `src/local.ts` (chat) and `src/loop.ts` (background sweep).
- **Autonomy**: a schedule (EventBridge on AgentCore, or cron) invokes `runBackgroundSweep`.
- **Escalation contract**: agent inserts a `decisions` row → Lovable UI renders it realtime → Jason approves/declines → agent proceeds. This loop IS the AWS thesis; make it crisp and demoable.
- **Phone**: `place_call` uses CALL-E. Guardrails are non-negotiable (allowlist, customer→approval-first, disclosure, logging).

## Build order (each step demoable)

1. **Re-home the tools.** Copy Juliet's `src/lib/agent/*.server.ts` in; swap `src/db.ts`'s client for the path they import (`@/integrations/supabase/client.server`) or repoint theirs at `src/db.ts`. In `src/agent.ts`, replace the empty `julietTools` with `import { tools as julietTools } from "./lib/agent/tools.server"`. Get `pnpm chat` answering from real data.
2. **Merge the system prompt.** Paste Juliet's `SYSTEM_PROMPT_BASE` (from `src/lib/agent.functions.ts`) into `src/prompt.ts` where marked, keeping the autonomy/phone/escalation additions.
3. **Escalation end-to-end.** Run `supabase/decisions.sql`. Have the Lovable UI render `decisions` (pending → approve/decline). Prove the sweep can escalate and Jason can resolve.
4. **Wire CALL-E.** `pnpm add @call-e/calle`, set `CALLE_API_KEY`, uncomment the real call in `place-call.ts`. Place one real allowlisted test call (to Jason's own phone) → structured result → `call_logs` row. **CALL-E submission is essentially done here.**
5. **Deploy to AgentCore.** Follow `agentcore/README.md`. Add EventBridge schedule → `runBackgroundSweep`. Wire AgentCore Memory for Juliet's cross-run memory. Stand up a live demo link.
6. **Package both submissions.** Two demo videos, the CALL-E PR, both Devpost forms, builder.aws.com build-story post (#AgentsforHumans, bonus points).

## Phase 0 capabilities already scaffolded (beyond the reused tools)

- **Two-layer memory** — `src/memory.ts` + `src/tools/memory.ts`: `remember` (personal), `recall` (personal + approved org), `propose_team_knowledge` (promotion path, needs approval). Tables in `supabase/002_*.sql` (`user_memory`, `org_knowledge`). Recall is text-match for now; swap to pgvector embeddings for semantic recall.
- **Nudge channel** — `src/tools/notify.ts`: logs to `notifications` and dispatches SMS/push/email. Wire real providers in `dispatch()` (email = reuse Juliet's Gmail send; SMS = Twilio; push = the Lovable app).
- **Opportunity discovery** — `src/tools/opportunities.ts` + `src/sources/opportunities.ts`: SAM.gov / SBIR / Grants.gov adapters (endpoints confirmed, fetch calls stubbed — set keys and uncomment). Stores to `opportunities`.
- **Living shared documents (Phase 1, not the hero slice)** — `supabase/003_living_documents.sql`: moves `documents` to workspace-scoped + `visibility` + roles, RLS by membership. Run when you start Phase 1.

All six new tools are already wired into `src/agent.ts`, and `src/loop.ts`'s sweep uses recall → routine work → find_opportunities → escalate/notify → remember/propose. See `Juliet-Product-Roadmap.md` for the full phase plan and definitions of done.

## Verify against the installed SDK (don't assume)

- Exact `Agent` option name for the system prompt (`systemPrompt`) and the result field (`res.lastMessage`) in the installed `@strands-agents/sdk` version — check its types.
- Whether to pass tools' input schema as JSON Schema or zod (both are supported; JSON Schema keeps the 1:1 reuse).
- CALL-E: SDK (`@call-e/calle` `calls.createAndWait`) vs. its MCP tools (`plan_call`/`run_call`/`get_call_run`). Scaffold uses the SDK for certainty; MCP is a fine alternative if you'd rather register CALL-E as an MCP server.
- Bedrock model id / region for the Claude model you want.

## Guardrails & compliance (keep these — they're also scoring points)

- Juliet discloses she's an AI at the start of every call.
- Never dial a number not in `CALLE_ALLOWED_NUMBERS`. Customer calls require an approved `decision` first.
- Start with warm contacts only (people expecting VRL to call). Not legal advice — confirm consent/recording rules before any customer calls.
- Every tool stays scoped to `ctx.userId` (owner_user_id), exactly as the existing tools already do.

## Don't

- Don't move the UI off Lovable, don't rewrite the 55 tools, don't let the agent place customer calls without an approved decision, and don't invent proposal/document/email data — Juliet answers only from tool results (her existing "tool honesty" rules stay).
