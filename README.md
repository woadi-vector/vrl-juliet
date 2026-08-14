# Juliet — an autonomous executive assistant on Strands + Bedrock AgentCore

Juliet runs the busywork of a one-person federal-proposal shop (Vector Research Labs, an SDVOSB) **in the background** — tasks, calendar, inbox triage, CRM/pipeline, documents, proposals, deadlines, and autonomous funding-opportunity discovery — and **only surfaces when there's a real decision to make**. She can also **pick up the phone**: confirm a meeting, chase a teammate, or run a role-based escalation until a human acknowledges.

Built on the [Strands Agents SDK](https://strandsagents.com) (TypeScript), running on **Amazon Bedrock AgentCore Runtime**, with a React "Command Center" UI on Supabase. Submitted to **AWS "Agents for Humans" — Professional Agents** track.

## ▶ Try it live (judges)

**Command Center:** https://main.dqn43gusldj1s.amplifyapp.com
**Demo login:** provided with the hackathon submission (kept out of this repo).

Sign in to a populated dashboard: pending **Decisions** (approve/decline, realtime), **Notifications** (mark-read), **New Opportunities** (live SAM.gov SDVOSB solicitations), a **Readiness** escalation card, **Recent Calls**, and an **Ask Juliet** bar wired to the live AgentCore agent. It's read-mostly demo data scoped to the demo account — your actions won't affect anyone else.

## What makes it non-obvious

- **Escalation-only autonomy.** A scheduled sweep does everything routine and safely reversible on its own; when there's a genuine judgment call it writes a `decisions` row, the UI surfaces it in realtime, the human approves/declines, and the agent carries it out. "System flags. You decide."
- **Autonomous opportunity discovery.** Juliet queries the live SAM.gov API for SDVOSB set-asides matching VRL's focus areas and files the fresh, relevant ones.
- **The phone as a first-class hand (CALL-E).** A guarded `place_call` (allowlist, AI disclosure, non-diagnostic language, human-in-the-loop) powers a **Readiness Escalation Line** that phones a role-based responder chain until someone acknowledges — then escalates to the owner if no one does. Degrades gracefully in the cloud.

## Architecture

```
 juliet-web (React/Vite, Supabase Auth)          Amazon Bedrock AgentCore Runtime
   ├─ RLS reads + realtime ──▶ Supabase  ◀───────── Juliet (Strands Agent, Claude via Bedrock)
   └─ "Ask Juliet" ──▶ API Gateway ──▶ Lambda proxy       tools: 60+ reused + escalate +
        (Supabase JWT gate) ─ SigV4 ─▶ InvokeAgentRuntime   place_call + memory + find_opportunities
                                                            ├─ Supabase (tasks, decisions, call_logs, …)
   EventBridge (every 30m, work hrs) ──▶ sweep              ├─ SAM.gov opportunity discovery
                                                            └─ CALL-E ──▶ real phone calls
```

- **Runtime:** container on AgentCore (`GET /ping`, `POST /invocations`), config from AWS Secrets Manager, IAM-role Bedrock access. See [`deploy/agentcore/DEPLOY.md`](deploy/agentcore/DEPLOY.md).
- **UI ↔ agent:** browsers can't SigV4-sign AgentCore, so a Lambda proxy verifies the signed-in user's Supabase JWT (JWKS) and forwards the call. Only authenticated users reach the agent.

## Repo layout

| Path | What |
| --- | --- |
| `src/agent.ts`, `src/prompt.ts` | The Strands agent + system prompt |
| `src/agentcore.ts` | AgentCore HTTP entrypoint (chat + sweep) |
| `src/loop.ts`, `src/resume.ts` | Background sweep + escalation resume |
| `src/readiness.ts` | Readiness Escalation Line |
| `src/lib/agent/*.server.ts` | Juliet's ~55 reused tools |
| `src/adapter.ts` | 1:1 adapter: existing tools → Strands `tool()` |
| `src/sources/opportunities.ts` | SAM.gov discovery (SBIR/Grants stubbed) |
| `juliet-web/` | Command Center UI (Vite + React + Tailwind + Supabase) |
| `deploy/agentcore/` | Container, IAM, Secrets, EventBridge, Lambda proxy, deploy scripts |
| `supabase/` | Schema + migrations |

## Run it locally

Node 24, npm. No local Docker needed (cloud builds via CodeBuild).

```bash
npm install
cp .env.example .env            # fill in Supabase + AWS + SAM (see .env.example)
npm run chat "what's on my plate this week?"   # talk to Juliet in the terminal
npm run sweep                                    # run one background sweep
npm run serve                                    # run the AgentCore entrypoint locally (:8080)
```

The Command Center UI:

```bash
cd juliet-web
cp .env.example .env.local      # Supabase URL + anon key (+ optional VITE_AGENT_ENDPOINT)
npm install && npm run dev      # http://localhost:5173
```

## Deploy to AWS

Full runbook in [`deploy/agentcore/DEPLOY.md`](deploy/agentcore/DEPLOY.md). The included `deploy/agentcore/deploy.py` provisions everything with boto3 (no local Docker): CodeBuild builds the ARM64 image → ECR → `create_agent_runtime`, plus Secrets Manager, the IAM execution role, and the EventBridge sweep schedule. `host-web.py` publishes the UI to AWS Amplify.

## Tech

Strands Agents SDK · Amazon Bedrock (Claude) · Bedrock AgentCore Runtime · AWS CodeBuild / ECR / Secrets Manager / EventBridge / Lambda / API Gateway / Amplify · Supabase (Postgres + Auth + Realtime) · CALL-E · SAM.gov API.

## License

MIT — see [`LICENSE`](LICENSE).
