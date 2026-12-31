# Mathnasium Live

A live dashboard for your Mathnasium centers, powered by your Radius
(radius.mathnasium.com) login. It shows, for every center you have access to:

- **Live counter** - how many students are checked in right now, per center
- **Staff on duty** - employees currently checked in
- **Visits today** - unique students who attended today, per center
- **In the centers right now** - who's in, when they arrived, time in session
- **Roster** - every student with enrollment type, sessions left, last activity
- **Trends** - daily visits and busiest hours (the app records its own history
  while it runs, since Radius only exposes the live check-in state)

The front page always leads with the **center overview** (defaults to **All
centers**; use the top filter to focus one center):

- **Enrolled / Active / On-hold** counts (from Radius's enrollment and
  holds reports, so every student with a live membership is counted),
  **attendance today** with the typical count for that weekday, and
  **average length of stay** (a running average since sign-up)
- **Attending less than usual** - enrolled students whose gap since their last
  visit is longer than the center's average, so you can follow up
- **Needs attention** - three queues with counts: *Running out* (enrolled
  students with 2 or fewer sessions left on their plan - packages first),
  *On hold* (longest holds first, from Radius's Holds report; 30+ days is
  flagged), and *Attendance dropped* (longer since their last visit than the
  center's average). This is the "who do I talk to at pickup" list.
- **Expected monthly revenue**, per center and overall, from Radius's
  enrollment report, plus **expiring memberships** (a fourth Needs attention
  tab: everything ending within 30 days, auto-renewing plans marked).
- **Enrollment pipeline** - new leads, opportunities in progress (with how
  many have sat open 14+ days), enrollments closed this month and last, and
  the recurring revenue those added. In the all-centers view, a per-center
  table.
- **Is today normal?** - every center card and the Visits today tile show
  the typical count for this weekday (average of the last 8 weeks) and the
  difference; the Active tile shows visits per active student per week.
- **Staffing light** - a green / amber / red students-per-instructor pill on
  each center card (4:1 or better is green, over 6:1 or nobody on the floor
  is red) and minutes understaffed today.
- **Instructor hours** - hours per instructor over the last 7 days, from
  employee check-ins.
- **Staffing coverage today** - per center, students on the floor through
  the day with the instructor count over it and red bands where the ratio
  went bad.
- **Busiest hours by weekday** - a heatmap of average arrivals per hour for
  each weekday, built from the trend history, for planning schedules.
- **New enrollments by month** - the last 12 months, with the amount
  collected at sign-up, and the parent-referral share of opportunities.
- **Weekly digest** - the "Weekly digest" button opens one page with every
  center's week; with Resend configured (see below) it is emailed every
  Monday morning.
- **CSV export** of any Needs attention list, and **add to home screen** on
  a phone so it opens like an app.
- **A map of where students come from** - a red
  **M** node for each center (its storefront when OpenStreetMap knows it,
  otherwise its town, drawn dashed), blue school nodes with the student count
  printed inside (three sizes; the top 3 wear medal rings), and flat yellow
  neighborhood discs labelled with the ZIP and count. Zoomed out you see only
  the centers; click an M to zoom into it. The map uses only **public
  places** (center, school and ZIP-area locations); individual student home
  addresses are never plotted, geocoded, or sent anywhere. Schools whose name
  search lands far from the center's students are left off the map (they
  stay in the leaderboard).

Everything auto-refreshes.

## The console

The interface is built as an instrument of record rather than a consumer app:
flat surfaces, hairline rules, two type weights, and tabular figures wherever
a number appears, so columns line up and the eye can scan them. Colour is a
signal and not a surface - the layout is carried by greys, and Mathnasium red
is spent only on the wordmark, the active section marker, and a value that has
crossed a threshold. Every colour was checked for contrast against the surface
it sits on, and the status set for red-green colour blindness; because amber
cannot be told from red at any usable lightness, every status also carries a
word rather than relying on hue.

There are three sections, not five:

- **Today** - a headline band stating in one sentence whether the roster grew
  or shrank, five figures (active students, joined/left this month, visits
  today against a typical same weekday, monthly recurring revenue, and the
  dollars expiring within 30 days), the needs-attention queue, and a center
  scoreboard sorted worst week-over-week first, so the center in trouble is
  the top row. Click any row to scope the whole console to that center.
- **Growth** - joined against left each month with the net line over it, the
  median length of stay, daily visits, and arrivals by weekday and hour.
- **Centers** - catchment map and the enrollment pipeline.

