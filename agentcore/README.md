# Deploying Juliet to Amazon Bedrock AgentCore

AgentCore is optional for the AWS hackathon but directly strengthens the
Technical Implementation score (the judges say so), and its Memory + Runtime
are a real fit for an always-on EA. Aim for at least **Runtime + Memory**.

## What each piece buys you

- **AgentCore Runtime** — serverless, session-isolated microVMs to host Juliet. Public endpoint the Lovable UI (and a live-demo link) can call.
- **AgentCore Memory** — Juliet's cross-run memory (preferences, prior decisions). This is distinct from Supabase, which holds app data (tasks, decisions, call_logs). Don't conflate them.
- **AgentCore Identity** — OAuth (Cognito/Okta) for connecting Juliet to Google (Calendar/Gmail) safely.
- **Observability** — Strands emits OpenTelemetry; surface it for the demo.

## Rough path (confirm against current AgentCore docs — it's preview-grade)

1. Wrap `runBackgroundSweep` / a chat handler as the AgentCore entrypoint for the TypeScript runtime (Node 20+).
2. Containerize; provide an IAM role with Bedrock + (scoped) Secrets access. Put `SUPABASE_SERVICE_ROLE_KEY`, `CALLE_API_KEY` in Secrets Manager, not env files.
3. Deploy to AgentCore Runtime; note the endpoint.
4. Create an **EventBridge schedule** (e.g. every 30 min during work hours) that invokes the sweep entrypoint.
5. Attach AgentCore Memory; load/save Juliet's memory around each invoke.
6. Point the Lovable dashboard at the endpoint for on-demand chat, and at Supabase `decisions` for the approval queue.

## Keep costs sane

AWS credits are only $50. Schedule the sweep (don't poll hot), keep the model on a
sensible Claude tier for routine sweeps, and escalate to a stronger model only for
heavy reasoning. Keep a local fallback (`pnpm sweep` / `pnpm chat`) so a demo never
depends on a flaky deploy.
