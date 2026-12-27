import React, { useEffect, useMemo, useState } from 'react';
import { DISNEY_QUOTES } from '../data/disneyQuotes';
import { formatEventTitle, shouldHideEventLocation, sortEventsDadCallFirst } from '../utils/eventDisplay';
import {
  BubbleHockeyPayload,
  BulletinNote,
  CalendarEvent,
  Countdown,
  CustomList,
  DisneyTrip,
  FamilyMember,
  MealPlanEntry,
  OnThisDayPayload,
  PhotoStatus,
  SportsTeamStatus,
  TodayPuzzlesPayload,
  TodoItem,
  WeatherData,
} from '../types';

interface Props {
  mode: 'photos' | 'newspaper' | 'sleep';
  grandkidMode?: boolean;
  hubName: string;
  photos: PhotoStatus | null;
  onThisDay: OnThisDayPayload | null;
  intervalSeconds: number;
  weather: WeatherData | null;
  todayEvents: CalendarEvent[];
  nextEvent: CalendarEvent | null;
  tonightMeal: MealPlanEntry | null;
  todos: TodoItem[];
  members?: FamilyMember[];
  lists: CustomList[];
  bulletin: BulletinNote[];
  countdowns: Countdown[];
  activeTrip: DisneyTrip | null;
  sports?: SportsTeamStatus[];
  bubbleHockey?: BubbleHockeyPayload | null;
  puzzles?: TodayPuzzlesPayload | null;
  activeTimerLabel?: string | null;
  photoCommand?: { action: string; nonce: number } | null;
  onWake: () => void;
  onOpenPuzzles?: (game?: 'connections' | 'crossword') => void;
}

const PERSON_PHRASES = [
  (name: string, task: string) => (
    <>
      <strong>{name}</strong> plans to {task}
    </>
  ),
  (name: string, task: string) => (
    <>
      <strong>{name}</strong> will tackle: {task}
    </>
  ),
  (name: string, task: string) => (
    <>
      <strong>{name}</strong> is set to {task}
    </>
  ),
  (name: string, task: string) => (
    <>
      <strong>{name}</strong> is on the docket to {task}
    </>
  ),
  (name: string, task: string) => (
    <>
      <strong>{name}</strong> has volunteered to {task}
    </>
  ),
  (name: string, task: string) => (
    <>
      <strong>{name}</strong> will be taking care of: {task}
    </>
  ),
];

const HOUSEHOLD_PHRASES = [
  (task: string) => (
    <>
      <strong>Everybody in the household</strong> will pitch in to {task}
    </>
  ),
  (task: string) => (
    <>
      <strong>The whole household</strong> plans to tackle: {task}
    </>
  ),
  (task: string) => (
    <>
      <strong>Everyone at home</strong> is teaming up to {task}
    </>
  ),
  (task: string) => (
    <>
      <strong>All hands on deck</strong> to {task}
    </>
  ),
];

function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d.getTime() - start.getTime()) / 86400000);
}

function daysUntil(isoDate: string): number {
  const today = new Date();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(`${isoDate}T00:00:00`);
  return Math.max(0, Math.ceil((target.getTime() - base.getTime()) / 86400000));
}

