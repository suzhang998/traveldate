# Going live: database, hosting and sync

About 20 minutes, two free accounts (GitHub and Supabase), no card needed. When you are done:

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
   GitHub Pages  ◄── built by GitHub Actions on every push ── GitHub repository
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

Everything in this folder goes into your repository (this copy is set up for
`suzhang998/traveldate`), folders included: `src`, `public`, `supabase` and
`.github` as well as the loose files.

- **In the browser:** open the repository, choose **Add file → Upload files**,
  then in File Explorer select everything inside this folder (Ctrl+A) and
  **drag** it onto the page. Dragging is what brings the folders along; the
  "choose your files" picker skips them.
- **With git:** clone the repository, copy everything in, commit and push.

`.env.production` holds the project URL and the publishable key, which are
public by design. Nothing secret belongs in the repository.

## Step 3. Hosting: GitHub Pages

1. In the repository open **Settings → Pages** and under "Build and
   deployment" set **Source** to **GitHub Actions**. Do this once.
2. Push (or upload) to `main`. The workflow in `.github/workflows/deploy.yml`
   builds the site and publishes it; watch it under the **Actions** tab.
3. The site is at `https://suzhang998.github.io/traveldate/`.

From now on **every push to `main` rebuilds and publishes the site** in a
minute or two. GitHub Pages is free for public repositories; a private
repository needs a paid GitHub plan for Pages, or use Vercel instead (import
the repository there; it reads the same `.env.production`).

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
- **Code.** GitHub holds the code and rebuilds the site from it on every push.

## What is free, and where the edges are

| Part | Provider | Free allowance | The edge you may hit |
|---|---|---|---|
| Database, sign-in, sync | Supabase Free | 500 MB database, 50,000 monthly users, Realtime included | The project pauses after a week with no activity; un-pause it in the dashboard. Using the site queries the database, which is activity. |
| Photos and videos | Supabase Storage | 1 GB in total, 50 MB per file, 5 GB of downloads a month | Video. Photos are shrunk before upload (typically well under 1 MB each, so 1 GB holds on the order of a thousand or more); one 50 MB video takes 5% of the space. |
| Hosting | GitHub Pages | Free for public repositories | The code is public (the data is not). |
| Weather, city search | Open-Meteo | 10,000 calls a day, non-commercial, no key | None for two people. |
| Finding places | OpenStreetMap Nominatim | No key, one search a second | Do not automate bulk searches against it. |
| Pictures of places | Wikipedia, Wikimedia Commons | No key | Not every place has a picture; use your own photo. |
| Street maps | OpenFreeMap | No key, no request limit, run on donations | No uptime promise. The sketch map still works when it is down. |
| Extra pictures (optional) | Pexels | Free key, 200 requests an hour, 20,000 a month | Credit is shown on the picture. |

Sources: supabase.com/pricing and supabase.com/docs/guides/storage/uploads/file-limits,
docs.github.com (GitHub Pages), open-meteo.com/en/terms, openfreemap.org,
help.pexels.com (API limits).

### When the free storage fills up

Settings → Connections shows how much of the 1 GB is used. When it gets close:

1. Trim videos before uploading (a minute of 1080p phone video is often 60 to 130 MB;
   a short clip exported at 720p is a small fraction of that).
2. Supabase Pro ($25 a month) raises storage to 100 GB and removes the pause.
   Set `VITE_STORAGE_LIMIT_GB=100` and `VITE_MAX_UPLOAD_MB` to match.
3. Or keep long videos elsewhere (an unlisted YouTube or a shared album) and
   put the link in the trip's story.

## Hotel pictures from Google Places (optional)

About 10 minutes. Google needs a billing account with a card on it, but each
Places service has its own free monthly allowance (1,000 photo requests a
month when this was written, and at least as many of the searches that find
the hotel) and a two-person site uses a few dozen. Step 5 puts a hard ceiling on it so it cannot go over.

