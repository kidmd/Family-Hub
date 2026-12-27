import React, { useState } from 'react';
import { Bell, Pause, Play, Plus, Timer, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { TimerItem } from '../types';

export function formatRemaining(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function getTimerRemainingSeconds(t: TimerItem, nowMs: number): number {
  if (t.paused_remaining_seconds !== null && t.paused_remaining_seconds !== undefined) {
    return t.paused_remaining_seconds;
  }
  return Math.max(0, Math.ceil((new Date(t.target_time).getTime() - nowMs) / 1000));
}

const PRESETS = [
  { label: '1 min', minutes: 1 },
  { label: '5 min', minutes: 5 },
  { label: '10 min', minutes: 10 },
  { label: '15 min', minutes: 15 },
  { label: '20 min', minutes: 20 },
  { label: '30 min', minutes: 30 },
];

interface Props {
  open: boolean;
  timers: TimerItem[];
  nowMs: number;
  grandkidMode?: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

export const TimersModal: React.FC<Props> = ({ open, timers, nowMs, grandkidMode = false, onClose, onRefresh }) => {
  const [tab, setTab] = useState<'timer' | 'reminder'>('timer');
  const [timerLabel, setTimerLabel] = useState('');
  const [timerMins, setTimerMins] = useState('10');
  const [timerSecs, setTimerSecs] = useState('0');

  const [remLabel, setRemLabel] = useState('');
  const [remMode, setRemMode] = useState<'in' | 'at'>('in');
  const [remInMins, setRemInMins] = useState('20');
  const [remAtTime, setRemAtTime] = useState('17:00');

  if (!open) return null;

  const startPreset = async (minutes: number) => {
    await api.post('/api/timers', {
      kind: 'timer',
      label: timerLabel.trim() || `${minutes} Min Timer`,
      duration_seconds: minutes * 60,
    });
    setTimerLabel('');
    onRefresh();
  };

  const createCustomTimer = async (e: React.FormEvent) => {
    e.preventDefault();
    const total = Math.max(1, (Number(timerMins) || 0) * 60 + (Number(timerSecs) || 0));
    await api.post('/api/timers', {
      kind: 'timer',
      label: timerLabel.trim() || 'Kitchen Timer',
      duration_seconds: total,
    });
    setTimerLabel('');
    onRefresh();
  };

  const createReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remLabel.trim()) return;
    let targetDate: Date;
    if (remMode === 'in') {
      const mins = Math.max(1, Number(remInMins) || 15);
      targetDate = new Date(Date.now() + mins * 60 * 1000);
    } else {
      const [h, m] = remAtTime.split(':').map(Number);
      targetDate = new Date();
      targetDate.setHours(h, m, 0, 0);
      if (targetDate.getTime() <= Date.now()) {
        targetDate.setDate(targetDate.getDate() + 1);
      }
    }
    await api.post('/api/timers', {
      kind: 'reminder',
      label: remLabel.trim(),
      target_time: targetDate.toISOString(),
    });
    setRemLabel('');
    onRefresh();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 23, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Timer size={22} className="gold-sparkle" /> Kitchen Timers & Reminders
          </h3>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Active Timers & Reminders List */}
        {timers.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            {timers.map((t) => {
              const rem = getTimerRemainingSeconds(t, nowMs);
              const isPaused = t.paused_remaining_seconds !== null && t.paused_remaining_seconds !== undefined;
              const isRinging = !isPaused && rem === 0;
              return (
                <div
                  key={t.id}
                  className="row"
                  style={{
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    borderRadius: 16,
                    background: isRinging ? 'var(--gold-soft)' : 'var(--bg)',
                    border: isRinging ? '2px solid var(--gold)' : '1.5px solid var(--border)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div className="row">
                    <span style={{ fontSize: 22 }}>{t.kind === 'reminder' ? '🔔' : '⏱️'}</span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{t.label}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {t.kind === 'reminder'
                          ? `At ${new Date(t.target_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                          : isPaused
                          ? 'Paused'
                          : isRinging
                          ? 'Time’s up!'
                          : 'Running'}
                      </div>
                    </div>
                  </div>

                  <div className="row">
                    <span
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontSize: 24,
                        fontWeight: 700,
                        minWidth: 68,
                        textAlign: 'right',
                      }}
                    >
                      {isRinging ? '0:00' : formatRemaining(rem)}
                    </span>

                    {!grandkidMode && (
                      <>
                        {isRinging ? (
                          <button
                            className="btn btn-sm btn-gold"
                            onClick={async () => {
                              await api.put(`/api/timers/${t.id}`, { action: 'dismiss' });
                              onRefresh();
                            }}
                          >
                            Dismiss
                          </button>
                        ) : (
                          <>
                            {t.kind === 'timer' && (
                              <>
                                <button
                                  className="btn btn-sm"
                                  onClick={async () => {
                                    await api.put(`/api/timers/${t.id}`, { action: isPaused ? 'resume' : 'pause' });
                                    onRefresh();
                                  }}
                                  title={isPaused ? 'Resume' : 'Pause'}
                                >
                                  {isPaused ? <Play size={14} /> : <Pause size={14} />}
                                </button>
                                <button
                                  className="btn btn-sm"
                                  onClick={async () => {
                                    await api.put(`/api/timers/${t.id}`, { add_seconds: 60 });
                                    onRefresh();
                                  }}
                                >
                                  +1m
                                </button>
                              </>
                            )}
                          </>
                        )}

                        <button
                          className="btn btn-sm btn-danger"
                          style={{ padding: '0 10px' }}
                          onClick={async () => {
                            await api.del(`/api/timers/${t.id}`);
                            onRefresh();
                          }}
                          title="Delete"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {grandkidMode && timers.length === 0 && (
          <div style={{ color: 'var(--text-muted)', fontSize: 14, padding: '8px 0' }}>
            No active timers or reminders right now.
          </div>
        )}

        {/* Mode Toggle */}
        {!grandkidMode && (
          <>
        <div className="row">
          <button className={`pill ${tab === 'timer' ? 'active' : ''}`} onClick={() => setTab('timer')}>
            <Timer size={14} /> New Timer
          </button>
          <button className={`pill ${tab === 'reminder' ? 'active' : ''}`} onClick={() => setTab('reminder')}>
            <Bell size={14} /> Short-Term Reminder
          </button>
        </div>

        {/* New Timer Form */}
        {tab === 'timer' && (
          <form onSubmit={createCustomTimer} className="stack">
            <input
              className="input"
              placeholder="Label (optional — e.g. Pizza, Oven, Laundry)..."
              value={timerLabel}
              onChange={(e) => setTimerLabel(e.target.value)}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {PRESETS.map((p) => (
                <button key={p.minutes} type="button" className="btn btn-sm" onClick={() => startPreset(p.minutes)}>
                  ⏱️ {p.label}
                </button>
              ))}
            </div>
            <div className="row">
              <label className="stack" style={{ flex: 1, gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 700 }}>Minutes</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={timerMins}
                  onChange={(e) => setTimerMins(e.target.value)}
                />
              </label>
              <label className="stack" style={{ flex: 1, gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 700 }}>Seconds</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={59}
                  value={timerSecs}
                  onChange={(e) => setTimerSecs(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-gold" style={{ alignSelf: 'end' }}>
                <Plus size={16} /> Start
              </button>
            </div>
          </form>
        )}

        {/* New Reminder Form */}
        {tab === 'reminder' && (
          <form onSubmit={createReminder} className="stack">
            <input
              className="input"
              placeholder="Remind us to... (e.g. Flip the laundry, Leave for practice)"
              value={remLabel}
              onChange={(e) => setRemLabel(e.target.value)}
              required
            />
            <div className="row">
              <button
                type="button"
                className={`pill ${remMode === 'in' ? 'active' : ''}`}
                onClick={() => setRemMode('in')}
              >
                In X Minutes
              </button>
              <button
                type="button"
                className={`pill ${remMode === 'at' ? 'active' : ''}`}
                onClick={() => setRemMode('at')}
              >
                At Specific Time
              </button>
            </div>
            <div className="row">
              {remMode === 'in' ? (
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={remInMins}
                  onChange={(e) => setRemInMins(e.target.value)}
                  placeholder="Minutes from now"
                />
              ) : (
                <input
                  className="input"
                  type="time"
                  value={remAtTime}
                  onChange={(e) => setRemAtTime(e.target.value)}
                />
              )}
              <button type="submit" className="btn btn-gold">
                <Bell size={16} /> Set Reminder
              </button>
            </div>
          </form>
        )}
          </>
        )}
      </div>
    </div>
  );
};
