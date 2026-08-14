# Deploy Juliet's core agent to Amazon Bedrock AgentCore Runtime

This deploys the **core agent** — a chat handler + the background sweep (escalation
resume + routine + `find_opportunities` + memory) — as an AgentCore Runtime.
CALL-E's `place_call` degrades gracefully in the cloud (no local browser-login), so
the deploy is **not** blocked on cloud CALL-E.

> **Prereqs (must run on a machine that has them):** AWS CLI v2 with credentials for
> an account/role that can create IAM roles, ECR repos, Secrets Manager secrets,
> AgentCore runtimes, and EventBridge schedules; Docker with `buildx` (AgentCore
> needs **linux/arm64**); the region is `us-east-2`. Replace `ACCOUNT_ID` throughout.

The entrypoint is [`src/agentcore.ts`](../../src/agentcore.ts): `GET /ping` +
`POST /invocations` on `:8080`, dispatching `{"action":"chat","prompt":"…"}` and
`{"action":"sweep"}`. It's already proven locally — `npm run serve` then
`curl localhost:8080/ping` and a chat POST.

---

## 0. One-time: pick names

```bash
export AWS_REGION=us-east-2
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export ECR_REPO=juliet-agentcore
export RUNTIME_NAME=juliet_core
```

## 1. Secrets Manager (config is NOT baked into the image)

Fill `secret.example.json` with the real values from `.env` (service_role key, SAM key)
and store it. `AWS_BEARER_TOKEN_BEDROCK` is intentionally **omitted** — in the cloud the
runtime's IAM role provides `bedrock:InvokeModel`, and the Strands `BedrockModel` falls
back to the standard AWS credential chain.

```bash
aws secretsmanager create-secret \
  --name juliet/agentcore \
  --secret-string file://deploy/agentcore/secret.filled.json \
  --region "$AWS_REGION"
```

## 2. Build + push the ARM64 image

```bash
aws ecr create-repository --repository-name "$ECR_REPO" --region "$AWS_REGION" || true
aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"

docker buildx build --platform linux/arm64 \
  -f deploy/agentcore/Dockerfile \
  -t "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$ECR_REPO:latest" \
  --push .
```

## 3. IAM execution role for the runtime

```bash
# Substitute ACCOUNT_ID into the policy files first (sed -i "s/ACCOUNT_ID/$ACCOUNT_ID/g" ...).
aws iam create-role --role-name juliet-agentcore-exec \
  --assume-role-policy-document file://deploy/agentcore/trust-policy.json
aws iam put-role-policy --role-name juliet-agentcore-exec \
  --policy-name juliet-agentcore-exec --policy-document file://deploy/agentcore/execution-policy.json
```

## 4. Create the AgentCore Runtime

**Option A — Strands starter toolkit (the documented Strands → AgentCore path):**

```bash
pip install bedrock-agentcore-starter-toolkit
# From repo root, pointing at our Dockerfile/entrypoint:
agentcore configure \
  --entrypoint src/agentcore.ts \
  --name "$RUNTIME_NAME" \
  --execution-role arn:aws:iam::$ACCOUNT_ID:role/juliet-agentcore-exec \
  --ecr "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$ECR_REPO" \
  --region "$AWS_REGION"
agentcore launch          # builds/pushes (ARM64) + creates the runtime
agentcore status          # capture the AgentRuntime ARN + endpoint
```

**Option B — raw AWS CLI (image already pushed in step 2):**

```bash
aws bedrock-agentcore-control create-agent-runtime \
  --agent-runtime-name "$RUNTIME_NAME" \
  --agent-runtime-artifact "containerConfiguration={containerUri=$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$ECR_REPO:latest}" \
  --role-arn arn:aws:iam::$ACCOUNT_ID:role/juliet-agentcore-exec \
  --network-configuration "networkMode=PUBLIC" \
  --environment-variables "SECRET_ID=juliet/agentcore,AWS_REGION=$AWS_REGION" \
  --region "$AWS_REGION"
# → note the agentRuntimeArn in the response; that's RUNTIME_ARN below.
```

## 5. Smoke-test the runtime

```bash
aws bedrock-agentcore invoke-agent-runtime \
  --agent-runtime-arn "$RUNTIME_ARN" \
  --runtime-session-id "smoke-$(date +%s)-padded-to-33-plus-characters" \
  --payload '{"action":"chat","prompt":"what is my most urgent item?"}' \
  --region "$AWS_REGION" /dev/stdout
```

Expect `{"action":"chat","reply":"…"}`. This is the **demo evidence** — capture this
output + `agentcore status` (or the console Runtime page showing status = READY).

## 6. EventBridge schedule → the sweep

```bash
# Scheduler role (edit ACCOUNT_ID + RUNTIME_ID in scheduler-role.json first)
aws iam create-role --role-name juliet-scheduler-role \
  --assume-role-policy-document "$(jq .trust deploy/agentcore/scheduler-role.json)"
aws iam put-role-policy --role-name juliet-scheduler-role --policy-name invoke \
  --policy-document "$(jq .permissions deploy/agentcore/scheduler-role.json)"

# Schedule (edit ACCOUNT_ID + RUNTIME_ARN in sweep-schedule.json first):
aws scheduler create-schedule --cli-input-json file://deploy/agentcore/sweep-schedule.json --region "$AWS_REGION"
```

Runs `{"action":"sweep"}` every 30 min, 08:00–18:00 Mon–Fri America/Chicago.

## 7. Point the UI at the runtime (on-demand chat)

The Cloudflare/Vercel UI stays the front door. Because browsers can't call
`bedrock-agentcore` with SigV4 directly, expose one tiny signed proxy (Lambda +
Function URL, or an API Gateway route) that forwards `{prompt}` to
`invoke-agent-runtime {"action":"chat"}`, then set in the UI env:

```
VITE_AGENT_ENDPOINT=https://<your-proxy-url>
```

`juliet-web` uses it when present (see `src/lib/agent.ts`), and falls back to a
"connect the agent endpoint" notice otherwise. Local `npm run chat` / `npm run
sweep` remain the demo fallback and are untouched.

## 8. (Optional) AgentCore Memory + traces

- Create a memory store and set `AGENTCORE_MEMORY_ID` in the secret; the entrypoint
  already threads the `X-Amzn-Bedrock-AgentCore-Runtime-Session-Id` header for
  cross-run memory wiring.
- OpenTelemetry traces surface automatically in the AgentCore console → Observability
  (backed by CloudWatch/X-Ray) once `xray:PutTraceSegments` is on the exec role (it is).

---

### What proves it's on AgentCore (for the submission)
1. `agentcore status` / console Runtime page → **status READY**, the ARM64 image URI.
2. Step-5 `invoke-agent-runtime` returning Juliet's reply.
3. CloudWatch log group `/aws/bedrock-agentcore/runtimes/<id>` with the entrypoint's
   startup + request logs; Observability tab showing the trace.
