import React, { useEffect, useState } from 'react';
import { Calendar, Check, CheckSquare, FileSpreadsheet, Footprints, Luggage, MapPin, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api';
import { DisneyItineraryDay, DisneyPayload } from '../types';

const DISNEY_PARKS = [
  'Magic Kingdom',
  'EPCOT',
  'Disney’s Hollywood Studios',
  'Disney’s Animal Kingdom',
  'Disney Springs / Rest Day',
  'Disneyland Park',
  'Disney California Adventure',
  'runDisney Expo / Race Day',
  'Arrival / Travel Day',
  'Departure Day',
];

const PACKING_CATEGORIES = ['Travel Docs', 'Park Bag', 'MagicBands & Tech', 'Clothing', 'runDisney Gear'];

function daysUntil(isoDate: string): number {
  const today = new Date();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(`${isoDate}T00:00:00`);
  return Math.ceil((target.getTime() - base.getTime()) / 86400000);
}

interface Props {
  disney: DisneyPayload | null;
  grandkidMode?: boolean;
  onRefresh: () => void;
}

export const DisneyView: React.FC<Props> = ({ disney, grandkidMode = false, onRefresh }) => {
  const [subTab, setSubTab] = useState<'milestones' | 'itinerary' | 'packing' | 'rundisney'>('itinerary');
  const [tripModal, setTripModal] = useState(false);
  const [sheetUrl, setSheetUrl] = useState(disney?.sheetUrl || '');
  const [showSheetInput, setShowSheetInput] = useState(false);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [sheetMsg, setSheetMsg] = useState('');

  useEffect(() => {
    if (disney?.sheetUrl && !sheetUrl) setSheetUrl(disney.sheetUrl);
  }, [disney?.sheetUrl, sheetUrl]);

  const syncGoogleSheet = async () => {
    if (grandkidMode) return;
    setSyncingSheet(true);
    setSheetMsg('');
    try {
      const res = await api.post<{ syncedDays: number; addedPacking: number }>('/api/disney/sync-sheet', {
        url: sheetUrl.trim(),
      });
      setSheetMsg(`Synced ${res.syncedDays} itinerary days${res.addedPacking > 0 ? ` + ${res.addedPacking} packing items` : ''} ✨`);
      onRefresh();
    } catch (err) {
      setSheetMsg(err instanceof Error ? err.message : 'Sheet sync failed');
    } finally {
      setSyncingSheet(false);
    }
  };

  // New trip form
  const [tripName, setTripName] = useState('');
  const [tripResort, setTripResort] = useState('');
  const [tripStart, setTripStart] = useState('');
  const [tripEnd, setTripEnd] = useState('');
  const [tripOnProperty, setTripOnProperty] = useState(true);

  // Milestone add
  const [msTitle, setMsTitle] = useState('');
  const [msDate, setMsDate] = useState('');

  // Packing add
  const [packItem, setPackItem] = useState('');
  const [packCat, setPackCat] = useState('Park Bag');

  // Itinerary editing
  const [editingDay, setEditingDay] = useState<DisneyItineraryDay | null>(null);

  // runDisney race countdown add
  const [raceTitle, setRaceTitle] = useState('');
  const [raceDate, setRaceDate] = useState('');

  const activeTrip = disney?.activeTrip || null;
  const milestones = disney?.milestones || [];
  const itinerary = disney?.itinerary || [];
  const packing = disney?.packing || [];
  const runEvents = disney?.runDisneyEvents || [];
  const raceCountdowns = disney?.runDisneyCountdowns || [];

  const packedCount = packing.filter((p) => p.packed).length;
  const packingPct = packing.length > 0 ? Math.round((packedCount / packing.length) * 100) : 0;

  const createTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grandkidMode) return;
    if (!tripName.trim() || !tripStart || !tripEnd) return;
    await api.post('/api/disney/trips', {
      name: tripName.trim(),
      resort: tripResort.trim(),
      start_date: tripStart,
      end_date: tripEnd,
      on_property: tripOnProperty,
      auto_populate: true,
    });
    setTripName('');
    setTripResort('');
    setTripStart('');
    setTripEnd('');
    setTripOnProperty(true);
    setTripModal(false);
    onRefresh();
  };

  const addMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grandkidMode) return;
    if (!activeTrip || !msTitle.trim() || !msDate) return;
    await api.post('/api/disney/milestones', {
      trip_id: activeTrip.id,
      title: msTitle.trim(),
      due_date: msDate,
    });
    setMsTitle('');
    setMsDate('');
    onRefresh();
  };

  const addPackingItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grandkidMode) return;
    if (!activeTrip || !packItem.trim()) return;
    await api.post('/api/disney/packing', {
      trip_id: activeTrip.id,
      category: packCat,
      item: packItem.trim(),
    });
    setPackItem('');
    onRefresh();
  };

  const saveItineraryDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grandkidMode) return;
    if (!editingDay) return;
    await api.put(`/api/disney/itinerary/${editingDay.id}`, editingDay);
    setEditingDay(null);
    onRefresh();
  };

  const addRaceCountdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grandkidMode) return;
    if (!raceTitle.trim() || !raceDate) return;
    await api.post('/api/countdowns', {
      title: raceTitle.trim(),
      target_date: raceDate,
      icon: '🏃',
      is_disney: true,
      is_rundisney: true,
    });
    setRaceTitle('');
    setRaceDate('');
    onRefresh();
  };

  return (
    <div className="stack" style={{ paddingBottom: 28 }}>
      {grandkidMode && (
        <style>{`.disney-grandkid-ro button:not(.disney-subtab-btn), .disney-grandkid-ro form, .disney-grandkid-ro input, .disney-grandkid-ro select { display: none !important; }`}</style>
      )}
      <div className={grandkidMode ? 'stack disney-grandkid-ro' : 'stack'}>
      {/* Hero Banner */}
      <div className="disney-hero">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.14em', color: '#f4d57b', fontWeight: 700 }}>
              ✨ Disney Trip & runDisney Command Center
            </div>
            {activeTrip ? (
              <>
                <h2 style={{ margin: '6px 0 4px', fontFamily: 'var(--font-display)', fontSize: 28 }}>
                  🏰 {activeTrip.name}
                </h2>
                <div style={{ fontSize: 14, opacity: 0.9, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span>
                    {activeTrip.resort || (activeTrip.on_property === 0 ? 'Off-Property Stay' : 'Disney Resort')} ·{' '}
                    {activeTrip.start_date} to {activeTrip.end_date}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextOnProperty = activeTrip.on_property === 0;
                      await api.put(`/api/disney/trips/${activeTrip.id}`, { on_property: nextOnProperty });
                      await refresh();
                    }}
                    title="Click to switch between On-Property (7-day Lightning Lane) and Off-Property (3-day Lightning Lane)"
                    style={{
                      padding: '2px 10px',
                      borderRadius: 999,
                      border: '1px solid rgba(244, 213, 123, 0.6)',
                      background: 'rgba(255, 255, 255, 0.14)',
                      color: '#f4d57b',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {activeTrip.on_property === 0 ? '🏨 Off Property (3d LL)' : '🏰 On Property (7d LL)'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 style={{ margin: '6px 0 4px', fontFamily: 'var(--font-display)', fontSize: 26 }}>
                  Plan Your Next Magical Trip
                </h2>
                <div style={{ fontSize: 14, opacity: 0.85 }}>
                  Add your trip dates and we’ll auto-generate 60-day dining, Lightning Lane, itinerary days, and a packing checklist.
                </div>
              </>
            )}
          </div>

          <div className="row" style={{ gap: 18 }}>
            {activeTrip && (
              <div style={{ textAlign: 'center' }}>
                <div className="disney-countdown-num">{Math.max(0, daysUntil(activeTrip.start_date))}</div>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  Days Until Magic
                </div>
              </div>
            )}
            <button className="btn btn-gold" onClick={() => setTripModal(true)}>
              <Plus size={16} /> {activeTrip ? 'New Trip' : 'Create Disney Trip'}
            </button>
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className={`pill disney-subtab-btn ${subTab === 'itinerary' ? 'active' : ''}`} onClick={() => setSubTab('itinerary')}>
            <MapPin size={15} /> Park Day Itinerary ({itinerary.length})
          </button>
          <button className={`pill disney-subtab-btn ${subTab === 'milestones' ? 'active' : ''}`} onClick={() => setSubTab('milestones')}>
            <Sparkles size={15} /> Booking Milestones ({milestones.filter((m) => !m.completed).length})
          </button>
          <button className={`pill disney-subtab-btn ${subTab === 'packing' ? 'active' : ''}`} onClick={() => setSubTab('packing')}>
            <Luggage size={15} /> Packing Checklist ({packingPct}%)
          </button>
          <button className={`pill disney-subtab-btn ${subTab === 'rundisney' ? 'active' : ''}`} onClick={() => setSubTab('rundisney')}>
            <Footprints size={15} /> runDisney Training ({runEvents.length})
          </button>
        </div>

        {activeTrip && (
          <div className="row">
            {sheetMsg && <span className="badge">{sheetMsg}</span>}
            <button className="btn btn-sm" onClick={() => setShowSheetInput((v) => !v)}>
              <FileSpreadsheet size={15} /> Sheet URL
            </button>
            <button className="btn btn-sm btn-gold" onClick={syncGoogleSheet} disabled={syncingSheet}>
              <RefreshCw size={15} /> {syncingSheet ? 'Syncing...' : 'Sync Google Sheet'}
            </button>
          </div>
        )}
      </div>

      {showSheetInput && activeTrip && (
        <div className="card row" style={{ padding: 14, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 240 }}
            placeholder="Paste Google Sheet CSV or Share URL..."
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
          />
          <button className="btn btn-gold" onClick={syncGoogleSheet} disabled={syncingSheet}>
            Save & Sync
          </button>
        </div>
      )}

      {/* MILESTONES */}
      {subTab === 'milestones' && (
        <div className="card stack">
          {!activeTrip ? (
            <div style={{ color: 'var(--text-muted)' }}>Create a Disney trip above to auto-calculate your booking windows!</div>
          ) : (
            <>
              <form onSubmit={addMilestone} className="row" style={{ flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 2, minWidth: 220 }}
                  placeholder="Add custom planning milestone..."
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                />
                <input className="input" style={{ width: 170 }} type="date" value={msDate} onChange={(e) => setMsDate(e.target.value)} />
                <button type="submit" className="btn btn-gold">
                  <Plus size={16} /> Add Milestone
                </button>
              </form>

              <div className="stack" style={{ gap: 10 }}>
                {milestones.map((m) => {
                  const left = daysUntil(m.due_date);
                  return (
                    <div
                      key={m.id}
                      className="row"
                      style={{
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: 14,
                        background: 'var(--bg)',
                        border: '1px solid var(--border)',
                        opacity: m.completed ? 0.55 : 1,
                      }}
                    >
                      <button
                        type="button"
                        onClick={async () => {
                          await api.put(`/api/disney/milestones/${m.id}`, { completed: !m.completed });
                          onRefresh();
                        }}
                        className="row"
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', flex: 1 }}
                      >
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 8,
                            border: '2px solid var(--gold)',
                            background: m.completed ? 'var(--gold)' : 'transparent',
                            color: '#141d38',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {m.completed ? <Check size={16} /> : null}
                        </span>
                        <div>
                          <div style={{ fontWeight: 700, textDecoration: m.completed ? 'line-through' : 'none' }}>
                            {m.title}
                          </div>
                          {m.notes && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.notes}</div>}
                        </div>
                      </button>
                      <div className="row">
                        <span className="badge">
                          {m.due_date} ({left >= 0 ? `in ${left}d` : `${Math.abs(left)}d ago`})
                        </span>
                        <button
                          className="btn btn-sm"
                          style={{ minHeight: 30, padding: '0 8px' }}
                          onClick={async () => {
                            await api.del(`/api/disney/milestones/${m.id}`);
                            onRefresh();
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* PARK DAY ITINERARY */}
      {subTab === 'itinerary' && (
        <div className="grid-2">
          {!activeTrip ? (
            <div className="card" style={{ color: 'var(--text-muted)' }}>
              Create a Disney trip above to generate your day-by-day park itinerary!
            </div>
          ) : (
            itinerary.map((day, idx) => (
              <div key={day.id} className="card stack" style={{ gap: 8 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase' }}>
                      Day {idx + 1} · {new Date(`${day.date}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                    </div>
                    <h3 style={{ margin: '2px 0 0', fontSize: 18 }}>{day.park || day.special_events || 'Flexible / Travel Day'}</h3>
                  </div>
                  <button className="btn btn-sm" onClick={() => setEditingDay(day)}>
                    Edit Day
                  </button>
                </div>
                {day.special_events && (
                  <div style={{ fontSize: 13 }}>🏃 <strong>Race / Events:</strong> {day.special_events}</div>
                )}
                {day.dining && <div style={{ fontSize: 13 }}>🍽️ <strong>Dining:</strong> {day.dining}</div>}
                {day.lightning_lanes && (
                  <div style={{ fontSize: 13 }}>⚡ <strong>Lightning Lanes:</strong> {day.lightning_lanes}</div>
                )}
                {day.notes && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>📝 {day.notes}</div>}
              </div>
            ))
          )}
        </div>
      )}

      {/* PACKING CHECKLIST */}
      {subTab === 'packing' && (
        <div className="card stack">
          {!activeTrip ? (
            <div style={{ color: 'var(--text-muted)' }}>Create a Disney trip above to start your packing checklist!</div>
          ) : (
            <>
              <div>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <strong>Packing Progress</strong>
                  <span className="badge">
                    {packedCount} / {packing.length} packed ({packingPct}%)
                  </span>
                </div>
                <div style={{ height: 10, borderRadius: 999, background: 'var(--surface-alt)', overflow: 'hidden' }}>
                  <div style={{ width: `${packingPct}%`, height: '100%', background: 'var(--gold)', transition: 'width 0.3s' }} />
                </div>
              </div>

              <form onSubmit={addPackingItem} className="row" style={{ flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 2, minWidth: 200 }}
                  placeholder="Add packing item..."
                  value={packItem}
                  onChange={(e) => setPackItem(e.target.value)}
                />
                <select className="select" style={{ width: 180 }} value={packCat} onChange={(e) => setPackCat(e.target.value)}>
                  {PACKING_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-gold">
                  <Plus size={16} /> Add Item
                </button>
              </form>

              <div className="grid-2">
                {Array.from(new Set(packing.map((p) => p.category))).map((cat) => (
                  <div
                    key={cat}
                    style={{ background: 'var(--bg)', padding: 14, borderRadius: 14, border: '1px solid var(--border)' }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase', marginBottom: 8 }}>
                      {cat}
                    </div>
                    <div className="stack" style={{ gap: 6 }}>
                      {packing
                        .filter((p) => p.category === cat)
                        .map((p) => (
                          <div key={p.id} className="row" style={{ justifyContent: 'space-between' }}>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.put(`/api/disney/packing/${p.id}`, { packed: !p.packed });
                                onRefresh();
                              }}
                              className="row"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                cursor: 'pointer',
                                flex: 1,
                                textAlign: 'left',
                                opacity: p.packed ? 0.5 : 1,
                              }}
                            >
                              <CheckSquare size={18} color={p.packed ? 'var(--success)' : 'var(--text-muted)'} />
                              <span style={{ fontWeight: 600, textDecoration: p.packed ? 'line-through' : 'none' }}>
                                {p.item}
                              </span>
                            </button>
                            <button
                              className="btn btn-sm"
                              style={{ minHeight: 28, padding: '0 6px' }}
                              onClick={async () => {
                                await api.del(`/api/disney/packing/${p.id}`);
                                onRefresh();
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* RUNDISNEY TRAINING TRACKER */}
      {subTab === 'rundisney' && (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div className="card stack">
            <h3 className="card-title">
              <Calendar size={18} className="gold-sparkle" /> Training Workouts (from Google Calendar)
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Mark your runDisney calendar in <strong>Settings → Google Calendar</strong> (or tag any calendar event as runDisney) and your workouts appear here automatically.
            </p>
            {runEvents.length === 0 ? (
              <div style={{ padding: '20px 0', color: 'var(--text-muted)', fontSize: 14 }}>
                No runDisney training events found yet. Connect Google Calendar in Settings or add a runDisney-tagged event on the Calendar!
              </div>
            ) : (
              runEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="row"
                  style={{
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    borderRadius: 14,
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                    opacity: ev.rundisney_completed ? 0.6 : 1,
                  }}
                >
                  <button
                    type="button"
                    onClick={async () => {
                      await api.put(`/api/events/${ev.id}`, { rundisney_completed: !ev.rundisney_completed });
                      onRefresh();
                    }}
                    className="row"
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', flex: 1 }}
                  >
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 8,
                        border: '2px solid var(--gold)',
                        background: ev.rundisney_completed ? 'var(--success)' : 'transparent',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {ev.rundisney_completed ? <Check size={16} /> : null}
                    </span>
                    <div>
                      <div style={{ fontWeight: 700, textDecoration: ev.rundisney_completed ? 'line-through' : 'none' }}>
                        🏃 {ev.title}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ev.start_time.slice(0, 10)}</div>
                    </div>
                  </button>
                  <span className="badge">{ev.rundisney_completed ? 'Done ✓' : 'Planned'}</span>
                </div>
              ))
            )}
          </div>

          <div className="card stack">
            <h3 className="card-title">🏅 runDisney Race Countdowns</h3>
            <form onSubmit={addRaceCountdown} className="stack" style={{ gap: 8 }}>
              <input
                className="input"
                placeholder="Race name (e.g. Princess Half Marathon)..."
                value={raceTitle}
                onChange={(e) => setRaceTitle(e.target.value)}
                required
              />
              <div className="row">
                <input className="input" type="date" value={raceDate} onChange={(e) => setRaceDate(e.target.value)} required />
                <button type="submit" className="btn btn-gold">
                  Add Race
                </button>
              </div>
            </form>

            {raceCountdowns.map((c) => {
              const left = daysUntil(c.target_date);
              return (
                <div
                  key={c.id}
                  className="row"
                  style={{
                    justifyContent: 'space-between',
                    padding: 14,
                    borderRadius: 14,
                    background: 'var(--gold-soft)',
                    border: '1px solid var(--gold)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>🏅 {c.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.target_date}</div>
                  </div>
                  <div className="row">
                    <span style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 700 }}>
                      {Math.max(0, left)}d
                    </span>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        await api.del(`/api/countdowns/${c.id}`);
                        onRefresh();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Trip Modal */}
      {tripModal && (
        <div className="modal-backdrop" onClick={() => setTripModal(false)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={createTrip}>
            <h3 style={{ margin: 0 }}>🏰 Create Disney Trip</h3>
            <input
              className="input"
              placeholder="Trip Name (e.g. Fall Disney World Vacation)"
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              required
            />
            <input
              className="input"
              placeholder="Resort (e.g. Polynesian, Pop Century, BoardWalk...)"
              value={tripResort}
              onChange={(e) => setTripResort(e.target.value)}
            />
            <div className="stack" style={{ gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Where are you staying? (Sets Lightning Lane window)</span>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className={`pill ${tripOnProperty ? 'active' : ''}`}
                  onClick={() => setTripOnProperty(true)}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  🏰 On Property (7 Days Out)
                </button>
                <button
                  type="button"
                  className={`pill ${!tripOnProperty ? 'active' : ''}`}
                  onClick={() => setTripOnProperty(false)}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  🏨 Off Property (3 Days Out)
                </button>
              </div>
            </div>
            <div className="grid-2" style={{ gap: 10 }}>
              <label className="stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Arrival Date</span>
                <input className="input" type="date" value={tripStart} onChange={(e) => setTripStart(e.target.value)} required />
              </label>
              <label className="stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Departure Date</span>
                <input className="input" type="date" value={tripEnd} onChange={(e) => setTripEnd(e.target.value)} required />
              </label>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setTripModal(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-gold">
                Create Trip & Milestones ✨
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Itinerary Day Modal */}
      {editingDay && (
        <div className="modal-backdrop" onClick={() => setEditingDay(null)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={saveItineraryDay}>
            <h3 style={{ margin: 0 }}>Edit Park Day — {editingDay.date}</h3>
            <label className="stack" style={{ gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Park</span>
              <select
                className="select"
                value={editingDay.park}
                onChange={(e) => setEditingDay({ ...editingDay, park: e.target.value })}
              >
                <option value="">Select Park...</option>
                {DISNEY_PARKS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <input
              className="input"
              placeholder="Dining Reservations (e.g. Ohana 5:30 PM)"
              value={editingDay.dining}
              onChange={(e) => setEditingDay({ ...editingDay, dining: e.target.value })}
            />
            <input
              className="input"
              placeholder="Lightning Lanes (e.g. Guardians, Tiana’s)"
              value={editingDay.lightning_lanes}
              onChange={(e) => setEditingDay({ ...editingDay, lightning_lanes: e.target.value })}
            />
            <input
              className="input"
              placeholder="Special Events / Fireworks / Race Expo"
              value={editingDay.special_events}
              onChange={(e) => setEditingDay({ ...editingDay, special_events: e.target.value })}
            />
            <textarea
              className="textarea"
              placeholder="Notes..."
              value={editingDay.notes}
              onChange={(e) => setEditingDay({ ...editingDay, notes: e.target.value })}
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setEditingDay(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-gold">
                Save Day
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
    </div>
  );
};
