// Interactive browser-only Demo Mode backend for GitHub Pages (zero private family data!)
import type {
  BulletinNote,
  CalendarEvent,
  ConnectionsPuzzle,
  Countdown,
  CustomList,
  DisneyPayload,
  Doodle,
  FamilyMember,
  MealPlanEntry,
  MiniCrosswordPuzzle,
  OnThisDayPayload,
  PhotoStatus,
  PuzzleSolveRecord,
  Recipe,
  Settings,
  SportsTeamStatus,
  TimerItem,
  TodoItem,
  WeatherData,
} from './types';

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  if ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_DEMO_MODE === 'true') {
    return true;
  }
  if (window.location.hostname.endsWith('github.io')) return true;
  if (new URLSearchParams(window.location.search).get('demo') === '1') return true;
  return false;
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function makePostcardDataUrl(title: string, subtitle: string, bg1: string, bg2: string, emoji: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="900" height="600" fill="url(#g)"/>
    <rect x="28" y="28" width="844" height="544" rx="18" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="3" stroke-dasharray="10 8"/>
    <text x="450" y="245" text-anchor="middle" font-size="112">${emoji}</text>
    <text x="450" y="345" text-anchor="middle" font-family="Georgia, serif" font-size="44" font-weight="700" fill="#ffffff">${title}</text>
    <text x="450" y="400" text-anchor="middle" font-family="system-ui, sans-serif" font-size="24" fill="rgba(255,255,255,0.9)">${subtitle}</text>
    <text x="450" y="520" text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" fill="rgba(255,255,255,0.72)">Family Hub Demo · Connects to your home NAS photo archive</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeSampleDoodleUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
    <rect width="600" height="400" fill="#fffdf8"/>
    <circle cx="485" cy="85" r="42" fill="#f4d35e"/>
    <path d="M40 330 Q180 220 310 310 T570 300 L570 400 L40 400 Z" fill="#a3c962"/>
    <rect x="220" y="190" width="160" height="130" rx="8" fill="#e8c89e" stroke="#3a2f24" stroke-width="5"/>
    <polygon points="200,195 300,115 400,195" fill="#d96b43" stroke="#3a2f24" stroke-width="5"/>
    <rect x="280" y="245" width="40" height="75" rx="4" fill="#6b4423"/>
    <text x="300" y="68" text-anchor="middle" font-family="Georgia, serif" font-size="28" font-weight="700" fill="#26221e">Welcome Home!</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const DEMO_CONNECTIONS: ConnectionsPuzzle[] = [
  {
    title: 'Kitchen & Magic Edition',
    source: 'curated',
    groups: [
      { category: 'DISNEY PARK LANDS', difficulty: 1, words: ['FANTASYLAND', 'TOMORROWLAND', 'ADVENTURELAND', 'FRONTIERLAND'] },
      { category: 'MIDWEST GROCERY STAPLES', difficulty: 2, words: ['SWEET CORN', 'CHEESE CURDS', 'RANCH', 'APPLE CIDER'] },
      { category: 'THINGS ON A MARATHON COURSE', difficulty: 3, words: ['BIB', 'CORRAL', 'MEDAL', 'MILE MARKER'] },
      { category: '___ KING', difficulty: 4, words: ['LION', 'BURGER', 'STEPHEN', 'LA'] },
    ],
  },
  {
    title: 'Classic Wordplay Edition',
    source: 'curated',
    groups: [
      { category: 'MORNING COFFEE DRINKS', difficulty: 1, words: ['LATTE', 'MOCHA', 'ESPRESSO', 'CAPPUCCINO'] },
      { category: 'PIXAR SIDEKICKS', difficulty: 2, words: ['DORY', 'MATER', 'DUG', 'REX'] },
      { category: 'HOCKEY TERMS', difficulty: 3, words: ['ICING', 'HAT TRICK', 'POWER PLAY', 'FACEOFF'] },
      { category: 'WORDS BEFORE "BALL"', difficulty: 4, words: ['FOOT', 'BASE', 'SNOW', 'CRYSTAL'] },
    ],
  },
  {
    title: 'Family Night Edition',
    source: 'curated',
    groups: [
      { category: 'PIZZA TOPPINGS', difficulty: 1, words: ['PEPPERONI', 'MUSHROOM', 'SAUSAGE', 'OLIVE'] },
      { category: 'EPCOT WORLD SHOWCASE PAVILIONS', difficulty: 2, words: ['NORWAY', 'MEXICO', 'JAPAN', 'FRANCE'] },
      { category: 'THINGS THAT HAVE KEYS', difficulty: 3, words: ['PIANO', 'MAP', 'FLORIDA', 'KEYBOARD'] },
      { category: '___ HOUSE', difficulty: 4, words: ['BOAT', 'WAFFLE', 'GREEN', 'LIGHT'] },
    ],
  },
];

const DEMO_CROSSWORDS: MiniCrosswordPuzzle[] = [
  {
    title: 'Cozy Morning Mini',
    grid: ['HEART', 'EAGER', 'APPLE', 'REALM', 'TREES'],
    across: [
      { num: 1, clue: 'Symbol of love', answer: 'HEART', row: 0, col: 0 },
      { num: 6, clue: 'Excited and ready to go', answer: 'EAGER', row: 1, col: 0 },
      { num: 7, clue: 'Crisp fruit for fall pie', answer: 'APPLE', row: 2, col: 0 },
      { num: 8, clue: 'A storybook kingdom', answer: 'REALM', row: 3, col: 0 },
      { num: 9, clue: 'Oaks, maples, and pines', answer: 'TREES', row: 4, col: 0 },
    ],
    down: [
      { num: 1, clue: 'Valentine shape', answer: 'HEART', row: 0, col: 0 },
      { num: 2, clue: 'Enthusiastic', answer: 'EAGER', row: 0, col: 1 },
      { num: 3, clue: 'Teacher’s desk fruit', answer: 'APPLE', row: 0, col: 2 },
      { num: 4, clue: 'Royal domain', answer: 'REALM', row: 0, col: 3 },
      { num: 5, clue: 'Forest shade providers', answer: 'TREES', row: 0, col: 4 },
    ],
  },
  {
    title: 'Starlight Sky Mini',
    grid: ['STARS', 'TONIC', 'ANGEL', 'RILED', 'SCENT'],
    across: [
      { num: 1, clue: 'Wish upon these at night', answer: 'STARS', row: 0, col: 0 },
      { num: 6, clue: 'Bubbly mixer with lime', answer: 'TONIC', row: 1, col: 0 },
      { num: 7, clue: 'Heavenly guardian', answer: 'ANGEL', row: 2, col: 0 },
      { num: 8, clue: 'Worked up or bothered', answer: 'RILED', row: 3, col: 0 },
      { num: 9, clue: 'Fresh-baked aroma', answer: 'SCENT', row: 4, col: 0 },
    ],
    down: [
      { num: 1, clue: 'Milky Way twinklers', answer: 'STARS', row: 0, col: 0 },
      { num: 2, clue: 'Refreshing pick-me-up', answer: 'TONIC', row: 0, col: 1 },
      { num: 3, clue: 'Winged Christmas topper', answer: 'ANGEL', row: 0, col: 2 },
      { num: 4, clue: 'Agitated', answer: 'RILED', row: 0, col: 3 },
      { num: 5, clue: 'Perfume trail', answer: 'SCENT', row: 0, col: 4 },
    ],
  },
  {
    title: 'Game Day Mini',
    grid: ['SCORE', 'CORAL', 'ORBIT', 'RATES', 'ELITE'],
    across: [
      { num: 1, clue: 'Goal or touchdown!', answer: 'SCORE', row: 0, col: 0 },
      { num: 6, clue: 'Finding Nemo reef', answer: 'CORAL', row: 1, col: 0 },
      { num: 7, clue: 'Planet’s path in space', answer: 'ORBIT', row: 2, col: 0 },
      { num: 8, clue: 'Hotel nightly prices', answer: 'RATES', row: 3, col: 0 },
      { num: 9, clue: 'Top-tier varsity squad', answer: 'ELITE', row: 4, col: 0 },
    ],
    down: [
      { num: 1, clue: 'Check the ___board', answer: 'SCORE', row: 0, col: 0 },
      { num: 2, clue: 'Pinkish-orange ocean reef', answer: 'CORAL', row: 0, col: 1 },
      { num: 3, clue: 'Go around the sun', answer: 'ORBIT', row: 0, col: 2 },
      { num: 4, clue: 'Reviews with stars', answer: 'RATES', row: 0, col: 3 },
      { num: 5, clue: 'Best of the best', answer: 'ELITE', row: 0, col: 4 },
    ],
  },
];

interface DemoState {
  nextId: number;
  settings: Settings;
  members: FamilyMember[];
  events: CalendarEvent[];
  todos: TodoItem[];
  meals: MealPlanEntry[];
  recipes: Recipe[];
  lists: CustomList[];
  countdowns: Countdown[];
  bulletin: BulletinNote[];
  doodles: Doodle[];
  disney: DisneyPayload;
  timers: TimerItem[];
  connSolves: PuzzleSolveRecord[];
  cwSolves: PuzzleSolveRecord[];
}

function createInitialDemoState(): DemoState {
  const today = isoDateOffset(0);
  const tomorrow = isoDateOffset(1);
  const day2 = isoDateOffset(2);
  const day3 = isoDateOffset(3);
  const day4 = isoDateOffset(4);
  const tripStart = isoDateOffset(42);
  const tripEnd = isoDateOffset(48);

  return {
    nextId: 500,
    settings: {
      hub_name: 'Reinsvold Family',
      setup_complete: 'true',
      weather_city: 'Des Moines, IA',
      weather_lat: '41.5868',
      weather_lon: '-93.6250',
      weather_units: 'fahrenheit',
      nas_photo_path: 'Demo Photo Archive',
      screensaver_idle_minutes: '10',
      screensaver_interval_seconds: '12',
      screensaver_style: 'newspaper',
      sleep_enabled: 'false',
      sleep_start: '22:00',
      sleep_end: '06:00',
      google_client_id: '',
      google_client_secret: '',
      google_last_sync: new Date().toISOString(),
      theme_mode: 'storybook',
    },
    members: [
      { id: 1, name: 'Dad', color: '#3b6ea5', avatar: '👨', google_calendar_id: null, sort_order: 1 },
      { id: 2, name: 'Mom', color: '#b5537c', avatar: '👩', google_calendar_id: null, sort_order: 2 },
      { id: 3, name: 'Joe', color: '#4d9078', avatar: '🧑', google_calendar_id: null, sort_order: 3 },
    ],
    events: [
      {
        id: 1,
        google_event_id: null,
        google_calendar_id: null,
        title: 'Family Coffee & Pancakes',
        description: 'Sourdough pancakes with maple syrup',
        location: 'Kitchen',
        start_time: `${today}T08:30:00`,
        end_time: `${today}T09:30:00`,
        all_day: 0,
        member_id: null,
        is_rundisney: 0,
        rundisney_completed: 0,
        color: '#c8952e',
      },
      {
        id: 2,
        google_event_id: null,
        google_calendar_id: null,
        title: 'Half Marathon: 6 miles easy',
        description: 'runDisney training plan',
        location: 'Park Trail',
        start_time: `${today}T16:30:00`,
        end_time: `${today}T17:30:00`,
        all_day: 0,
        member_id: 2,
        is_rundisney: 1,
        rundisney_completed: 0,
        color: '#b5537c',
      },
      {
        id: 3,
        google_event_id: null,
        google_calendar_id: null,
        title: 'Iowa Wild Hockey Game',
        description: 'Puck drop at 7pm!',
        location: '',
        start_time: `${today}T19:00:00`,
        end_time: `${today}T21:30:00`,
        all_day: 0,
        member_id: null,
        is_rundisney: 0,
        rundisney_completed: 0,
        color: '#4d9078',
      },
      {
        id: 4,
        google_event_id: null,
        google_calendar_id: null,
        title: 'Book Club & Tea',
        description: 'Chapters 5-8 discussion',
        location: 'Living Room',
        start_time: `${tomorrow}T18:30:00`,
        end_time: `${tomorrow}T20:00:00`,
        all_day: 0,
        member_id: 2,
        is_rundisney: 0,
        rundisney_completed: 0,
        color: '#b5537c',
      },
      {
        id: 5,
        google_event_id: null,
        google_calendar_id: null,
        title: 'Grocery Pickup at Hy-Vee',
        description: '',
        location: 'Hy-Vee',
        start_time: `${day2}T17:15:00`,
        end_time: `${day2}T17:45:00`,
        all_day: 0,
        member_id: 1,
        is_rundisney: 0,
        rundisney_completed: 0,
        color: '#3b6ea5',
      },
      {
        id: 6,
        google_event_id: null,
        google_calendar_id: null,
        title: 'Family Game & Pizza Night',
        description: 'Ticket to Ride + homemade pizza',
        location: 'Home',
        start_time: `${day3}T18:00:00`,
        end_time: `${day3}T21:00:00`,
        all_day: 0,
        member_id: null,
        is_rundisney: 0,
        rundisney_completed: 0,
        color: '#c8952e',
      },
    ],
    todos: [
      { id: 1, member_id: 1, title: 'Pick up prescriptions & milk', completed: 0, due_date: today, priority: 'high' },
      { id: 2, member_id: 2, title: 'Book Disney dining reservation at Ohana', completed: 0, due_date: tomorrow, priority: 'high' },
      { id: 3, member_id: 3, title: 'Finish weekend homework & clean desk', completed: 0, due_date: today, priority: 'normal' },
      { id: 4, member_id: null, title: 'Pack MagicBands & portable chargers', completed: 0, due_date: day3, priority: 'normal' },
    ],
    meals: [
      { id: 1, date: today, meal_name: 'Homemade Smash Burgers & Sweet Potato Fries', recipe_id: 1, notes: 'With toasted brioche buns', ingredients: [] },
      { id: 2, date: tomorrow, meal_name: 'Creamy Tuscan Chicken Pasta', recipe_id: 2, notes: 'Serve with garlic bread', ingredients: [] },
      { id: 3, date: day2, meal_name: 'Sheet Pan Fajitas', recipe_id: null, notes: 'Peppers, onions & guac', ingredients: [] },
      { id: 4, date: day3, meal_name: 'Friday Family Pizza Night', recipe_id: null, notes: 'Pepperoni + Margherita', ingredients: [] },
    ],
    recipes: [
      {
        id: 1,
        name: 'Homemade Smash Burgers',
        notes: 'Cast iron skillet on high heat, 2 mins per side',
        tags: 'Family Favorite, Quick',
        ingredients: [
          { name: 'Ground Beef (1.5 lb)', category: 'Meat & Seafood' },
          { name: 'Brioche Buns', category: 'Bakery & Bread' },
          { name: 'Cheddar Cheese', category: 'Dairy & Eggs' },
          { name: 'Sweet Potatoes', category: 'Produce' },
        ],
      },
      {
        id: 2,
        name: 'Creamy Tuscan Chicken Pasta',
        notes: 'Sun-dried tomatoes, baby spinach, parmesan cream sauce',
        tags: 'Pasta, Cozy',
        ingredients: [
          { name: 'Chicken Breasts', category: 'Meat & Seafood' },
          { name: 'Baby Spinach', category: 'Produce' },
          { name: 'Heavy Cream', category: 'Dairy & Eggs' },
          { name: 'Penne Pasta', category: 'Pantry & Dry Goods' },
        ],
      },
    ],
    lists: [
      {
        id: 1,
        name: 'Hy-Vee',
        icon: '🛒',
        is_grocery: 1,
        items: [
          { id: 101, list_id: 1, name: 'Honeycrisp Apples', category: 'Produce', quantity: '6', checked: 0 },
          { id: 102, list_id: 1, name: 'Baby Spinach', category: 'Produce', quantity: '1 bag', checked: 0 },
          { id: 103, list_id: 1, name: 'Whole Milk', category: 'Dairy & Eggs', quantity: '1 gal', checked: 0 },
          { id: 104, list_id: 1, name: 'Sourdough Loaf', category: 'Bakery & Bread', quantity: '1', checked: 0 },
          { id: 105, list_id: 1, name: 'Coffee Beans', category: 'Beverages', quantity: '1 bag', checked: 1 },
        ],
      },
      {
        id: 2,
        name: 'Target',
        icon: '🎯',
        is_grocery: 0,
        items: [
          { id: 201, list_id: 2, name: 'Travel Sunscreen', category: 'Travel', quantity: '2', checked: 0 },
          { id: 202, list_id: 2, name: 'AA Batteries', category: 'Household', quantity: '1 pack', checked: 0 },
        ],
      },
      {
        id: 3,
        name: 'Menards',
        icon: '🛠️',
        is_grocery: 0,
        items: [{ id: 301, list_id: 3, name: 'Furnace Filters (20x25x1)', category: 'Home', quantity: '2', checked: 0 }],
      },
      {
        id: 4,
        name: 'Amazon',
        icon: '📦',
        is_grocery: 0,
        items: [{ id: 401, list_id: 4, name: 'Portable Phone Battery Pack', category: 'Electronics', quantity: '1', checked: 0 }],
      },
    ],
    countdowns: [
      {
        id: 1,
        title: 'Walt Disney World Family Trip',
        target_date: tripStart,
        icon: '🏰',
        color: '#c8952e',
        is_disney: 1,
        is_rundisney: 0,
        notes: 'Polynesian Village Resort · Magic Kingdom & EPCOT!',
      },
      {
        id: 2,
        title: 'runDisney Half Marathon Weekend',
        target_date: isoDateOffset(78),
        icon: '🏃',
        color: '#b5537c',
        is_disney: 1,
        is_rundisney: 1,
        notes: 'Training strong — 13.1 magical miles!',
      },
    ],
    bulletin: [
      {
        id: 1,
        title: 'Welcome to the Family Hub Demo!',
        body: 'Try clicking around — check off Hy-Vee groceries, draw a doodle, play Daily Connections or the 5×5 Mini Crossword, or tap Gazette in the top bar!',
        author: 'Dad',
        color: '#f4d35e',
        pinned: 1,
        created_at: new Date().toISOString(),
      },
      {
        id: 2,
        title: 'Sunday Dinner Invite',
        body: 'Calling all family members for roast chicken & apple pie at 5:30 PM this Sunday!',
        author: 'Mom',
        color: '#a3c962',
        pinned: 1,
        created_at: new Date().toISOString(),
      },
    ],
    doodles: [
      {
        id: 1,
        title: 'Welcome Home House',
        author: 'Joe',
        filename: makeSampleDoodleUrl(),
        pinned: 1,
        created_at: new Date().toISOString(),
      },
    ],
    disney: {
      trips: [
        {
          id: 1,
          name: 'Walt Disney World Adventure',
          resort: 'Disney’s Polynesian Village Resort',
          start_date: tripStart,
          end_date: tripEnd,
          notes: 'Fireworks from the beach + Dole Whips every day!',
          is_active: 1,
        },
      ],
      activeTrip: {
        id: 1,
        name: 'Walt Disney World Adventure',
        resort: 'Disney’s Polynesian Village Resort',
        start_date: tripStart,
        end_date: tripEnd,
        notes: 'Fireworks from the beach + Dole Whips every day!',
        is_active: 1,
      },
      milestones: [
        { id: 1, trip_id: 1, title: '60-Day Advance Dining Reservations', due_date: isoDateOffset(10), days_before: 60, category: 'Dining', completed: 1, notes: 'Booked Ohana & Space 220!' },
        { id: 2, trip_id: 1, title: '7-Day Lightning Lane Multi Pass', due_date: isoDateOffset(35), days_before: 7, category: 'Parks', completed: 0, notes: 'Book at 7:00 AM ET' },
        { id: 3, trip_id: 1, title: 'Confirm Airport Shuttle & Park Bags', due_date: isoDateOffset(39), days_before: 3, category: 'Travel', completed: 0, notes: 'Portable chargers & rain ponchos' },
      ],
      itinerary: [
        { id: 1, trip_id: 1, date: tripStart, park: 'Magic Kingdom', dining: 'Ohana Dinner (6:15 PM)', lightning_lanes: 'Tiana’s Bayou, Seven Dwarfs, Haunted Mansion', special_events: 'Happily Ever After Fireworks', notes: 'Arrive early for rope drop!' },
        { id: 2, trip_id: 1, date: isoDateOffset(43), park: 'EPCOT', dining: 'Via Napoli Lunch', lightning_lanes: 'Guardians of the Galaxy, Remy’s, Soarin’', special_events: 'World Showcase Snack Crawl', notes: 'Try Norway school bread' },
        { id: 3, trip_id: 1, date: isoDateOffset(44), park: 'Hollywood Studios', dining: 'Roundup Rodeo BBQ', lightning_lanes: 'Rise of the Resistance, Slinky Dog Dash', special_events: 'Fantasmic!', notes: 'Blue milk in Galaxy’s Edge' },
      ],
      packing: [
        { id: 1, trip_id: 1, category: 'Park Bag', item: 'Portable Phone Chargers & Cables', packed: 1 },
        { id: 2, trip_id: 1, category: 'Park Bag', item: 'Rain Ponchos', packed: 0 },
        { id: 3, trip_id: 1, category: 'Park Bag', item: 'Refillable Water Bottles', packed: 1 },
        { id: 4, trip_id: 1, category: 'Essentials', item: 'MagicBands & Lanyards', packed: 0 },
        { id: 5, trip_id: 1, category: 'Clothing', item: 'Broken-in Walking Sneakers', packed: 0 },
      ],
      runDisneyEvents: [],
      runDisneyCountdowns: [],
      sheetUrl: '',
    },
    timers: [],
    connSolves: [{ id: 1, solver_name: 'Mom', solve_seconds: 84, mistakes: 0, hints_used: 0 }],
    cwSolves: [{ id: 2, solver_name: 'Mom', solve_seconds: 62, mistakes: 0, hints_used: 0 }],
  };
}

let state: DemoState | null = null;
function getState(): DemoState {
  if (!state) state = createInitialDemoState();
  return state;
}

function getDemoWeather(): WeatherData {
  const days = [0, 1, 2, 3, 4].map((offset) => ({
    date: isoDateOffset(offset),
    high: [42, 46, 39, 44, 49][offset],
    low: [28, 31, 24, 29, 34][offset],
    feelsHigh: [38, 43, 33, 41, 47][offset],
    feelsLow: [22, 26, 18, 25, 30][offset],
    precipProb: [10, 20, 45, 10, 5][offset],
    windMax: [11, 9, 16, 8, 10][offset],
    uvMax: [3, 4, 2, 4, 5][offset],
    sunrise: '7:24 AM',
    sunset: '4:48 PM',
    icon: ['⛅', '☀️', '❄️', '🌤️', '☀️'][offset],
    description: ['Partly Cloudy', 'Crisp & Sunny', 'Light Flurries', 'Mostly Sunny', 'Sunny & Mild'][offset],
    hourly: [
      { time: '9 AM', temp: 31 + offset, precipProb: 10, icon: '⛅', description: 'Cool morning' },
      { time: '12 PM', temp: 38 + offset, precipProb: 10, icon: '☀️', description: 'Bright midday' },
      { time: '3 PM', temp: 42 + offset, precipProb: 15, icon: '⛅', description: 'Afternoon high' },
      { time: '6 PM', temp: 36 + offset, precipProb: 10, icon: '🌙', description: 'Clear evening' },
    ],
  }));

  return {
    city: getState().settings.weather_city || 'Des Moines, IA',
    temperature: 41,
    feelsLike: 37,
    description: 'Partly Cloudy',
    icon: '⛅',
    high: 42,
    low: 28,
    units: 'fahrenheit',
    daily: days,
    updatedAt: new Date().toISOString(),
  };
}

function getDemoSports(): SportsTeamStatus[] {
  return [
    {
      id: 'reinsvold-hockey-league',
      name: 'Reinsvold Hockey League',
      shortName: 'Reinsvold Hockey League',
      sport: 'RHL',
      icon: '🏒',
      record: 'USA leads 2-1',
      statusType: 'recent',
      lastScore: 'USA 5 - Canada 4',
      lastDetail: 'OT Winner!',
      matchup: 'USA 5 - Canada 4',
      detail: 'USA leads 2-1 · OT Winner!',
    },
    {
      id: 'nebraska-vb',
      name: 'Nebraska Cornhuskers Volleyball',
      shortName: 'Nebraska VB',
      sport: 'NCAA VB',
      icon: '🏐',
      record: '28-2',
      statusType: 'recent',
      lastScore: 'W 3-0 vs Wisconsin',
      nextGame: 'vs Penn State',
      nextDetail: 'Fri 7:00 PM',
      matchup: 'vs Penn State',
      detail: 'Fri 7:00 PM',
    },
    {
      id: 'iowa-wild',
      name: 'Iowa Wild',
      shortName: 'Iowa Wild',
      sport: 'AHL',
      icon: '🏒',
      record: '14-9-2',
      statusType: 'upcoming',
      lastScore: 'W 4-2 vs Milwaukee',
      nextGame: 'vs Rockford',
      nextDetail: 'Tonight 7:00 PM',
      matchup: 'vs Rockford',
      detail: 'Tonight 7:00 PM',
    },
    {
      id: 'bills',
      name: 'Buffalo Bills',
      shortName: 'Buffalo Bills',
      sport: 'NFL',
      icon: '🏈',
      record: '10-2',
      statusType: 'upcoming',
      lastScore: 'W 35-10 vs SF',
      nextGame: '@ LA Rams',
      nextDetail: 'Sun 3:25 PM',
      matchup: '@ LA Rams',
      detail: 'Sun 3:25 PM',
    },
    {
      id: 'la-kings',
      name: 'Los Angeles Kings',
      shortName: 'LA Kings',
      sport: 'NHL',
      icon: '👑',
      record: '16-8-3',
      statusType: 'recent',
      lastScore: 'W 3-1 vs Dallas',
      nextGame: 'vs Minnesota',
      nextDetail: 'Sat 7:00 PM',
      matchup: 'vs Minnesota',
      detail: 'Sat 7:00 PM',
    },
  ];
}

function getDemoPhotos(): OnThisDayPayload {
  const photos = [
    {
      id: makePostcardDataUrl('Magic Kingdom Fireworks', 'Main Street U.S.A. · Family Memories', '#1e2b58', '#6b4984', '🏰'),
      name: 'Magic_Kingdom_Evening.jpg',
      year: 2022,
      label: 'On This Day in 2022',
    },
    {
      id: makePostcardDataUrl('Snowy Midwest Morning', 'Hot Cocoa & Sledding Hill', '#2c5364', '#4ca1af', '❄️'),
      name: 'Winter_Snow_Day.jpg',
      year: 2019,
      label: 'On This Day in 2019',
    },
    {
      id: makePostcardDataUrl('runDisney Finish Line', '13.1 Miles & Shiny Medals!', '#8e44ad', '#c8952e', '🏅'),
      name: 'runDisney_Finish.jpg',
      year: 2023,
      label: 'On This Day in 2023',
    },
    {
      id: makePostcardDataUrl('Autumn Apple Orchard', 'Warm Cider & Donuts', '#b3541e', '#d99b26', '🍎'),
      name: 'Fall_Orchard_Trip.jpg',
      year: 2021,
      label: 'This Week in 2021',
    },
  ];
  return { configured: true, accessible: true, mode: 'exact_day', photos };
}

export async function handleDemoRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const s = getState();
  const cleanPath = path.split('?')[0];
  const m = method.toUpperCase();
  const b = (body || {}) as Record<string, unknown>;

  // Settings
  if (cleanPath === '/api/settings') {
    if (m === 'PUT' || m === 'POST') {
      Object.assign(s.settings, b);
      return { ok: true, settings: s.settings } as T;
    }
    return { ...s.settings } as T;
  }

  // Members
  if (cleanPath === '/api/members') {
    if (m === 'POST') {
      const mem: FamilyMember = {
        id: s.nextId++,
        name: String(b.name || 'Member'),
        color: String(b.color || '#3b6ea5'),
        avatar: String(b.avatar || '🙂'),
        google_calendar_id: null,
        sort_order: s.members.length + 1,
      };
      s.members.push(mem);
      return mem as T;
    }
    return [...s.members] as T;
  }
  if (cleanPath.startsWith('/api/members/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.members = s.members.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
    if (m === 'PUT') {
      s.members = s.members.map((x) => (x.id === id ? { ...x, ...(b as Partial<FamilyMember>) } : x));
      return { ok: true } as T;
    }
  }

  // Events
  if (cleanPath === '/api/events') {
    if (m === 'POST') {
      const ev: CalendarEvent = {
        id: s.nextId++,
        google_event_id: null,
        google_calendar_id: null,
        title: String(b.title || 'New Event'),
        description: String(b.description || ''),
        location: String(b.location || ''),
        start_time: String(b.start_time || `${isoDateOffset(0)}T12:00:00`),
        end_time: String(b.end_time || `${isoDateOffset(0)}T13:00:00`),
        all_day: b.all_day ? 1 : 0,
        member_id: b.member_id ? Number(b.member_id) : null,
        is_rundisney: b.is_rundisney ? 1 : 0,
        rundisney_completed: 0,
        color: b.color ? String(b.color) : '#c8952e',
      };
      s.events.push(ev);
      return ev as T;
    }
    return [...s.events] as T;
  }
  if (cleanPath.startsWith('/api/events/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.events = s.events.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
    if (m === 'PUT') {
      s.events = s.events.map((x) => (x.id === id ? { ...x, ...(b as Partial<CalendarEvent>) } : x));
      return { ok: true } as T;
    }
  }

  // Google status
  if (cleanPath === '/api/google/status') {
    return { configured: false, connected: false, lastSync: s.settings.google_last_sync, calendars: [] } as T;
  }

  // Todos
  if (cleanPath === '/api/todos') {
    if (m === 'POST') {
      const item: TodoItem = {
        id: s.nextId++,
        member_id: b.member_id ? Number(b.member_id) : null,
        title: String(b.title || 'New To-Do'),
        completed: 0,
        due_date: b.due_date ? String(b.due_date) : null,
        priority: String(b.priority || 'normal'),
      };
      s.todos.unshift(item);
      return item as T;
    }
    return [...s.todos] as T;
  }
  if (cleanPath.startsWith('/api/todos/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.todos = s.todos.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
    if (m === 'PUT') {
      s.todos = s.todos.map((x) =>
        x.id === id
          ? { ...x, ...(b as Partial<TodoItem>), completed: b.completed !== undefined ? (b.completed ? 1 : 0) : x.completed }
          : x
      );
      return { ok: true } as T;
    }
  }

  // Meals & Recipes
  if (cleanPath === '/api/meals') {
    if (m === 'POST') {
      const date = String(b.date || isoDateOffset(0));
      const entry: MealPlanEntry = {
        id: s.nextId++,
        date,
        meal_name: String(b.meal_name || 'Dinner'),
        recipe_id: b.recipe_id ? Number(b.recipe_id) : null,
        notes: String(b.notes || ''),
        ingredients: Array.isArray(b.ingredients) ? (b.ingredients as MealPlanEntry['ingredients']) : [],
      };
      s.meals = [...s.meals.filter((x) => x.date !== date), entry];
      return entry as T;
    }
    return [...s.meals] as T;
  }
  if (cleanPath.startsWith('/api/meals/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.meals = s.meals.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
  }
  if (cleanPath === '/api/recipes') {
    if (m === 'POST') {
      const r: Recipe = {
        id: s.nextId++,
        name: String(b.name || 'New Recipe'),
        notes: String(b.notes || ''),
        tags: String(b.tags || ''),
        ingredients: Array.isArray(b.ingredients) ? (b.ingredients as Recipe['ingredients']) : [],
      };
      s.recipes.push(r);
      return r as T;
    }
    return [...s.recipes] as T;
  }
  if (cleanPath.startsWith('/api/recipes/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.recipes = s.recipes.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
  }

  // Shopping Lists
  if (cleanPath === '/api/lists') {
    if (m === 'POST') {
      const lst: CustomList = {
        id: s.nextId++,
        name: String(b.name || 'New List'),
        icon: String(b.icon || '📝'),
        is_grocery: b.is_grocery ? 1 : 0,
        items: [],
      };
      s.lists.push(lst);
      return lst as T;
    }
    return s.lists.map((l) => ({ ...l, items: [...l.items] })) as T;
  }
  const addItemsMatch = cleanPath.match(/^\/api\/lists\/(\d+)\/items$/);
  if (addItemsMatch && m === 'POST') {
    const listId = Number(addItemsMatch[1]);
    const lst = s.lists.find((l) => l.id === listId);
    if (lst) {
      const toAdd = Array.isArray(b.items)
        ? (b.items as { name: string; category?: string; quantity?: string }[])
        : [{ name: String(b.name || 'Item'), category: String(b.category || 'General'), quantity: String(b.quantity || '') }];
      for (const it of toAdd) {
        if (!it.name?.trim()) continue;
        lst.items.push({
          id: s.nextId++,
          list_id: listId,
          name: it.name.trim(),
          category: it.category || 'General',
          quantity: it.quantity || '',
          checked: 0,
        });
      }
    }
    return { ok: true } as T;
  }
  const clearCheckedMatch = cleanPath.match(/^\/api\/lists\/(\d+)\/clear-checked$/);
  if (clearCheckedMatch && m === 'POST') {
    const listId = Number(clearCheckedMatch[1]);
    const lst = s.lists.find((l) => l.id === listId);
    if (lst) lst.items = lst.items.filter((i) => !i.checked);
    return { ok: true } as T;
  }
  const itemMatch = cleanPath.match(/^\/api\/lists\/items\/(\d+)$/);
  if (itemMatch) {
    const itemId = Number(itemMatch[1]);
    for (const lst of s.lists) {
      if (m === 'DELETE') {
        lst.items = lst.items.filter((i) => i.id !== itemId);
      } else if (m === 'PUT') {
        lst.items = lst.items.map((i) =>
          i.id === itemId
            ? { ...i, ...(b as Partial<CustomList['items'][number]>), checked: b.checked !== undefined ? (b.checked ? 1 : 0) : i.checked }
            : i
        );
      }
    }
    return { ok: true } as T;
  }

  // Countdowns
  if (cleanPath === '/api/countdowns') {
    if (m === 'POST') {
      const c: Countdown = {
        id: s.nextId++,
        title: String(b.title || 'Countdown'),
        target_date: String(b.target_date || isoDateOffset(30)),
        end_date: b.end_date ? String(b.end_date) : '',
        icon: String(b.icon || '✨'),
        color: String(b.color || '#c8952e'),
        is_disney: b.is_disney ? 1 : 0,
        is_rundisney: b.is_rundisney ? 1 : 0,
        notes: String(b.notes || ''),
      };
      s.countdowns.push(c);
      return c as T;
    }
    return [...s.countdowns] as T;
  }
  if (cleanPath.startsWith('/api/countdowns/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'PUT') {
      const idx = s.countdowns.findIndex((x) => x.id === id);
      if (idx >= 0) {
        s.countdowns[idx] = {
          ...s.countdowns[idx],
          ...(b.title !== undefined ? { title: String(b.title) } : {}),
          ...(b.target_date !== undefined ? { target_date: String(b.target_date) } : {}),
          ...(b.end_date !== undefined ? { end_date: String(b.end_date || '') } : {}),
          ...(b.icon !== undefined ? { icon: String(b.icon) } : {}),
          ...(b.color !== undefined ? { color: String(b.color) } : {}),
          ...(b.notes !== undefined ? { notes: String(b.notes) } : {}),
        };
        return s.countdowns[idx] as T;
      }
    }
    if (m === 'DELETE') {
      s.countdowns = s.countdowns.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
  }

  // Bulletin
  if (cleanPath === '/api/bulletin') {
    if (m === 'POST') {
      const note: BulletinNote = {
        id: s.nextId++,
        title: String(b.title || ''),
        body: String(b.body || ''),
        author: String(b.author || 'Family'),
        color: String(b.color || '#f4d35e'),
        pinned: 1,
        created_at: new Date().toISOString(),
      };
      s.bulletin.unshift(note);
      return note as T;
    }
    return [...s.bulletin] as T;
  }
  if (cleanPath.startsWith('/api/bulletin/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.bulletin = s.bulletin.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
  }

  // Doodles
  if (cleanPath === '/api/doodles') {
    if (m === 'POST') {
      const d: Doodle = {
        id: s.nextId++,
        title: String(b.title || 'Family Doodle'),
        author: String(b.author || 'Family'),
        filename: String(b.imageData || makeSampleDoodleUrl()),
        pinned: 1,
        created_at: new Date().toISOString(),
      };
      s.doodles.unshift(d);
      return d as T;
    }
    return [...s.doodles] as T;
  }
  if (cleanPath.startsWith('/api/doodles/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.doodles = s.doodles.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
    if (m === 'PUT') {
      s.doodles = s.doodles.map((x) => {
        if (x.id !== id) return x;
        return {
          ...x,
          title: b.title !== undefined ? String(b.title) : x.title,
          author: b.author !== undefined ? String(b.author) : x.author,
          filename: b.imageData ? String(b.imageData) : x.filename,
          pinned: b.pinned !== undefined ? (b.pinned ? 1 : 0) : x.pinned,
        };
      });
      return { ok: true } as T;
    }
  }

  // Disney Hub
  if (cleanPath === '/api/disney') {
    return {
      ...s.disney,
      runDisneyEvents: s.events.filter((e) => e.is_rundisney),
      runDisneyCountdowns: s.countdowns.filter((c) => c.is_rundisney),
    } as T;
  }
  if (cleanPath.startsWith('/api/disney/milestones/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'PUT') {
      s.disney.milestones = s.disney.milestones.map((x) =>
        x.id === id ? { ...x, completed: b.completed ? 1 : 0 } : x
      );
      return { ok: true } as T;
    }
  }
  if (cleanPath.startsWith('/api/disney/packing/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'PUT') {
      s.disney.packing = s.disney.packing.map((x) =>
        x.id === id ? { ...x, packed: b.packed ? 1 : 0 } : x
      );
      return { ok: true } as T;
    }
    if (m === 'DELETE') {
      s.disney.packing = s.disney.packing.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
  }
  if (cleanPath === '/api/disney/packing' && m === 'POST') {
    s.disney.packing.push({
      id: s.nextId++,
      trip_id: 1,
      category: String(b.category || 'Park Bag'),
      item: String(b.item || 'New Item'),
      packed: 0,
    });
    return { ok: true } as T;
  }

  // Timers
  if (cleanPath === '/api/timers') {
    if (m === 'POST') {
      const dur = Math.max(5, Number(b.duration_seconds || 300));
      const t: TimerItem = {
        id: s.nextId++,
        kind: b.kind === 'reminder' ? 'reminder' : 'timer',
        label: String(b.label || 'Kitchen Timer'),
        duration_seconds: dur,
        target_time: new Date(Date.now() + dur * 1000).toISOString(),
        paused_remaining_seconds: null,
        dismissed: 0,
      };
      s.timers.push(t);
      return t as T;
    }
    return [...s.timers] as T;
  }
  if (cleanPath.startsWith('/api/timers/')) {
    const id = Number(cleanPath.split('/').pop());
    if (m === 'DELETE') {
      s.timers = s.timers.filter((x) => x.id !== id);
      return { ok: true } as T;
    }
    if (m === 'PUT') {
      if (b.action === 'dismiss') {
        s.timers = s.timers.filter((x) => x.id !== id);
      } else if (b.action === 'snooze') {
        const add = Number(b.add_seconds || 300);
        s.timers = s.timers.map((x) =>
          x.id === id ? { ...x, target_time: new Date(Date.now() + add * 1000).toISOString(), paused_remaining_seconds: null } : x
        );
      }
      return { ok: true } as T;
    }
  }

  // Weather, Sports & Photos
  if (cleanPath === '/api/weather') return getDemoWeather() as T;
  if (cleanPath === '/api/sports') return getDemoSports() as T;
  if (cleanPath === '/api/sports/bubble-hockey') {
    return {
      leagueName: 'Reinsvold Hockey League',
      liveGame: null,
      recentGames: [
        {
          id: 1,
          home_team: 'USA',
          away_team: 'Canada',
          home_score: 5,
          away_score: 4,
          status: 'final',
          series_summary: 'USA leads 2-1',
          note: 'OT Winner!',
          updated_at: new Date().toISOString(),
        },
        {
          id: 2,
          home_team: 'Canada',
          away_team: 'USA',
          home_score: 4,
          away_score: 2,
          status: 'final',
          series_summary: 'Series tied 1-1',
          note: 'Final',
          updated_at: new Date(Date.now() - 86400000).toISOString(),
        },
      ],
    } as T;
  }
  if (cleanPath === '/api/photos/on-this-day') return getDemoPhotos() as T;
  if (cleanPath === '/api/photos') {
    const otd = getDemoPhotos();
    const ps: PhotoStatus = {
      configured: true,
      path: 'Demo Photo Archive',
      accessible: true,
      photos: otd.photos.map((p) => ({ id: p.id, name: p.name })),
    };
    return ps as T;
  }

  // Daily Puzzles
  if (cleanPath === '/api/puzzles/today') {
    return {
      dateKey: isoDateOffset(0),
      connections: {
        puzzle: DEMO_CONNECTIONS[0],
        solvedBy: s.connSolves.map((x) => x.solver_name).join(', '),
        solveSeconds: s.connSolves[0]?.solve_seconds ?? null,
        hintsUsed: 0,
        solves: [...s.connSolves],
      },
      crossword: {
        puzzle: DEMO_CROSSWORDS[0],
        solvedBy: s.cwSolves.map((x) => x.solver_name).join(', '),
        solveSeconds: s.cwSolves[0]?.solve_seconds ?? null,
        hintsUsed: s.cwSolves[0]?.hints_used ?? 0,
        solves: [...s.cwSolves],
      },
    } as T;
  }
  if (cleanPath === '/api/puzzles/connections/new') {
    const next = DEMO_CONNECTIONS[Math.floor(Math.random() * DEMO_CONNECTIONS.length)];
    return { puzzle: next, isBonus: true, solvedBy: '', solveSeconds: null, hintsUsed: 0, solves: [] } as T;
  }
  if (cleanPath === '/api/puzzles/crossword/next') {
    const cur = String(b.currentTitle || '');
    const idx = DEMO_CROSSWORDS.findIndex((c) => c.title === cur);
    const next = DEMO_CROSSWORDS[(idx + 1) % DEMO_CROSSWORDS.length];
    return { puzzle: next, isBonus: true, solvedBy: '', solveSeconds: null, hintsUsed: 0, solves: [] } as T;
  }
  if (cleanPath === '/api/puzzles/solve') {
    const kind = b.kind === 'crossword' ? 'crossword' : 'connections';
    const rec: PuzzleSolveRecord = {
      id: s.nextId++,
      solver_name: String(b.solvedBy || 'Family'),
      solve_seconds: b.solveSeconds !== null && b.solveSeconds !== undefined ? Number(b.solveSeconds) : null,
      mistakes: Number(b.mistakes || 0),
      hints_used: Number(b.hintsUsed || 0),
    };
    if (kind === 'connections') {
      s.connSolves = [...s.connSolves.filter((x) => x.solver_name !== rec.solver_name), rec];
      return { ok: true, solves: [...s.connSolves] } as T;
    } else {
      s.cwSolves = [...s.cwSolves.filter((x) => x.solver_name !== rec.solver_name), rec];
      return { ok: true, solves: [...s.cwSolves] } as T;
    }
  }

  // Voice / Gemini Assistant Demo
  if (cleanPath === '/api/assistant/memories') {
    if (m === 'POST') return { ok: true, id: s.nextId++, fact: String(b.fact || '') } as T;
    return {
      assistantName: s.settings.assistant_name || '',
      memories: [{ id: 1, fact: 'Mom loves Hy-Vee Honeycrisp apples and British tea!', created_at: new Date().toISOString() }],
    } as T;
  }
  if (cleanPath.startsWith('/api/assistant/memories/') && m === 'DELETE') {
    return { ok: true } as T;
  }
  if (cleanPath === '/api/assistant/ask') {
    const prompt = String(b.message || '').trim();
    return {
      reply: `You’re exploring the interactive GitHub Pages demo! On our home wall display, Google Gemini answers "${prompt || 'your question'}" live and can add groceries, create calendar events, set kitchen timers, and search the web hands-free.`,
      actions: [],
    } as T;
  }

  return { ok: true } as T;
}
