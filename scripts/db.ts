// Shared node-postgres client for setup scripts (schema apply + seed).
// Reads DATABASE_URL from the environment (loaded via `tsx --env-file=.env`).
// Supabase requires SSL; the managed cert chain isn't in Node's store, so we
// disable strict verification for these one-off admin scripts.

import { Client } from "pg";

export function makeClient(): Client {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set (see .env).");
  return new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
}