1. Go to console.cloud.google.com, sign in, and create a project (any name).
2. Open **Billing** and link a billing account to the project. Google asks
   for a card; nothing is charged inside the free allowance.
3. Open **APIs & Services → Library**, search for **Places API (New)** and
   press **Enable**. It must be the one with "(New)" in its name.
4. Open **APIs & Services → Credentials → Create credentials → API key**.
   Then edit the key:
   - **Application restrictions → Websites**, and add your site's addresses,
     each ending in `/*`: `https://suzhang998.github.io/*`, plus your
     Vercel or own-domain address if you use one, plus
     `http://localhost:5173/*` if you run it on your computer.
   - **API restrictions → Restrict key → Places API (New)**.
5. Put a ceiling on use: **APIs & Services → Places API (New) → Quotas**, and
   lower the per-day limits for "SearchTextRequest" and "GetPhotoMediaRequest"
   to something like 100. Beyond that Google refuses requests instead of
   billing you.
6. Add the key to `.env.production` in the repository as a new line
   `VITE_GOOGLE_MAPS_KEY=your-key` and commit. The site rebuilds itself.

The key is visible in the page's code, which is normal for a browser key: the
website restriction in step 4 is what stops anyone else using it.

What you get: a stay whose name is a hotel ("Fairmont Le Château Frontenac")
shows Google's first photo of it, with the photographer credited and a link to
the place on Google Maps. A stay named by its street address, or a private
rental, still has no picture to find; pick your own photo in the stay's form.
Settings → Connections shows whether the key is set.

## The planning assistant (Gemini, optional)

"Use AI to plan" in the Planner is a chat that asks what you want, proposes
cities, nights and places by day, and turns the result into a trip. It runs on
Google's Gemini API free tier, called from your browser.

1. **Make room for shared settings in Supabase (once).** In the Supabase
   dashboard open **SQL Editor → New query**, paste this, and press **Run**.
   It is safe to run again. (It is also section 6 of `supabase/schema.sql`.)

   ```sql
   create table if not exists public.shared_config (
     name text primary key,
     value jsonb,
     updated_at timestamptz not null default now()
   );
   alter table public.shared_config enable row level security;
   grant select, insert, update, delete on public.shared_config to authenticated;
   revoke all on public.shared_config from anon;
   drop policy if exists "members only" on public.shared_config;
   create policy "members only" on public.shared_config for all to authenticated
     using (public.is_member()) with check (public.is_member());
   notify pgrst, 'reload schema';
   ```

2. Go to aistudio.google.com, sign in, and choose **Get API key → Create API
   key**. Let it create a **new project** for the key rather than reusing the
   project that holds your Maps key (see the warning below).
3. On the live site, open **Settings → Planning assistant**, paste the key
   and press **Save the key**. It checks the key and tells you which model it
   will use.
4. Open **Planner → Use AI to plan**, fill in your three travel preferences,
   and start chatting. The assistant proposes the trip in words; when you
   say yes, it is written out and added to your trips.

**One of you pastes the key once and it works for both of you**, on every
device you sign in on. The key and the three travel preferences are kept in
the `shared_config` table of your own Supabase database. The same members-only
rule as the rest of your data protects it: only your two sign-ins can read or
change it, and it is left out of live sync. Each browser also keeps a copy so
the chat starts quickly. Removing the key in Settings removes it for both.

If you skip step 1, everything still works, but the key and preferences stay
on the device where they were typed, and Settings says so.

**Do not add the Gemini key to `.env.production` or any file in the
repository.** Unlike the Maps key, a Gemini key is a password: anything in a
public repository or built into the page can be copied, and Google blocks
Gemini keys it finds published. The database is different: it is private to
your two accounts.

**Keep the Maps key and the Gemini key apart.** A Google API key that is not
restricted to specific APIs can call every API enabled in its project. If the
Gemini API is enabled in the same project as the Maps key that sits publicly
in `.env.production`, that public key could be used for Gemini too. Two things
prevent it, and it is worth doing both: restrict the Maps key to **Places API
(New)** only, and create the Gemini key in a different project.

