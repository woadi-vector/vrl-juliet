import type { ToolDefinition } from "./tools.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callAsAppUser } from "@/integrations/lovable/appUserConnector";

type Teammate = {
  user_id: string;
  email: string | null;
  timezone: string | null;
  connection_id: string | null;
};

async function loadTeammates(workspaceId: string): Promise<Teammate[]> {
  const { data: members } = await supabaseAdmin
    .from("workspace_members")
    .select("user_id")
    .eq("workspace_id", workspaceId);
  const ids = (members ?? []).map((m) => m.user_id);
  if (!ids.length) return [];

  const [{ data: settings }, { data: conns }] = await Promise.all([
    supabaseAdmin.from("user_settings").select("user_id, email, timezone").in("user_id", ids),
    supabaseAdmin.from("user_google_connections").select("user_id, connection_id, email").in("user_id", ids),
  ]);

  const settingsMap = new Map((settings ?? []).map((s) => [s.user_id, s]));
  const connsMap = new Map((conns ?? []).map((c) => [c.user_id, c]));

  return ids.map((id) => {
    const s = settingsMap.get(id);
    const c = connsMap.get(id);
    return {
      user_id: id,
      email: s?.email ?? c?.email ?? null,
      timezone: s?.timezone ?? null,
      connection_id: c?.connection_id ?? null,
    };
  });
}

function matchTeammate(query: string, teammates: Teammate[]): Teammate | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  // Exact email match wins
  const exact = teammates.find((t) => t.email?.toLowerCase() === q);
  if (exact) return exact;
  // Local-part / substring match
  const matches = teammates.filter((t) => {
    const email = t.email?.toLowerCase() ?? "";
    const local = email.split("@")[0] ?? "";
    return local === q || local.startsWith(q) || email.includes(q);
  });
  if (matches.length === 1) return matches[0];
  return null;
}

export const checkTeammateAvailability: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "check_teammate_availability",
      description:
        "Check whether a teammate (someone in the same workspace who has connected their Google account) is busy or free right now, or during a specific window. Use for questions like 'is Sam busy right now', 'is Alice free at 3pm', 'when is Bob free this afternoon'. Returns busy blocks within the window plus a simple busy/free summary.",
      parameters: {
        type: "object",
        properties: {
          who: {
            type: "string",
            description:
              "The teammate's name, email local-part, or full email. Examples: 'Sam', 'sam', 'sam@team.com'.",
          },
          time_min: {
            type: "string",
            description: "ISO 8601 lower bound. Defaults to now.",
          },
          time_max: {
            type: "string",
            description: "ISO 8601 upper bound. Defaults to 1 hour after time_min.",
          },
        },
        required: ["who"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { who, time_min, time_max }: { who: string; time_min?: string; time_max?: string },
    ctx,
  ) => {
    const teammates = await loadTeammates(ctx.workspaceId);
    const match = matchTeammate(who, teammates);

    if (!match) {
      const knownNames = teammates
        .map((t) => t.email)
        .filter((e): e is string => !!e);
      return {
        status: "not_found",
        message: `Couldn't find a unique teammate matching "${who}".`,
        teammates_in_workspace: knownNames,
      };
    }

    if (match.user_id === ctx.userId) {
      return {
        status: "self",
        message: "That's you — use list_events to check your own calendar.",
      };
    }

    if (!match.connection_id) {
      return {
        status: "not_connected",
        teammate: match.email,
        message: `${match.email ?? "That teammate"} hasn't connected their Google account in Settings yet, so I can't see their calendar.`,
      };
    }

    const now = new Date();
    const minISO = time_min ?? now.toISOString();
    const maxISO = time_max ?? new Date(new Date(minISO).getTime() + 60 * 60_000).toISOString();

    try {
      const res = await callAsAppUser({
        connectionId: match.connection_id,
        connectorId: "google_calendar",
        path: "/calendar/v3/freeBusy",
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            timeMin: minISO,
            timeMax: maxISO,
            items: [{ id: "primary" }],
          }),
        },
      });
      const text = await res.text();
      if (!res.ok) {
        console.error(`freeBusy error ${res.status}: ${text.slice(0, 500)}`);
        return {
          status: "error",
          teammate: match.email,
          message: `Couldn't reach ${match.email ?? "their"} calendar (HTTP ${res.status}).`,
        };
      }
      const data = text ? JSON.parse(text) : {};
      const busy: Array<{ start: string; end: string }> =
        data?.calendars?.primary?.busy ?? [];

      // Determine "right now" status
      const nowMs = Date.now();
      const minMs = new Date(minISO).getTime();
      const maxMs = new Date(maxISO).getTime();
      const checkingNow = nowMs >= minMs && nowMs <= maxMs;

      const currentBusy = busy.find(
        (b) => new Date(b.start).getTime() <= nowMs && new Date(b.end).getTime() > nowMs,
      );

      let summary: string;
      if (busy.length === 0) {
        summary = `${match.email ?? "They are"} appear${match.email ? "s" : ""} free between ${minISO} and ${maxISO}.`;
      } else if (checkingNow && currentBusy) {
        summary = `${match.email ?? "They are"} ${match.email ? "is" : "are"} busy right now (until ${currentBusy.end}).`;
      } else if (checkingNow) {
        const next = busy[0];
        summary = `${match.email ?? "They are"} ${match.email ? "is" : "are"} free right now. Next busy block: ${next.start} – ${next.end}.`;
      } else {
        summary = `${busy.length} busy block(s) in window.`;
      }

      return {
        status: "ok",
        teammate: match.email,
        timezone: match.timezone,
        window: { time_min: minISO, time_max: maxISO },
        busy,
        summary,
        privacy_note:
          "Only free/busy times are visible — event titles and details are not exposed.",
      };
    } catch (err) {
      console.error("check_teammate_availability failed:", err);
      return {
        status: "error",
        teammate: match.email,
        message: "Failed to check calendar.",
      };
    }
  },
};

export const teammateAvailabilityTools: ToolDefinition[] = [checkTeammateAvailability];
