# Juliet — Command Center

A small, calm, mobile-friendly dashboard for **vrl-juliet**. Vite + React + Tailwind,
talking directly to Supabase with the **anon key + Supabase Auth** (email/password).
All data is scoped to the signed-in user by **Row Level Security** — the browser only
ever holds the public anon key.

## Pages

- `/login` — email/password sign in / sign up.
- `/today` — four live sections reading your data under RLS:
  - **Decisions** (`status = 'pending'`) — Approve → `approved` + `resolved_at`, Decline → `declined`. Realtime: cards vanish the moment they're resolved (here, another tab, or the agent).
  - **Notifications** — mark-read (with a show/hide-read toggle).
  - **New Opportunities** (`status = 'new'`) — filter by closing window (≤30/60/90 days / all), with a "closes in N days" badge.
  - **Recent Calls** — the latest `call_logs`.

## Local dev

```bash
cd juliet-web
cp .env.example .env.local          # then paste your anon key (see below)
npm install
npm run dev                         # http://localhost:5173
```

Get the anon key: **Supabase dashboard → vrl-juliet → Project Settings → API keys → `anon` `public`.**
Put it in `.env.local`:

```
VITE_SUPABASE_URL=https://icrlkjflpvtxqscqryts.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...   # the anon PUBLIC key, NOT service_role
```

> First time: on `/login`, hit **Sign up** and create your account with your real email.
> That gives you an auth user. Then run the repoint step below so the agent and this UI
> share one data scope.

## One-time: point the agent + UI at the same user

The seed data and everything the agent has written are owned by a seeded test user.
After you've signed up once here, repoint it all to **you** (run from the agent repo root,
`juliet-strands/`):

```bash
# dry run — shows what would move, changes nothing
npx tsx --env-file=.env scripts/repoint-owner.ts --email you@vectorresearchlabs.com

# apply — transactional; also rewrites JULIET_USER_ID in .env and adds you to the workspace
npx tsx --env-file=.env scripts/repoint-owner.ts --email you@vectorresearchlabs.com --apply
```

Nothing is ever deleted. It only re-owns `owner_user_id` / `user_id` rows and ensures
your workspace membership (so `opportunities` are visible to you).

## Deploy (free tier)

Build output is a static SPA in `dist/`. SPA deep-link rewrites are already configured
(`public/_redirects` for Cloudflare, `vercel.json` for Vercel).

Set these env vars in the host (both are safe to expose — the anon key is a public key):

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://icrlkjflpvtxqscqryts.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | your anon public key |

### Cloudflare Pages

1. Push this repo to GitHub.
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
3. Pick the repo. **Root directory / build path:** `juliet-web` (if it lives inside the agent repo).
4. Framework preset: **Vite**. Build command `npm run build`, output dir `dist`.
5. **Settings → Environment variables** → add the two vars above (Production + Preview).
6. Deploy. `_redirects` handles SPA routing automatically.

### Vercel

1. Push to GitHub.
2. Vercel → **Add New → Project** → import the repo.
3. **Root Directory:** `juliet-web`. Framework auto-detects **Vite** (build `npm run build`, output `dist`).
4. **Environment Variables** → add the two vars above.
5. Deploy. `vercel.json` handles SPA routing.

### Supabase Auth redirect

In Supabase → **Authentication → URL Configuration**, add your deployed origin (e.g.
`https://juliet-web.pages.dev`) to **Site URL / Redirect URLs** so email confirmation
links return to the app. For local dev, `http://localhost:5173` is already allowed by default.

## Notes

- The database changes this app relies on (table grants, the `notifications` UPDATE
  policy, the `opportunities` member-read policy, and realtime on `decisions`) are in
  `../supabase/004_command_center.sql` — already applied to vrl-juliet.
- If email confirmation is **on** for the project, sign-up asks you to confirm before the
  first sign-in. To skip that for a solo test, turn off "Confirm email" in
  **Authentication → Providers → Email**.
