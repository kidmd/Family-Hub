import React, { useState } from 'react';
import { Calendar, Pencil, Plus, StickyNote, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { api } from '../api';
import { formatEventTitle, sortEventsDadCallFirst } from '../utils/eventDisplay';
import {
  BulletinNote,
  CalendarEvent,
  Countdown,
  DisneyPayload,
  Doodle,
  FamilyMember,
  MealPlanEntry,
  NavTab,
  SportsTeamStatus,
  TodoItem,
  WeatherData,
  WeatherDay,
} from '../types';

function daysUntil(isoDate: string): number {
  const today = new Date();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(`${isoDate}T00:00:00`);
  return Math.ceil((target.getTime() - base.getTime()) / 86400000);
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface Props {
  events: CalendarEvent[];
  members: FamilyMember[];
  todos: TodoItem[];
  meals: MealPlanEntry[];
  countdowns: Countdown[];
  bulletin: BulletinNote[];
  doodles: Doodle[];
  disney: DisneyPayload | null;
  weather: WeatherData | null;
  sports: SportsTeamStatus[];
  isMobile?: boolean;
  grandkidMode?: boolean;
  onNavigate: (tab: NavTab) => void;
  onRefresh: () => void;
}

export const OverviewView: React.FC<Props> = ({
  events,
  members,
  todos,
  meals,
  countdowns,
  bulletin,
  doodles,
  disney,
  weather,
  sports,
  isMobile = false,
  grandkidMode = false,
  onNavigate,
  onRefresh,
}) => {
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState('');
  const [cdEndDate, setCdEndDate] = useState('');
  const [cdIcon, setCdIcon] = useState('🎉');
  const [addingCd, setAddingCd] = useState(false);
  const [manageCdOpen, setManageCdOpen] = useState(false);
  const [selectedWeatherDay, setSelectedWeatherDay] = useState<WeatherDay | null>(null);

  const today = todayIso();
  const todayEvents = sortEventsDadCallFirst(events.filter((e) => e.start_time.slice(0, 10) === today));
  const tonightMeal = meals.find((m) => m.date === today);
  const openTodos = todos.filter((t) => !t.completed).slice(0, 6);
  const pinnedDoodles = doodles
    .filter((d) => Boolean(d.pinned) && !d.archived)
    .sort((a, b) => {
      const aMs = new Date((a.pinned_at || a.created_at || '').replace(' ', 'T') + (a.pinned_at?.includes('Z') ? '' : 'Z')).getTime() || 0;
      const bMs = new Date((b.pinned_at || b.created_at || '').replace(' ', 'T') + (b.pinned_at?.includes('Z') ? '' : 'Z')).getTime() || 0;
      return bMs - aMs || b.id - a.id;
    });
  const featuredDoodles = pinnedDoodles.slice(0, 2);
  const thumbnailDoodles = pinnedDoodles.slice(2);
  const activeTrip = disney?.activeTrip;

  const memberColor = (id: number | null) => members.find((m) => m.id === id)?.color || '#2563EB';

  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    await api.post('/api/bulletin', { title: noteTitle, body: noteBody });
    setNoteTitle('');
    setNoteBody('');
    setAddingNote(false);
    onRefresh();
  };

  const addCountdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdTitle.trim() || !cdDate) return;
    await api.post('/api/countdowns', { title: cdTitle, target_date: cdDate, end_date: cdEndDate, icon: cdIcon });
    setCdTitle('');
    setCdDate('');
    setCdEndDate('');
    setAddingCd(false);
    onRefresh();
  };

  return (
    <div className="stack" style={{ paddingBottom: 24 }}>
      {/* Top Row: All Active Countdowns Hero Banner + 5-Day Weather (desktop/wall only) */}
      {!isMobile && (
        <div className="grid-2">
          {(() => {
          const allBannerCountdowns: {
            key: string;
            id?: number;
            tripId?: number;
            icon: string;
            title: string;
            subtitle: string;
            targetDate: string;
            endDate?: string;
            days: number;
            isDisneyTrip?: boolean;
          }[] = [];

          if (activeTrip) {
            const d = daysUntil(activeTrip.start_date);
            if (d >= 0) {
              allBannerCountdowns.push({
                key: `trip-${activeTrip.id}`,
                tripId: activeTrip.id,
                icon: '🏰',
                title: activeTrip.name,
                subtitle: `${activeTrip.resort || 'Walt Disney World'} · ${activeTrip.start_date} → ${activeTrip.end_date}`,
                targetDate: activeTrip.start_date,
                endDate: activeTrip.end_date,
                days: d,
                isDisneyTrip: true,
              });
            }
          }

          for (const c of countdowns) {
            const d = daysUntil(c.target_date);
            if (d >= 0) {
              allBannerCountdowns.push({
                key: `cd-${c.id}`,
                id: c.id,
                icon: c.icon || '✨',
                title: c.title,
                subtitle: c.end_date ? `${c.target_date} → ${c.end_date}` : c.target_date,
                targetDate: c.target_date,
                endDate: c.end_date || '',
                days: d,
              });
            }
          }

          allBannerCountdowns.sort((a, b) => a.days - b.days);
          const lead = allBannerCountdowns[0];
          const rest = allBannerCountdowns.slice(1);

          return (
            <div className="disney-hero stack" style={{ gap: 14, justifyContent: 'space-between' }}>
              {lead ? (
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div
                    style={{ cursor: lead.isDisneyTrip ? 'pointer' : 'default', flex: 1 }}
                    onClick={() => {
                      if (lead.isDisneyTrip) onNavigate('disney');
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        textTransform: 'uppercase',
                        letterSpacing: '0.12em',
                        color: '#f6dc95',
                        fontWeight: 700,
                      }}
                    >
                      {lead.isDisneyTrip ? 'Next Disney Adventure' : 'Next Family Countdown'}
                    </div>
                    <h2 style={{ margin: '4px 0 4px', fontFamily: 'var(--font-display)', fontSize: 24 }}>
                      {lead.icon} {lead.title}
                    </h2>
                    <div style={{ fontSize: 13, opacity: 0.85 }}>{lead.subtitle}</div>
                  </div>
                  <div className="row" style={{ gap: 14, flexShrink: 0 }}>
                    <div style={{ textAlign: 'center' }}>
                      <div className="disney-countdown-num">{lead.days}</div>
                      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                        {lead.days === 1 ? 'Day' : 'Days'} to Go
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ cursor: 'pointer' }} onClick={() => onNavigate('disney')}>
                  <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.12em', color: '#f6dc95', fontWeight: 700 }}>
                    Family Countdowns & Disney Hub
                  </div>
                  <h2 style={{ margin: '6px 0 6px', fontFamily: 'var(--font-display)', fontSize: 22 }}>
                    🏰 Plan Your Next Adventure
                  </h2>
                  <p style={{ margin: 0, fontSize: 14, opacity: 0.85 }}>
                    Add a Disney trip or family countdown to track your upcoming milestones here!
                  </p>
                </div>
              )}

              {/* Other active countdown chips + Add Countdown button */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 8,
                  paddingTop: 10,
                  borderTop: '1px solid rgba(246, 220, 149, 0.25)',
                }}
              >
                {rest.map((item) => (
                  <div
                    key={item.key}
                    onClick={() => {
                      if (item.isDisneyTrip) onNavigate('disney');
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '5px 11px',
                      borderRadius: 999,
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: '1px solid rgba(246, 220, 149, 0.35)',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: item.isDisneyTrip ? 'pointer' : 'default',
                    }}
                  >
                    <span>{item.icon}</span>
                    <span>{item.title}</span>
                    <span
                      style={{
                        background: '#f6dc95',
                        color: '#231f1a',
                        padding: '1px 8px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      {item.days}d
                    </span>
                    {item.id && (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await api.del(`/api/countdowns/${item.id}`);
                          onRefresh();
                        }}
                        title="Remove countdown"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'rgba(255,255,255,0.65)',
                          cursor: 'pointer',
                          padding: 0,
                          fontSize: 14,
                          lineHeight: 1,
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
                  {(activeTrip || countdowns.length > 0) && (
                    <button
                      type="button"
                      onClick={() => setManageCdOpen(true)}
                      title="Edit or delete countdowns"
                      aria-label="Edit countdowns"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 28,
                        height: 28,
                        borderRadius: 999,
                        background: 'rgba(255, 255, 255, 0.12)',
                        border: '1px solid rgba(246, 220, 149, 0.45)',
                        color: '#f6dc95',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAddingCd((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '6px 12px',
                      borderRadius: 999,
                      background: 'rgba(246, 220, 149, 0.2)',
                      border: '1px dashed rgba(246, 220, 149, 0.65)',
                      color: '#f6dc95',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={14} /> {addingCd ? 'Close' : 'Add Countdown'}
                  </button>
                </div>
              </div>

              {addingCd && (
                <form
                  onSubmit={addCountdown}
                  className="row"
                  style={{
                    flexWrap: 'wrap',
                    gap: 8,
                    background: 'rgba(0, 0, 0, 0.24)',
                    padding: 10,
                    borderRadius: 14,
                  }}
                >
                  <input
                    className="input"
                    style={{ width: 50, minHeight: 38, textAlign: 'center', padding: 4, background: '#faf6ec', color: '#231f1a' }}
                    value={cdIcon}
                    onChange={(e) => setCdIcon(e.target.value)}
                  />
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 160, minHeight: 38, background: '#faf6ec', color: '#231f1a' }}
                    placeholder="Event (e.g. Christmas, Spring Break)..."
                    value={cdTitle}
                    onChange={(e) => setCdTitle(e.target.value)}
                    required
                  />
                  <input
                    className="input"
                    type="date"
                    style={{ width: 145, minHeight: 38, background: '#faf6ec', color: '#231f1a' }}
                    value={cdDate}
                    onChange={(e) => setCdDate(e.target.value)}
                    title="Start date"
                    required
                  />
                  <input
                    className="input"
                    type="date"
                    style={{ width: 145, minHeight: 38, background: '#faf6ec', color: '#231f1a' }}
                    value={cdEndDate}
                    onChange={(e) => setCdEndDate(e.target.value)}
                    title="End date (optional)"
                    placeholder="End date (optional)"
                  />
                  <button type="submit" className="btn btn-sm btn-gold">
                    Save
                  </button>
                </form>
              )}
            </div>
          );
        })()}

        {/* Weather Forecast Card */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              {weather ? `${weather.icon} ${weather.city}` : '🌤️ Local Weather'}
            </h3>
            {weather && (
              <span style={{ fontSize: 22, fontWeight: 700 }}>
                {weather.temperature}°{weather.units === 'celsius' ? 'C' : 'F'}
              </span>
            )}
          </div>
          {weather ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
              {weather.daily.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setSelectedWeatherDay(d)}
                  style={{
                    textAlign: 'center',
                    padding: '10px 6px',
                    borderRadius: 12,
                    background: 'var(--bg)',
                    border: '1.5px solid var(--border)',
                    cursor: 'pointer',
                    transition: 'transform 0.14s, border-color 0.14s',
                  }}
                  title="Tap for full forecast details"
                >
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                    {new Date(`${d.date}T12:00:00`).toLocaleDateString([], { weekday: 'short' })}
                  </div>
                  <div style={{ fontSize: 22, margin: '4px 0' }}>{d.icon}</div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {d.high}° <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{d.low}°</span>
                  </div>
                  {d.precipProb !== undefined && d.precipProb > 0 && (
                    <div style={{ fontSize: 10, color: '#2563EB', fontWeight: 700, marginTop: 2 }}>
                      💧 {d.precipProb}%
                    </div>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Loading forecast...</div>
          )}
          </div>
        </div>
      )}

      {/* Main Overview: Left 2 cols (Schedule + Dinner/To-Dos over Sports) | Right col (Bulletin + Doodles) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 2fr) minmax(0, 1fr)',
          gap: isMobile ? 14 : 18,
          alignItems: 'start',
        }}
      >
        {/* Left Area (Columns 1 & 2) */}
        <div className="stack">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))',
              gap: isMobile ? 14 : 18,
              alignItems: 'start',
            }}
          >
        {/* Today's Agenda */}
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <h3 className="card-title">
              <Calendar size={18} className="gold-sparkle" /> Today’s Schedule
            </h3>
            <button className="btn btn-sm" onClick={() => onNavigate('calendar')}>
              Full Calendar
            </button>
          </div>
          {todayEvents.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 14, padding: '14px 0' }}>
              No events on the calendar today.
            </div>
          ) : (
            todayEvents.map((ev) => (
              <div
                key={ev.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'var(--bg)',
                  borderLeft: `4px solid ${ev.is_rundisney ? '#C9A23F' : memberColor(ev.member_id)}`,
                }}
              >
                {!ev.all_day && (
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                    {new Date(ev.start_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </div>
                )}
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  {ev.is_rundisney ? '🏃 ' : ''}
                  {formatEventTitle(ev)}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Tonight's Dinner & Open To-Dos */}
        <div className="stack">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <UtensilsCrossed size={18} className="gold-sparkle" /> Tonight’s Dinner
              </h3>
              {!grandkidMode && (
                <button className="btn btn-sm" onClick={() => onNavigate('meals')}>
                  Meal Plan
                </button>
              )}
            </div>
            {tonightMeal ? (
              <div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{tonightMeal.meal_name}</div>
                {tonightMeal.notes && (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{tonightMeal.notes}</div>
                )}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Nothing planned yet — tap Meal Plan!</div>
            )}
          </div>

          {!grandkidMode && (
            <div className="card stack">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title">✅ Family To-Dos</h3>
                <button className="btn btn-sm" onClick={() => onNavigate('todos')}>
                  All Tasks
                </button>
              </div>
              {openTodos.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Everything done! ✨</div>
              ) : (
                openTodos.map((t) => {
                  const assignee = t.member_id ? members.find((m) => m.id === t.member_id) : null;
                  return (
                    <div key={t.id} className="row" style={{ justifyContent: 'space-between', fontSize: 14, gap: 8 }}>
                      <span style={{ fontWeight: 600, flex: 1 }}>• {t.title}</span>
                      <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                        <span
                          className="badge"
                          style={
                            assignee
                              ? { background: `${assignee.color}22`, color: 'var(--text)', border: `1px solid ${assignee.color}` }
                              : undefined
                          }
                        >
                          {assignee ? `${assignee.avatar} ${assignee.name}` : '🏡 Household'}
                        </span>
                        {t.due_date && <span className="badge">{t.due_date}</span>}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
          </div>

          {/* Favorite Sports Teams Scoreboard (directly under Columns 1 & 2 on desktop/wall) */}
          {!isMobile && sports.length > 0 && (
            <div className="card stack">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title">🏆 Reinsvold Sports & Game Day</h3>
                <span className="badge">{sports.length} Teams Tracked</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
                {sports.map((team) => (
                  <div
                    key={team.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 14,
                      background: team.statusType === 'live' ? 'var(--gold-soft)' : 'var(--bg)',
                      border: team.statusType === 'live' ? '2px solid var(--gold)' : '1.5px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div className="row" style={{ gap: 6 }}>
                        {team.logo ? (
                          <img src={team.logo} alt={team.shortName} style={{ width: 22, height: 22, objectFit: 'contain' }} />
                        ) : (
                          <span style={{ fontSize: 18 }}>{team.icon}</span>
                        )}
                        <strong style={{ fontSize: 14 }}>{team.shortName}</strong>
                      </div>
                      {team.statusType === 'live' ? (
                        <span className="badge" style={{ background: '#c53030', color: '#fff' }}>
                          ● LIVE
                        </span>
                      ) : team.record ? (
                        <span className="badge">{team.record}</span>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>{team.sport}</span>
                      )}
                    </div>
                    {team.liveLine && (
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#c53030' }}>● {team.liveLine}</div>
                    )}
                    {team.lastScore && (
                      <div style={{ fontSize: 12.5 }}>
                        <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>Last: </span>
                        <strong>{team.lastScore}</strong>
                        {team.lastDetail ? <span style={{ color: 'var(--text-muted)' }}> ({team.lastDetail})</span> : null}
                      </div>
                    )}
                    {team.nextGame && (
                      <div style={{ fontSize: 12.5 }}>
                        <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>Next: </span>
                        <strong>{team.nextGame}</strong>
                        {team.nextDetail ? <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{team.nextDetail}</div> : null}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Family Bulletin & Pinned Doodles (Right Column) */}
        <div className="stack">
          <div className="card stack">
            <div className="card-header" style={{ marginBottom: 0 }}>
              <h3 className="card-title">
                <StickyNote size={18} className="gold-sparkle" /> Family Bulletin
              </h3>
              {!grandkidMode && (
                <button className="btn btn-sm" onClick={() => setAddingNote(!addingNote)}>
                  <Plus size={14} /> Note
                </button>
              )}
            </div>

            {!grandkidMode && addingNote && (
              <form onSubmit={addNote} className="stack" style={{ gap: 8 }}>
                <input
                  className="input"
                  placeholder="Title (optional)"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
                <textarea
                  className="textarea"
                  placeholder="Write a note for the family..."
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-gold">
                  Pin Note
                </button>
              </form>
            )}

            {bulletin.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: '#FEF9E7',
                  color: '#182036',
                  border: '1px solid #F3E1A7',
                }}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 14 }}>{n.title || 'Family Note'}</strong>
                  {!grandkidMode && (
                    <button
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#7c6f46' }}
                      onClick={async () => {
                        await api.del(`/api/bulletin/${n.id}`);
                        onRefresh();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 13, marginTop: 4, lineHeight: 1.45 }}>{n.body}</div>
              </div>
            ))}

            {!isMobile && featuredDoodles.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {featuredDoodles.map((d) => (
                  <div
                    key={d.id}
                    style={{
                      borderRadius: 12,
                      overflow: 'hidden',
                      border: '1px solid var(--border)',
                      background: '#fff',
                      cursor: 'pointer',
                    }}
                    onClick={() => onNavigate('draw')}
                  >
                    <img
                      src={
                        d.filename.startsWith('data:')
                          ? d.filename
                          : `/doodles/${d.filename}${d.version ? `?v=${d.version}` : ''}`
                      }
                      alt={d.title}
                      style={{ width: '100%', display: 'block' }}
                    />
                    <div style={{ padding: '6px 10px', fontSize: 12, fontWeight: 700, color: '#182036' }}>
                      🎨 {d.title} {d.author ? `— ${d.author}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!isMobile && thumbnailDoodles.length > 0 && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {thumbnailDoodles.map((d) => (
                  <div
                    key={d.id}
                    style={{
                      borderRadius: 8,
                      overflow: 'hidden',
                      border: '1px solid var(--border)',
                      background: '#fff',
                      cursor: 'pointer',
                    }}
                    onClick={() => onNavigate('draw')}
                    title={`${d.title}${d.author ? ` — ${d.author}` : ''}`}
                  >
                    <img
                      src={
                        d.filename.startsWith('data:')
                          ? d.filename
                          : `/doodles/${d.filename}${d.version ? `?v=${d.version}` : ''}`
                      }
                      alt={d.title}
                      style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }}
                    />
                    <div
                      style={{
                        padding: '3px 4px',
                        fontSize: 9.5,
                        fontWeight: 700,
                        color: '#182036',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {d.title}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detailed Weather Day Modal */}
      {selectedWeatherDay && weather && (
        <div className="modal-backdrop" onClick={() => setSelectedWeatherDay(null)}>
          <div className="modal stack" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase' }}>
                  {weather.city}
                </div>
                <h3 style={{ margin: '2px 0 0', fontFamily: 'var(--font-display)', fontSize: 24 }}>
                  {new Date(`${selectedWeatherDay.date}T12:00:00`).toLocaleDateString([], {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })}
                </h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedWeatherDay(null)}>
                <X size={16} />
              </button>
            </div>

            <div
              className="row"
              style={{
                justifyContent: 'space-between',
                padding: '16px 18px',
                borderRadius: 16,
                background: 'var(--surface-alt)',
                border: '1.5px solid var(--border)',
              }}
            >
              <div className="row" style={{ gap: 14 }}>
                <span style={{ fontSize: 48 }}>{selectedWeatherDay.icon}</span>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{selectedWeatherDay.description}</div>
                  {selectedWeatherDay.feelsHigh !== undefined && selectedWeatherDay.feelsLow !== undefined && (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                      Feels like {selectedWeatherDay.feelsHigh}° / {selectedWeatherDay.feelsLow}°
                    </div>
                  )}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 32, fontWeight: 700 }}>
                  {selectedWeatherDay.high}°{weather.units === 'celsius' ? 'C' : 'F'}
                </div>
                <div style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 700 }}>
                  Low {selectedWeatherDay.low}°
                </div>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 10 }}>
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  💧 Precipitation Chance
                </div>
                <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
                  {selectedWeatherDay.precipProb !== undefined ? `${selectedWeatherDay.precipProb}%` : '—'}
                </div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  💨 Max Wind
                </div>
                <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
                  {selectedWeatherDay.windMax !== undefined
                    ? `${selectedWeatherDay.windMax} ${weather.units === 'celsius' ? 'km/h' : 'mph'}`
                    : '—'}
                </div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  ☀️ Max UV Index
                </div>
                <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
                  {selectedWeatherDay.uvMax !== undefined ? selectedWeatherDay.uvMax : '—'}
                </div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  🌅 Sunrise / Sunset
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>
                  {selectedWeatherDay.sunrise
                    ? new Date(selectedWeatherDay.sunrise).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                    : '—'}{' '}
                  /{' '}
                  {selectedWeatherDay.sunset
                    ? new Date(selectedWeatherDay.sunset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                    : '—'}
                </div>
              </div>
            </div>

            {selectedWeatherDay.hourly && selectedWeatherDay.hourly.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Through the Day
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${selectedWeatherDay.hourly.length}, 1fr)`, gap: 6 }}>
                  {selectedWeatherDay.hourly.map((h) => (
                    <div
                      key={h.time}
                      style={{
                        textAlign: 'center',
                        padding: '8px 4px',
                        borderRadius: 12,
                        background: 'var(--bg)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>{h.time}</div>
                      <div style={{ fontSize: 20, margin: '4px 0' }}>{h.icon}</div>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>{h.temp}°</div>
                      {h.precipProb > 0 && (
                        <div style={{ fontSize: 10, color: '#2563EB', fontWeight: 700 }}>💧{h.precipProb}%</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manage All Countdowns Modal */}
      {manageCdOpen && (
        <div className="modal-backdrop" onClick={() => setManageCdOpen(false)}>
          <div className="modal stack" style={{ maxWidth: 620, width: '94vw' }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase' }}>
                  Family Countdowns
                </div>
                <h3 style={{ margin: '2px 0 0', fontFamily: 'var(--font-display)', fontSize: 22 }}>
                  Edit or Delete Countdowns
                </h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setManageCdOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {!activeTrip && countdowns.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No countdowns yet. Use “Add Countdown” to create one!
              </p>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {activeTrip && (
                  <CountdownEditRow
                    key={`trip-${activeTrip.id}`}
                    initialIcon="🏰"
                    initialTitle={activeTrip.name}
                    initialDate={activeTrip.start_date}
                    initialEndDate={activeTrip.end_date}
                    isDisneyTrip
                    onSave={async ({ title, date, endDate }) => {
                      await api.put(`/api/disney/trips/${activeTrip.id}`, {
                        name: title,
                        start_date: date,
                        end_date: endDate || date,
                      });
                      onRefresh();
                    }}
                    onDelete={async () => {
                      await api.del(`/api/disney/trips/${activeTrip.id}`);
                      onRefresh();
                    }}
                  />
                )}

                {countdowns.map((c) => (
                  <CountdownEditRow
                    key={`cd-${c.id}`}
                    initialIcon={c.icon || '✨'}
                    initialTitle={c.title}
                    initialDate={c.target_date}
                    initialEndDate={c.end_date || ''}
                    onSave={async ({ icon, title, date, endDate }) => {
                      await api.put(`/api/countdowns/${c.id}`, {
                        icon,
                        title,
                        target_date: date,
                        end_date: endDate || '',
                      });
                      onRefresh();
                    }}
                    onDelete={async () => {
                      await api.del(`/api/countdowns/${c.id}`);
                      onRefresh();
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface CountdownEditRowProps {
  initialIcon: string;
  initialTitle: string;
  initialDate: string;
  initialEndDate?: string;
  isDisneyTrip?: boolean;
  onSave: (vals: { icon: string; title: string; date: string; endDate?: string }) => Promise<void>;
  onDelete: () => Promise<void>;
}

const CountdownEditRow: React.FC<CountdownEditRowProps> = ({
  initialIcon,
  initialTitle,
  initialDate,
  initialEndDate,
  isDisneyTrip,
  onSave,
  onDelete,
}) => {
  const [icon, setIcon] = useState(initialIcon);
  const [title, setTitle] = useState(initialTitle);
  const [date, setDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialEndDate || '');
  const [busy, setBusy] = useState(false);

  const dirty =
    icon !== initialIcon ||
    title !== initialTitle ||
    date !== initialDate ||
    endDate !== (initialEndDate || '');

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || !date || busy) return;
        setBusy(true);
        try {
          await onSave({ icon: icon || '✨', title: title.trim(), date, endDate });
        } finally {
          setBusy(false);
        }
      }}
      className="row"
      style={{
        flexWrap: 'wrap',
        gap: 8,
        padding: 10,
        borderRadius: 12,
        background: 'var(--bg)',
        border: '1px solid var(--border)',
      }}
    >
      {isDisneyTrip ? (
        <span style={{ fontSize: 20, width: 42, textAlign: 'center' }} title="Disney Trip">
          🏰
        </span>
      ) : (
        <input
          className="input"
          style={{ width: 46, minHeight: 36, textAlign: 'center', padding: 4 }}
          value={icon}
          onChange={(e) => setIcon(e.target.value)}
          aria-label="Countdown icon"
        />
      )}
      <input
        className="input"
        style={{ flex: 1, minWidth: 150, minHeight: 36 }}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
        aria-label="Countdown title"
      />
      <input
        className="input"
        type="date"
        style={{ width: 145, minHeight: 36 }}
        value={date}
        onChange={(e) => setDate(e.target.value)}
        required
        title="Start date"
        aria-label="Countdown start date"
      />
      <input
        className="input"
        type="date"
        style={{ width: 145, minHeight: 36 }}
        value={endDate}
        onChange={(e) => setEndDate(e.target.value)}
        title={isDisneyTrip ? 'Trip end date' : 'End date (optional)'}
        aria-label="Countdown end date"
      />
      <button type="submit" className={`btn btn-sm ${dirty ? 'btn-gold' : ''}`} disabled={!dirty || busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
      <button
        type="button"
        className="btn btn-sm"
        disabled={busy}
        title="Delete countdown"
        aria-label="Delete countdown"
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try {
            await onDelete();
          } finally {
            setBusy(false);
          }
        }}
        style={{ color: '#c53030' }}
      >
        <Trash2 size={14} />
      </button>
    </form>
  );
};
