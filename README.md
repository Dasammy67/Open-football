# Touchline — Tactical Football Manager

A responsive React and TypeScript club-management game scaffold. Real accounts and club data use Supabase. The PixiJS match preview is deliberately isolated and available only in development; its named players are fictional test fixtures and its results are never saved as competitive matches.

## Requirements

- Node.js 20 or newer and npm
- A Supabase project
- A Vercel account for deployment (optional during local development)

## Local setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create a Supabase project. In the Supabase SQL Editor, run the files in `supabase/migrations` in timestamp order (or apply all migrations with the Supabase CLI).
3. Copy `.env.example` to `.env.local` and set:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-public-anon-key
   ```

   The anon key is intended for browser use and is protected by PostgreSQL RLS. Never place the service-role key in a `VITE_` variable or ship it to the browser.

4. Configure Supabase Authentication email confirmations and allowed redirect URLs for your local origin (usually `http://localhost:5173`) and production domain. Include the app root with the `?auth=password-recovery` query in the allowed redirects so reset links can return to the password update screen.
5. Start the app:

   ```sh
   npm run dev
   ```

   Without Supabase environment variables, the app displays setup guidance. In development only, it also offers an explicitly labelled standalone match preview with fictional fixtures.
6. Link the Supabase CLI to the project, apply migrations, and deploy the trusted matchmaking function:

   ```sh
   supabase link --project-ref your-project-ref
   supabase db push
   supabase functions deploy matchmake
   ```

   The deployed Edge Function uses Supabase's server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment values. Do not copy the service-role key into `.env.local`, Vercel browser variables, or any `VITE_` variable.

## Checks

```sh
npm test
npm run build
```

The simulation engine is plain TypeScript with deterministic seeded events, so the engine tests do not require a browser or Supabase project.

## Supabase and data security

- Registration collects a club name, email, and password through Supabase Auth. A database trigger provisions the user's private club, owner membership, profile, and initial tactics atomically from the signup metadata; existing accounts without a club are provisioned by the onboarding migration.
- New accounts enter the dashboard as soon as Supabase establishes a session. If email confirmation is enabled, users confirm their email first and then sign in. Password reset uses Supabase's recovery email and requires an allowed redirect URL.
- Club creation for accounts that still need onboarding is performed by a database function that creates the club, owner membership, and initial tactics in one transaction.
- Player recruitment is generated and charged inside a database function; each signing costs 75,000 club credits and squads are capped at 25. Browsers cannot directly insert or modify player attributes or ratings.
- Player records include age, nationality, ten outfield attributes, and dedicated goalkeeper attributes. Ratings use position-specific weights mirrored in TypeScript and the database trigger. Generated club players are fictional; no third-party player database is scraped or redistributed.
- Player reads, recruitment, and lineup persistence sit behind a typed player-data service contract, with Supabase as the current adapter. A saved matchday squad contains eleven players that match the club formation and up to seven substitutes; an owner-scoped database function validates the selection before saving.
- The tactical board supports 4-3-3, 4-4-2, 4-2-3-1, 3-5-2, and 5-3-2. Managers can drag players into role slots (or select and tap on touchscreens); both the client and database validate that each player is in a compatible position before the formation and lineup are saved together.
- Attacking and defensive mentality, pressing, defensive line, passing style, tempo, width, and counterattacking are persisted as club tactics. These settings affect movement, defensive positioning and challenges, pass selection and accuracy, stamina use, and transition speed in the autonomous simulation.
- The match engine is independent of React and rendering: each seeded 90-minute run resolves formation-based movement, possession, passing, dribbling, tackles, interceptions, shots, goalkeeper saves, fatigue, and position-compatible substitutions. Replaying a seed with the same team snapshots and tactics produces the same event sequence and result.
- Every simulation event includes its minute, acting player and team IDs/names, optional target player, action, outcome, action metrics, and cumulative score, possession, and team-stat snapshots. Official match events and their structured data are persisted by the trusted matchmaking workflow.
- Table access is protected by RLS. Club, profile, roster, and tactics queries are scoped to the signed-in user or their club membership. Player data is shown to other managers only while a transfer listing exists.
- Transfers use a database function that locks the listing, validates membership and funds, moves the player, and settles both club balances atomically.
- Completed official matches award 100 persisted experience points to each participating club through a database trigger; every 1,000 XP advances the displayed club level. Existing match history is used to initialize progression when the migration is applied.
- The browser receives only the Supabase URL and public anon key. Server-only service credentials must never be embedded in the frontend.

## Vercel deployment

Import the project into Vercel with the Vite framework preset and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as project environment variables for the required deployment environments. Apply all migrations to the linked Supabase project, configure Supabase Auth redirect URLs for the deployed domain (including `/?auth=password-recovery`), then deploy. Rebuild after changing environment variables.

## Current feature boundaries

- Authentication, single-club onboarding, club profile settings, squad/player records, saved lineups and substitutes, tactical settings, transfer listings and database-settled purchases, persisted matchmaking queue requests, competition registration, and match-history reads use Supabase.
- The dashboard derives club and starting-squad ratings from registered player ratings, displays persisted club experience and balance, and summarizes saved results, queued/live fixtures, and the club's actual tournament-entry statuses. Empty sections remain empty rather than showing fabricated records.
- Matchmaking queue entries are persisted. The `matchmake` Supabase Edge Function validates the caller, pairs eligible clubs with a row-locked database function, uses each club's saved starting XI and substitutes (or a formation-compatible rating-based selection if none was saved), and atomically stores the official result, commentary, and replay frames. It simulates the saved formation slots and every tactical instruction, and makes up to five autonomous, position-matched substitutions when players become fatigued.
- History and competition screens show only persisted database records. They remain empty until trusted backend workflows or authorized competition administrators create those records.
- The circular PixiJS development preview uses explicitly labelled fictional fixtures. Competitive matches are simulated by the trusted Edge Function and the client renders saved server-generated match frames and named-player commentary for replay.
