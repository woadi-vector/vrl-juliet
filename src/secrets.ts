// Config loader for the AgentCore container.
//
// In the cloud we do NOT bake SUPABASE_URL / SERVICE_ROLE_KEY / model config into
// the image. Instead the container's IAM role reads a single JSON secret from AWS
// Secrets Manager (its ARN/name in the SECRET_ID env var) and populates process.env
// BEFORE the agent modules load (db.ts reads env at import). Locally, SECRET_ID is
// unset, so this is a no-op and the .env file drives config — keeping `npm run
// chat` / `npm run sweep` working unchanged.

export async function loadSecrets(): Promise<void> {
  const secretId = process.env.SECRET_ID;
  if (!secretId) return; // local / no secret configured → use existing env (.env)

  const region = process.env.AWS_REGION ?? "us-east-2";
  const { SecretsManagerClient, GetSecretValueCommand } = await import("@aws-sdk/client-secrets-manager");
  const client = new SecretsManagerClient({ region });
  const res = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  if (!res.SecretString) throw new Error(`Secret ${secretId} has no SecretString`);

  const values = JSON.parse(res.SecretString) as Record<string, unknown>;
  for (const [key, value] of Object.entries(values)) {
    // Don't clobber anything already set (e.g. an explicit runtime override).
    if (process.env[key] == null && value != null) process.env[key] = String(value);
  }
  console.log(`[secrets] loaded ${Object.keys(values).length} keys from ${secretId}`);
}
