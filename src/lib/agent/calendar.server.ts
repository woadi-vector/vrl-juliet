import type { ToolDefinition } from "./tools.server";
import { googleFetch } from "@/lib/google-access.server";

async function gcalFetch(userId: string, path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await googleFetch(userId, "google_calendar", `/calendar/v3${path}`, { ...init, headers });
  const text = await res.text();
  if (!res.ok) {
    console.error(`Google Calendar error ${res.status}: ${text.slice(0, 500)}`);
    throw new Error(`Google Calendar request failed (${res.status}).`);
  }
  return text ? JSON.parse(text) : {};
}

type GEvent = {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: Array<{ email: string; responseStatus?: string }>;
  hangoutLink?: string;
  htmlLink?: string;
};

function shapeEvent(e: GEvent) {
  return {
    id: e.id,
    title: e.summary ?? "(no title)",
    start: e.start?.dateTime ?? e.start?.date ?? null,
    end: e.end?.dateTime ?? e.end?.date ?? null,
    description: e.description ?? null,
    location: e.location ?? null,
    attendees: (e.attendees ?? []).map((a) => a.email),
    link: e.htmlLink ?? null,
  };
}

export const listEvents: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "list_events",
      description:
        "List Google Calendar events between two ISO 8601 timestamps. Use for questions like 'what's on my calendar today/tomorrow/this week'. If time_min/time_max are omitted, defaults to the next 7 days from now.",
      parameters: {
        type: "object",
        properties: {
          time_min: { type: "string", description: "ISO 8601 lower bound (inclusive). Optional." },
          time_max: { type: "string", description: "ISO 8601 upper bound (exclusive). Optional." },
          q: { type: "string", description: "Free text search across event fields. Optional." },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ time_min, time_max, q }: { time_min?: string; time_max?: string; q?: string }, ctx) => {
    const now = new Date();
    const minISO = time_min ?? now.toISOString();
    const maxISO = time_max ?? new Date(now.getTime() + 7 * 86_400_000).toISOString();

    // Fan out across ALL the user's calendars, not just `primary`.
    let calendarIds: string[] = ["primary"];
    let calendarListFailed = false;
    try {
      const list = await gcalFetch(ctx.userId, `/users/me/calendarList?minAccessRole=reader`);
      const items: Array<{ id: string; selected?: boolean; primary?: boolean }> = list.items ?? [];
      const filtered = items.filter((c) => c.selected !== false).map((c) => c.id);
      if (filtered.length) calendarIds = filtered;
    } catch (e) {
      calendarListFailed = true;
      console.error("calendarList fetch failed, falling back to primary:", e);
    }

    // allSettled so one bad calendar never rejects the whole tool; we also track
    // whether ANY calendar was readable so we can signal "unavailable" explicitly.
    const legResults = await Promise.allSettled(
      calendarIds.map(async (id) => {
        const params = new URLSearchParams({
          timeMin: minISO,
          timeMax: maxISO,
          singleEvents: "true",
          orderBy: "startTime",
          maxResults: "50",
        });
        if (q) params.set("q", q);
        const data = await gcalFetch(ctx.userId, `/calendars/${encodeURIComponent(id)}/events?${params.toString()}`);
        return (data.items ?? []) as GEvent[];
      }),
    );

    const seen = new Set<string>();
    const merged: GEvent[] = [];
    let anyOk = false;
    let lastError: string | null = null;
    for (const r of legResults) {
      if (r.status === "fulfilled") {
        anyOk = true;
        for (const ev of r.value) {
          if (ev.id && !seen.has(ev.id)) {
            seen.add(ev.id);
            merged.push(ev);
          }
        }
      } else {
        lastError = r.reason instanceof Error ? r.reason.message : String(r.reason);
        console.error("Failed to fetch events for a calendar:", r.reason);
      }
    }
    merged.sort((a, b) => {
      const av = a.start?.dateTime ?? a.start?.date ?? "";
      const bv = b.start?.dateTime ?? b.start?.date ?? "";
      return av.localeCompare(bv);
    });

    // Could not read ANY calendar (e.g. Google not connected in the cloud) — say so
    // explicitly rather than returning an empty list that reads as "no meetings".
    const unavailable = !anyOk && (calendarListFailed || lastError != null);
    return {
      range: { time_min: minISO, time_max: maxISO },
      calendars: calendarIds,
      events: merged.map(shapeEvent),
      ...(unavailable
        ? { unavailable: true, reason: "Google Calendar is not connected — calendar data is unavailable." }
        : {}),
    };
  },
};


