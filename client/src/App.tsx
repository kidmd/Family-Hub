import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAwayIowaWildEvent } from './utils/eventDisplay';
import {
  Calendar,
  Camera,
  CheckSquare,
  Castle,
  Home,
  Image,
  Lock,
  Mic,
  Moon,
  Music,
  Newspaper,
  Palette,
  Puzzle,
  Settings as SettingsIcon,
  ShoppingCart,
  Sparkles,
  Sun,
  Timer,
  Unlock,
  UtensilsCrossed,
} from 'lucide-react';
import { api } from './api';
import { isDemoMode } from './demoApi';
import {
  BubbleHockeyPayload,
  BulletinNote,
  CalendarEvent,
  Countdown,
  CustomList,
  DisneyPayload,
  Doodle,
  FamilyMember,
  GoogleStatus,
  MealPlanEntry,
  NavTab,
  OnThisDayPayload,
  PhotoStatus,
  Recipe,
  Settings,
  SportsTeamStatus,
  TimerItem,
  TodayPuzzlesPayload,
  TodoItem,
  WeatherData,
} from './types';
import { OverviewView } from './modules/OverviewView';
import { CalendarView } from './modules/CalendarView';
import { TodosView } from './modules/TodosView';
import { MealsListsView } from './modules/MealsListsView';
import { ShoppingView } from './modules/ShoppingView';
import { DisneyView } from './modules/DisneyView';
import { DrawingPadView } from './modules/DrawingPadView';
import { PuzzlesView } from './modules/PuzzlesView';
import { SonosView } from './modules/SonosView';
import { SettingsView } from './modules/SettingsView';
import { ScreensaverOverlay } from './components/ScreensaverOverlay';
import { VoiceAssistantModal } from './components/VoiceAssistantModal';
import { MorningBriefModal } from './components/MorningBriefModal';
import { CurrentWeatherModal } from './components/CurrentWeatherModal';
import { PhotoUploadModal } from './components/PhotoUploadModal';
import { TouchKeyboard } from './components/TouchKeyboard';
import { PinModal } from './components/PinModal';
import { getSavedVoiceName, setSavedVoiceName, speakWithHubVoice } from './utils/speechVoice';
import { formatRemaining, getTimerRemainingSeconds, TimersModal } from './components/TimersModal';

function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.36);
    });
  } catch {
    // audio context may require prior user gesture
  }
}

