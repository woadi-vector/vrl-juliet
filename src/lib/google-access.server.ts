/**
 * Google API access helper — SERVER ONLY.
 *
 * Resolution order:
 *   1. Per-user connection via App User Connector (preferred — uses the user's
 *      own Google account from Settings → Connect Google).
 *   2. Fallback to the workspace-level connector key
 *      (GOOGLE_CALENDAR_API_KEY / GOOGLE_MAIL_API_KEY) via the gateway, so
 *      Juliet keeps working for users who haven't migrated yet.
 */

import { callAsAppUser, CONNECTOR_GATEWAY_BASE } from "@/integrations/lovable/appUserConnector";

type GoogleConnectorId = "google_calendar" | "google_mail";

function workspaceKeyEnvFor(connectorId: GoogleConnectorId): string | undefined {
  if (connectorId === "google_calendar") return process.env.GOOGLE_CALENDAR_API_KEY;
  if (connectorId === "google_mail") return process.env.GOOGLE_MAIL_API_KEY;
  return undefined;
}

async function getUserConnectionIdSafe(userId: string): Promise<string | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("user_google_connections")
      .select("connection_id")
      .eq("user_id", userId)
      .maybeSingle();
    return data?.connection_id ?? null;
  } catch {
    return null;
  }
}

export async function googleFetch(
  userId: string,
  connectorId: GoogleConnectorId,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  const userConnectionId = await getUserConnectionIdSafe(userId);
  if (userConnectionId) {
    return callAsAppUser({ connectionId: userConnectionId, connectorId, path: normalizedPath, init });
  }

  // Workspace-level fallback via gateway
  const lovKey = process.env.LOVABLE_API_KEY;
  const wsKey = workspaceKeyEnvFor(connectorId);
  if (!lovKey || !wsKey) {
    throw new Error("Google account is not connected. Open Settings → Connect Google.");
  }
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${lovKey}`);
  headers.set("X-Connection-Api-Key", wsKey);
  return fetch(`${CONNECTOR_GATEWAY_BASE}/${connectorId}${normalizedPath}`, { ...init, headers });
}
