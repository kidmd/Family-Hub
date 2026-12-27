export interface Settings {
  hub_name: string;
  setup_complete: string;
  weather_city: string;
  weather_lat: string;
  weather_lon: string;
  weather_units: 'fahrenheit' | 'celsius' | string;
  nas_photo_path: string;
  nas_video_path?: string;
  screensaver_idle_minutes: string;
  screensaver_interval_seconds: string;
  sleep_enabled: string;
  sleep_start: string;
  sleep_end: string;
  google_client_id: string;
  google_client_secret: string;
  google_last_sync: string;
  theme_mode: string;
  [key: string]: string;
}

export interface FamilyMember {
  id: number;
  name: string;
  color: string;
  avatar: string;
  google_calendar_id: string | null;
  sort_order: number;
  aliases?: string;
}

export interface GoogleCalendar {
  id: string;
  summary: string;
  background_color: string | null;
  selected: number;
  member_id: number | null;
  is_rundisney: number;
}

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  lastSync: string;
  calendars: GoogleCalendar[];
}

export interface CalendarEvent {
  id: number;
  google_event_id: string | null;
  google_calendar_id: string | null;
  title: string;
  description: string;
  location: string;
  start_time: string;
  end_time: string;
  all_day: number;
  member_id: number | null;
  is_rundisney: number;
  rundisney_completed: number;
  color: string | null;
  calendar_summary?: string | null;
}

export interface TodoItem {
  id: number;
  member_id: number | null;
  title: string;
  completed: number;
  due_date: string | null;
  priority: string;
}

export interface Ingredient {
  name: string;
  category: string;
}

export interface Recipe {
  id: number;
  name: string;
  notes: string;
  ingredients: Ingredient[];
  steps?: string[];
  photo_filename?: string;
  source_url?: string;
  tags: string;
}

export interface MealPlanEntry {
  id: number;
  date: string;
  meal_name: string;
  recipe_id: number | null;
  notes: string;
  ingredients: Ingredient[];
}

export interface ListItem {
  id: number;
  list_id: number;
  name: string;
  category: string;
  quantity: string;
  checked: number;
}

export interface CustomList {
  id: number;
  name: string;
  icon: string;
  is_grocery: number;
  items: ListItem[];
}

export interface Countdown {
  id: number;
  title: string;
  target_date: string;
  end_date?: string;
  icon: string;
  color: string;
  is_disney: number;
  is_rundisney: number;
  notes: string;
}

export interface BulletinNote {
  id: number;
  title: string;
  body: string;
  author: string;
  color: string;
  pinned: number;
  created_at: string;
}

export interface Doodle {
  id: number;
  title: string;
  author: string;
  filename: string;
  pinned: number;
  created_at: string;
  pinned_at?: string | null;
  archived?: number;
  version?: number;
}

export interface DisneyTrip {
  id: number;
  name: string;
  resort: string;
  start_date: string;
  end_date: string;
  on_property?: number;
  notes: string;
  is_active: number;
}

export interface DisneyMilestone {
  id: number;
  trip_id: number;
  title: string;
  due_date: string;
  days_before: number;
  category: string;
  completed: number;
  notes: string;
}

export interface DisneyItineraryDay {
  id: number;
  trip_id: number;
  date: string;
  park: string;
  dining: string;
  lightning_lanes: string;
  special_events: string;
  notes: string;
}

export interface DisneyPackingItem {
  id: number;
  trip_id: number;
  category: string;
  item: string;
  packed: number;
}

export interface DisneyPayload {
  trips: DisneyTrip[];
  activeTrip: DisneyTrip | null;
  milestones: DisneyMilestone[];
  itinerary: DisneyItineraryDay[];
  packing: DisneyPackingItem[];
  runDisneyEvents: CalendarEvent[];
  runDisneyCountdowns: Countdown[];
  sheetUrl?: string;
}