export const createEvent: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "create_event",
      description:
        "Create a Google Calendar event on Jason's primary calendar. Use for 'schedule a call with X on Tuesday at 3'.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Event title/summary." },
          start: { type: "string", description: "ISO 8601 start datetime with timezone offset." },
          end: { type: "string", description: "ISO 8601 end datetime with timezone offset." },
          description: { type: "string", description: "Optional event description / notes." },
          location: { type: "string", description: "Optional location or video link." },
          attendees: {
            type: "array",
            items: { type: "string" },
            description: "Optional list of attendee email addresses.",
          },
        },
        required: ["title", "start", "end"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({
    title,
    start,
    end,
    description,
    location,
    attendees,
  }: {
    title: string;
    start: string;
    end: string;
    description?: string;
    location?: string;
    attendees?: string[];
  }, ctx) => {
    const body = {
      summary: title,
      description,
      location,
      start: { dateTime: start },
      end: { dateTime: end },
      attendees: attendees?.map((email) => ({ email })),
    };
    const data = await gcalFetch(ctx.userId, `/calendars/primary/events`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return { action: "created", event: shapeEvent(data) };
  },
};

export const updateEvent: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "update_event",
      description:
        "Reschedule or modify an existing Google Calendar event. Pass event_id (from list_events) plus only the fields to change.",
      parameters: {
        type: "object",
        properties: {
          event_id: { type: "string", description: "The Google Calendar event id." },
          title: { type: "string" },
          start: { type: "string", description: "New ISO 8601 start datetime." },
          end: { type: "string", description: "New ISO 8601 end datetime." },
          description: { type: "string" },
          location: { type: "string" },
          attendees: { type: "array", items: { type: "string" } },
        },
        required: ["event_id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({
    event_id,
    title,
    start,
    end,
    description,
    location,
    attendees,
  }: {
    event_id: string;
    title?: string;
    start?: string;
    end?: string;
    description?: string;
    location?: string;
    attendees?: string[];
  }, ctx) => {
    const patch: Record<string, unknown> = {};
    if (title !== undefined) patch.summary = title;
    if (description !== undefined) patch.description = description;
    if (location !== undefined) patch.location = location;
    if (start !== undefined) patch.start = { dateTime: start };
    if (end !== undefined) patch.end = { dateTime: end };
    if (attendees !== undefined) patch.attendees = attendees.map((email) => ({ email }));
    if (Object.keys(patch).length === 0) {
      return { action: "noop", note: "No fields to update." };
    }
    const data = await gcalFetch(ctx.userId, `/calendars/primary/events/${encodeURIComponent(event_id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return { action: "updated", event: shapeEvent(data) };
  },
};

export const deleteEvent: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "delete_event",
      description:
        "Delete a Google Calendar event. TWO-STEP: first call WITHOUT confirm=true to fetch the event details and surface them to Jason for confirmation. Only call again with confirm=true after Jason explicitly says yes/confirms in chat.",
      parameters: {
        type: "object",
        properties: {
          event_id: { type: "string", description: "The Google Calendar event id to delete." },
          confirm: {
            type: "boolean",
            description: "Set to true ONLY after Jason has explicitly confirmed the deletion in chat.",
          },
        },
        required: ["event_id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ event_id, confirm }: { event_id: string; confirm?: boolean }, ctx) => {
    if (!confirm) {
      const data = await gcalFetch(ctx.userId, `/calendars/primary/events/${encodeURIComponent(event_id)}`);
      return {
        action: "confirmation_required",
        event: shapeEvent(data),
        instructions:
          "Show these event details to Jason and ask him to confirm deletion. Only call delete_event again with confirm=true after he says yes.",
      };
    }
    await gcalFetch(ctx.userId, `/calendars/primary/events/${encodeURIComponent(event_id)}`, { method: "DELETE" });
    return { action: "deleted", event_id };
  },
};

export const calendarTools: ToolDefinition[] = [listEvents, createEvent, updateEvent, deleteEvent];
