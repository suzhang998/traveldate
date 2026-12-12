# Saura & Sabrina

A private, colorful travel dashboard for two: a map of everywhere you have
been, countdowns to the trips coming up, flights, hotels and places for every
trip, your photos and videos, the first messages you sent each other, and a
year in review you can play as story cards or as a short film.

- **Front end:** React + TypeScript + Vite (a static site, hostable anywhere)
- **Back end:** Supabase (sign-in, database, private file storage)
- **Maps:** D3 with Natural Earth country shapes, bundled; street maps by MapLibre with OpenFreeMap tiles (free, no key)
- **Free services it calls from the browser:** Open-Meteo (weather, city search), OpenStreetMap Nominatim (place search), Wikipedia and Wikimedia Commons (place pictures), OpenFreeMap (street maps)
- **Going live:** `DEPLOY.md` walks through database, hosting, sync and what each free plan allows

## Try it first (demo mode)

```bash
npm install
npm run dev
```

Open the address it prints. With no Supabase settings the site runs on sample
content, with no sign-in, and forgets changes on reload. That is the quickest
way to click through everything.

## Make it yours

### 1. Create the Supabase project

1. Create a project at supabase.com (the Free plan is enough to start).
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`,
   **change the two example emails near the top to your real ones**, and run it.
   This creates the tables, a private `media` bucket, and rules that only let
   those two emails read or write anything.
3. Open **Authentication → Users** and add two users with those same emails
   and a password each (tick auto-confirm so no email is needed).
4. In the Authentication sign-in settings, turn **off** "Allow new users to
   sign up". Nobody else can create an account after that.
5. From the project's API settings copy the **Project URL** and the
   **publishable key** (`sb_publishable_…`; on older projects it is called the
   anon key). Both are safe to ship in a web page. Never put the secret /
   service-role key in this project.

### 2. Run it locally against Supabase

```bash
cp .env.example .env.local   # then fill in the two values
npm run dev
```

You should get the sign-in page. Sign in, open **Settings** (the gear), and set
your names, the date you got together and your home base.

### 3. Put it online

This copy is set up for **GitHub Pages**: see `DEPLOY.md`, steps 2 and 3. The
Vercel route below also works.

#### Vercel instead

1. Push this folder to a **private** GitHub repository.
2. In Vercel choose **Add New → Project**, import the repository. It detects
   Vite on its own (build command `npm run build`, output `dist`).
3. Add the environment variables from `.env.example`
   (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) and deploy.
4. In the Vercel project open **Settings → Domains**, add your domain, and
   create the DNS record it shows you at your registrar.

Netlify and Cloudflare Pages work the same way: build `npm run build`, publish
`dist`, set the same two variables.

## How privacy works

- The page itself is public in the sense that anyone with the address sees the
  **sign-in form**. Nothing else is in the page: no photos, no messages.
- All data and files sit in Supabase behind row-level security. A request only
  succeeds if it comes from a signed-in user whose email is in the `members`
  table. Sign-ups are off, so there are only your two accounts.
- Photos and videos are in a **private** bucket. The site asks for short-lived
  signed links (one day) each time it loads.
- `robots.txt` and a `noindex` header ask search engines to stay away.

## Things worth knowing

- **Storage limits.** On Supabase's Free plan you get 1 GB of file storage and
  at most 50 MB per file, and a free project pauses after a week without use
  (you can resume it from the dashboard). To stretch the space, photos are
  resized in the browser to 2000 px on the long side before upload, with a
  640 px thumbnail; change `MAX_SIDE` in `src/lib/mediaFile.ts` if you want
  bigger. Videos are uploaded as they are, so trim or compress long clips. If
  you move to a paid plan, raise `VITE_MAX_UPLOAD_MB`.
- **Trips, past and planned.** A trip whose start date is in the future is
  "coming up": it gets a countdown on the dashboard, a striped country and a
  yellow pin on the map, and is left out of every counter until it starts.
- **Flights.** Add them on a trip's page. Each airport is found by typing a
  city ("Toronto"), an airport name ("Heathrow") or a three-letter code; a
  city's main airport is listed first. The search uses the built-in airport
  and city lists, so it works offline.
  About 3,700 airports are built in, which is how distances are worked out
  (straight-line, airport to airport). Times are local and typed by you;
  nothing is looked up from the airline.
- **Live sync.** With Supabase connected, what one of you adds or changes
  shows up for the other within a second or two, without reloading; a tab that
  was in the background catches up when you return to it. If two people save
  the same trip at the same moment, the later save wins for that trip.
- **Street maps.** A city's places map opens as a real, zoomable street map
  with numbered pins; a pin opens the place's name, note and a link to Google
  Maps. "Sketch map" switches to the drawn version, which also takes over if
  the map service can't be reached.
- **Places by day.** Each place can belong to a day of the trip. A city's
  places are then grouped under a date badge for each day, with an "Any day"
  group for the rest. Plans read from a PDF put each place under the day it
  was written under; choose or change the day in a place's form. Trips
  imported by an earlier version are regrouped by themselves.
- **Pins without typing.** Places that have no position yet (typed by name,
  or read from a PDF) are looked up on OpenStreetMap when you open the trip,
  about one a second, and their pins are saved. A place it can't find keeps
  "Not on the map yet"; use "Find on map" in its form. A generic name such as
  "Art Museum" can land on the wrong building, so check the pins once.
- **Backgrounds from the words.** A trip or celebration with no cover photo
  gets a drawn background chosen from its title and story: Christmas, New
  Year, snow, sea and sun, mountains, romance, birthday, food, music, city,
  autumn, spring or road trip, with a plain journey or celebration scene when
  no word matches. The trip form previews it as you type. The first matching
  word wins, title before story; the word lists are in `src/lib/themes.ts`.
  A cover photo replaces the drawing.
- **A picture for each stay.** A stay shows your own photo if you pick one in
  its form; otherwise a picture found by the hotel's name. A rental or a
  street address has no picture to find, so add your own.
- **Connections.** Settings ends with a Connections panel: database, live
  sync, storage used, and a "Check now" that tests each outside service from
  your device.
- **The Planner.** "Planner" in the top bar builds a trip quickly: pick the
  cities in order, set the nights, choose how you arrive at each, and
  "Create the plan" opens it as a normal trip. It can also start from a plan
  PDF and let you adjust cities, nights and the first day before saving;
  places and journeys read from the PDF move with the dates.
- **The day's brief.** While a trip is under way, the top of the dashboard
  has a short strip for today: the weather and any journeys, the two things
  worth knowing about what to wear, and "Don't forget". That last list is
  kept to what actually matters on the day, four lines at most: when to be at
  the airport, an early departure, a check-out or check-in, taking all your
  luggage when you change city, booking references, and food for a long
  ride. An ordinary day in one city says there is nothing special to
  remember. Before a trip the same strip previews its days. The rules are in
  `src/lib/advice.ts`.
- **Booking links in the Planner.** Under the plan you are building, a
  "Booking links" panel lists flight searches (once your home city is set in
  Settings), a stay in each city (Booking.com, Airbnb, Hotels.com, Google
  Hotels), the way between cities (Rome2rio, Google Maps transit, the
  national rail operator where there is one) and things to do, each opening
  the site with the plan's places and dates filled in. The link formats are
  in `src/lib/bookingLinks.ts`.
- **Still to book.** Every flight, stay and ride carries a yes or not-yet,
  asked in its form. Until someone answers, a booking reference or e-ticket
  number is taken as yes; a train, bus, ferry or flight without one as not
  yet; a metro ride or a drive as needing none. A place can be marked as
  needing a booking (a dinner table, a timed ticket). A trip's page lists
  only what is not booked yet, plus what has not been added at all (a city
  with no stay, a leg with no ride), each where it belongs: **Flights to
  book** at the top of the Flights section, and a short **To book in
  (city)** strip inside each city's card for that city's stay, ride in and
  places. Each line has **Book** (opens the sites for it), and either a tick
  that marks it booked or **Add**, which opens the form to add it. A strip
  is only there while it has something in it, and none are shown once the
  trip is over. A trip with no flights on it yet also lists the flights from
  home: one return ticket when the trip starts and ends in the same city,
  otherwise the flight there and the flight back separately, each with
  flight searches (Skyscanner, Trip.com, Google Flights, KAYAK). "Home" is
  the home base in Settings; the searches open with both airports and the
  trip's dates filled in when each city has one obvious airport, and
  otherwise Google Flights opens with the city names. Flights are not asked
  for when the trip is within about 150 km of home, when the first city
  already has a train, bus or drive into it, or (the flight there) once the
  trip has begun. Adding the flights under Flights takes them off the list. To set something back to "not yet", open its own form. On the
  dashboard, **Still to book** gathers the same items across the trips
  ahead, soonest first, in a list that scrolls. The rules are in
  `src/lib/bookings.ts`.
- **Where to book it.** Anything not booked yet comes with the sites to book
  it on, each with its own logo: Airbnb, Booking.com, Trip.com and Hotels.com
  for a stay; the country's rail company (VIA Rail in Canada, SNCF in
  France and so on) for a train; Busbud and FlixBus for a bus; Skyscanner,
  Trip.com and Google Flights for a flight; OpenTable or GetYourGuide for a
  place. On a trip's page and in the dashboard's **Still to book**, a
  **Book** button on the item opens them. Stay and flight links open with the city and
  dates filled in. Rail and bus companies use their own station codes, so
  those open the site and you pick the stations there; Rome2rio and Google
  Maps, listed alongside, do open with both cities filled in. A trip that
  still has things to book carries a tag such as "3 to book" in the Trips
  list. Each link is tinted with its company's colour, and the logo is
  the company's own, loaded from its site; if it cannot load, the company's
  initial is shown on that colour instead. Nothing is booked or shared from here. The links are built in
  `src/lib/bookingLinks.ts`.
- **Next city, then next trip.** The countdown card on the dashboard counts
  down to the next place you have not reached yet. While a trip with several
  cities is under way, that is the next city on the route (how you get there,
  where you stay, what is on the list), with the cities after it and the
  next trip listed underneath. Otherwise it is the next trip, with the days
  until each of its cities.
- **Special today.** Its own page in the top bar, for the day you are
  living. It works out where you are (the city of the trip you are
  on today, otherwise your home city, or the browser's location if you press
  "Use where I am now") and shows:
  - *Weather:* today's sky, high and low, rain chance, wind, a line on what
    to wear, and the next two days. From Open-Meteo, no key.
  - *Public holidays:* a banner if today is one there, and any in the coming
    week. From Nager.Date, no key.
  - *Happening around you:* fireworks, bonfires, markets, festivals, light
    shows, special dinners. No free database lists these, so they are
    searched for, once a day per place, by whichever route your keys allow:
    Gemini searching Google (needs a Gemini key whose plan includes search);
    otherwise a Tavily web search (free key, 1,000 searches a month) whose
    results the free Gemini model reads; otherwise "Usually special around
    now", what Gemini knows to recur there at this time of year, marked as
    not checked. Each find links to the page it came from, and on a trip day
    can be added to today's plan in one tap. Each card carries a picture: a
    photo of the place it happens at when one is found (Wikipedia, Wikimedia
    Commons or Pexels first, then Google Places if a Maps key is set), with
    its source shown, otherwise a drawn scene for that kind of event. It is
    a photo of the place, not of today's event. Searched answers can be wrong:
    check the source.
  - *Planned for today:* on a day of a trip, that day's journeys, check-out
    and check-in, and the places filed under the day, in order.
  - *The day on a map:* the planned stops as numbered pins with a dot that
    walks the route over and over, and the special finds as lettered square
    pins, so you can see what is near what. Finds are looked up on the map
    one at a time (OpenStreetMap's free search) and remembered for the day.
    A real street map on the live site, a sketch in the chat preview.
  - *Tickets on sale for today:* concerts, games and shows from Ticketmaster
    (free key).
  The Tavily and Ticketmaster keys are pasted in Settings → Special today and
  shared between the two of you through the database. The code is in
  `src/lib/around.ts`.
- **Boarding passes.** Each flight is a short pass: who, the airline and
  number, both airports with their times, the date, the booking reference
  and who it was booked with. The same flight taken by both of you (same
  number, airports and departure) is one pass with both names, not two.
  Seats, e-ticket numbers and the distance are behind **Details**, where
  each person's own record has its edit button.
- **Company logos.** Booking links, boarding passes, stays and rides show the
  company's own logo: Trip.com, Airbnb, Booking.com, the airline (from the
  flight number), VIA Rail and other operators. Flights and stays have a
  "Booked with" field, and a ticket PDF issued by a booking site fills it in.
  No logo is stored in this project: each one is the icon the company
  publishes for its own website, fetched by the browser from Google's icon
  service (DuckDuckGo's as a fallback). Only the company's web address is
  sent. Where no icon is found, the company's initial shows instead. Names
  and airline codes are matched in `src/lib/brands.ts`.
- **Use AI to plan.** The Planner has two ways to plan, one shown at a time:
  "Use AI to plan" and "Plan by hand". The AI side is a chat on Google's
  Gemini. Above it you fill in three travel preferences (what you love, your
  pace, anything to keep in mind). The assistant asks one thing at a time,
  offers quick replies to tap, then proposes the trip in words and asks for a
  yes. **Nothing is created before that yes.** After it, the plan is written
  out, shown as a card with the route map and each city's places by day, and
  added to your trips, with an "Undo" on the card. Ask for a change, confirm
  again, and the same trip is updated.
  - *Finalize.* Under the chat box, "Finalize and add to trips" does the
    same as saying yes, without waiting to be asked: it works out what the
    conversation settled and adds it.
  - *Adding to a trip you already have.* Ask about a day when you are
    already away ("what can we do on the 25th?") and the assistant suggests
    things for where you are that day, then offers to add them to that trip.
    On yes (or Finalize) the places go onto that trip under that day; nothing
    else on the trip is touched, and the card has an "Undo". Places already
    on the trip, or in a city the trip does not visit, are left out and
    listed.
  - *Clashes.* The assistant is told your upcoming trips (names, dates,
    cities) so it plans around them, and the site checks the finished plan
    itself: if the dates overlap a trip you already have, it is not added
    until you change the first day, add it as a separate trip, or (when it
    is to the same cities) add its places to the existing trip instead.
  - *Speed.* The conversation runs on the lightest model the key offers
    (Flash-Lite) with thinking turned down, and never writes the plan. Only
    the one call after your yes uses the stronger Flash model.
  - *Where things are kept.* The key and the preferences are shared by both
    of you in the members-only `shared_config` table of your database
    (section 6 of `supabase/schema.sql`), never in the repository. See
    `DEPLOY.md` for the setup. The prompts are in `src/lib/ai.ts`.
  The prompt and the reply format are in `src/lib/ai.ts`.
- **Hotel pictures from Google.** With `VITE_GOOGLE_MAPS_KEY` set (see
  `DEPLOY.md`), a stay with a hotel name gets its picture from Google Places.
- **A trip from a plan PDF.** "From a plan PDF" (on the dashboard and the
  Trips page) reads a day-by-day itinerary and adds it as a trip straight
  away: its cities, dates, hotels, trains and buses, places and flights. A
  summary shows what was found, and everything can be corrected on the trip's
  page. Two layouts are understood: the city in each day's heading ("Day 3 -
  Kyoto", or a date followed by the city), or a heading per city ("Quebec")
  with dated days under it ("DEC 23 Wednesday"). Lines such as "Train on Dec
  27: Quebec to Montreal (10:00 am to 1:30 pm)" become the journeys between
  cities; a flight written with city names instead of airport codes gets the
  city's main airport, listed in the summary for you to check. Emoji at the
  start of a line help it tell a restaurant from a museum, and a time or
  "DINNER · BOOKED" under a place is added to that place's note. It is pattern
  matching, not understanding: a "day trip to X" stays in the city you slept
  in, a town it can't find is named in the summary for you to add by hand,
  and scanned PDFs (pictures of text) can't be read. A plan with no year
  printed is read as the most recent time those dates came round. Places in a
  trip that has already ended are marked as visited. The file is read in your
  browser and is not uploaded. The rules live in `src/lib/planParse.ts`.
- **Trips by country.** The Trips page has one card per country: a map of
  the country with a round inset for each city (a photo taken there, when one
  exists). Picking a city opens its card: every visit, how you got there, the
  places on the list and the weather. A trip appears under each country it
  has a city in.
- **The city planner.** Every trip is split into cities, each with its dates,
  a description, the journeys that bring you there (train, bus, car, ferry,
  metro, domestic flight) and the places to visit with a line about each. Two
  animated mini maps sit beside them: the journey into the city, and the
  places as numbered pins with distance rings from the centre. Trips saved
  before cities existed open as a single city holding their old places.
- **More picture sources.** A place with no Wikipedia picture is looked up on
  Wikimedia Commons, and on Pexels if you set `VITE_PEXELS_KEY`.
- **A picture for each place.** Every place in a city shows a small picture.
  Edit the place to pick one of your own trip photos or add a new one. With
  no photo of your own, the site looks the place up on Wikipedia and shows
  the article's picture, marked "Wikipedia" and linked to the article (where
  the photo's author and licence are listed). It only uses a result whose
  title matches the place's name, and you can switch this off per place.
- **Putting places on the mini map.** "Find on map" in the place form looks
  the name up near the city through OpenStreetMap's Nominatim search (free,
  no key, meant for occasional lookups). A place without a pin still shows
  in the list.
- **Weather.** Each city shows daily weather for its dates from Open-Meteo
  (free, no key): the forecast when the dates are within 16 days, the weather
  that actually happened for past trips, and the same dates last year as a
  guide when the trip is further away. Temperatures are in Celsius.
- **Photos per city.** A photo belongs to a city when its date falls inside
  that city's dates, so city insets fill in by themselves as you upload.
- **Who is flying.** Each flight belongs to one of you or to both. The map's
  "Play our journeys" button and the "How we got there" card on each trip
  animate those flights: who flew in from where, and where you met. Only the
  flights on the way there are played (those leaving in the first half of the
  trip); return flights are left out.
- **Flights from a ticket PDF.** "From a ticket PDF" reads an e-ticket or
  itinerary in the browser (nothing is uploaded) and fills in the flight
  number, airports, date, times, seat and booking reference. Tickets have no
  standard layout, so this is pattern matching: always check the result. It
  cannot read scanned tickets or photos, and it knows about 110 airlines by
  their two-letter code (others are picked up when the word "flight" is next
  to the number). When a ticket lists two passengers, every flight is added
  once for each of you, with your own e-ticket number; a passenger is matched
  to one of you when your first name in Settings starts their name (or the
  other way round), and the other passenger is taken to be the other person.
  Lines such as "Departure 00:15, December 23, 2026, Vancouver International
  Airport" are read as one flight's departure, with the airport found by its
  full name. A ticket that prints city names but no airport codes gets
  each city's main airport, and the form says so. The rules live in
  `src/lib/ticket.ts`.
- **Dates to remember.** Add birthdays, anniversaries and other dates from the
  dashboard. Each is counted down to every year; your anniversary comes from
  "Together since" in Settings.
- **Countries by region.** Visited countries are grouped into North America,
  South America, Europe, Africa, Middle East, Asia and Oceania. Central
  America and the Caribbean count as North America, Turkey as Middle East.
  Change the lists in `src/lib/regions.ts`.
- **Photo cards.** A photo's description is shown over the bottom of its card;
  open the photo to write or change it. The trip's cover photo (set from the
  photo viewer) is the picture behind the trip's title.
- **Hotels and places.** Stays are listed under the city they are in (matched by city name, or by check-in date) and count toward hotel nights and cities. Places
  are a wish list before the trip and a "visited" list after it: tick them off.
  Every city on a past trip counts toward the city counter.
- **What the counters count.** Countries and cities come from where your past
  trips and stays were; flights, kilometres, nights and places come from what
  you logged on them. Separate flights each count; a flight you take together
  counts once.
- **Colors.** Each kind of thing keeps one color everywhere: flights blue,
  stays violet, places green, photos pink, upcoming yellow, countries orange.
  Change them in the `:root` block of `src/styles.css` and in
  `src/lib/colors.ts`.
- **Upgrading from an earlier version.** Run `supabase/schema.sql` again; it
  adds any missing columns (flights, stays, cities, special dates) and keeps
  your data. Flights saved before "who is flying" existed count as both of you.
- **Photo dates.** The amber date stamp comes from the photo's own capture
  date (EXIF). If a photo has none, the file's date is used; you can correct
  it in the photo viewer.
- **HEIC photos** from iPhones only open in Safari. In other browsers export
  them as JPEG first.
- **Adding a place.** Either click the spot on the map, or search for it
  (search uses Open-Meteo's free geocoder; no key).
- **How we met.** Paste a conversation with one message per line
  (`Saura: hey`), or import `message_1.json` from an Instagram / Messenger data
  export. For dating apps and iMessage, add screenshots to the chapter.
- **Add to calendar.** An upcoming trip's page has an **Add to calendar**
  button. It opens a sheet with the whole trip as one calendar file (the
  trip dates, every flight, stay and journey, and every place filed under a
  day), and each of those on its own. **Apple** downloads a standard `.ics`
  file, which Apple Calendar and Outlook open directly; **Google** opens
  Google Calendar with that one event filled in. The file carries reminders
  (a flight a day and three hours before, a train or bus two hours before, a
  stay and the trip at 9:00 the day before, a planned place the evening
  before); Google sets its own default reminder. Times are the local times
  you typed, with no time zone, so 18:05 stays 18:05 wherever the phone is.
  Adding the same thing again updates it in most calendars. The same button
  is offered in the message shown right after a trip, flight, stay, journey
  or dated place is added, and on a trip the planning assistant has just
  added. Nothing is sent anywhere by the site; a calendar on the phone does
  not change by itself when the trip changes, so add it again after edits.
  The code is in `src/lib/calendar.ts` and `src/components/calendar.tsx`.
- **Journal.** A book for every trip that has started, in the top bar before
  Year in review. It opens on a cover and you turn the pages (click or tap a
  page, swipe, the arrow keys, or the buttons under the book). The first
  pages are written from the trip itself: where and when, the flights and
  rides, each city with where you stayed and what you saw, and the photos.
  **Write an entry** adds your own pages: a day, a title, text and up to four
  of the trip's photos. **Scan a written page** reads a photo of a page from
  a paper journal into the text box (handwriting included), for you to check
  and correct before saving; `[?]` marks a word it could not read. Reading a
  page uses the planning assistant's Gemini key and sends that photo to
  Google; typing needs no key. Text is fitted to the pages by measuring it,
  so long entries run on to more pages. Entries are kept in the same
  members-only `shared_config` table as the shared settings, one row each,
  so both of you see them; the other person's new entries appear when they
  next open the Journal. Without that table they stay in the browser they
  were written in. The code is in `src/pages/Journal.tsx`,
  `src/lib/journal.ts` and `src/lib/journalFit.ts`.
- **Year in review.** Nothing to maintain: both the story cards and the film
  are built from the moments, photos and videos of that year. Set a home base
  in Settings to get there-and-back distances.

## Where things are

```
src/
  lib/
    types.ts            data shapes and the Backend interface
    supabaseBackend.ts  everything that talks to Supabase
    demoBackend.ts      in-memory stand-in used when no keys are set
    demoData.ts         the sample content
    store.tsx           app state and actions
    stats.ts            dashboard counters and year-in-review numbers
    colors.ts           which color belongs to what
    regions.ts          which country is in which part of the world
    dates.ts            birthday and anniversary countdowns
    journeys.ts         who flew from where, for the map animations
    cities.ts           cities, local transport, grouping trips by country
    detail.ts           finer country shapes for the close-up maps
    weather.ts          forecast and past weather from Open-Meteo
    placePics.ts        pictures of places from Wikipedia
    services.ts         the outside services, optional keys, and the connection check
    ticket.ts           reading flight details out of a ticket PDF
    planParse.ts        reading a day-by-day itinerary PDF into a trip
    places.ts           the built-in city list used to recognise cities in a PDF
    cities-list.json    about 7,900 cities of 50,000 people or more
    airports.json       airport codes and coordinates for flight distances
    chatImport.ts       pasted text and Instagram export parsing
    mediaFile.ts        photo resizing, EXIF dates, video posters
    geo.ts              country shapes, distances, place search
    airportSearch.ts    finding airports by city, name or code
    themes.ts           backgrounds drawn from a trip's title and story
    advice.ts           what to wear and what to carry, from weather and journeys
    bookingLinks.ts     booking-site links filled in with a plan's cities and dates
    ai.ts               the Gemini planning assistant (key kept in the browser)
    aiPlan.ts           turns the assistant's plan into dated cities and a trip
    brands.ts           which company a booking belongs to, for its logo
    bookings.ts         what needs booking on a trip, and whether it is
    calendar.ts         a trip as calendar events: the .ics file and Google Calendar links
    journal.ts          the journal: entries, the written summary of a trip, the book's pages
    journalFit.ts       fitting text to the book's pages by measuring it
    around.ts           where you are today, public holidays and events nearby
    googlePlaces.ts     hotel pictures from Google Places (optional key)
  components/
    WorldMap.tsx        the globe and flat map
    trip.tsx            boarding passes, journey card, stays, places and their forms
    dates.tsx           the dates-to-remember widget
    planner.tsx         city cards, transport, places, weather, their forms
    StreetMap.tsx       the zoomable street map (loaded on demand)
    connections.tsx     the Connections panel in Settings
    PdfTrip.tsx         the "From a plan PDF" button and its summary
    MiniMap.tsx         the small country and neighbourhood maps
    players.tsx         story cards and the film
    Lightbox.tsx, MomentForm.tsx, Uploader.tsx, ui.tsx
  pages/                Home (the dashboard), MapPage, Moments (trips), Planner, HowWeMet, Review, Settings, Login
  styles.css            all styling and design tokens
supabase/schema.sql     tables, bucket and access rules
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local development server |
| `npm run build` | Type-check and build the site into `dist/` |
| `npm run preview` | Serve the built site locally |
| `npm run build:preview` | Build one self-contained demo HTML file into `dist-preview/` |

Fonts: Bricolage Grotesque (SIL Open Font License) and DSEG7 by Keshikan (SIL
Open Font License). Country shapes: Natural Earth via world-atlas. Airport
list: the `airports` npm package (MIT), trimmed to large and medium airports.
City list: the `all-the-cities` npm package (MIT), built from GeoNames (CC BY 4.0),
trimmed to cities of 50,000 people or more. PDF reading: pdf.js (Apache 2.0). Street maps: MapLibre GL JS (BSD-3-Clause), tiles
by OpenFreeMap from OpenStreetMap data (ODbL). Weather data by Open-Meteo (CC BY 4.0).
