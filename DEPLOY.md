# Going live: database, hosting and sync

About 20 minutes, three free accounts, no card needed. When you are done:

- the site is on the internet behind your two logins,
- photos, videos and everything else live in your own database,
- what one of you adds appears on the other's screen within a second or two,
- pushing a change to GitHub updates the live site by itself.

Limits below were checked on 10 December 2026. Free plans change, so look at
the linked pages before relying on a number.

## What is connected to what

```
 your phones and laptops
        │  (the site: static files)
        ▼
   Vercel  ◄──── builds on every push ──── GitHub (private repository)
        │
        │  from the browser, signed in
        ▼
   Supabase ── Postgres: trips, cities, flights, stays, places, chats, settings
            ── Storage: photos and videos (private bucket, signed links)
            ── Realtime: tells the other browser when something changes

   Also from the browser, no account or key:
   Open-Meteo (weather, city search) · OpenStreetMap Nominatim (finding places)
   Wikipedia and Wikimedia Commons (pictures of places) · OpenFreeMap (street maps)
```

## Step 1. The database (Supabase)

Follow "Make it yours → 1. Create the Supabase project" in `README.md`.
The short version: create a project, paste `supabase/schema.sql` into the SQL
editor with your two emails, add the two users, switch sign-ups off, copy the
project URL and the publishable key.

The same script now also records file sizes and switches on live sync
(section 5). If your project already exists, run the script again; it keeps
your data.

## Step 2. The code on GitHub

1. Create a **private** repository on github.com (for example `saura-sabrina-site`).
2. In this folder:

   ```bash
   git init
   git add .
   git commit -m "Our site"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/saura-sabrina-site.git
   git push -u origin main
   ```

`.env.local` is ignored by git, so your keys do not go into the repository.
Every push runs `.github/workflows/check.yml`, which confirms the site builds.

## Step 3. Hosting that follows the repository (Vercel)

1. On vercel.com sign in with GitHub, choose **Add New → Project** and import
   the repository. Vercel recognises Vite (build `npm run build`, output `dist`).
2. Under **Environment Variables** add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` (and any optional ones from `.env.example`).
3. Deploy. You get an address like `saura-sabrina-site.vercel.app`; add your
   own domain under **Settings → Domains** if you have one.

From now on **every push to `main` rebuilds and publishes the site** in about
a minute, and every other branch gets its own preview address. Changing an
environment variable needs a redeploy to take effect.

Netlify and Cloudflare Pages work the same way (build `npm run build`, publish
`dist`, same variables) if you prefer either.

## Step 4. Check it

Sign in on the live site, open **Settings** (the gear) and scroll to
**Connections**:

- "Database and sign-in" and "Live sync between you two" should be green.
- "Check now" asks the weather, search, picture and map services for a tiny
  answer from your device and shows which ones respond.

Then open the site on two devices, add a place on one, and watch it appear on
the other.

## How the two of you stay in sync

- **Data.** There is one copy of everything, in Supabase. Both of you read and
  write that copy, so there is nothing to merge. Realtime tells the other
  browser to fetch again when a row changes; a tab that was in the background
  catches up when you come back to it.
- **Two people editing the same trip at the same moment.** A trip is saved
  whole, so the later save wins for that trip. Photos, chats and settings are
  separate rows and do not collide with it.
- **Code.** GitHub holds the code; the host rebuilds from it. Either of you can
  push.

## What is free, and where the edges are

| Part | Provider | Free allowance | The edge you may hit |
|---|---|---|---|
| Database, sign-in, sync | Supabase Free | 500 MB database, 50,000 monthly users, Realtime included | The project pauses after a week with no activity; un-pause it in the dashboard. Using the site queries the database, which is activity. |
| Photos and videos | Supabase Storage | 1 GB in total, 50 MB per file, 5 GB of downloads a month | Video. Photos are shrunk before upload (typically well under 1 MB each, so 1 GB holds on the order of a thousand or more); one 50 MB video takes 5% of the space. |
| Hosting | Vercel Hobby | 100 GB of traffic a month, personal non-commercial use | None for two people. |
| Weather, city search | Open-Meteo | 10,000 calls a day, non-commercial, no key | None for two people. |
| Finding places | OpenStreetMap Nominatim | No key, one search a second | Do not automate bulk searches against it. |
| Pictures of places | Wikipedia, Wikimedia Commons | No key | Not every place has a picture; use your own photo. |
| Street maps | OpenFreeMap | No key, no request limit, run on donations | No uptime promise. The sketch map still works when it is down. |
| Extra pictures (optional) | Pexels | Free key, 200 requests an hour, 20,000 a month | Credit is shown on the picture. |

Sources: supabase.com/pricing and supabase.com/docs/guides/storage/uploads/file-limits,
vercel.com/docs/plans/hobby, open-meteo.com/en/terms, openfreemap.org,
help.pexels.com (API limits).

### When the free storage fills up

Settings → Connections shows how much of the 1 GB is used. When it gets close:

1. Trim videos before uploading (a minute of 1080p phone video is often 60 to 130 MB;
   a short clip exported at 720p is a small fraction of that).
2. Supabase Pro ($25 a month) raises storage to 100 GB and removes the pause.
   Set `VITE_STORAGE_LIMIT_GB=100` and `VITE_MAX_UPLOAD_MB` to match.
3. Or keep long videos elsewhere (an unlisted YouTube or a shared album) and
   put the link in the trip's story.

## Optional upgrades that use a key

All are off until you add the variable in Vercel and redeploy.

- `VITE_PEXELS_KEY`: stock photos for places with no Wikipedia picture.
  Free at pexels.com/api.
- `VITE_MAP_STYLE`: a different look for the street map, for example a
  MapTiler or Stadia Maps style address with its key (check their current
  free tiers). Any MapLibre style works.

Keys with a `VITE_` name are built into the page, so treat them as public:
only use keys that are meant for browsers and that you can limit to your
domain or regenerate.