export interface WeatherDay {
  date: string;
  high: number;
  low: number;
  feelsHigh?: number;
  feelsLow?: number;
  precipProb?: number;
  windMax?: number;
  uvMax?: number;
  sunrise?: string;
  sunset?: string;
  icon: string;
  description: string;
  hourly?: {
    time: string;
    temp: number;
    precipProb: number;
    icon: string;
    description: string;
  }[];
}

export interface WeatherData {
  city: string;
  lat?: number;
  lon?: number;
  temperature: number;
  feelsLike: number;
  humidity?: number;
  windSpeed?: number;
  windDirection?: number;
  precipitation?: number;
  cloudCover?: number;
  description: string;
  icon: string;
  high: number;
  low: number;
  units: 'fahrenheit' | 'celsius';
  daily: WeatherDay[];
  updatedAt: string;
}

export interface PhotoStatus {
  configured: boolean;
  path: string;
  accessible: boolean;
  error?: string;
  videoConfigured?: boolean;
  videoPath?: string;
  videoAccessible?: boolean;
  videoError?: string;
  photoCount?: number;
  videoCount?: number;
  photos: { id: string; name: string }[];
}

export interface OnThisDayPhoto {
  id: string;
  name: string;
  year: number | null;
  label: string;
}

export interface OnThisDayPayload {
  configured: boolean;
  accessible: boolean;
  mode: 'exact_day' | 'this_week' | 'this_month' | 'archive';
  photos: OnThisDayPhoto[];
}

export interface SportsTeamStatus {
  id: string;
  name: string;
  shortName: string;
  sport: string;
  icon: string;
  record: string;
  logo?: string;
  statusType: 'live' | 'upcoming' | 'recent' | 'news';
  liveLine?: string;
  lastScore?: string;
  lastDetail?: string;
  nextGame?: string;
  nextDetail?: string;
  nextGameDate?: string;
  matchup: string;
  detail: string;
}

export interface BubbleHockeyGame {
  id: number;
  game_key?: string;
  home_team: string;
  away_team: string;
  home_score: number;
  away_score: number;
  status: 'live' | 'final';
  period?: string;
  clock?: string;
  series_summary?: string;
  note?: string;
  updated_at: string;
}

export interface BubbleHockeyPayload {
  leagueName: string;
  liveGame: BubbleHockeyGame | null;
  recentGames: BubbleHockeyGame[];
}

export interface TimerItem {
  id: number;
  kind: 'timer' | 'reminder';
  label: string;
  duration_seconds: number;
  target_time: string;
  paused_remaining_seconds: number | null;
  dismissed: number;
}

export interface ConnectionsGroup {
  category: string;
  difficulty: 1 | 2 | 3 | 4;
  words: string[];
}

export interface ConnectionsPuzzle {
  title: string;
  groups: ConnectionsGroup[];
  source: 'gemini' | 'curated';
}

export interface MiniCrosswordClue {
  num: number;
  clue: string;
  answer: string;
  row: number;
  col: number;
}

export interface MiniCrosswordPuzzle {
  title: string;
  grid: string[];
  across: MiniCrosswordClue[];
  down: MiniCrosswordClue[];
}

export interface PuzzleSolveRecord {
  id?: number;
  solver_name: string;
  solve_seconds: number | null;
  mistakes: number;
  hints_used: number;
  solved_at?: string;
}

export interface TodayPuzzlesPayload {
  dateKey: string;
  connectionsBank?: {
    totalGroups: number;
    usedGroups: number;
    remainingPuzzles: number;
  };
  connections: {
    puzzle: ConnectionsPuzzle;
    solvedBy: string;
    solveSeconds: number | null;
    hintsUsed?: number;
    solves?: PuzzleSolveRecord[];
  };
  crossword: {
    puzzle: MiniCrosswordPuzzle;
    solvedBy: string;
    solveSeconds: number | null;
    hintsUsed?: number;
    solves?: PuzzleSolveRecord[];
  };
}

export type NavTab =
  | 'overview'
  | 'calendar'
  | 'todos'
  | 'meals'
  | 'shopping'
  | 'disney'
  | 'draw'
  | 'puzzles'
  | 'sonos'
  | 'settings';
