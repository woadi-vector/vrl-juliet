// CALL-E integration via its CLI (NOT an API-key SDK).
//
// CALL-E's MCP server is REMOTE (https://seleven-mcp-sg.airudder.com/mcp/...),
// and auth is browser-login state cached by the `calle` CLI (`calle auth login`).
// The CLI is CALL-E's own MCP client: `calle call plan|run|status` invoke the
// plan_call → run_call → get_call_run MCP tools, and `calle mcp tools` lists them.
//
// We orchestrate a call by shelling out to those CLI commands. No API key, no
// token handling in our code — the CLI carries the login state. Every invocation
// carries the required source/integration env the CALL-E guide mandates.

import { spawn, execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// The CALL-E guide requires every CLI call to be prefixed with these.
const CALLE_ENV: Record<string, string> = {
  CALLE_SOURCE: "skills_sh",
  CALLE_INTEGRATION: "skills_sh_skill",
  CALLE_INTEGRATION_VERSION: "0.1.0",
};

export class CalleError extends Error {
  constructor(
    message: string,
    public code: number,
    public payload?: unknown,
  ) {
    super(message);
    this.name = "CalleError";
  }
}

type Raw = { code: number; stdout: string; stderr: string };

// Resolve the CLI's JS entry so we can run it with `node` directly (no shell) —
// critical because goal text contains newlines/quotes/braces that a `cmd /c`
// command line would mangle. Cached after first resolution.
let _cliJs: string | null | undefined;
function calleJsPath(): string | null {
  if (_cliJs !== undefined) return _cliJs;
  const candidates: string[] = [];
  if (process.env.CALLE_CLI_JS) candidates.push(process.env.CALLE_CLI_JS);
  // Filesystem heuristics FIRST (no subprocess) — avoids an execSync that can trip
  // a libuv teardown assertion on Windows inside a spawn-heavy async context.
  if (process.platform === "win32" && process.env.APPDATA) {
    candidates.push(join(process.env.APPDATA, "npm", "node_modules", "@call-e", "cli", "bin", "calle.js"));
  }
  for (const base of ["/usr/local/lib/node_modules", "/usr/lib/node_modules"]) {
    candidates.push(join(base, "@call-e", "cli", "bin", "calle.js"));
  }
  const found = candidates.find((p) => {
    try {
      return existsSync(p);
    } catch {
      return false;
    }
  });
  if (found) {
    _cliJs = found;
    return _cliJs;
  }
  // Last resort: ask npm for its global root.
  try {
    const root = execSync("npm root -g", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const p = join(root, "@call-e", "cli", "bin", "calle.js");
    if (existsSync(p)) {
      _cliJs = p;
      return _cliJs;
    }
  } catch {
    /* fall through */
  }
  _cliJs = null;
  return _cliJs;
}

/**
 * Spawn the `calle` CLI with the required env. No shell anywhere: we run the CLI's
 * JS entry with `node` (args passed as a clean argv array), so goal text with
 * newlines/quotes/braces is never interpolated into a shell. Falls back to the
 * PATH binary only if the JS entry can't be located.
 */
function calleRaw(args: string[], timeoutMs: number): Promise<Raw> {
  const js = calleJsPath();
  const [cmd, argv]: [string, string[]] = js
    ? [process.execPath, [js, ...args]]
    : process.platform === "win32"
      ? ["cmd", ["/c", "calle", ...args]]
      : ["calle", args];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { env: { ...process.env, ...CALLE_ENV } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    const timer = setTimeout(() => {
      child.kill();
      reject(new CalleError(`calle ${args.join(" ")} timed out after ${timeoutMs}ms`, -1));
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** Best-effort: parse the JSON object out of CLI stdout (ignoring any stray lines). */
function extractJson(s: string): any {
  const t = s.trim();
  if (!t) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const i = t.indexOf("{");
  const j = t.lastIndexOf("}");
  if (i >= 0 && j > i) {
    try {
      return JSON.parse(t.slice(i, j + 1));
    } catch {
      /* fall through */
    }
  }
  return undefined;
}

/** Run a `calle` command with --json and return the parsed JSON (throws on failure). */
export async function calleJson(args: string[], timeoutMs = 60_000): Promise<any> {
  const { code, stdout, stderr } = await calleRaw([...args, "--json", "--no-telemetry"], timeoutMs);
  const parsed = extractJson(stdout);
  if (code !== 0) {
    const detail =
      (parsed && (parsed.error ?? parsed.message)) || stderr.trim() || stdout.trim() || "no output";
    throw new CalleError(
      `calle ${args.join(" ")} failed (exit ${code}): ${typeof detail === "string" ? detail : JSON.stringify(detail)}`,
      code,
      parsed,
    );
  }
  return parsed ?? {};
}

/**
 * Unwrap CALL-E's CLI envelope + the MCP content-text result into the inner
 * payload. The CLI returns `{ ok, tool_name, result: { content: [{type:'text',
 * text: '<json string>'}] } }`; the fields we want (plan_id, confirm_token,
 * run_id, status, structured result) live inside that JSON string.
 */
export function unwrapCalle(cli: any): any {
  if (cli && cli.ok === false) {
    throw new CalleError(
      `CALL-E ${cli.tool_name ?? "tool"} returned ok=false: ${JSON.stringify(cli.error ?? cli.result ?? cli)}`,
      typeof cli.code === "number" ? cli.code : 1,
      cli,
    );
  }
  const res = cli?.result ?? cli;
  const content = res?.content;
  if (Array.isArray(content)) {
    const textItem = content.find((c: any) => typeof c?.text === "string");
    if (textItem) {
      try {
        return JSON.parse(textItem.text);
      } catch {
        return { text: textItem.text };
      }
    }
  }
  return res;
}

// ---- Lifecycle wrappers (each maps to one CALL-E MCP tool) ----

/** `calle auth status` — is the CLI logged in? */
export function authStatus(): Promise<any> {
  return calleJson(["auth", "status"]);
}

// Is CALL-E usable in THIS environment? False in the cloud container (no `calle`
// CLI + no browser-login token), which lets place_call degrade gracefully instead
// of erroring. Cached for the process lifetime.
let _calleReady: boolean | undefined;
export async function isCalleReady(): Promise<boolean> {
  if (_calleReady !== undefined) return _calleReady;
  if (process.env.CALLE_DISABLED === "1") {
    _calleReady = false;
    return _calleReady;
  }
  try {
    const s = await authStatus();
    _calleReady = !!(s?.usable ?? s?.cache_exists);
  } catch {
    // CLI absent (ENOENT) or unauthenticated → not available here.
    _calleReady = false;
  }
  return _calleReady;
}

/** `calle mcp tools` — the tools the remote CALL-E MCP server exposes. */
export function mcpTools(): Promise<any> {
  return calleJson(["mcp", "tools"], 30_000);
}

/** plan_call — returns a plan (plan id + confirmation token) for a call. Up to ~150s. */
export function planCall(opts: {
  toPhone: string;
  goal: string;
  timezone?: string;
  language?: string;
  region?: string;
}): Promise<any> {
  const args = ["call", "plan", "--to-phone", opts.toPhone, "--goal", opts.goal];
  if (opts.timezone) args.push("--timezone", opts.timezone);
  if (opts.language) args.push("--language", opts.language);
  if (opts.region) args.push("--region", opts.region);
  return calleJson(args, 180_000).then(unwrapCalle);
}

/** run_call — submit a planned call for execution; returns a run id + status. */
export function runCall(opts: {
  planId: string;
  confirmToken: string;
  timezone?: string;
}): Promise<any> {
  const args = ["call", "run", "--plan-id", opts.planId, "--confirm-token", opts.confirmToken];
  if (opts.timezone) args.push("--timezone", opts.timezone);
  return calleJson(args, 180_000).then(unwrapCalle);
}

/** get_call_run — poll a run's status + structured result. */
export function getCallRun(opts: { runId: string; timezone?: string }): Promise<any> {
  const args = ["call", "status", "--run-id", opts.runId];
  if (opts.timezone) args.push("--timezone", opts.timezone);
  return calleJson(args, 60_000).then(unwrapCalle);
}

/** Pull the first present value among candidate keys (handles snake/camel drift). */
export function pick<T = any>(obj: any, keys: string[]): T | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  for (const k of keys) {
    if (obj[k] != null) return obj[k] as T;
    // one level down (CLI sometimes nests under `data`/`result`/`plan`/`run`)
    for (const wrap of ["data", "result", "plan", "run", "call"]) {
      if (obj[wrap] && obj[wrap][k] != null) return obj[wrap][k] as T;
    }
  }
  return undefined;
}
