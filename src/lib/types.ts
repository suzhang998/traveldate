export type Kind = 'trip' | 'celebration'

/** Who is on a flight: the first person, the second, or the two of you together. */
export type Who = 'a' | 'b' | 'both'

export interface Flight {
  id: string
  who: Who
  airline: string
  number: string
  from: string // airport code, e.g. LHR
  from_city: string
  from_lat: number | null
  from_lng: number | null
  to: string
  to_city: string
  to_lat: number | null
  to_lng: number | null
  depart: string // local time, YYYY-MM-DDTHH:mm
  arrive: string
  seat: string
  confirmation: string
  /** The e-ticket number, when the ticket printed one for this passenger. */
  ticket?: string
  /** The site or agency the flight was booked with, e.g. "Trip.com". */
  booked_via?: string
  /** Whether it is booked. When unset, a booking reference or e-ticket number is taken as yes. */
  booked?: boolean
}

export interface Stay {
  id: string
  name: string
  city: string
  check_in: string // YYYY-MM-DD
  check_out: string
  confirmation: string
  note: string
  /** One of your own photos to show beside the stay. Without one, a picture is looked up by the stay's name. */
  photo_id?: string | null
  /** The site the stay was booked with, e.g. "Airbnb". */
  booked_via?: string
  /** Whether it is booked. When unset, a booking reference is taken as yes. */
  booked?: boolean
}

export type SpotKind = 'sight' | 'food' | 'nature' | 'culture' | 'night' | 'other'

/** A place worth remembering in a city. `done` is false while it is still on the wish list. */
export interface Spot {
  id: string
  name: string
  kind: SpotKind
  done: boolean
  note: string // a line or two on why it is on the list
  lat: number | null // set when the place was found on the map
  lng: number | null
  photo_id: string | null // one of your own photos, shown beside the place
  web_pic: boolean // with no photo of your own, show one from Wikipedia
  /** The day of the trip this place belongs to (YYYY-MM-DD), or null for "any day". */
  day?: string | null
  /** Set when the place needs a booking (a dinner table, a timed ticket): still needed, or done. */
  book?: 'needed' | 'booked'
}

export type Mode = 'train' | 'bus' | 'car' | 'ferry' | 'metro' | 'flight' | 'other'

/** One journey inside the country, arriving in the city it is filed under. */
export interface Transport {
  id: string
  mode: Mode
  from_name: string
  from_lat: number | null
  from_lng: number | null
  depart: string // local time, YYYY-MM-DDTHH:mm, or ''
  arrive: string
  operator: string // "JR East", "FlixBus"
  number: string // train or service name, "Kagayaki 505"
  seat: string
  confirmation: string
  note: string
  /** Whether it is booked. When unset: a reference means yes, and a metro ride or a drive needs none. */
  booked?: boolean
}

/** A city on a trip, with how you get there and what you want to see. */
export interface CityStop {
  id: string
  name: string
  country: string
  lat: number
  lng: number
  arrive: string // YYYY-MM-DD
  leave: string
  note: string
  transports: Transport[]
  spots: Spot[]
}

/** A trip or a celebration: one pin on the map, one entry on the timeline. */
export interface Moment {
  id: string
  title: string
  kind: Kind
  place: string
  country: string
  lat: number
  lng: number
  start_date: string // YYYY-MM-DD
  end_date: string | null
  story: string
  cover_id: string | null
  flights: Flight[]
  stays: Stay[]
  cities: CityStop[]
  /** Places from before cities existed. Moved into a city when the trip is loaded; kept empty after. */
  spots: Spot[]
  created_at: string
}

export interface Media {
  id: string
  moment_id: string | null
  chapter_id: string | null
  kind: 'photo' | 'video'
  path: string
  thumb_path: string | null
  caption: string
  taken_on: string | null // YYYY-MM-DD
  width: number
  height: number
  /** Size in storage, full file plus thumbnail. 0 for files added before sizes were recorded. */
  bytes: number
  created_at: string
  /** Resolved at load time (signed URL, or an in-memory URL in demo mode). */
  url: string
  thumb_url: string
}

export type Platform = 'dating' | 'instagram' | 'imessage' | 'other'

export interface Msg {
  from: 'a' | 'b'
  text: string
  at?: string
}

/** One chapter of "How we met": a conversation and/or screenshots. */
export interface Chapter {
  id: string
  title: string
  platform: Platform
  happened_on: string | null
  note: string
  messages: Msg[]
  position: number
  created_at: string
}

export type DateKind = 'anniversary' | 'birthday' | 'special'

/** A date you count down to every year: an anniversary, a birthday, anything worth marking. */
export interface SpecialDate {
  id: string
  label: string
  date: string // YYYY-MM-DD, the original date
  kind: DateKind
}

export interface Settings {
  name_a: string
  name_b: string
  together_since: string | null
  special_dates: SpecialDate[]
  home_place: string
  home_lat: number | null
  home_lng: number | null
}

export interface AllData {
  settings: Settings
  moments: Moment[]
  media: Media[]
  chapters: Chapter[]
}

export interface SessionUser {
  email: string
}

export interface UploadTarget {
  moment_id?: string | null
  chapter_id?: string | null
}

export interface Backend {
  mode: 'demo' | 'supabase'
  getUser(): Promise<SessionUser | null>
  onAuthChange(cb: (user: SessionUser | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  loadAll(): Promise<AllData>
  saveSettings(s: Settings): Promise<Settings>
  saveMoment(m: Moment): Promise<Moment>
  deleteMoment(id: string): Promise<void>
  uploadMedia(file: File, target: UploadTarget): Promise<Media>
  updateMedia(id: string, patch: Partial<Pick<Media, 'caption' | 'taken_on'>>): Promise<void>
  deleteMedia(m: Media): Promise<void>
  saveChapter(c: Chapter): Promise<Chapter>
  deleteChapter(id: string): Promise<void>
  /** Calls back whenever the shared data changes on the server (the other person saved something). */
  subscribe?(onChange: (table: string) => void, onState?: (live: boolean) => void): () => void
  /**
   * Small values the two of you share that are not part of the trips, such as the planning
   * assistant's key and your travel preferences. Returns null when the database has no
   * `shared_config` table yet (see supabase/schema.sql, section 6).
   */
  loadShared?(): Promise<Record<string, unknown> | null>
  saveShared?(name: string, value: unknown): Promise<void>
}

export const DEFAULT_SETTINGS: Settings = {
  name_a: 'Saura',
  name_b: 'Sabrina',
  together_since: null,
  special_dates: [],
  home_place: '',
  home_lat: null,
  home_lng: null,
}