export const ScreensaverOverlay: React.FC<Props> = ({
  mode,
  grandkidMode = false,
  hubName,
  photos,
  onThisDay,
  intervalSeconds,
  weather,
  todayEvents,
  nextEvent,
  tonightMeal,
  todos,
  members = [],
  lists,
  bulletin,
  countdowns,
  activeTrip,
  sports = [],
  bubbleHockey = null,
  puzzles = null,
  activeTimerLabel,
  photoCommand,
  onWake,
  onOpenPuzzles,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [photoIdx, setPhotoIdx] = useState(0);
  const [gazettePage, setGazettePage] = useState(0);
  const [photoOrientation, setPhotoOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [dimensionsMap, setDimensionsMap] = useState<Record<string, { w: number; h: number }>>({});
  const [isPaused, setIsPaused] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [playOrder, setPlayOrder] = useState<'shuffle' | 'chronological'>('shuffle');
  const [customIntervalSec, setCustomIntervalSec] = useState<number>(intervalSeconds || 15);
  const [filterQuality, setFilterQuality] = useState(true);
  const [qrModal, setQrModal] = useState<{ url: string; qrDataUrl: string; email?: string } | null>(null);
  const [thanksSentId, setThanksSentId] = useState<string | null>(null);
  const [sonosNowPlaying, setSonosNowPlaying] = useState<
    { title: string; artist?: string; room?: string }[]
  >([]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddText, setQuickAddText] = useState('');
  const [photoMeta, setPhotoMeta] = useState<
    Record<
      string,
      {
        focal_x: number;
        focal_y: number;
        is_blurry: number;
        is_duplicate: number;
        album?: string;
        sender_name?: string;
        sender_email?: string;
        caption?: string;
        ingested_at: string;
      }
    >
  >({});
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('family-hub-hidden-photos');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const touchStartXRef = React.useRef<number | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);

  const isVideoFile = (name: string) => /\.(mp4|mov|webm)$/i.test(name);
  const photoUrl = (id: string) => (id.startsWith('data:') ? id : `/api/photos/image/${id}`);

  useEffect(() => {
    if (mode !== 'photos') return;
    fetch('/api/photos/metadata')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.metadata) setPhotoMeta(d.metadata);
      })
      .catch(() => {});

    const fetchSonos = () => {
      fetch('/api/sonos/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const playingRooms = (d?.rooms || []).filter(
            (rm: { transportState?: string; trackTitle?: string; trackArtist?: string; name?: string }) =>
              rm.transportState === 'PLAYING' && rm.trackTitle
          );
          setSonosNowPlaying(
            playingRooms.map((rm: { trackTitle: string; trackArtist?: string; name?: string }) => ({
              title: rm.trackTitle,
              artist: rm.trackArtist,
              room: rm.name,
            }))
          );
        })
        .catch(() => {});
    };
    fetchSonos();
    const t = setInterval(fetchSonos, 15000);
    return () => clearInterval(t);
  }, [mode]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const rawPhotoPool = useMemo(
    () =>
      (mode === 'newspaper' || mode === 'photos') && onThisDay?.photos?.length
        ? onThisDay.photos
        : (photos?.photos || []).map((p) => ({ id: p.id, name: p.name, year: null, label: '' })),
    [mode, onThisDay?.photos, photos?.photos]
  );

  const isNewPhoto = React.useCallback(
    (id: string) => {
      const m = photoMeta[id];
      if (!m?.ingested_at) return false;
      const ageMs = Date.now() - new Date(`${m.ingested_at}Z`).getTime();
      return ageMs >= 0 && ageMs < 48 * 60 * 60 * 1000;
    },
    [photoMeta]
  );

  // Build playlist: filter hidden/blurry/duplicate, boost new (<48h) photos, and apply shuffle or chronological order
  const activePhotoPool = useMemo(() => {
    const filtered = rawPhotoPool.filter((p) => {
      if (hiddenIds.has(p.id)) return false;
      if (mode === 'newspaper' && isVideoFile(p.name)) return false;
      const m = photoMeta[p.id];
      if (filterQuality && m && (m.is_blurry || m.is_duplicate)) return false;
      return true;
    });

    if (playOrder === 'chronological') {
      const sorted = [...filtered].sort((a, b) => a.name.localeCompare(b.name));
      const fresh = sorted.filter((p) => isNewPhoto(p.id));
      const rest = sorted.filter((p) => !isNewPhoto(p.id));
      return [...fresh, ...rest];
    }

    const fresh = filtered.filter((p) => isNewPhoto(p.id));
    const rest = filtered.filter((p) => !isNewPhoto(p.id));
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return [...fresh, ...rest];
  }, [rawPhotoPool, mode, hiddenIds, filterQuality, photoMeta, playOrder, isNewPhoto]);

  useEffect(() => {
    setPhotoIdx(0);
  }, [activePhotoPool]);

  const currentPhoto = activePhotoPool.length > 0 ? activePhotoPool[photoIdx % activePhotoPool.length] : undefined;
  const nextPhoto =
    activePhotoPool.length > 1 ? activePhotoPool[(photoIdx + 1) % activePhotoPool.length] : undefined;

  // Preload next photo dimensions so portrait pairing knows if the next item is also portrait
  useEffect(() => {
    if (mode !== 'photos' || !nextPhoto || dimensionsMap[nextPhoto.id] || isVideoFile(nextPhoto.name)) return;
    const img = new Image();
    img.onload = () => {
      setDimensionsMap((prev) => ({
        ...prev,
        [nextPhoto.id]: { w: img.naturalWidth, h: img.naturalHeight },
      }));
    };
    img.src = photoUrl(nextPhoto.id);
  }, [mode, nextPhoto, dimensionsMap]);

  const currentDims = currentPhoto ? dimensionsMap[currentPhoto.id] : undefined;
  const nextDims = nextPhoto ? dimensionsMap[nextPhoto.id] : undefined;
  const isCurrentPortrait = Boolean(currentDims && currentDims.h > currentDims.w);
  const isNextPortrait = Boolean(nextDims && nextDims.h > nextDims.w);
  const isPairedPortrait = Boolean(
    isCurrentPortrait && isNextPortrait && nextPhoto && currentPhoto && nextPhoto.id !== currentPhoto.id
  );
  const isSoloContain = Boolean(currentDims && !isPairedPortrait && currentDims.w / currentDims.h < 1.25);

  const goNext = React.useCallback(() => {
    if (activePhotoPool.length === 0) return;
    const step = isPairedPortrait && activePhotoPool.length > 2 ? 2 : 1;
    setPhotoIdx((prev) => (prev + step) % activePhotoPool.length);
  }, [activePhotoPool.length, isPairedPortrait]);

  const goPrev = React.useCallback(() => {
    if (activePhotoPool.length === 0) return;
    setPhotoIdx((prev) => (prev - 1 + activePhotoPool.length) % activePhotoPool.length);
  }, [activePhotoPool.length]);

  useEffect(() => {
    if (mode !== 'photos' && mode !== 'newspaper') return;
    if (mode === 'photos' && isPaused) return;
    const ms = Math.max(5, customIntervalSec || intervalSeconds || 15) * 1000;
    const t = setInterval(() => {
      if (activePhotoPool.length > 0) {
        goNext();
      }
      if (mode === 'newspaper') {
        setGazettePage((prev) => prev + 1);
      }
    }, ms);
    return () => clearInterval(t);
  }, [mode, activePhotoPool.length, intervalSeconds, customIntervalSec, isPaused, goNext]);

  const lastHandledPhotoCommandNonce = React.useRef<number | null>(null);

  useEffect(() => {
    if (!photoCommand || mode !== 'photos') return;
    if (lastHandledPhotoCommandNonce.current === photoCommand.nonce) return;
    lastHandledPhotoCommandNonce.current = photoCommand.nonce;
    if (photoCommand.action === 'next_photo') goNext();
    else if (photoCommand.action === 'prev_photo') goPrev();
    else if (photoCommand.action === 'pause_photos') setIsPaused(true);
    else if (photoCommand.action === 'resume_photos') setIsPaused(false);
    else if (photoCommand.action === 'hide_photo' && currentPhoto) {
      setHiddenIds((prev) => {
        const next = new Set(prev);
        next.add(currentPhoto.id);
        try {
          localStorage.setItem('family-hub-hidden-photos', JSON.stringify(Array.from(next)));
        } catch {
          // ignore
        }
        return next;
      });
    }
  }, [photoCommand, mode, goNext, goPrev, currentPhoto]);

  useEffect(() => {
    if (!showControls) return;
    const t = setTimeout(() => setShowControls(false), 5000);
    return () => clearTimeout(t);
  }, [showControls, photoIdx, isPaused, isMuted]);

  const handleHidePhoto = (e: React.MouseEvent, targetId?: string) => {
    e.stopPropagation();
    const idToHide = targetId || currentPhoto?.id;
    if (!idToHide) return;
    setHiddenIds((prev) => {
      const next = new Set(prev);
      next.add(idToHide);
      try {
        localStorage.setItem('family-hub-hidden-photos', JSON.stringify(Array.from(next)));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  // --- NIGHT SLEEP MODE ---
  if (mode === 'sleep') {
    return (
      <div className="fullscreen-overlay" onClick={onWake}>
        <div className="sleep-clock">
          <div className="sleep-time">{timeStr}</div>
          <div style={{ fontSize: 18, color: '#8f9ab8', marginTop: 8 }}>{dateStr}</div>
          <div style={{ fontSize: 12, color: '#535e7a', marginTop: 28 }}>Tap anywhere to wake</div>
        </div>
      </div>
    );
  }

  // --- NEWSPAPER FRONT PAGE SCREENSAVER ---
  if (mode === 'newspaper') {
    const quote = DISNEY_QUOTES[dayOfYear(now) % DISNEY_QUOTES.length];
    const allOpenTodos = todos.filter((t) => !t.completed);
    const extraEventsCount = Math.max(0, todayEvents.length - 6);
    const shoppingSummary = lists
      .map((l) => ({ name: l.name, icon: l.icon, count: l.items.filter((i) => !i.checked).length }))
      .filter((l) => l.count > 0);
    const mastheadTitle = hubName.toLowerCase().includes('gazette') || hubName.toLowerCase().includes('times')
      ? hubName
      : `The ${hubName} Gazette`;

    const isChristmas = document.documentElement.getAttribute('data-theme') === 'christmas';

    return (
      <div className="newspaper-overlay" onClick={onWake}>
        <div className="newspaper-sheet">
          {/* Masthead */}
          <header className="newspaper-masthead">
            <div className="newspaper-meta-bar">
              <span>{isChristmas ? `🎄 VOL. ${now.getFullYear()} · HOLIDAY EDITION` : `VOL. ${now.getFullYear()} · DAILY EDITION`}</span>
              <span>{dateStr.toUpperCase()}</span>
              <span>
                {weather
                  ? `${weather.city.toUpperCase()} · ${weather.temperature}°${weather.units === 'celsius' ? 'C' : 'F'} ${weather.description.toUpperCase()}`
                  : timeStr}
              </span>
            </div>
            <h1 className="newspaper-title">
              {isChristmas ? `🎄 ${mastheadTitle} 🎄` : mastheadTitle}
            </h1>
            <div className="newspaper-subbar">
              <span>{isChristmas ? '❄️ All the Family News Fit to Print ❄️' : '✦ All the Family News Fit to Print ✦'}</span>
              <span style={{ fontWeight: 700 }}>{activeTimerLabel ? `${activeTimerLabel} · ${timeStr}` : timeStr}</span>
              <span>{isChristmas ? '🎁 Tap Anywhere to Return' : 'Tap Anywhere to Return'}</span>
            </div>
          </header>

          {/* 3-Column Broadsheet Body */}
          <div className="newspaper-columns">
            {/* LEFT COLUMN: Today's Schedule & Tonight's Dinner */}
            <section className="newspaper-col">
              <h2 className="newspaper-section-head">Today’s Schedule</h2>
              {todayEvents.length === 0 ? (
                <p className="newspaper-body">
                  A wonderfully clear calendar today — no scheduled appointments on the books. Enjoy the extra time together!
                </p>
              ) : (
                <div className="newspaper-list">
                  {sortEventsDadCallFirst(todayEvents).slice(0, 6).map((ev) => (
                    <div key={ev.id} className="newspaper-event">
                      {!ev.all_day && (
                        <span className="newspaper-time">
                          {new Date(ev.start_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </span>
                      )}
                      <strong>
                        {ev.is_rundisney ? '🏃 ' : ''}
                        {formatEventTitle(ev)}
                      </strong>
                      {ev.location && !shouldHideEventLocation(ev) && <div className="newspaper-muted">📍 {ev.location}</div>}
                    </div>
                  ))}
                  {extraEventsCount > 0 && (
                    <div className="newspaper-muted" style={{ fontStyle: 'italic', fontWeight: 700 }}>
                      +{extraEventsCount} more event{extraEventsCount === 1 ? '' : 's'} today
                    </div>
                  )}
                </div>
              )}

              <div className="newspaper-divider" />

              <h2 className="newspaper-section-head">Tonight in the Kitchen</h2>
              <div className="newspaper-box">
                <div style={{ fontSize: 19, fontWeight: 700, fontFamily: "'Playfair Display', Georgia, serif" }}>
                  {tonightMeal ? tonightMeal.meal_name : 'Chef’s Choice Night'}
                </div>
                <p className="newspaper-body" style={{ margin: '6px 0 0' }}>
                  {tonightMeal
                    ? tonightMeal.notes || 'On tonight’s family dinner menu.'
                    : 'No dinner set yet — open Meals to pick a favorite from the Recipe Box.'}
                </p>
              </div>

              {weather && (
                <>
                  <div className="newspaper-divider" />
                  <h2 className="newspaper-section-head">5-Day Forecast</h2>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, textAlign: 'center' }}>
                    {weather.daily.map((d) => (
                      <div key={d.date} style={{ padding: '6px 2px', border: '1px solid #c9bfa9' }}>
                        <div style={{ fontSize: 10, fontWeight: 700 }}>
                          {new Date(`${d.date}T12:00:00`).toLocaleDateString([], { weekday: 'short' }).toUpperCase()}
                        </div>
                        <div style={{ fontSize: 18, margin: '2px 0' }}>{d.icon}</div>
                        <div style={{ fontSize: 11, fontWeight: 700 }}>
                          {d.high}°/{d.low}°
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* CENTER COLUMN: Front Page Rotating Countdown Headline & Featured Photo */}
            <section className="newspaper-col newspaper-col-center">
              {(() => {
                const headlines: { kicker: string; title: string; byline: string }[] = [];
                if (activeTrip && daysUntil(activeTrip.start_date) >= 0) {
                  const d = daysUntil(activeTrip.start_date);
                  headlines.push({
                    kicker: 'SPECIAL DISNEY DISPATCH',
                    title: d === 0 ? `${activeTrip.name} Begins Today!` : `${d} Day${d === 1 ? '' : 's'} Until ${activeTrip.name}!`,
                    byline: `${activeTrip.resort || 'Walt Disney World'} · ${activeTrip.start_date} through ${activeTrip.end_date}`,
                  });
                }
                for (const c of countdowns) {
                  const rawDiff = Math.ceil(
                    (new Date(`${c.target_date}T00:00:00`).getTime() -
                      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
                      86400000
                  );
                  if (rawDiff < 0) continue;
                  headlines.push({
                    kicker: c.is_rundisney ? 'RUNDISNEY DISPATCH' : c.is_disney ? 'DISNEY COUNTDOWN' : 'FAMILY COUNTDOWN',
                    title:
                      rawDiff === 0
                        ? `${c.icon} ${c.title} Is Today!`
                        : `${c.icon} ${rawDiff} Day${rawDiff === 1 ? '' : 's'} Until ${c.title}!`,
                    byline:
                      c.notes ||
                      (c.end_date
                        ? `Mark your calendars for ${c.target_date} through ${c.end_date}`
                        : `Mark your calendars for ${c.target_date}`),
                  });
                }

                const activeHeadline =
                  headlines.length > 0
                    ? headlines[gazettePage % headlines.length]
                    : {
                        kicker: 'MORNING EDITION',
                        title: 'Make Today Magical',
                        byline: `Live from ${weather?.city || 'Home Sweet Home'}`,
                      };

                return (
                  <div style={{ textAlign: 'center', marginBottom: 6 }}>
                    <div className="newspaper-kicker">
                      {activeHeadline.kicker}
                      {headlines.length > 1 ? ` · ${(gazettePage % headlines.length) + 1}/${headlines.length}` : ''}
                    </div>
                    <h2 className="newspaper-lead-headline">{activeHeadline.title}</h2>
                    <div className="newspaper-byline">{activeHeadline.byline}</div>
                  </div>
                );
              })()}

              <div className="newspaper-photo-stage">
                <figure
                  className={`newspaper-photo-frame ${
                    currentPhoto ? `newspaper-photo-frame--${photoOrientation}` : 'newspaper-photo-frame--empty'
                  }`}
                >
                  {currentPhoto ? (
                    <>
                      <div className="newspaper-photo-banner">
                        ✦ {currentPhoto.label || `On This Day in ${hubName} History`} ✦
                      </div>
                      <div className="newspaper-photo-wrap">
                        <img
                          key={currentPhoto.id}
                          src={currentPhoto.id.startsWith('data:') ? currentPhoto.id : `/api/photos/image/${currentPhoto.id}`}
                          alt={currentPhoto.name}
                          className="newspaper-photo"
                          onLoad={(e) => {
                            const { naturalWidth, naturalHeight } = e.currentTarget;
                            setPhotoOrientation(naturalHeight > naturalWidth ? 'portrait' : 'landscape');
                          }}
                        />
                      </div>
                      <figcaption className="newspaper-caption">
                        {currentPhoto.id.startsWith('shared:') ||
                        currentPhoto.id.startsWith('local:') ||
                        /^shared/i.test(currentPhoto.label || '')
                          ? currentPhoto.label || 'Recently Shared'
                          : 'From the Reinsvold Archives'}
                      </figcaption>
                    </>
                  ) : (
                    <div className="newspaper-photo-placeholder">
                      <div style={{ fontSize: 44 }}>🏰 ✨ 📰</div>
                      <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: 22, fontWeight: 700 }}>
                        On This Day in {hubName} History
                      </div>
                      <div style={{ fontSize: 13, opacity: 0.78, maxWidth: 380 }}>
                        Point Settings → NAS Photo Folder to your <code>/nas/photography</code> share to rotate random
                        memories taken on this date across the years!
                      </div>
                    </div>
                  )}
                </figure>
              </div>

              <blockquote className="newspaper-quote">
                “{quote.text}” <span>— {quote.author}</span>
              </blockquote>
            </section>

            {/* RIGHT COLUMN: Auto-Flipping Gazette Pages (Never Cut Off!) */}
            {(() => {
              const formatSolveTime = (sec: number | null) => {
                if (!sec) return '';
                const m = Math.floor(sec / 60);
                const s = sec % 60;
                return ` in ${m}:${String(s).padStart(2, '0')}`;
              };

              const puzzleDeskNode = puzzles ? (
                <>
                  <h2 className="newspaper-section-head">Daily Puzzle Desk</h2>
                  <div className="newspaper-list" style={{ gap: 6 }}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenPuzzles) onOpenPuzzles('connections');
                        else onWake();
                      }}
                      style={{
                        padding: '6px 9px',
                        background: '#efe8d8',
                        border: '1px solid #c9bfa9',
                        fontSize: 12.5,
                        lineHeight: 1.3,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                        <strong>🟦 Connections</strong>
                        <span style={{ fontSize: 11, fontStyle: 'italic', color: '#544c40' }}>
                          {puzzles.connections.puzzle.title}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, marginTop: 2 }}>
                        {puzzles.connections.solves && puzzles.connections.solves.length > 0 ? (
                          <span style={{ fontWeight: 700, color: '#2f6a28' }}>
                            🏆{' '}
                            {[...puzzles.connections.solves]
                              .sort((a, b) => {
                                const mA = a.mistakes ?? 0;
                                const mB = b.mistakes ?? 0;
                                if (mA !== mB) return mA - mB;
                                return (a.solve_seconds ?? Number.MAX_SAFE_INTEGER) - (b.solve_seconds ?? Number.MAX_SAFE_INTEGER);
                              })
                              .map((s) => {
                                const parts: string[] = [];
                                if (s.solve_seconds !== null && s.solve_seconds !== undefined) {
                                  const m = Math.floor(s.solve_seconds / 60);
                                  const sec = s.solve_seconds % 60;
                                  parts.push(`${m}:${String(sec).padStart(2, '0')}`);
                                }
                                parts.push(
                                  s.mistakes === 0 ? '0 mistakes' : `${s.mistakes} mistake${s.mistakes === 1 ? '' : 's'}`
                                );
                                return `${s.solver_name} (${parts.join(', ')})`;
                              })
                              .join(' · ')}
                          </span>
                        ) : puzzles.connections.solvedBy ? (
                          <span style={{ fontWeight: 700, color: '#2f6a28' }}>
                            🏆 Solved by {puzzles.connections.solvedBy}!
                          </span>
                        ) : (
                          <span className="newspaper-muted">Unsolved — tap Puzzles to play!</span>
                        )}
                      </div>
                    </div>

                    <div
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenPuzzles) onOpenPuzzles('crossword');
                        else onWake();
                      }}
                      style={{
                        padding: '6px 9px',
                        background: '#efe8d8',
                        border: '1px solid #c9bfa9',
                        fontSize: 12.5,
                        lineHeight: 1.3,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                        <strong>✏️ 5×5 Mini Crossword</strong>
                        <span style={{ fontSize: 11, fontStyle: 'italic', color: '#544c40' }}>
                          {puzzles.crossword.puzzle.title}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, marginTop: 2 }}>
                        {puzzles.crossword.solves && puzzles.crossword.solves.length > 0 ? (
                          <span style={{ fontWeight: 700, color: '#2f6a28' }}>
                            🏆{' '}
                            {[...puzzles.crossword.solves]
                              .sort((a, b) => {
                                const hA = a.hints_used ?? 0;
                                const hB = b.hints_used ?? 0;
                                if (hA !== hB) return hA - hB;
                                return (a.solve_seconds ?? Number.MAX_SAFE_INTEGER) - (b.solve_seconds ?? Number.MAX_SAFE_INTEGER);
                              })
                              .map((s) => {
                                const parts: string[] = [];
                                if (s.solve_seconds !== null && s.solve_seconds !== undefined) {
                                  const m = Math.floor(s.solve_seconds / 60);
                                  const sec = s.solve_seconds % 60;
                                  parts.push(`${m}:${String(sec).padStart(2, '0')}`);
                                }
                                parts.push(
                                  s.hints_used === 0 ? 'no hints' : `${s.hints_used} hint${s.hints_used === 1 ? '' : 's'}`
                                );
                                return `${s.solver_name} (${parts.join(', ')})`;
                              })
                              .join(' · ')}
                          </span>
                        ) : puzzles.crossword.solvedBy ? (
                          <span style={{ fontWeight: 700, color: '#2f6a28' }}>
                            🏆 Solved by {puzzles.crossword.solvedBy}
                            {formatSolveTime(puzzles.crossword.solveSeconds)}
                            {(() => {
                              const h = puzzles.crossword.hintsUsed ?? 0;
                              return h === 0 ? ' (no hints)!' : ` (${h} hint${h === 1 ? '' : 's'})!`;
                            })()}
                          </span>
                        ) : (
                          <span className="newspaper-muted">Unsolved — who will finish first?</span>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              ) : null;

              // Build clean right-column pages dynamically (supports as many pages as needed, never cut off!)
              const pages: { title: string; content: React.ReactNode }[] = [];

              // 1. Sports & Puzzles Pages (up to 5 sports teams per page, with Daily Puzzle Desk right below on EVERY sports page)
              if (sports.length > 0) {
                const SPORTS_PER_PAGE = 5;
                const totalSportsPages = Math.ceil(sports.length / SPORTS_PER_PAGE);
                for (let i = 0; i < sports.length; i += SPORTS_PER_PAGE) {
                  const chunk = sports.slice(i, i + SPORTS_PER_PAGE);
                  const pageNum = Math.floor(i / SPORTS_PER_PAGE) + 1;

                  pages.push({
                    title:
                      totalSportsPages > 1
                        ? `Sports (${pageNum}/${totalSportsPages}) & Puzzles`
                        : 'Sports & Puzzles',
                    content: (
                      <>
                        <h2 className="newspaper-section-head">
                          Sports Page {totalSportsPages > 1 ? `(${pageNum}/${totalSportsPages})` : ''}
                        </h2>
                        <div className="newspaper-list" style={{ gap: 5 }}>
                          {chunk.map((team) => (
                            <div
                              key={team.id}
                              style={{
                                padding: '5px 8px',
                                background: '#efe8d8',
                                border: '1px solid #c9bfa9',
                                fontSize: 12.5,
                                lineHeight: 1.25,
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                                <strong>
                                  {team.icon} {team.shortName}
                                </strong>
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    color: team.statusType === 'live' ? '#c53030' : '#544c40',
                                  }}
                                >
                                  {team.statusType === 'live' ? '● LIVE' : team.record || team.sport}
                                </span>
                              </div>
                              {team.id === 'reinsvold-hockey-league' &&
                              bubbleHockey &&
                              (bubbleHockey.liveGame || bubbleHockey.recentGames.length > 0) ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 2 }}>
                                  {bubbleHockey.liveGame && (
                                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#c53030' }}>
                                      ● {bubbleHockey.liveGame.home_team} {bubbleHockey.liveGame.home_score} –{' '}
                                      {bubbleHockey.liveGame.away_score} {bubbleHockey.liveGame.away_team}
                                      {[bubbleHockey.liveGame.period, bubbleHockey.liveGame.clock].filter(Boolean).length > 0
                                        ? ` (${[bubbleHockey.liveGame.period, bubbleHockey.liveGame.clock].filter(Boolean).join(' ')})`
                                        : ''}
                                    </div>
                                  )}
                                  {bubbleHockey.recentGames.slice(0, 5).map((g) => (
                                    <div
                                      key={g.id}
                                      className="newspaper-muted"
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'baseline',
                                        gap: 6,
                                        fontSize: 11.5,
                                        lineHeight: 1.3,
                                      }}
                                    >
                                      <span>
                                        <strong>
                                          {g.home_team} {g.home_score} – {g.away_score} {g.away_team}
                                        </strong>
                                        {(g.series_summary || g.note) && (
                                          <span> · {[g.series_summary, g.note].filter(Boolean).join(' · ')}</span>
                                        )}
                                      </span>
                                      <span style={{ fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                                        {new Date(g.updated_at.endsWith('Z') ? g.updated_at : `${g.updated_at}Z`).toLocaleDateString([], {
                                          month: 'short',
                                          day: 'numeric',
                                        })}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : team.liveLine ? (
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#c53030' }}>● {team.liveLine}</div>
                              ) : (
                                <div className="newspaper-muted" style={{ fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                                  {team.lastScore && (
                                    <div>
                                      Last: <strong>{team.lastScore}</strong>
                                      {team.lastDetail ? ` (${team.lastDetail})` : ''}
                                    </div>
                                  )}
                                  {team.nextGame && (
                                    <div>
                                      Next: <strong>{team.nextGame}</strong>
                                      {team.nextDetail ? ` (${team.nextDetail})` : ''}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        {puzzleDeskNode && (
                          <>
                            <div className="newspaper-divider" />
                            {puzzleDeskNode}
                          </>
                        )}
                      </>
                    ),
                  });
                }
              } else if (puzzleDeskNode) {
                pages.push({
                  title: 'Daily Puzzle Desk',
                  content: puzzleDeskNode,
                });
              }

              // 2. Family Bulletin, Shopping & To-Do List Pages (auto-paginated so every note & to-do is shown!)
              const canCombineHousehold =
                bulletin.length <= 2 && allOpenTodos.length <= 5 && shoppingSummary.length <= 3;

              if (canCombineHousehold) {
                pages.push({
                  title: grandkidMode ? 'Family Bulletin' : 'Bulletin & To-Dos',
                  content: (
                    <>
                      <h2 className="newspaper-section-head">Family Bulletin</h2>
                      {bulletin.length === 0 ? (
                        <p className="newspaper-body">No pinned announcements today.</p>
                      ) : (
                        bulletin.map((n) => (
                          <div key={n.id} className="newspaper-box" style={{ marginBottom: 6 }}>
                            {n.title && <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{n.title}</div>}
                            <div className="newspaper-body">{n.body}</div>
                          </div>
                        ))
                      )}

                      {!grandkidMode && (
                        <>
                          <div className="newspaper-divider" />

                          <h2 className="newspaper-section-head">Around the House</h2>
                          {allOpenTodos.length === 0 ? (
                            <p className="newspaper-body">All family to-dos are complete. Well done!</p>
                          ) : (
                            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.55 }}>
                              {allOpenTodos.map((t, idx) => {
                                const assignee = t.member_id ? members.find((m) => m.id === t.member_id) : null;
                                const taskText = t.title.trim();
                                return (
                                  <li key={t.id} style={{ marginBottom: 4 }}>
                                    {assignee
                                      ? PERSON_PHRASES[(t.id + idx) % PERSON_PHRASES.length](assignee.name, taskText)
                                      : HOUSEHOLD_PHRASES[(t.id + idx) % HOUSEHOLD_PHRASES.length](taskText)}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </>
                      )}

                      <div className="newspaper-divider" />

                      <h2 className="newspaper-section-head">Shopping Dispatch</h2>
                      {shoppingSummary.length === 0 ? (
                        <p className="newspaper-body">Pantries are stocked — all shopping lists are clear!</p>
                      ) : (
                        <div className="newspaper-list" style={{ gap: 5 }}>
                          {shoppingSummary.map((s) => (
                            <div key={s.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}>
                              <span>
                                {s.icon} <strong>{s.name}</strong>
                              </span>
                              <span>
                                {s.count} item{s.count === 1 ? '' : 's'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ),
                });
              } else {
                // Separate auto-paginated Family Bulletin pages (up to 3 notes per page)
                if (bulletin.length > 0) {
                  const BULLETIN_PER_PAGE = 3;
                  const totalBulletinPages = Math.ceil(bulletin.length / BULLETIN_PER_PAGE);
                  for (let i = 0; i < bulletin.length; i += BULLETIN_PER_PAGE) {
                    const bChunk = bulletin.slice(i, i + BULLETIN_PER_PAGE);
                    const bPageNum = Math.floor(i / BULLETIN_PER_PAGE) + 1;
                    pages.push({
                      title:
                        totalBulletinPages > 1
                          ? `Family Bulletin (${bPageNum}/${totalBulletinPages})`
                          : 'Family Bulletin',
                      content: (
                        <>
                          <h2 className="newspaper-section-head">
                            Family Bulletin {totalBulletinPages > 1 ? `(${bPageNum}/${totalBulletinPages})` : ''}
                          </h2>
                          <div className="newspaper-list" style={{ gap: 8 }}>
                            {bChunk.map((n) => (
                              <div key={n.id} className="newspaper-box">
                                {n.title && (
                                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 3 }}>{n.title}</div>
                                )}
                                <div className="newspaper-body">{n.body}</div>
                                {n.author && (
                                  <div className="newspaper-muted" style={{ fontSize: 11, marginTop: 4, fontStyle: 'italic' }}>
                                    — {n.author}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </>
                      ),
                    });
                  }
                }

                // Separate auto-paginated Around the House (To-Dos) & Shopping Dispatch pages (hidden in Grandkid Mode)
                if (!grandkidMode) {
                  const TODOS_PER_PAGE = 7;
                  const totalTodoPages = Math.max(1, Math.ceil(allOpenTodos.length / TODOS_PER_PAGE));
                  for (let p = 0; p < totalTodoPages; p++) {
                    const tChunk = allOpenTodos.slice(p * TODOS_PER_PAGE, (p + 1) * TODOS_PER_PAGE);
                    const isFirstTodoPage = p === 0;
                    pages.push({
                      title:
                        totalTodoPages > 1
                          ? `To-Dos (${p + 1}/${totalTodoPages})`
                          : 'To-Dos & Shopping',
                      content: (
                        <>
                          <h2 className="newspaper-section-head">
                            Around the House {totalTodoPages > 1 ? `(${p + 1}/${totalTodoPages})` : ''}
                          </h2>
                          {tChunk.length === 0 ? (
                            <p className="newspaper-body">All family to-dos are complete. Well done!</p>
                          ) : (
                            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.55 }}>
                              {tChunk.map((t, idx) => {
                                const assignee = t.member_id ? members.find((m) => m.id === t.member_id) : null;
                                const taskText = t.title.trim();
                                return (
                                  <li key={t.id} style={{ marginBottom: 4 }}>
                                    {assignee
                                      ? PERSON_PHRASES[(t.id + idx) % PERSON_PHRASES.length](assignee.name, taskText)
                                      : HOUSEHOLD_PHRASES[(t.id + idx) % HOUSEHOLD_PHRASES.length](taskText)}
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {isFirstTodoPage && (
                            <>
                              <div className="newspaper-divider" />
                              <h2 className="newspaper-section-head">Shopping Dispatch</h2>
                              {shoppingSummary.length === 0 ? (
                                <p className="newspaper-body">Pantries are stocked — all shopping lists are clear!</p>
                              ) : (
                                <div className="newspaper-list" style={{ gap: 5 }}>
                                  {shoppingSummary.map((s) => (
                                    <div
                                      key={s.name}
                                      style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}
                                    >
                                      <span>
                                        {s.icon} <strong>{s.name}</strong>
                                      </span>
                                      <span>
                                        {s.count} item{s.count === 1 ? '' : 's'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </>
                      ),
                    });
                  }
                }
              }

              const activePageIdx = gazettePage % pages.length;
              const activePage = pages[activePageIdx];

              return (
                <section className="newspaper-col" style={{ justifyContent: 'space-between' }}>
                  <div className="stack" style={{ gap: 8, overflow: 'hidden', flex: 1 }}>
                    {activePage.content}
                  </div>
                  {pages.length > 1 && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        borderTop: '1px solid #b8ae99',
                        paddingTop: 6,
                        fontFamily: 'var(--font-sans)',
                        fontSize: 11,
                        fontWeight: 700,
                        color: '#544c40',
                      }}
                    >
                      <span>
                        PAGE {activePageIdx + 1} OF {pages.length} · {activePage.title.toUpperCase()}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => setGazettePage((p) => (p - 1 + pages.length) % pages.length)}
                          style={{
                            border: '1px solid #b8ae99',
                            background: '#efe8d8',
                            color: '#2b2620',
                            borderRadius: 6,
                            padding: '2px 8px',
                            cursor: 'pointer',
                            fontWeight: 700,
                          }}
                        >
                          ‹
                        </button>
                        <button
                          type="button"
                          onClick={() => setGazettePage((p) => (p + 1) % pages.length)}
                          style={{
                            border: '1px solid #b8ae99',
                            background: '#efe8d8',
                            color: '#2b2620',
                            borderRadius: 6,
                            padding: '2px 8px',
                            cursor: 'pointer',
                            fontWeight: 700,
                          }}
                        >
                          ›
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              );
            })()}
          </div>
        </div>
      </div>
    );
  }

  // --- CLASSIC PHOTO FRAME SCREENSAVER ---
  const currentIsVideo = currentPhoto ? isVideoFile(currentPhoto.name) : false;

  return (
    <div
      className="fullscreen-overlay"
      onClick={() => setShowControls((prev) => !prev)}
      onDoubleClick={onWake}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartXRef.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
        const dx = endX - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(dx) > 50) {
          if (dx < 0) goNext();
          else goPrev();
        }
      }}
    >
      {currentPhoto ? (
        currentIsVideo ? (
          <>
            <video
              key={currentPhoto.id}
              ref={videoRef}
              src={photoUrl(currentPhoto.id)}
              autoPlay
              loop
              muted={isMuted}
              playsInline
              className="screensaver-img"
              style={{ objectFit: 'contain', background: '#0d0c0a' }}
            />
          </>
        ) : isPairedPortrait && nextPhoto ? (
          <>
            <img src={photoUrl(currentPhoto.id)} alt="" aria-hidden="true" className="screensaver-blur-bg" />
            <div className="screensaver-pair-grid">
              <div className="screensaver-pair-card">
                <img
                  key={currentPhoto.id}
                  src={photoUrl(currentPhoto.id)}
                  alt={currentPhoto.name}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (!dimensionsMap[currentPhoto.id]) {
                      setDimensionsMap((prev) => ({
                        ...prev,
                        [currentPhoto.id]: { w: img.naturalWidth, h: img.naturalHeight },
                      }));
                    }
                  }}
                />
              </div>
              <div className="screensaver-pair-card">
                <img key={nextPhoto.id} src={photoUrl(nextPhoto.id)} alt={nextPhoto.name} />
              </div>
            </div>
          </>
        ) : isSoloContain ? (
          <>
            <img src={photoUrl(currentPhoto.id)} alt="" aria-hidden="true" className="screensaver-blur-bg" />
            <img
              key={currentPhoto.id}
              src={photoUrl(currentPhoto.id)}
              alt={currentPhoto.name}
              className="screensaver-solo-contain"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (!dimensionsMap[currentPhoto.id]) {
                  setDimensionsMap((prev) => ({
                    ...prev,
                    [currentPhoto.id]: { w: img.naturalWidth, h: img.naturalHeight },
                  }));
                }
              }}
            />
          </>
        ) : (
          <img
            key={currentPhoto.id}
            src={photoUrl(currentPhoto.id)}
            alt={currentPhoto.name}
            className="screensaver-img"
            style={{
              objectPosition: photoMeta[currentPhoto.id]
                ? `${photoMeta[currentPhoto.id].focal_x}% ${photoMeta[currentPhoto.id].focal_y}%`
                : '50% 35%',
            }}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (!dimensionsMap[currentPhoto.id]) {
                setDimensionsMap((prev) => ({
                  ...prev,
                  [currentPhoto.id]: { w: img.naturalWidth, h: img.naturalHeight },
                }));
              }
            }}
          />
        )
      ) : (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'radial-gradient(circle at 30% 20%, #243463 0%, #0d1326 75%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 48, marginBottom: 12 }}>✨🏰✨</div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 32, color: '#f4d57b' }}>
            Family Photo Frame
          </div>
          <p style={{ maxWidth: 480, opacity: 0.8, lineHeight: 1.5 }}>
            Point to your NAS photo folder (e.g. <code>\\NAS\Photos\FamilyFrame</code>) in Settings to display your
            family photos here automatically. Tap Exit to return.
          </p>
        </div>
      )}

      {showControls && (
        <div className="screensaver-controls-bar" onClick={(e) => e.stopPropagation()}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="screensaver-ctrl-btn" onClick={goPrev}>
              ◀ Prev
            </button>
            <button type="button" className="screensaver-ctrl-btn" onClick={() => setIsPaused((p) => !p)}>
              {isPaused ? '▶ Resume' : '⏸ Pause'}
            </button>
            <button type="button" className="screensaver-ctrl-btn" onClick={goNext}>
              Next ▶
            </button>
            {currentIsVideo && (
              <>
                <button type="button" className="screensaver-ctrl-btn" onClick={() => setIsMuted((m) => !m)}>
                  {isMuted ? '🔇 Unmute' : '🔊 Mute'}
                </button>
                <button
                  type="button"
                  className="screensaver-ctrl-btn"
                  onClick={() => {
                    if (videoRef.current) {
                      videoRef.current.currentTime = 0;
                      videoRef.current.play().catch(() => {});
                    }
                  }}
                >
                  ↺ Replay
                </button>
              </>
            )}
            {!grandkidMode &&
              currentPhoto &&
              (isPairedPortrait && nextPhoto ? (
                <>
                  <button
                    type="button"
                    className="screensaver-ctrl-btn"
                    onClick={(e) => handleHidePhoto(e, currentPhoto.id)}
                  >
                    🙈 Hide Left
                  </button>
                  <button
                    type="button"
                    className="screensaver-ctrl-btn"
                    onClick={(e) => handleHidePhoto(e, nextPhoto.id)}
                  >
                    🙈 Hide Right
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="screensaver-ctrl-btn"
                  onClick={(e) => handleHidePhoto(e, currentPhoto.id)}
                >
                  🙈 Hide
                </button>
              ))}
            <button
              type="button"
              className="screensaver-ctrl-btn"
              onClick={() => setPlayOrder((o) => (o === 'shuffle' ? 'chronological' : 'shuffle'))}
            >
              {playOrder === 'shuffle' ? '🔀 Shuffle' : '📅 Chronological'}
            </button>
            <button
              type="button"
              className="screensaver-ctrl-btn"
              onClick={() => setCustomIntervalSec((s) => (s === 10 ? 15 : s === 15 ? 30 : 10))}
            >
              ⏱ {customIntervalSec}s
            </button>
            <button
              type="button"
              className="screensaver-ctrl-btn"
              onClick={() => setFilterQuality((f) => !f)}
            >
              {filterQuality ? '✨ Smart Filter: On' : '✨ Smart Filter: Off'}
            </button>
            {!grandkidMode && (
              <>
                <button
                  type="button"
                  className="screensaver-ctrl-btn"
                  onClick={async () => {
                    try {
                      const res = await fetch('/api/photos/qr');
                      if (res.ok) setQrModal(await res.json());
                    } catch {
                      // ignore
                    }
                  }}
                >
                  📱 QR Upload
                </button>
                <button
                  type="button"
                  className="screensaver-ctrl-btn"
                  onClick={() => setQuickAddOpen(true)}
                >
                  🛒 Quick Add
                </button>
                {currentPhoto && photoMeta[currentPhoto.id]?.sender_email && (
                  <button
                    type="button"
                    className="screensaver-ctrl-btn"
                    onClick={async () => {
                      const res = await fetch(`/api/photos/${currentPhoto.id}/thanks`, { method: 'POST' });
                      if (res.ok) setThanksSentId(currentPhoto.id);
                    }}
                  >
                    {thanksSentId === currentPhoto.id ? '❤️ Sent!' : '❤️ Send Thanks'}
                  </button>
                )}
              </>
            )}
          </div>
          <button
            type="button"
            className="screensaver-ctrl-btn"
            style={{ background: 'rgba(180, 48, 48, 0.82)' }}
            onClick={onWake}
          >
            ✕ Exit
          </button>
        </div>
      )}

      <div className="screensaver-hud" style={{ zIndex: 5 }}>
        <div>
          {(currentPhoto?.label || (currentPhoto && (photoMeta[currentPhoto.id]?.caption || photoMeta[currentPhoto.id]?.sender_name)) || (showControls && currentPhoto?.name)) && (
            <div
              style={{
                display: 'inline-block',
                marginBottom: 10,
                padding: '6px 14px',
                borderRadius: 999,
                background: 'rgba(20, 29, 56, 0.78)',
                border: '1.5px solid rgba(246, 201, 103, 0.75)',
                color: '#ffe8a3',
                fontFamily: 'var(--font-display)',
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              ✦ {currentPhoto?.label || (currentPhoto && photoMeta[currentPhoto.id]?.caption) || currentPhoto?.name.replace(/\.[^.]+$/, '')}
              {currentPhoto && photoMeta[currentPhoto.id]?.sender_name ? ` · from ${photoMeta[currentPhoto.id].sender_name}` : ''}
              {currentPhoto && isNewPhoto(currentPhoto.id) ? ' · New' : ''}
              {isPaused ? ' · Paused' : ''} ✦
            </div>
          )}
          <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1 }}>{timeStr}</div>
          <div style={{ fontSize: 18, opacity: 0.9, marginTop: 6 }}>{dateStr}</div>
        </div>

        <div style={{ textAlign: 'right' }}>
          {activeTimerLabel && (
            <div
              style={{
                display: 'inline-block',
                marginBottom: 8,
                marginRight: 8,
                padding: '4px 12px',
                borderRadius: 999,
                background: 'rgba(220, 38, 38, 0.85)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              ⏱ {activeTimerLabel}
            </div>
          )}
          {sports
            .filter((s) => s.state === 'in')
            .slice(0, 2)
            .map((s) => (
              <div
                key={s.id}
                style={{
                  display: 'inline-block',
                  marginBottom: 8,
                  marginRight: 8,
                  padding: '4px 12px',
                  borderRadius: 999,
                  background: 'rgba(20, 29, 56, 0.82)',
                  border: '1px solid rgba(246, 201, 103, 0.65)',
                  color: '#ffe8a3',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                🏆 {s.shortName} {s.score || ''} {s.detail ? `(${s.detail})` : ''}
              </div>
            ))}
          {sonosNowPlaying.map((np, idx) => (
            <div
              key={`${np.room || idx}-${np.title}`}
              style={{
                display: 'inline-block',
                marginBottom: 8,
                marginLeft: 8,
                padding: '4px 12px',
                borderRadius: 999,
                background: 'rgba(20, 29, 56, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              🎵 {np.title}
              {np.artist ? ` · ${np.artist}` : ''}
              {np.room ? ` (${np.room})` : ''}
            </div>
          ))}
          {weather && (
            <div style={{ fontSize: 28, fontWeight: 700 }}>
              {weather.icon} {weather.temperature}°{weather.units === 'celsius' ? 'C' : 'F'}
            </div>
          )}
          {weather && /rain|storm|thunder|snow|shower/i.test(`${weather.description || ''} ${weather.icon || ''}`) && (
            <div
              style={{
                display: 'inline-block',
                marginTop: 4,
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(217, 119, 6, 0.85)',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              ⚠ {weather.description || 'Weather Alert'}
            </div>
          )}
          {(() => {
            const items: { icon: string; title: string; days: number }[] = countdowns
              .filter((c) => daysUntil(c.target_date) >= 0)
              .map((c) => ({ icon: c.icon || '🎉', title: c.title, days: daysUntil(c.target_date) }));
            if (activeTrip && daysUntil(activeTrip.start_date) >= 0) {
              const tripDays = daysUntil(activeTrip.start_date);
              if (!items.some((i) => i.title.toLowerCase() === activeTrip.name.toLowerCase())) {
                items.push({ icon: '🏰', title: activeTrip.name, days: tripDays });
              }
            }
            if (items.length === 0) return null;
            const cur = items[photoIdx % items.length];
            return (
              <div style={{ fontSize: 15, color: '#f4d57b', fontWeight: 700, marginTop: 6 }}>
                {cur.icon} {cur.days === 0 ? `Today: ${cur.title}!` : `${cur.days} day${cur.days === 1 ? '' : 's'} until ${cur.title}`}
              </div>
            );
          })()}
          <div style={{ fontSize: 11, opacity: 0.65, marginTop: 8 }}>
            Tap for controls · Swipe to browse · Double-tap to wake
          </div>
        </div>
      </div>
      {quickAddOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setQuickAddOpen(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 310,
            background: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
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
                await fetch(`/api/lists/${targetList.id}/items`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ text }),
                });
              }
              setQuickAddText('');
              setQuickAddOpen(false);
            }}
            style={{
              background: '#161b2e',
              border: '1.5px solid rgba(246, 201, 103, 0.65)',
              borderRadius: 18,
              padding: 22,
              width: '100%',
              maxWidth: 340,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ fontSize: 17, fontWeight: 700, color: '#ffe8a3' }}>
              🛒 Quick Add to {lists[0]?.name || 'Shopping List'}
            </div>
            <input
              className="input"
              autoFocus
              placeholder="e.g. Milk, Coffee, Paper Towels..."
              value={quickAddText}
              onChange={(e) => setQuickAddText(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="screensaver-ctrl-btn" onClick={() => setQuickAddOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="screensaver-ctrl-btn"
                style={{ background: 'rgba(246, 201, 103, 0.25)', borderColor: '#f6c967' }}
              >
                Add
              </button>
            </div>
          </form>
        </div>
      )}

      {qrModal && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setQrModal(null);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 300,
            background: 'rgba(0, 0, 0, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#161b2e',
              border: '1.5px solid rgba(246, 201, 103, 0.65)',
              borderRadius: 20,
              padding: 28,
              textAlign: 'center',
              maxWidth: 340,
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 700, color: '#ffe8a3', marginBottom: 8 }}>
              📱 Scan to Upload Photos
            </div>
            <p style={{ fontSize: 13, opacity: 0.85, marginBottom: 16, lineHeight: 1.45 }}>
              {qrModal.email ? (
                <>
                  Scan the QR code on home Wi-Fi, or email photos straight to{' '}
                  <strong style={{ color: '#ffe8a3' }}>{qrModal.email}</strong>.
                </>
              ) : (
                'Connect to home Wi-Fi and scan to add photos straight to the frame.'
              )}
            </p>
            <img
              src={qrModal.qrDataUrl}
              alt="Upload QR Code"
              style={{ width: 220, height: 220, borderRadius: 12, background: '#fff', padding: 8 }}
            />
            <div style={{ fontSize: 11, opacity: 0.65, marginTop: 10, wordBreak: 'break-all' }}>{qrModal.url}</div>
            <button
              type="button"
              className="screensaver-ctrl-btn"
              style={{ marginTop: 16 }}
              onClick={() => setQrModal(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
