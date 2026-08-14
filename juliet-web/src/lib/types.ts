// Row shapes for the tables the Command Center reads. These mirror the vrl-juliet
// schema (public.decisions / notifications / opportunities / call_logs).

export type Decision = {
  id: string;
  summary: string;
  options: string[] | null;
  context: string | null;
  urgency: "low" | "normal" | "high";
  status: "pending" | "approved" | "declined" | "resolved";
  created_at: string;
  resolved_at: string | null;
};

export type Notification = {
  id: string;
  title: string;
  body: string;
  urgency: "low" | "normal" | "high";
  channel: "auto" | "sms" | "push" | "email";
  status: string;
  read_at: string | null;
  created_at: string;
};

export type Opportunity = {
  id: string;
  source: "sam" | "sbir" | "grants";
  title: string;
  agency: string | null;
  url: string | null;
  close_date: string | null; // YYYY-MM-DD
  set_aside: string | null;
  naics: string | null;
  summary: string | null;
  fit_score: number | null;
  status: "new" | "reviewing" | "pursuing" | "passed";
  created_at: string;
};

export type ReadinessFlag = {
  id: string;
  athlete_name: string;
  team_id: string | null;
  metric: string | null;
  level: "green" | "amber" | "red";
  driver: string | null;
  recommendation: string | null;
  status: "open" | "acknowledged" | "escalated" | "unacknowledged" | "closed";
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
};

export type CallLog = {
  id: string;
  to_number: string;
  audience: "teammate" | "approved_callback" | "customer" | null;
  task: string;
  status: string | null;
  result: unknown;
  calle_call_id: string | null;
  created_at: string;
};