Student lookup is a search box in the top bar rather than a section of its
own. Light and dark themes are both included.

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
cp .env.example .env     # then edit .env with your Radius username/password
npm start
```

Open http://127.0.0.1:5014 in your browser.

Want to see it without credentials? `npm run mock` starts it with demo data.

## How it works

The server logs into Radius exactly like the browser does (login form +
session cookie) and polls two JSON endpoints per center about once a minute:

- `/Attendance/StudentAttendances_Read?centerId=…` - student check-in state
- `/EmployeeAttendance/EmployeeAttendances_Read?centerId=…` - staff check-in state

The list of centers comes from your account automatically. Because Radius
only reports the *current* state, the app writes daily rollups (visits, peak
concurrency, arrivals per hour) to `data/history.json` - the trend charts
get richer the longer the app runs. Keep it running on a machine that's on
during center hours (a spare laptop, a mini PC, etc.) for best history.

## Put it online with Vercel (free)

Running on [Vercel](https://vercel.com) means the dashboard lives at a URL
you can open from any phone or laptop, with nothing to keep running at home.

1. Sign in to Vercel with your GitHub account → **Add New… → Project** →
   import this repository (pick the branch this code is on if asked).
   Framework preset: **Other**. Deploy - no settings needed.
2. Open the URL. The dashboard password is **1234** (see below to change it).
3. The page then asks for your **Radius username and password** - the same
   login you use at radius.mathnasium.com. It's checked against Radius,
   remembered in that browser only, and your real centers appear. (On a new
   phone/browser you enter it once again.)

Optional extras, via **Settings → Environment Variables** in Vercel (each
takes effect after a redeploy: Deployments → ⋯ on the latest → Redeploy):

- `DASHBOARD_PASSWORD` - change the viewer password from the default
  **1234**. The page is on a public URL and shows student names, so pick
  something harder to guess.
- `RADIUS_USERNAME` / `RADIUS_PASSWORD` - store the Radius login on the
  server instead of per-browser; nobody has to type it into the page, and
  the daily history cron can record days even when nobody views.
- **Storage → Create Database → Upstash Redis** (free) - keeps trend
  history across redeploys and restarts. The typical-day baselines,
  week-over-week numbers and instructor hours all read from this history,
  so it matters more now.
- `SESSION_SECRET` - a long random string. It signs login cookies and
  encrypts any Radius login typed into the page. Set it once; changing it
  logs everyone out.
- `RESEND_API_KEY` + `DIGEST_TO` (and optionally `DIGEST_FROM`,
  `DASHBOARD_URL`) - emails the weekly digest every Monday at 13:00 UTC via
  [Resend](https://resend.com) (free tier). Set `CRON_SECRET` too so only
  Vercel's cron can trigger it.

How the Vercel version differs from running locally:

- There is no background poller. Data is fetched from Radius when someone
  views the dashboard (shared/cached for ~25 s across viewers).
- Daily history (visits, peak, busiest hours) is reconstructed from Radius's
  own arrival/departure times, so a single evening view captures the whole
  day - and a built-in daily cron (04:30 UTC, after all centers close)
  records each day even if nobody looked.
- Without Upstash Redis, history is kept in memory only and fades on
  redeploys/cold starts; "today" always works regardless.

## Health and access

- `GET /api/health` reports sync state (`ok`, last successful Radius sync,
  consecutive failures) - point an uptime monitor at it. The dashboard shows
  a red banner if two syncs in a row fail and an amber one if data is stale.
- Logins are rate-limited: 8 wrong passwords from one address locks it out
  for 15 minutes. With Upstash configured the counter is shared across all
  serverless instances (without it, each instance counts separately).
- The login cookie carries its own timestamp, expires after 30 days, and is
  invalidated the moment you change `DASHBOARD_PASSWORD`.
- A Radius login entered in the page is stored **encrypted** (AES-256-GCM)
  in that browser's cookie, never in readable form. Set `SESSION_SECRET` to
  a long random string so the encryption key does not depend on the
  dashboard password.
- On Vercel, while the default password (1234) is in use the dashboard
  shows a persistent warning. It lists student names - set a real
  `DASHBOARD_PASSWORD`.
- Neighborhood circles are only drawn for ZIPs with 5 or more students, so a
  small ZIP can never point at a single family.

## Good to know

- **Your password lives only in `.env`**, which is gitignored. The dashboard
  and its API never expose it.
- The app binds to `127.0.0.1` (your machine only) by default. The dashboard
  shows student names, so think twice before exposing it on a network -
  if you must, put it behind a reverse proxy with authentication.
- The account used here is a staff-level Radius profile. Besides check-in
  and roster data it can read the School, Holds and Enrollment reports and
  the Enrollment Opportunity dashboard, which is where the revenue, expiring
  and pipeline numbers come from. Invoices and payments are not visible to
  it.
- The joined/left figures are derived, because Radius has no churn report:
  each student's first enrollment start counts as their join, and their last
  enrollment end counts as their departure once nothing is live. The model
  cross-checks itself - students who ever joined, minus students who ever
  left, equals the roster Radius reports today - and that identity is
  covered by a test.
- If Radius changes its login flow or endpoints, `src/radiusClient.js` is
  the only file that talks to it.

## Running the tests

```bash
npm test
```

Covers the logic where a silent mistake would surface as a wrong number:
attendance-time parsing, peak concurrency, the staffing thresholds and
understaffed-minute sweep, history merging, the weekday baselines, hold-date
selection, and the auth/credential crypto. No dependencies - it uses Node's
built-in test runner.

## Configuration

All optional, via `.env` (see `.env.example`): `PORT`, `HOST`,
`POLL_SECONDS`, and `CENTER_TZ` to override a center's timezone for the
"today" boundary and hour buckets.
