import React, { useEffect, useMemo, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { CalendarEvent, FamilyMember, GoogleStatus } from '../types';
import { formatEventTitle, shouldHideEventLocation, sortEventsDadCallFirst } from '../utils/eventDisplay';

type ViewMode = 'week' | 'month' | 'day';

interface Props {
  events: CalendarEvent[];
  members: FamilyMember[];
  googleStatus: GoogleStatus | null;
  isMobile?: boolean;
  grandkidMode?: boolean;
  openMagicImportSignal?: number;
  viewCommand?: { mode: ViewMode; nonce: number } | null;
  onRefresh: () => void;
}

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
}

function formatTime(iso: string): string {
  if (iso.length <= 10) return 'All Day';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const CalendarView: React.FC<Props> = ({
  events,
  members,
  googleStatus,
  isMobile = false,
  grandkidMode = false,
  openMagicImportSignal = 0,
  viewCommand = null,
  onRefresh,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>(() => (isMobile ? 'day' : 'week'));
  const lastHandledViewNonce = React.useRef<number | null>(null);

  useEffect(() => {
    if (!viewCommand) return;
    if (lastHandledViewNonce.current === viewCommand.nonce) return;
    lastHandledViewNonce.current = viewCommand.nonce;
    setViewMode(viewCommand.mode);
  }, [viewCommand]);
  const [cursor, setCursor] = useState(() => new Date());
  const [selectedMonthIso, setSelectedMonthIso] = useState(() => toLocalDateStr(new Date()));
  const [filterMember, setFilterMember] = useState<number | 'all' | 'rundisney'>('all');
  const [syncing, setSyncing] = useState(false);

  // Modal state
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(toLocalDateStr(new Date()));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [allDay, setAllDay] = useState(false);
  const [memberId, setMemberId] = useState<string>('');
  const [googleCalId, setGoogleCalId] = useState<string>('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [isRunDisney, setIsRunDisney] = useState(false);

  // Magic Import state
  const [magicOpen, setMagicOpen] = useState(false);
  const [magicText, setMagicText] = useState('');
  const [magicFileName, setMagicFileName] = useState('');
  const [magicFileBase64, setMagicFileBase64] = useState('');
  const [magicMimeType, setMagicMimeType] = useState('');
  const [magicLoading, setMagicLoading] = useState(false);
  const [magicError, setMagicError] = useState('');
  const [magicSaving, setMagicSaving] = useState(false);
  const [magicMemberId, setMagicMemberId] = useState('');
  const [magicCalId, setMagicCalId] = useState('');
  const [magicEvents, setMagicEvents] = useState<
    {
      selected: boolean;
      title: string;
      date: string;
      all_day: boolean;
      start_time: string;
      end_time: string;
      location: string;
      description: string;
    }[]
  >([]);

  useEffect(() => {
    if (openMagicImportSignal > 0) {
      setMagicError('');
      setMagicEvents([]);
      setMagicText('');
      setMagicFileName('');
      setMagicFileBase64('');
      setMagicMimeType('');
      setMagicMemberId('');
      setMagicCalId(googleStatus?.calendars.find((c) => c.selected)?.id || '');
      setMagicOpen(true);
    }
  }, [openMagicImportSignal]);

  const memberMap = useMemo(() => {
    const m = new Map<number, FamilyMember>();
    members.forEach((x) => m.set(x.id, x));
    return m;
  }, [members]);

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (filterMember === 'rundisney') return Boolean(e.is_rundisney);
      if (viewMode === 'month' && e.is_rundisney) return false;
      if (filterMember === 'all') return true;
      return e.member_id === filterMember;
    });
  }, [events, filterMember, viewMode]);

  const getEventColor = (ev: CalendarEvent) => {
    if (ev.is_rundisney) return '#C9A23F';
    if (ev.member_id && memberMap.has(ev.member_id)) return memberMap.get(ev.member_id)!.color;
    return ev.color || '#2563EB';
  };

  const eventsForDate = (isoDate: string) =>
    sortEventsDadCallFirst(
      filteredEvents.filter((ev) => {
        if (ev.all_day) {
          const s = ev.start_time.slice(0, 10);
          const end = ev.end_time.slice(0, 10);
          // For Amion 24-hour all-day events, show only on the start day
          if ((ev.calendar_summary || '').toLowerCase().includes('amion.com')) {
            return isoDate === s;
          }
          return isoDate >= s && (isoDate < end || isoDate === s);
        }
        const localStart = ev.start_time.length > 10 ? toLocalDateStr(new Date(ev.start_time)) : ev.start_time.slice(0, 10);
        return localStart === isoDate;
      })
    );

  const navigate = (dir: -1 | 1) => {
    const next = new Date(cursor);
    if (viewMode === 'day') next.setDate(next.getDate() + dir);
    else if (viewMode === 'week') next.setDate(next.getDate() + dir * 7);
    else next.setMonth(next.getMonth() + dir);
    setCursor(next);
  };

  const openNewModal = (defaultDate?: string) => {
    if (grandkidMode) return;
    setEditing(null);
    setTitle('');
    setDate(defaultDate || toLocalDateStr(cursor));
    setStartTime('09:00');
    setEndTime('10:00');
    setAllDay(false);
    setMemberId('');
    setGoogleCalId(googleStatus?.calendars.find((c) => c.selected)?.id || '');
    setLocation('');
    setDescription('');
    setIsRunDisney(false);
    setModalOpen(true);
  };

  const openEditModal = (ev: CalendarEvent) => {
    if (grandkidMode) return;
    setEditing(ev);
    setTitle(ev.title);
    setDate(ev.start_time.slice(0, 10));
    setAllDay(Boolean(ev.all_day));
    if (!ev.all_day && ev.start_time.length > 10) {
      const s = new Date(ev.start_time);
      const e = new Date(ev.end_time);
      setStartTime(`${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`);
      setEndTime(`${String(e.getHours()).padStart(2, '0')}:${String(e.getMinutes()).padStart(2, '0')}`);
    } else {
      setStartTime('09:00');
      setEndTime('10:00');
    }
    setMemberId(ev.member_id ? String(ev.member_id) : '');
    setGoogleCalId(ev.google_calendar_id || '');
    setLocation(ev.location || '');
    setDescription(ev.description || '');
    setIsRunDisney(Boolean(ev.is_rundisney));
    setModalOpen(true);
  };

  const saveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const start_time = allDay ? date : new Date(`${date}T${startTime}:00`).toISOString();
    const end_time = allDay ? date : new Date(`${date}T${endTime}:00`).toISOString();

    const payload = {
      title: title.trim(),
      start_time,
      end_time,
      all_day: allDay,
      member_id: memberId ? Number(memberId) : null,
      google_calendar_id: googleCalId || null,
      location,
      description,
      is_rundisney: isRunDisney,
    };

    if (editing) {
      await api.put(`/api/events/${editing.id}`, payload);
    } else {
      await api.post('/api/events', payload);
    }
    setModalOpen(false);
    onRefresh();
  };

  const deleteEvent = async () => {
    if (!editing) return;
    await api.del(`/api/events/${editing.id}`);
    setModalOpen(false);
    onRefresh();
  };

  const handleGoogleSync = async () => {
    setSyncing(true);
    try {
      await api.post('/api/google/sync');
      onRefresh();
    } finally {
      setSyncing(false);
    }
  };

  const todayStr = toLocalDateStr(new Date());

  // Build week days
  const weekDays = useMemo(() => {
    const start = startOfWeek(cursor);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  // Build month grid
  const monthDays = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const headerLabel =
    viewMode === 'month'
      ? cursor.toLocaleDateString([], { month: 'long', year: 'numeric' })
      : viewMode === 'week'
      ? `${weekDays[0].toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${weekDays[6].toLocaleDateString([], { month: 'short', day: 'numeric', ...(isMobile ? {} : { year: 'numeric' }) })}`
      : cursor.toLocaleDateString([], isMobile ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <div className="stack" style={{ height: '100%', gap: isMobile ? 10 : undefined }}>
      {/* Toolbar */}
      {isMobile ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
            <div className="row" style={{ gap: 4 }}>
              <button className="btn btn-sm" style={{ padding: '0 8px' }} onClick={() => navigate(-1)} aria-label="Previous">
                <ChevronLeft size={18} />
              </button>
              <button
                className="btn btn-sm"
                style={{ padding: '0 10px', fontSize: 12 }}
                onClick={() => {
                  const d = new Date();
                  setCursor(d);
                  setSelectedMonthIso(toLocalDateStr(d));
                }}
              >
                Today
              </button>
              <button className="btn btn-sm" style={{ padding: '0 8px' }} onClick={() => navigate(1)} aria-label="Next">
                <ChevronRight size={18} />
              </button>
            </div>
            <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 17, textAlign: 'right' }}>
              {headerLabel}
            </h2>
          </div>

          <div className="row" style={{ justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
            <div className="row" style={{ gap: 4 }}>
              {(['day', 'week', 'month'] as ViewMode[]).map((m) => (
                <button
                  key={m}
                  className={`pill ${viewMode === m ? 'active' : ''}`}
                  style={{ padding: '5px 11px', fontSize: 12 }}
                  onClick={() => setViewMode(m)}
                >
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 6 }}>
              {googleStatus?.connected && (
                <button
                  className="btn btn-sm"
                  style={{ padding: '0 9px' }}
                  onClick={handleGoogleSync}
                  disabled={syncing}
                  title="Sync Google Calendar"
                >
                  <RefreshCw size={14} />
                </button>
              )}
              <button
                className="btn btn-sm"
                style={{ padding: '0 10px', fontSize: 12 }}
                onClick={() => {
                  setMagicError('');
                  setMagicEvents([]);
                  setMagicText('');
                  setMagicFileName('');
                  setMagicFileBase64('');
                  setMagicMimeType('');
                  setMagicMemberId('');
                  setMagicCalId(googleStatus?.calendars.find((c) => c.selected)?.id || '');
                  setMagicOpen(true);
                }}
              >
                <Sparkles size={14} /> Import
              </button>
              <button
                className="btn btn-sm btn-gold"
                style={{ padding: '0 11px', fontSize: 12 }}
                onClick={() => openNewModal(viewMode === 'month' ? selectedMonthIso : toLocalDateStr(cursor))}
              >
                <Plus size={15} /> Add
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div className="row">
            <button className="btn btn-sm" onClick={() => navigate(-1)}>
              <ChevronLeft size={18} />
            </button>
            <button className="btn btn-sm" onClick={() => setCursor(new Date())}>
              Today
            </button>
            <button className="btn btn-sm" onClick={() => navigate(1)}>
              <ChevronRight size={18} />
            </button>
            <h2 style={{ margin: '0 0 0 8px', fontFamily: 'var(--font-display)', fontSize: 22 }}>
              {headerLabel}
            </h2>
          </div>

          <div className="row" style={{ flexWrap: 'wrap' }}>
            <div className="row" style={{ gap: 4 }}>
              {(['day', 'week', 'month'] as ViewMode[]).map((m) => (
                <button
                  key={m}
                  className={`pill ${viewMode === m ? 'active' : ''}`}
                  onClick={() => setViewMode(m)}
                >
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
            {!grandkidMode && googleStatus?.connected && (
              <button className="btn btn-sm" onClick={handleGoogleSync} disabled={syncing}>
                <RefreshCw size={15} /> {syncing ? 'Syncing...' : 'Sync Google'}
              </button>
            )}
            {!grandkidMode && (
              <button className="btn btn-gold" onClick={() => openNewModal()}>
                <Plus size={18} /> Add Event
              </button>
            )}
          </div>
        </div>
      )}

      {/* Member Filter Pills (Default: Everyone; horizontally scrollable on mobile) */}
      <div
        className="row"
        style={
          isMobile
            ? { flexWrap: 'nowrap', overflowX: 'auto', gap: 6, paddingBottom: 2, WebkitOverflowScrolling: 'touch' }
            : { flexWrap: 'wrap', gap: 8 }
        }
      >
        <button
          className={`pill ${filterMember === 'all' ? 'active' : ''}`}
          style={isMobile ? { flexShrink: 0, padding: '5px 10px', fontSize: 12 } : undefined}
          onClick={() => setFilterMember('all')}
        >
          ✨ Everyone
        </button>
        {members.map((m) => (
          <button
            key={m.id}
            className={`pill ${filterMember === m.id ? 'active' : ''}`}
            style={{
              ...(filterMember !== m.id ? { borderColor: m.color } : { background: m.color, borderColor: m.color, color: '#ffffff' }),
              ...(isMobile ? { flexShrink: 0, padding: '5px 10px', fontSize: 12 } : {}),
            }}
            onClick={() => setFilterMember((prev) => (prev === m.id ? 'all' : m.id))}
          >
            <span>{m.avatar}</span> {m.name}
          </button>
        ))}
        <button
          className={`pill ${filterMember === 'rundisney' ? 'active' : ''}`}
          style={{
            ...(filterMember !== 'rundisney' ? { borderColor: 'var(--gold)' } : {}),
            ...(isMobile ? { flexShrink: 0, padding: '5px 10px', fontSize: 12 } : {}),
          }}
          onClick={() => setFilterMember((prev) => (prev === 'rundisney' ? 'all' : 'rundisney'))}
        >
          🏃 runDisney
        </button>
      </div>

      {/* WEEK VIEW (Vertical Agenda on Mobile; Skylight Columns on Desktop) */}
      {viewMode === 'week' &&
        (isMobile ? (
          <div className="stack" style={{ gap: 8, flex: 1 }}>
            {weekDays.map((d) => {
              const iso = toLocalDateStr(d);
              const isToday = iso === todayStr;
              const dayEvents = eventsForDate(iso);
              return (
                <div
                  key={iso}
                  className="card"
                  style={{
                    padding: '10px 12px',
                    borderColor: isToday ? 'var(--gold)' : 'var(--border)',
                    borderWidth: isToday ? 2 : 1,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <div
                      style={{
                        fontWeight: 800,
                        fontSize: 14,
                        color: isToday ? 'var(--gold)' : 'var(--text)',
                        cursor: 'pointer',
                      }}
                      onClick={() => {
                        setCursor(d);
                        setViewMode('day');
                      }}
                    >
                      {d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                      {isToday ? ' · Today' : ''}
                    </div>
                    <button
                      className="btn btn-sm"
                      style={{ minHeight: 28, padding: '0 8px', fontSize: 13 }}
                      onClick={() => openNewModal(iso)}
                      title="Add event"
                    >
                      +
                    </button>
                  </div>
                  {dayEvents.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No events</div>
                  ) : (
                    <div className="stack" style={{ gap: 6 }}>
                      {dayEvents.map((ev) => {
                        const color = getEventColor(ev);
                        return (
                          <div
                            key={ev.id}
                            onClick={() => openEditModal(ev)}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 10,
                              background: `${color}1A`,
                              borderLeft: `4px solid ${color}`,
                              cursor: 'pointer',
                            }}
                          >
                            <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                              <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                                {ev.is_rundisney ? '🏃 ' : ''}
                                {formatEventTitle(ev)}
                              </span>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', flexShrink: 0 }}>
                                {ev.all_day ? 'All Day' : formatTime(ev.start_time)}
                              </span>
                            </div>
                            {ev.location && !shouldHideEventLocation(ev) && (
                              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>📍 {ev.location}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
              gap: 10,
              flex: 1,
              minHeight: 460,
            }}
          >
            {weekDays.map((d) => {
              const iso = toLocalDateStr(d);
              const isToday = iso === todayStr;
              const dayEvents = eventsForDate(iso);
              return (
                <div
                  key={iso}
                  className="card"
                  style={{
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    borderColor: isToday ? 'var(--gold)' : 'var(--border)',
                    borderWidth: isToday ? 2 : 1,
                  }}
                >
                  <div
                    className="row"
                    style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}
                  >
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                        {d.toLocaleDateString([], { weekday: 'short' })}
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 700, color: isToday ? 'var(--gold)' : 'var(--text)' }}>
                        {d.getDate()}
                      </div>
                    </div>
                    <button
                      className="btn btn-sm"
                      style={{ minHeight: 30, padding: '0 8px' }}
                      onClick={() => openNewModal(iso)}
                      title="Add event"
                    >
                      +
                    </button>
                  </div>

                  <div className="stack" style={{ gap: 6, flex: 1, overflowY: 'auto' }}>
                    {dayEvents.map((ev) => {
                      const color = getEventColor(ev);
                      return (
                        <div
                          key={ev.id}
                          onClick={() => openEditModal(ev)}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 12,
                            background: `${color}1A`,
                            borderLeft: `4px solid ${color}`,
                            cursor: 'pointer',
                          }}
                        >
                          {!ev.all_day && (
                            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                              {formatTime(ev.start_time)}
                            </div>
                          )}
                          <div style={{ fontSize: 13, fontWeight: 700, marginTop: ev.all_day ? 0 : 2 }}>
                            {ev.is_rundisney ? '🏃 ' : ''}
                            {formatEventTitle(ev)}
                          </div>
                          {ev.location && !shouldHideEventLocation(ev) && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>📍 {ev.location}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ))}

      {/* MONTH VIEW (Compact Dot Grid + Selected Day List on Mobile; Full Grid on Desktop) */}
      {viewMode === 'month' &&
        (isMobile ? (
          <div className="stack" style={{ gap: 10, flex: 1 }}>
            <div className="card" style={{ padding: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 6 }}>
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                  <div key={i} style={{ textAlign: 'center', fontWeight: 700, fontSize: 11, color: 'var(--text-muted)' }}>
                    {d}
                  </div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
                {monthDays.map((d) => {
                  const iso = toLocalDateStr(d);
                  const inMonth = d.getMonth() === cursor.getMonth();
                  const isToday = iso === todayStr;
                  const isSelected = iso === selectedMonthIso;
                  const dayEvents = eventsForDate(iso);
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => setSelectedMonthIso(iso)}
                      style={{
                        minHeight: 44,
                        padding: '4px 2px',
                        borderRadius: 10,
                        background: isSelected ? 'var(--navy)' : isToday ? 'var(--gold-soft)' : 'var(--bg)',
                        color: isSelected ? '#ffffff' : 'var(--text)',
                        border: isToday && !isSelected ? '1.5px solid var(--gold)' : '1px solid var(--border)',
                        opacity: inMonth ? 1 : 0.4,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: 13 }}>{d.getDate()}</span>
                      <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', justifyContent: 'center', minHeight: 6 }}>
                        {dayEvents.slice(0, 4).map((ev) => (
                          <span
                            key={ev.id}
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: '50%',
                              background: isSelected ? '#f6dc95' : getEventColor(ev),
                            }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Events List below Month Grid */}
            <div className="card stack" style={{ padding: 12, gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 14 }}>
                  {new Date(`${selectedMonthIso}T12:00:00`).toLocaleDateString([], {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                  })}
                </strong>
                <button className="btn btn-sm btn-gold" onClick={() => openNewModal(selectedMonthIso)}>
                  <Plus size={14} /> Add
                </button>
              </div>
              {eventsForDate(selectedMonthIso).length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No events scheduled.</div>
              ) : (
                eventsForDate(selectedMonthIso).map((ev) => {
                  const color = getEventColor(ev);
                  return (
                    <div
                      key={ev.id}
                      onClick={() => openEditModal(ev)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: `${color}1A`,
                        borderLeft: `4px solid ${color}`,
                        cursor: 'pointer',
                      }}
                    >
                      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                          {ev.is_rundisney ? '🏃 ' : ''}
                          {formatEventTitle(ev)}
                        </span>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', flexShrink: 0 }}>
                          {ev.all_day ? 'All Day' : formatTime(ev.start_time)}
                        </span>
                      </div>
                      {ev.location && !shouldHideEventLocation(ev) && (
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>📍 {ev.location}</div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="card" style={{ padding: 12, flex: 1 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 4 }}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} style={{ textAlign: 'center', fontWeight: 700, fontSize: 12, color: 'var(--text-muted)' }}>
                  {d}
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
              {monthDays.map((d) => {
                const iso = toLocalDateStr(d);
                const inMonth = d.getMonth() === cursor.getMonth();
                const isToday = iso === todayStr;
                const dayEvents = eventsForDate(iso);
                return (
                  <div
                    key={iso}
                    onClick={() => {
                      if (dayEvents.length > 0) setExpandedDate(iso);
                      else openNewModal(iso);
                    }}
                    style={{
                      minHeight: 74,
                      padding: 5,
                      borderRadius: 10,
                      background: isToday ? 'var(--gold-soft)' : 'var(--bg)',
                      border: isToday ? '2px solid var(--gold)' : '1px solid var(--border)',
                      opacity: inMonth ? 1 : 0.45,
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{d.getDate()}</div>
                    <div className="stack" style={{ gap: 3 }}>
                      {dayEvents.slice(0, 3).map((ev) => (
                        <div
                          key={ev.id}
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 6px',
                            borderRadius: 6,
                            background: getEventColor(ev),
                            color: '#ffffff',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {ev.is_rundisney ? '🏃 ' : ''}
                          {formatEventTitle(ev)}
                        </div>
                      ))}
                      {dayEvents.length > 3 && (
                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)', marginTop: 1 }}>
                          +{dayEvents.length - 3} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

      {/* DAY VIEW */}
      {viewMode === 'day' && (
        <div className="card stack" style={{ flex: 1 }}>
          {eventsForDate(toLocalDateStr(cursor)).length === 0 ? (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
              No events scheduled for this day. Tap <strong>Add Event</strong> to create one!
            </div>
          ) : (
            eventsForDate(toLocalDateStr(cursor)).map((ev) => {
              const color = getEventColor(ev);
              return (
                <div
                  key={ev.id}
                  onClick={() => openEditModal(ev)}
                  style={{
                    padding: 16,
                    borderRadius: 14,
                    background: `${color}16`,
                    borderLeft: `5px solid ${color}`,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    {!ev.all_day && (
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-muted)' }}>
                        {`${formatTime(ev.start_time)} – ${formatTime(ev.end_time)}`}
                      </div>
                    )}
                    <div style={{ fontSize: 18, fontWeight: 700, marginTop: ev.all_day ? 0 : 2 }}>
                      {ev.is_rundisney ? '🏃 ' : ''}
                      {formatEventTitle(ev)}
                    </div>
                    {ev.location && !shouldHideEventLocation(ev) && (
                      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>📍 {ev.location}</div>
                    )}
                    {ev.description && <div style={{ fontSize: 13, marginTop: 4 }}>{ev.description}</div>}
                  </div>
                  {ev.member_id && memberMap.get(ev.member_id) && (
                    <span className="badge">
                      {memberMap.get(ev.member_id)!.avatar} {memberMap.get(ev.member_id)!.name}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Expanded Month Day Box Popup */}
      {expandedDate && (
        <div className="modal-backdrop" onClick={() => setExpandedDate(null)}>
          <div className="modal stack" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 22 }}>
                {new Date(`${expandedDate}T12:00:00`).toLocaleDateString([], {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                })}
              </h3>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-sm btn-gold"
                  onClick={() => {
                    const target = expandedDate;
                    setExpandedDate(null);
                    openNewModal(target);
                  }}
                >
                  <Plus size={15} /> Add Event
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setExpandedDate(null)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="stack" style={{ gap: 8 }}>
              {eventsForDate(expandedDate).map((ev) => {
                const color = getEventColor(ev);
                return (
                  <div
                    key={ev.id}
                    onClick={() => {
                      setExpandedDate(null);
                      openEditModal(ev);
                    }}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 14,
                      background: `${color}1A`,
                      borderLeft: `5px solid ${color}`,
                      cursor: 'pointer',
                    }}
                  >
                    {!ev.all_day && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                        {`${formatTime(ev.start_time)} – ${formatTime(ev.end_time)}`}
                      </div>
                    )}
                    <div style={{ fontSize: 15, fontWeight: 700, marginTop: ev.all_day ? 0 : 2 }}>
                      {ev.is_rundisney ? '🏃 ' : ''}
                      {formatEventTitle(ev)}
                    </div>
                    {ev.location && !shouldHideEventLocation(ev) && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>📍 {ev.location}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Event Modal */}
      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={saveEvent}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0 }}>{editing ? 'Edit Event' : 'New Calendar Event'}</h3>
              <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <input
              className="input"
              placeholder="Event title..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              autoFocus
            />

            <div className="grid-2" style={{ gap: 10 }}>
              <label className="stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Date</span>
                <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </label>
              <label className="row" style={{ alignSelf: 'end', minHeight: 44, cursor: 'pointer' }}>
                <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
                <span style={{ fontWeight: 600 }}>All Day Event</span>
              </label>
            </div>

            {!allDay && (
              <div className="grid-2" style={{ gap: 10 }}>
                <label className="stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>Start Time</span>
                  <input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                </label>
                <label className="stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>End Time</span>
                  <input className="input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                </label>
              </div>
            )}

            <div className="grid-2" style={{ gap: 10 }}>
              <label className="stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Family Member</span>
                <select className="select" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                  <option value="">Shared / Family</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.avatar} {m.name}
                    </option>
                  ))}
                </select>
              </label>

              {googleStatus?.connected && (
                <label className="stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>Sync to Google Calendar</span>
                  <select className="select" value={googleCalId} onChange={(e) => setGoogleCalId(e.target.value)}>
                    <option value="">Local Only</option>
                    {googleStatus.calendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.summary}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <input
              className="input"
              placeholder="Location (optional)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />

            <textarea
              className="textarea"
              placeholder="Notes / Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={isRunDisney} onChange={(e) => setIsRunDisney(e.target.checked)} />
              <span style={{ fontWeight: 600 }}>🏃 Tag as runDisney Training Workout</span>
            </label>

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 6 }}>
              {editing ? (
                <button type="button" className="btn btn-danger" onClick={deleteEvent}>
                  <Trash2 size={16} /> Delete
                </button>
              ) : (
                <div />
              )}
              <div className="row">
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-gold">
                  {editing ? 'Save Changes' : 'Create Event'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Magic Import Modal */}
      {magicOpen && (
        <div className="modal-backdrop" onClick={() => setMagicOpen(false)}>
          <div className="modal stack" style={{ maxWidth: 600, width: '94vw' }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row" style={{ gap: 8 }}>
                <Sparkles size={20} style={{ color: 'var(--gold)' }} />
                <h3 style={{ margin: 0 }}>Magic Import to Calendar</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setMagicOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Snap a photo of a paper flyer, upload a screenshot or PDF, or paste an email/schedule below—Gemini will
              extract the dates and times for you to review.
            </p>

            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                <Camera size={15} /> {magicFileName ? magicFileName : 'Photo / Screenshot / PDF'}
                <input
                  type="file"
                  accept="image/*,application/pdf,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setMagicFileName(file.name);
                    setMagicMimeType(file.type || 'image/jpeg');
                    const reader = new FileReader();
                    reader.onload = () => {
                      const result = String(reader.result || '');
                      const base64 = result.includes(',') ? result.split(',')[1] : result;
                      setMagicFileBase64(base64);
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
              {magicFileName && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setMagicFileName('');
                    setMagicFileBase64('');
                    setMagicMimeType('');
                  }}
                >
                  Clear File
                </button>
              )}
            </div>

            <textarea
              className="textarea"
              rows={3}
              placeholder="Or paste an email, game schedule, or school flyer text here..."
              value={magicText}
              onChange={(e) => setMagicText(e.target.value)}
            />

            {magicError && (
              <div style={{ fontSize: 12.5, color: '#b91c1c', fontWeight: 600 }}>{magicError}</div>
            )}

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-gold"
                disabled={magicLoading || (!magicText.trim() && !magicFileBase64)}
                onClick={async () => {
                  setMagicLoading(true);
                  setMagicError('');
                  try {
                    const res = await api.post<{
                      events: {
                        title: string;
                        date: string;
                        all_day: boolean;
                        start_time: string;
                        end_time: string;
                        location: string;
                        description: string;
                      }[];
                    }>('/api/calendar/magic-import', {
                      text: magicText,
                      fileBase64: magicFileBase64,
                      mimeType: magicMimeType,
                    });
                    if (!res.events || res.events.length === 0) {
                      setMagicError('No events found in that file or text.');
                    } else {
                      setMagicEvents(res.events.map((ev) => ({ ...ev, selected: true })));
                    }
                  } catch (err) {
                    setMagicError(err instanceof Error ? err.message : 'Magic Import failed');
                  } finally {
                    setMagicLoading(false);
                  }
                }}
              >
                <Sparkles size={15} /> {magicLoading ? 'Extracting…' : 'Extract Events'}
              </button>
            </div>

            {magicEvents.length > 0 && (
              <div className="stack" style={{ gap: 10, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                <div className="grid-2" style={{ gap: 8 }}>
                  <label className="stack" style={{ gap: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>Assign Family Member</span>
                    <select className="select" value={magicMemberId} onChange={(e) => setMagicMemberId(e.target.value)}>
                      <option value="">Everyone / Family</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.avatar} {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {googleStatus?.connected && (
                    <label className="stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>Sync to Google Calendar</span>
                      <select className="select" value={magicCalId} onChange={(e) => setMagicCalId(e.target.value)}>
                        <option value="">Local Only</option>
                        {googleStatus.calendars
                          .filter((c) => c.selected)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.summary}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className="stack" style={{ gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                  {magicEvents.map((ev, idx) => (
                    <div
                      key={idx}
                      className="stack"
                      style={{
                        gap: 6,
                        padding: 10,
                        borderRadius: 12,
                        background: 'var(--bg)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div className="row" style={{ gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={ev.selected}
                          onChange={(e) =>
                            setMagicEvents((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, selected: e.target.checked } : x))
                            )
                          }
                        />
                        <input
                          className="input"
                          style={{ flex: 1, minHeight: 34 }}
                          value={ev.title}
                          onChange={(e) =>
                            setMagicEvents((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                            )
                          }
                        />
                        <input
                          className="input"
                          type="date"
                          style={{ width: 140, minHeight: 34 }}
                          value={ev.date}
                          onChange={(e) =>
                            setMagicEvents((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x))
                            )
                          }
                        />
                      </div>
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                        <label className="row" style={{ gap: 4, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={ev.all_day}
                            onChange={(e) =>
                              setMagicEvents((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, all_day: e.target.checked } : x))
                              )
                            }
                          />
                          All Day
                        </label>
                        {!ev.all_day && (
                          <>
                            <input
                              className="input"
                              type="time"
                              style={{ width: 115, minHeight: 32 }}
                              value={ev.start_time}
                              onChange={(e) =>
                                setMagicEvents((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, start_time: e.target.value } : x))
                                )
                              }
                            />
                            <span>to</span>
                            <input
                              className="input"
                              type="time"
                              style={{ width: 115, minHeight: 32 }}
                              value={ev.end_time}
                              onChange={(e) =>
                                setMagicEvents((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, end_time: e.target.value } : x))
                                )
                              }
                            />
                          </>
                        )}
                        <input
                          className="input"
                          style={{ flex: 1, minWidth: 120, minHeight: 32 }}
                          placeholder="Location"
                          value={ev.location}
                          onChange={(e) =>
                            setMagicEvents((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, location: e.target.value } : x))
                            )
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" className="btn" onClick={() => setMagicOpen(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-gold"
                    disabled={magicSaving || magicEvents.every((e) => !e.selected)}
                    onClick={async () => {
                      setMagicSaving(true);
                      try {
                        for (const ev of magicEvents) {
                          if (!ev.selected || !ev.title.trim()) continue;
                          const start_time = ev.all_day
                            ? ev.date
                            : new Date(`${ev.date}T${ev.start_time || '09:00'}:00`).toISOString();
                          const end_time = ev.all_day
                            ? ev.date
                            : new Date(`${ev.date}T${ev.end_time || '10:00'}:00`).toISOString();
                          await api.post('/api/events', {
                            title: ev.title.trim(),
                            location: ev.location,
                            description: ev.description,
                            start_time,
                            end_time,
                            all_day: ev.all_day,
                            member_id: magicMemberId ? Number(magicMemberId) : null,
                            google_calendar_id: magicCalId || null,
                          });
                        }
                        setMagicOpen(false);
                        onRefresh();
                      } finally {
                        setMagicSaving(false);
                      }
                    }}
                  >
                    {magicSaving
                      ? 'Importing…'
                      : `Import ${magicEvents.filter((e) => e.selected).length} Event(s)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