function isWithinSleepWindow(now: Date, startHHMM: string, endHHMM: string): boolean {
  if (!startHHMM || !endHHMM) return false;
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const cur = now.getHours() * 60 + now.getMinutes();
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<NavTab>('overview');
  const [puzzleInitialGame, setPuzzleInitialGame] = useState<'connections' | 'crossword'>('connections');
  const [now, setNow] = useState(() => new Date());

  const [settings, setSettings] = useState<Settings>({
    hub_name: 'Our Family Hub',
    setup_complete: 'false',
    weather_city: 'Orlando, FL',
    weather_lat: '28.5383',
    weather_lon: '-81.3792',
    weather_units: 'fahrenheit',
    nas_photo_path: '',
    screensaver_idle_minutes: '10',
    screensaver_interval_seconds: '15',
    sleep_enabled: 'true',
    sleep_start: '22:00',
    sleep_end: '06:00',
    google_client_id: '',
    google_client_secret: '',
    google_last_sync: '',
    theme_mode: 'storybook',
  });

  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus | null>(null);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [meals, setMeals] = useState<MealPlanEntry[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [lists, setLists] = useState<CustomList[]>([]);
  const [countdowns, setCountdowns] = useState<Countdown[]>([]);
  const [bulletin, setBulletin] = useState<BulletinNote[]>([]);
  const [doodles, setDoodles] = useState<Doodle[]>([]);
  const [disney, setDisney] = useState<DisneyPayload | null>(null);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [photos, setPhotos] = useState<PhotoStatus | null>(null);
  const [onThisDay, setOnThisDay] = useState<OnThisDayPayload | null>(null);
  const [timers, setTimers] = useState<TimerItem[]>([]);
  const [sports, setSports] = useState<SportsTeamStatus[]>([]);
  const [bubbleHockey, setBubbleHockey] = useState<BubbleHockeyPayload | null>(null);
  const [puzzles, setPuzzles] = useState<TodayPuzzlesPayload | null>(null);

  const [overlayMode, setOverlayMode] = useState<'none' | 'photos' | 'newspaper' | 'sleep'>('none');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceHandsFree, setVoiceHandsFree] = useState(false);
  const [voiceSpeakerName, setVoiceSpeakerName] = useState<string | null>(null);
  const [photoCommand, setPhotoCommand] = useState<{ action: string; nonce: number } | null>(null);
  const [calendarViewCommand, setCalendarViewCommand] = useState<{ mode: 'day' | 'week' | 'month'; nonce: number } | null>(null);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [modalMicListening, setModalMicListening] = useState(false);
  const [morningBriefOpen, setMorningBriefOpen] = useState(false);
  const [timersOpen, setTimersOpen] = useState(false);
  const [weatherModalOpen, setWeatherModalOpen] = useState(false);
  const [photoUploadOpen, setPhotoUploadOpen] = useState(
    () => new URLSearchParams(window.location.search).get('upload') === '1'
  );
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddText, setQuickAddText] = useState('');
  const [grandkidMode, setGrandkidMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hub_grandkid_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const grandkidModeRef = useRef(grandkidMode);
  useEffect(() => {
    grandkidModeRef.current = grandkidMode;
  }, [grandkidMode]);

  const enableGrandkidMode = useCallback(() => {
    setGrandkidMode(true);
    try {
      localStorage.setItem('hub_grandkid_mode', 'true');
    } catch {
      // ignore
    }
    setQuickAddOpen(false);
    setPhotoUploadOpen(false);
    setTab((prev) =>
      ['shopping', 'todos', 'meals', 'sonos', 'settings'].includes(prev) ? 'overview' : prev
    );
  }, []);

  const unlockGrandkidMode = useCallback(() => {
    setGrandkidMode(false);
    setPinModalOpen(false);
    lastActivity.current = Date.now();
    try {
      localStorage.setItem('hub_grandkid_mode', 'false');
    } catch {
      // ignore
    }
  }, []);
  const [magicImportSignal, setMagicImportSignal] = useState(0);
  const [liveToast, setLiveToast] = useState('');
  const liveToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announcedTimersRef = useRef<Set<number>>(new Set());
  const sleepSnoozeUntil = useRef<number>(0);
  const lastActivity = useRef<number>(Date.now());

  const refreshAll = useCallback(async () => {
    try {
      const [
        s,
        m,
        ev,
        gs,
        td,
        ml,
        rc,
        ls,
        cd,
        bn,
        dd,
        ds,
        tm,
      ] = await Promise.all([
        api.get<Settings>('/api/settings'),
        api.get<FamilyMember[]>('/api/members'),
        api.get<CalendarEvent[]>('/api/events'),
        api.get<GoogleStatus>('/api/google/status'),
        api.get<TodoItem[]>('/api/todos'),
        api.get<MealPlanEntry[]>('/api/meals'),
        api.get<Recipe[]>('/api/recipes'),
        api.get<CustomList[]>('/api/lists'),
        api.get<Countdown[]>('/api/countdowns'),
        api.get<BulletinNote[]>('/api/bulletin'),
        api.get<Doodle[]>('/api/doodles'),
        api.get<DisneyPayload>('/api/disney'),
        api.get<TimerItem[]>('/api/timers'),
      ]);
      setSettings(s);
      const localVoice = getSavedVoiceName();
      if (localVoice && s.hub_voice_name !== localVoice) {
        api.put('/api/settings', { hub_voice_name: localVoice }).catch(() => {});
      } else if (!localVoice && s.hub_voice_name) {
        setSavedVoiceName(s.hub_voice_name);
      }
      setMembers(m);
      setEvents(ev.filter((e) => !isAwayIowaWildEvent(e)));
      setGoogleStatus(gs);
      setTodos(td);
      setMeals(ml);
      setRecipes(rc);
      setLists(ls);
      setCountdowns(cd);
      setBulletin(bn);
      setDoodles(dd);
      setDisney(ds);
      setTimers(tm);
    } catch (err) {
      console.error('Failed loading hub data:', err);
    }
  }, []);

  const refreshPhotos = useCallback(async () => {
    try {
      const otd = await api.get<OnThisDayPayload & { scanning?: boolean }>('/api/photos/on-this-day');
      setOnThisDay(otd);
      if (otd.scanning) {
        setTimeout(() => {
          api.get<OnThisDayPayload>('/api/photos/on-this-day').then(setOnThisDay).catch(() => {});
        }, 3500);
      }
    } catch {
      // optional
    }
    try {
      const ph = await api.get<PhotoStatus>('/api/photos');
      setPhotos(ph);
    } catch {
      // optional
    }
  }, []);

  const refreshWeather = useCallback(async () => {
    try {
      const w = await api.get<WeatherData>('/api/weather');
      setWeather(w);
    } catch {
      // weather optional offline
    }
  }, []);

  const refreshSports = useCallback(async () => {
    try {
      const [sp, bh] = await Promise.all([
        api.get<SportsTeamStatus[]>('/api/sports'),
        api.get<BubbleHockeyPayload>('/api/sports/bubble-hockey'),
      ]);
      setSports(sp);
      setBubbleHockey(bh);
    } catch {
      // sports optional offline
    }
  }, []);

  const refreshPuzzles = useCallback(async () => {
    try {
      const pz = await api.get<TodayPuzzlesPayload>('/api/puzzles/today');
      setPuzzles(pz);
    } catch {
      // puzzles optional
    }
  }, []);

  useEffect(() => {
    refreshAll();
    refreshWeather();
    refreshPhotos();
    refreshSports();
    refreshPuzzles();
    const dataTimer = setInterval(refreshAll, 60 * 1000);
    const weatherTimer = setInterval(refreshWeather, 15 * 60 * 1000);
    const photoTimer = setInterval(refreshPhotos, 30 * 60 * 1000);
    const sportsTimer = setInterval(refreshSports, 10 * 60 * 1000);
    const puzzlesTimer = setInterval(refreshPuzzles, 5 * 60 * 1000);

    // Live SSE stream for hands-free wake-word actions & screen wake (disabled in static Demo Mode)
    let es: EventSource | null = null;
    if (!isDemoMode()) {
      es = new EventSource('/api/hub-events');
      es.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as {
            type: string;
            active?: boolean;
            reply?: string;
            speakerName?: string | null;
            actions?: { type?: string; summary: string }[];
          };
          if (msg.type === 'voice_state') {
            const active = Boolean(msg.active);
            setVoiceConnected(active);
            if (active) {
              lastActivity.current = Date.now();
              setOverlayMode((prev) => (prev === 'photos' || prev === 'newspaper' ? 'none' : prev));
            }
          } else if (msg.type === 'timer_update') {
            api.get<TimerItem[]>('/api/timers').then(setTimers).catch(() => {});
          } else if (msg.type === 'todos_update') {
            api.get<TodoItem[]>('/api/todos').then(setTodos).catch(() => {});
          } else if (msg.type === 'doodles_update') {
            api.get<Doodle[]>('/api/doodles').then(setDoodles).catch(() => {});
          } else if (msg.type === 'sports_update') {
            refreshSports();
          } else if (msg.type === 'photos_update') {
            refreshPhotos();
          } else if (msg.type === 'assistant_action') {
            lastActivity.current = Date.now();
            setOverlayMode((prev) => (prev === 'photos' || prev === 'newspaper' ? 'none' : prev));
            const screenAct = msg.actions?.find((a) => a.type === 'control_screen');
            if (screenAct?.summary) {
              const target = screenAct.summary.toLowerCase();
              if (target === 'photos' || target === 'newspaper') {
                setOverlayMode(target);
              } else if (target === 'sleep') {
                setOverlayMode('sleep');
                setVoiceOpen(false);
              } else if (['next_photo', 'prev_photo', 'pause_photos', 'resume_photos', 'hide_photo'].includes(target)) {
                if (target === 'hide_photo' && grandkidModeRef.current) return;
                setOverlayMode('photos');
                setPhotoCommand({ action: target, nonce: Date.now() });
              } else if (target === 'calendar_day' || target === 'calendar_week' || target === 'calendar_month') {
                const mode = target.replace('calendar_', '') as 'day' | 'week' | 'month';
                setOverlayMode('none');
                setTab('calendar');
                setCalendarViewCommand({ mode, nonce: Date.now() });
              } else if (target === 'morning_brief') {
                setOverlayMode('none');
                setMorningBriefOpen(true);
              } else if (target === 'weather') {
                setOverlayMode('none');
                setWeatherModalOpen(true);
              } else if (
                ['overview', 'calendar', 'todos', 'meals', 'shopping', 'disney', 'draw', 'puzzles', 'sonos', 'settings'].includes(
                  target
                )
              ) {
                if (
                  grandkidModeRef.current &&
                  ['todos', 'meals', 'shopping', 'sonos', 'settings'].includes(target)
                ) {
                  return;
                }
                setOverlayMode('none');
                setTab(target as NavTab);
              }
            }
            if (msg.actions?.some((a) => a.type === 'wake_live_duplex')) {
              sleepSnoozeUntil.current = Date.now() + 15 * 60 * 1000;
              setOverlayMode('none');
              setVoiceHandsFree(true);
              setVoiceSpeakerName(msg.speakerName || null);
              setVoiceOpen((prev) => {
                if (prev) {
                  setTimeout(() => setVoiceOpen(true), 50);
                  return false;
                }
                return true;
              });
              return;
            }
            refreshAll();
            const spokenText =
              (msg.reply && msg.reply.trim()) ||
              (msg.actions && msg.actions.length > 0
                ? msg.actions.map((a) => a.summary).join(' · ')
                : 'Updated!');
            setLiveToast(`🎙️ ${spokenText}`);
            if (liveToastTimerRef.current) clearTimeout(liveToastTimerRef.current);
            liveToastTimerRef.current = setTimeout(() => setLiveToast(''), 14000);
          }
        } catch {
          // ignore malformed SSE
        }
      };
    }

    return () => {
      clearInterval(dataTimer);
      clearInterval(weatherTimer);
      clearInterval(photoTimer);
      clearInterval(sportsTimer);
      clearInterval(puzzlesTimer);
      es?.close();
    };
  }, [refreshAll, refreshWeather, refreshPhotos, refreshSports, refreshPuzzles]);

  // Apply theme attribute
  useEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      settings.theme_mode === 'starlight'
        ? 'starlight'
        : settings.theme_mode === 'christmas'
        ? 'christmas'
        : 'storybook'
    );
    document.title = settings.hub_name || 'Family Hub';
  }, [settings.theme_mode, settings.hub_name]);

  // Clock + Idle Screensaver + Scheduled Sleep Mode monitor
  useEffect(() => {
    const bump = () => {
      lastActivity.current = Date.now();
    };
    window.addEventListener('pointerdown', bump);
    window.addEventListener('keydown', bump);

    const tick = setInterval(() => {
      const current = new Date();
      setNow(current);
      if (isMobile) return;

      // Check scheduled sleep mode
      if (
        settings.sleep_enabled === 'true' &&
        Date.now() > sleepSnoozeUntil.current &&
        isWithinSleepWindow(current, settings.sleep_start, settings.sleep_end)
      ) {
        setOverlayMode('sleep');
        return;
      }

      // Check idle auto-lock for Grandkid Mode (per-device)
      const autoLockMin = Number(settings.grandkid_autolock_minutes || '0');
      if (
        !grandkidModeRef.current &&
        autoLockMin > 0 &&
        Date.now() - lastActivity.current > autoLockMin * 60 * 1000
      ) {
        enableGrandkidMode();
      }

      // Check idle screensaver timeout
      const idleMin = Number(settings.screensaver_idle_minutes || '0');
      const idleStyle = settings.screensaver_style === 'photos' ? 'photos' : 'newspaper';
      if (idleMin > 0 && Date.now() - lastActivity.current > idleMin * 60 * 1000) {
        setOverlayMode((prev) => (prev === 'none' ? idleStyle : prev));
      }
    }, 1000);

    return () => {
      clearInterval(tick);
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
    };
  }, [
    settings.sleep_enabled,
    settings.sleep_start,
    settings.sleep_end,
    settings.screensaver_idle_minutes,
    settings.screensaver_style,
    settings.grandkid_autolock_minutes,
    enableGrandkidMode,
    isMobile,
  ]);

  const nextEvent = useMemo(() => {
    const isoNow = new Date().toISOString();
    return events.find((e) => e.start_time >= isoNow) || null;
  }, [events]);

  const ringingTimers = useMemo(() => {
    const ms = now.getTime();
    return timers.filter(
      (t) => (t.paused_remaining_seconds === null || t.paused_remaining_seconds === undefined) && getTimerRemainingSeconds(t, ms) === 0
    );
  }, [timers, now]);

  const primaryActiveTimer = useMemo(() => {
    return timers.find((t) => t.kind === 'timer') || timers[0] || null;
  }, [timers]);

  // Wake screen, chime, and speak alert when a timer or reminder finishes!
  useEffect(() => {
    if (ringingTimers.length === 0) return;
    setOverlayMode('none');
    lastActivity.current = Date.now();

    for (const rt of ringingTimers) {
      if (!announcedTimersRef.current.has(rt.id)) {
        announcedTimersRef.current.add(rt.id);
        playAlarmChime();
        if (localStorage.getItem('hub_speak_aloud') !== 'false') {
          const spoken =
            rt.kind === 'reminder' ? `Reminder: ${rt.label}` : `Time's up! Your ${rt.label} is done!`;
          speakWithHubVoice(spoken, { cancel: false });
        }
      }
    }

    const chimeLoop = setInterval(() => {
      playAlarmChime();
    }, 4500);
    return () => clearInterval(chimeLoop);
  }, [ringingTimers]);

  const desktopNavItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Home', icon: <Home size={22} /> },
    { id: 'calendar', label: 'Calendar', icon: <Calendar size={22} /> },
    { id: 'shopping', label: 'Shopping', icon: <ShoppingCart size={22} /> },
    { id: 'meals', label: 'Meals', icon: <UtensilsCrossed size={22} /> },
    { id: 'todos', label: 'To-Dos', icon: <CheckSquare size={22} /> },
    { id: 'disney', label: 'Disney', icon: <Castle size={22} /> },
    { id: 'draw', label: 'Draw', icon: <Palette size={22} /> },
    { id: 'puzzles', label: 'Puzzles', icon: <Puzzle size={22} /> },
    { id: 'sonos', label: 'Sonos', icon: <Music size={22} /> },
  ];

  const mobileNavItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Home', icon: <Home size={20} /> },
    { id: 'calendar', label: 'Cal', icon: <Calendar size={20} /> },
    { id: 'shopping', label: 'Shop', icon: <ShoppingCart size={20} /> },
    { id: 'meals', label: 'Meals', icon: <UtensilsCrossed size={20} /> },
    { id: 'todos', label: 'To-Do', icon: <CheckSquare size={20} /> },
  ];

  const hiddenInGrandkid = new Set<NavTab>(['shopping', 'todos', 'meals', 'sonos', 'settings']);
  const visibleNavItems = (isMobile ? mobileNavItems : desktopNavItems).filter(
    (item) => !grandkidMode || !hiddenInGrandkid.has(item.id)
  );

  return (
    <div className="app-shell">
      {/* Bottom Navigation Rail */}
      <aside className="nav-rail">
        {!isMobile && (
          <div className="nav-brand" onClick={() => setTab('overview')} title="Home">
            🏰
          </div>
        )}
        <nav className="nav-items">
          {visibleNavItems.map((item) => (
            <button
              key={item.id}
              className={`nav-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          {isMobile ? (
            !grandkidMode && (
              <>
                <button
                  className="nav-btn"
                  onClick={() => {
                    setTab('calendar');
                    setMagicImportSignal((n) => n + 1);
                  }}
                  title="Magic Import to Calendar"
                >
                  <Sparkles size={20} />
                  <span>Import</span>
                </button>
                <button
                  className={`nav-btn ${quickAddOpen ? 'active' : ''}`}
                  onClick={() => setQuickAddOpen((o) => !o)}
                  title="Quick Add to Shopping List"
                >
                  <span>🛒</span>
                  <span>Quick Add</span>
                </button>
                <button
                  className={`nav-btn ${photoUploadOpen ? 'active' : ''}`}
                  onClick={() => setPhotoUploadOpen(true)}
                  title="Send Photos to Family Hub"
                >
                  <Camera size={20} />
                  <span>Photos</span>
                </button>
              </>
            )
          ) : (
            <>
              <button
                className={`nav-btn ${timersOpen || primaryActiveTimer ? 'active' : ''}`}
                onClick={() => setTimersOpen(true)}
                title="Kitchen Timers & Reminders"
              >
                <Timer size={22} />
                <span>
                  {primaryActiveTimer
                    ? formatRemaining(getTimerRemainingSeconds(primaryActiveTimer, now.getTime()))
                    : 'Timers'}
                </span>
              </button>
              <button
                className={`nav-btn ${overlayMode === 'photos' ? 'active' : ''}`}
                onClick={() => setOverlayMode('photos')}
                title="Launch NAS Photo Frame"
              >
                <Image size={22} />
                <span>Photos</span>
              </button>
              {!grandkidMode && (
                <button
                  className={`nav-btn ${tab === 'settings' ? 'active' : ''}`}
                  onClick={() => setTab('settings')}
                  style={{ marginLeft: 'auto' }}
                  title="Settings"
                >
                  <SettingsIcon size={22} />
                  <span>Settings</span>
                </button>
              )}
            </>
          )}
        </nav>
      </aside>

      {/* Top Bar */}
      <header className="top-bar">
        <div className="top-brand" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1 className="hub-title">
            <span className="gold-sparkle">
              {settings.theme_mode === 'christmas' ? '🎄' : '✦'}
            </span>{' '}
            {settings.hub_name || 'Our Family Hub'}
          </h1>
          {isDemoMode() && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                background: 'rgba(200, 149, 46, 0.2)',
                border: '1px solid var(--gold)',
                color: 'var(--text)',
                padding: '3px 9px',
                borderRadius: 999,
              }}
            >
              ✨ Interactive Demo
            </span>
          )}
        </div>

        {!isMobile && (
          <div className="top-right">
            {weather && (
              <div
                className="weather-pill"
                role="button"
                tabIndex={0}
                onClick={() => setWeatherModalOpen(true)}
                style={{ cursor: 'pointer' }}
                title={`${weather.city} — Click for current weather & radar`}
              >
                <span style={{ fontSize: 18 }}>{weather.icon}</span>
                <span>
                  {weather.temperature}°{weather.units === 'celsius' ? 'C' : 'F'}
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  H:{weather.high}° L:{weather.low}°
                </span>
              </div>
            )}

            <button
              className="icon-btn"
              onClick={() => setMorningBriefOpen(true)}
              title="Play Morning Briefing (Weather, Calendar & Sports)"
            >
              <Sun size={18} style={{ color: 'var(--gold)' }} />
              <span>Morning Brief</span>
            </button>

            <button
              className="icon-btn"
              style={{ background: 'linear-gradient(135deg, #f3be52 0%, #f7cf78 100%)', color: '#252b4a', borderColor: '#eab340' }}
              onClick={() => {
                setVoiceHandsFree(false);
                setVoiceSpeakerName(null);
                setVoiceOpen(true);
              }}
              title={settings.assistant_name ? `Talk to ${settings.assistant_name}` : 'Talk to Family Hub & Google Gemini'}
            >
              <Mic size={18} />
              <span>{settings.assistant_name?.trim() ? `Ask ${settings.assistant_name.trim()}` : 'Ask Gemini'}</span>
            </button>

            <button className="icon-btn" onClick={() => setOverlayMode('newspaper')} title="Launch Family Newspaper Screensaver">
              <Newspaper size={18} />
              <span>Gazette</span>
            </button>

            <button
              className="icon-btn"
              onClick={() => setOverlayMode('sleep')}
              title="Night Sleep Clock"
              style={{ padding: '0 12px' }}
            >
              <Moon size={18} />
            </button>

            <button
              className="icon-btn"
              onClick={() => (grandkidMode ? setPinModalOpen(true) : enableGrandkidMode())}
              title={grandkidMode ? 'Grandkid Mode is ON — tap to unlock with Parent PIN' : 'Lock into Grandkid Mode'}
              style={
                grandkidMode
                  ? {
                      background: 'linear-gradient(135deg, #f3be52 0%, #f7cf78 100%)',
                      color: '#252b4a',
                      borderColor: '#eab340',
                      fontWeight: 700,
                    }
                  : { padding: '0 12px' }
              }
            >
              {grandkidMode ? <Lock size={17} /> : <Unlock size={17} />}
              {grandkidMode && <span>Grandkids</span>}
            </button>

            <div className="clock-pill">
              <div className="clock-time">
                {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </div>
              <div className="clock-date">
                {now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="main-content">
        {puzzles?.connectionsBank && puzzles.connectionsBank.remainingPuzzles <= 14 && (
          <div
            className="card"
            style={{
              marginBottom: 14,
              padding: '12px 16px',
              background: 'rgba(200, 149, 46, 0.14)',
              border: '1.5px solid var(--gold)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 240 }}>
              <strong style={{ fontSize: 14, color: 'var(--text)' }}>
                🧩 Connections Puzzle Bank Running Low — {puzzles.connectionsBank.remainingPuzzles}{' '}
                puzzle{puzzles.connectionsBank.remainingPuzzles === 1 ? '' : 's'} left
              </strong>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                Generating a fresh ~2-year batch will use a few API credits — check current AI/API
                pricing &amp; options before running (since AI may be totally different by now). This
                reminder stays until you make more puzzles.
              </span>
            </div>
            {tab !== 'settings' && (
              <button className="btn btn-gold btn-sm" onClick={() => setTab('settings')}>
                Open Settings to Regenerate
              </button>
            )}
          </div>
        )}
        {tab === 'overview' && (
          <OverviewView
            events={events}
            members={members}
            todos={todos}
            meals={meals}
            countdowns={countdowns}
            bulletin={bulletin}
            doodles={doodles}
            disney={disney}
            weather={weather}
            sports={sports}
            isMobile={isMobile}
            grandkidMode={grandkidMode}
            onNavigate={setTab}
            onRefresh={refreshAll}
          />
        )}
        {tab === 'calendar' && (
          <CalendarView
            events={events}
            members={members}
            googleStatus={googleStatus}
            isMobile={isMobile}
            grandkidMode={grandkidMode}
            openMagicImportSignal={magicImportSignal}
            viewCommand={calendarViewCommand}
            onRefresh={refreshAll}
          />
        )}
        {!grandkidMode && tab === 'todos' && (
          <TodosView todos={todos} members={members} isMobile={isMobile} onRefresh={refreshAll} />
        )}
        {!grandkidMode && tab === 'meals' && (
          <MealsListsView meals={meals} recipes={recipes} lists={lists} isMobile={isMobile} onRefresh={refreshAll} />
        )}
        {!grandkidMode && tab === 'shopping' && (
          <ShoppingView lists={lists} isMobile={isMobile} onRefresh={refreshAll} />
        )}
        {tab === 'disney' && (
          <DisneyView disney={disney} grandkidMode={grandkidMode} onRefresh={refreshAll} />
        )}
        {tab === 'draw' && (
          <DrawingPadView doodles={doodles} grandkidMode={grandkidMode} onRefresh={refreshAll} />
        )}
        {tab === 'puzzles' && (
          <PuzzlesView members={members} initialGame={puzzleInitialGame} onSolved={refreshPuzzles} />
        )}
        {!grandkidMode && tab === 'sonos' && <SonosView />}
        {!grandkidMode && tab === 'settings' && (
          <SettingsView
            settings={settings}
            members={members}
            onRefreshAll={() => {
              refreshAll();
              refreshWeather();
              refreshPhotos();
              refreshPuzzles();
            }}
          />
        )}
      </main>

      {/* Live Toast from Hands-Free Wake Word */}
      {liveToast && (
        <div
          onClick={() => setLiveToast('')}
          title="Click to dismiss"
          style={{
            position: 'fixed',
            top: 86,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 180,
            background: 'linear-gradient(135deg, #273063 0%, #484f91 100%)',
            color: '#ffe8a3',
            padding: '14px 24px',
            borderRadius: 18,
            border: '2px solid var(--gold)',
            boxShadow: '0 12px 32px rgba(25, 29, 62, 0.35)',
            fontWeight: 700,
            fontSize: 16,
            lineHeight: 1.45,
            textAlign: 'center',
            maxWidth: 'min(760px, 92vw)',
            cursor: 'pointer',
          }}
        >
          {liveToast}
        </div>
      )}

      {/* Ringing Timer / Reminder Alert Banner */}
      {ringingTimers.length > 0 && (
        <div
          style={{
            position: 'fixed',
            top: 86,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 250,
            background: 'linear-gradient(135deg, #24201c 0%, #3a3228 100%)',
            color: '#f8f3e6',
            padding: '16px 24px',
            borderRadius: 22,
            border: '2px solid var(--gold)',
            boxShadow: '0 16px 44px rgba(0, 0, 0, 0.42)',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
            maxWidth: '92vw',
          }}
        >
          <span style={{ fontSize: 28 }}>{ringingTimers[0].kind === 'reminder' ? '🔔' : '⏰'}</span>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.1em', color: '#f6dc95', fontWeight: 700 }}>
              {ringingTimers[0].kind === 'reminder' ? 'Reminder' : 'Timer Done!'}
            </div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 700 }}>
              {ringingTimers[0].label}
            </div>
          </div>
          <div className="row">
            <button
              className="btn btn-sm"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
              onClick={async () => {
                announcedTimersRef.current.delete(ringingTimers[0].id);
                await api.put(`/api/timers/${ringingTimers[0].id}`, { action: 'snooze', add_seconds: 300 });
                refreshAll();
              }}
            >
              +5 Min Snooze
            </button>
            <button
              className="btn btn-sm btn-gold"
              onClick={async () => {
                announcedTimersRef.current.delete(ringingTimers[0].id);
                await api.put(`/api/timers/${ringingTimers[0].id}`, { action: 'dismiss' });
                refreshAll();
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Timers & Short-Term Reminders Modal */}
      <TimersModal
        open={timersOpen}
        timers={timers}
        nowMs={now.getTime()}
        grandkidMode={grandkidMode}
        onClose={() => setTimersOpen(false)}
        onRefresh={refreshAll}
      />

      {/* Voice & Google Gemini Assistant Modal */}
      <VoiceAssistantModal
        open={voiceOpen}
        handsFree={voiceHandsFree}
        grandkidMode={grandkidMode}
        initialSpeakerName={voiceSpeakerName}
        onClose={() => {
          setVoiceOpen(false);
          setVoiceHandsFree(false);
          setVoiceSpeakerName(null);
        }}
        onActionCompleted={refreshAll}
        onListeningChange={setModalMicListening}
        geminiConfigured={Boolean(settings.gemini_api_key)}
        assistantName={settings.assistant_name || ''}
      />

      {/* Parent PIN Unlock Modal */}
      <PinModal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        onUnlocked={unlockGrandkidMode}
      />

      {/* Festive Christmas Lights & Gentle Snowfall */}
      {settings.theme_mode === 'christmas' && (
        <>
          <div className="christmas-lights" aria-hidden="true">
            {Array.from({ length: 28 }).map((_, i) => (
              <span key={i} className="christmas-bulb" />
            ))}
          </div>
          <div className="christmas-snow" aria-hidden="true">
            {Array.from({ length: 18 }).map((_, i) => (
              <span
                key={i}
                className="christmas-flake"
                style={{
                  left: `${(i * 5.7) % 100}%`,
                  fontSize: `${12 + (i % 4) * 4}px`,
                  animationDuration: `${11 + (i % 5) * 3}s`,
                  animationDelay: `${(i % 7) * -2.2}s`,
                }}
              >
                ❄
              </span>
            ))}
          </div>
        </>
      )}

      {/* Full-screen glowing green outline while connected by voice */}
      {(voiceConnected || modalMicListening) && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 9999,
            border: '8px solid #22c55e',
            boxShadow: 'inset 0 0 42px rgba(34, 197, 94, 0.55), 0 0 24px rgba(34, 197, 94, 0.45)',
            borderRadius: 4,
          }}
        />
      )}

      {/* Morning Briefing Modal */}
      <MorningBriefModal
        open={morningBriefOpen}
        onClose={() => setMorningBriefOpen(false)}
      />

      {/* Quick Add to Shopping */}
      {quickAddOpen && (
        <div
          onClick={() => setQuickAddOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 250,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const text = quickAddText.trim();
              if (!text) return;
              const targetList = lists[0];
              if (targetList) {
                await api.post(`/api/lists/${targetList.id}/items`, { text });
              }
              setQuickAddText('');
              setQuickAddOpen(false);
            }}
            style={{
              background: '#161b2e',
              border: '1.5px solid rgba(246, 201, 103, 0.65)',
              borderRadius: 16,
              padding: 20,
              width: '100%',
              maxWidth: 360,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 700, color: '#ffe8a3' }}>
              🛒 Quick Add to {lists[0]?.name || 'Shopping List'}
            </div>
            <input
              className="input"
              autoFocus
              placeholder="e.g. Milk, Coffee, Paper Towels..."
              value={quickAddText}
              onChange={(e) => setQuickAddText(e.target.value)}
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setQuickAddOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Add
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mobile Photo Upload Modal */}
      <PhotoUploadModal
        open={photoUploadOpen}
        onClose={() => setPhotoUploadOpen(false)}
        onUploaded={() => refreshPhotos()}
      />

      {/* Global Touchscreen QWERTY Keyboard (desktop/kiosk only) */}
      <TouchKeyboard />

      {/* Current Weather & Radar Modal */}
      {weatherModalOpen && weather && (
        <CurrentWeatherModal
          weather={weather}
          fallbackLat={Number(settings.weather_lat || '28.5383')}
          fallbackLon={Number(settings.weather_lon || '-81.3792')}
          onClose={() => setWeatherModalOpen(false)}
        />
      )}

      {/* Fullscreen Photo Frame, Newspaper, or Night Sleep Mode */}
      {overlayMode !== 'none' && (
        <ScreensaverOverlay
          mode={overlayMode}
          grandkidMode={grandkidMode}
          photoCommand={photoCommand}
          hubName={settings.hub_name || 'Our Family Hub'}
          photos={photos}
          onThisDay={onThisDay}
          intervalSeconds={Number(settings.screensaver_interval_seconds || '15')}
          weather={weather}
          todayEvents={events.filter((e) => {
            const d = new Date();
            const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            return e.start_time.slice(0, 10) === today;
          })}
          nextEvent={nextEvent}
          tonightMeal={
            meals.find((m) => {
              const d = new Date();
              const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              return m.date === today;
            }) || null
          }
          todos={todos}
          members={members}
          lists={lists}
          bulletin={bulletin}
          countdowns={countdowns}
          activeTrip={disney?.activeTrip || null}
          sports={sports}
          bubbleHockey={bubbleHockey}
          puzzles={puzzles}
          activeTimerLabel={
            primaryActiveTimer
              ? `⏱️ ${primaryActiveTimer.label}: ${formatRemaining(getTimerRemainingSeconds(primaryActiveTimer, now.getTime()))}`
              : null
          }
          onWake={() => {
            lastActivity.current = Date.now();
            if (overlayMode === 'sleep') {
              // Snooze sleep mode for 15 minutes when manually tapped awake overnight
              sleepSnoozeUntil.current = Date.now() + 15 * 60 * 1000;
            }
            setOverlayMode('none');
          }}
          onOpenPuzzles={(game) => {
            lastActivity.current = Date.now();
            if (overlayMode === 'sleep') {
              sleepSnoozeUntil.current = Date.now() + 15 * 60 * 1000;
            }
            if (game) setPuzzleInitialGame(game);
            setTab('puzzles');
            setOverlayMode('none');
          }}
        />
      )}
    </div>
  );
};