If the chat says **error 402**, the key's Google project is linked to a
prepaid billing account that has no credit, so it is not on the free tier.
This happens when the Gemini key is created in the same project as the Maps
key, because the Places API needs billing switched on. Create a new key in a
new project with no billing account (AI Studio → Get API key → Create API key
→ Create project) and replace the key in Settings.

What to know about the free tier: the limits are per key and are shown in AI
Studio; when they run out the chat says so and works again after the limit
resets. On the free tier Google may use what you send to improve its
products. The chat is sent only what you type, your three preferences, and
the names, dates and cities of your upcoming trips (so it can avoid clashes).
Keep booking references and personal details out of it.

## The journal

The **Journal** page needs no setup of its own. Two things it shares with
the planning assistant:

- **Sharing entries between the two of you** uses the `shared_config` table
  from step 1 of the planning assistant above. If you have already run that
  SQL, there is nothing more to do. If you have not, entries still work but
  stay in the browser they were written in, and the Journal says so; run the
  SQL once and they are moved to the database the next time that browser
  opens the site.
- **Scan a written page** uses the same Gemini key (Settings → Planning
  assistant). The photo of the page is sent to Google to be read and is not
  stored by the site unless you tick "Keep this photo with the entry", which
  adds it to the trip's photos. On Gemini's free tier Google may use what
  you send to improve its products, so think twice before scanning a very
  private page; typing the entry sends nothing anywhere but your database.

Photos on journal pages are the trip's own photos, so they use the storage
you already have. Journal text is small: a thousand entries is a few
megabytes of the 500 MB database.

## Special today (optional keys)

The **Special today** page in the top bar shows the weather and public
holidays with no setup. Two free keys add the rest. Both are pasted in **Settings →
Special today**; with the shared-settings table from the section above in
place, one of you pastes each key and it works for both. Keep them out of the
repository's files.

**1. What is happening around you (fireworks, markets, special dinners).**
These are found by searching the web. Which route is used depends on your
keys, and the site picks the best one available:

- *Gemini searching Google.* Used when your Gemini key's plan includes
  search. A free-plan key usually cannot: Google returns an allowance of 0.
  A key on a paid plan can (the monthly API credits of a Google AI Pro or
  Ultra plan cover it: claim them in AI Studio and attach them to the key's
  project).
- *Tavily web search, read by Gemini.* The free route. Create an account at
  tavily.com (no card), copy the API key that starts with `tvly-`, and paste
  it as the **Web search key**. The free plan gives 1,000 searches a month;
  the page uses two per place per day. Tavily finds the pages and your
  free Gemini key reads them, so the Gemini key from the section above is
  still needed.
- *Neither.* The section shows "Usually special around now": what Gemini
  knows to recur in that town at this time of year, marked clearly as **not
  checked for today**, each with a link to check it.

Only the town, the date and your three travel preferences are sent.

**2. Tickets on sale for today (concerts, games, shows).**

1. Go to developer.ticketmaster.com and create a free account.
2. Open **My Apps**. An app is created for you; copy its **Consumer Key**.
3. Paste it as the **Ticketmaster key**.

The free allowance is 5,000 lookups a day; the page uses one each time
it opens.

"Use where I am now" asks the browser for your location. It is used only to
look up the nearest town, its weather, the country's holidays and nearby
events; it is not saved.

## Optional upgrades that use a key

All are off until you add the variable to `.env.production` and push.

- `VITE_PEXELS_KEY`: stock photos for places with no Wikipedia picture.
  Free at pexels.com/api.
- `VITE_MAP_STYLE`: a different look for the street map, for example a
  MapTiler or Stadia Maps style address with its key (check their current
  free tiers). Any MapLibre style works.

Keys with a `VITE_` name are built into the page, so treat them as public:
only use keys that are meant for browsers and that you can limit to your
domain or regenerate.
