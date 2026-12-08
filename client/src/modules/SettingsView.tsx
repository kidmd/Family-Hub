import React, { useEffect, useState } from 'react';
import {
  Check,
  CloudSun,
  FolderOpen,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import { api } from '../api';
import { FamilyMember, GoogleStatus, PhotoStatus, Settings } from '../types';
import { getSavedVoiceName, setSavedVoiceName, speakWithHubVoice } from '../utils/speechVoice';

const COLOR_SWATCHES = [
  '#2563EB',
  '#DB2777',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#0891B2',
  '#DC2626',
  '#C9A23F',
];

const AVATARS = ['✨', '🏰', '🏃', '🌟', '🎨', '⚽', '🎵', '📚', '🐶', '🦊', '🚀', '🌸'];

interface Props {
  settings: Settings;
  members: FamilyMember[];
  onRefreshAll: () => void;
}

export const SettingsView: React.FC<Props> = ({ settings, members, onRefreshAll }) => {
  const [form, setForm] = useState<Settings>(settings);
  const [savedToast, setSavedToast] = useState('');

  // Family member add form
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberColor, setNewMemberColor] = useState(COLOR_SWATCHES[0]);
  const [newMemberAvatar, setNewMemberAvatar] = useState(AVATARS[0]);

  // Weather geocode search
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<{ label: string; lat: number; lon: number }[]>([]);

  // Google Calendar
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [googleMsg, setGoogleMsg] = useState('');

  // NAS Photo test
  const [photoStatus, setPhotoStatus] = useState<PhotoStatus | null>(null);

  // Companion QR
  const [qrInfo, setQrInfo] = useState<{ url: string; qrDataUrl: string } | null>(null);

  // Computer Voice
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState(() => getSavedVoiceName());
  const [accentFilter, setAccentFilter] = useState<'all' | 'en-GB' | 'en-US'>('all');
  const [cloudVoices, setCloudVoices] = useState<
    { name: string; languageCodes: string[]; ssmlGender: string }[]
  >([]);
  const [cloudTtsStatus, setCloudTtsStatus] = useState<{
    loading: boolean;
    needsEnableApi?: boolean;
    enableUrl?: string;
    error?: string;
  }>({ loading: false });

  const loadCloudVoices = () => {
    setCloudTtsStatus({ loading: true });
    api
      .get<{
        ok: boolean;
        voices: { name: string; languageCodes: string[]; ssmlGender: string }[];
        needsEnableApi?: boolean;
        enableUrl?: string;
        error?: string;
      }>('/api/assistant/tts-voices')
      .then((res) => {
        setCloudVoices(res.voices || []);
        setCloudTtsStatus({
          loading: false,
          needsEnableApi: res.needsEnableApi,
          enableUrl: res.enableUrl,
          error: res.ok ? undefined : res.error,
        });
      })
      .catch(() => {
        setCloudTtsStatus({ loading: false, error: 'Unable to load Google Cloud voices.' });
      });
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
      loadVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
      loadCloudVoices();
      return () => window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    }
    loadCloudVoices();
  }, []);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    api.get<GoogleStatus>('/api/google/status').then(setGoogleStatus).catch(() => {});
    api.get<PhotoStatus>('/api/photos').then(setPhotoStatus).catch(() => {});
    const port = window.location.port || '3000';
    api.get<{ url: string; qrDataUrl: string }>(`/api/companion-qr?port=${port}`).then(setQrInfo).catch(() => {});
  }, []);

  const flashSaved = (msg = 'Saved!') => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(''), 2400);
  };

  const saveSettings = async (patch?: Partial<Settings>) => {
    const next = { ...form, ...(patch || {}), setup_complete: 'true' };
    setForm(next);
    await api.put('/api/settings', next);
    onRefreshAll();
    flashSaved('Settings saved ✨');
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberName.trim()) return;
    await api.post('/api/members', {
      name: newMemberName.trim(),
      color: newMemberColor,
      avatar: newMemberAvatar,
    });
    setNewMemberName('');
    onRefreshAll();
  };

  const deleteMember = async (id: number) => {
    await api.del(`/api/members/${id}`);
    onRefreshAll();
  };

  const searchCity = async () => {
    if (cityQuery.trim().length < 2) return;
    const res = await api.get<{ label: string; lat: number; lon: number }[]>(
      `/api/weather/geocode?q=${encodeURIComponent(cityQuery.trim())}`
    );
    setCityResults(res);
  };

  const pickCity = async (c: { label: string; lat: number; lon: number }) => {
    setCityResults([]);
    setCityQuery('');
    await saveSettings({
      weather_city: c.label,
      weather_lat: String(c.lat),
      weather_lon: String(c.lon),
    });
  };

  const connectGoogle = async () => {
    try {
      await api.put('/api/settings', {
        google_client_id: form.google_client_id,
        google_client_secret: form.google_client_secret,
      });
      const { url } = await api.get<{ url: string }>('/api/google/auth-url');
      window.open(url, '_blank');
      setGoogleMsg('Opened Google sign-in in a new tab. Return here once authorized.');
    } catch (err) {
      setGoogleMsg(err instanceof Error ? err.message : 'Failed to start Google sign-in');
    }
  };

  const syncGoogleNow = async () => {
    setSyncing(true);
    setGoogleMsg('');
    try {
      const res = await api.post<{ synced: number; calendars: GoogleStatus['calendars'] }>('/api/google/sync');
      setGoogleMsg(`Synced ${res.synced} events across your calendars!`);
      const status = await api.get<GoogleStatus>('/api/google/status');
      setGoogleStatus(status);
      onRefreshAll();
    } catch (err) {
      setGoogleMsg(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const updateCalendarMapping = async (
    calId: string,
    patch: { selected?: boolean; member_id?: number | null; is_rundisney?: boolean }
  ) => {
    await api.put(`/api/google/calendars/${encodeURIComponent(calId)}`, patch);
    const status = await api.get<GoogleStatus>('/api/google/status');
    setGoogleStatus(status);
    onRefreshAll();
  };

  const testNasPath = async () => {
    await api.put('/api/settings', { nas_photo_path: form.nas_photo_path });
    const res = await api.get<PhotoStatus>('/api/photos?refresh=1');
    setPhotoStatus(res);
    onRefreshAll();
  };

  return (
    <div className="stack" style={{ maxWidth: 1180, margin: '0 auto', paddingBottom: 32 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 24 }}>
            Family Setup & Settings
          </h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 14 }}>
            Customize your hub, family members, Google Calendar sync, NAS photo frame, and night mode.
          </p>
        </div>
        {savedToast && (
          <div className="badge" style={{ padding: '8px 14px', fontSize: 13 }}>
            <Check size={15} /> {savedToast}
          </div>
        )}
      </div>

      {/* Hub Identity & Phone QR */}
      <div className="grid-2">
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <h3 className="card-title">
              <Sparkles size={18} className="gold-sparkle" /> Hub Name & Theme
            </h3>
          </div>
          <label className="stack" style={{ gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Hub Display Name</span>
            <input
              className="input"
              value={form.hub_name || ''}
              onChange={(e) => setForm({ ...form, hub_name: e.target.value })}
              placeholder="e.g. The Kiddi Family Hub"
            />
          </label>
          <label className="stack" style={{ gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Theme Style</span>
            <div className="row">
              <button
                type="button"
                className={`pill ${form.theme_mode !== 'starlight' ? 'active' : ''}`}
                onClick={() => saveSettings({ theme_mode: 'storybook' })}
              >
                ☀️ Warm Storybook (Light)
              </button>
              <button
                type="button"
                className={`pill ${form.theme_mode === 'starlight' ? 'active' : ''}`}
                onClick={() => saveSettings({ theme_mode: 'starlight' })}
              >
                🌙 Starlight Navy (Dark)
              </button>
            </div>
          </label>
          <button className="btn btn-primary" onClick={() => saveSettings()}>
            Save Hub Settings
          </button>
        </div>

        {/* Phone Companion QR */}
        <div className="card" style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
          <div className="stack" style={{ flex: 1 }}>
            <h3 className="card-title">
              <Smartphone size={18} className="gold-sparkle" /> Phone Companion QR
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Scan this QR code from any phone or tablet on your home Wi-Fi to add groceries, check meals,
              or add calendar events from anywhere in the house.
            </p>
            {qrInfo && (
              <div className="badge" style={{ alignSelf: 'flex-start', fontSize: 12 }}>
                <QrCode size={14} /> {qrInfo.url}
              </div>
            )}
          </div>
          {qrInfo?.qrDataUrl && (
            <img
              src={qrInfo.qrDataUrl}
              alt="Companion QR Code"
              style={{ width: 136, height: 136, borderRadius: 14, border: '1px solid var(--border)' }}
            />
          )}
        </div>
      </div>

      {/* Family Members */}
      <div className="card stack">
        <h3 className="card-title">
          <Users size={18} className="gold-sparkle" /> Family Members
        </h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {members.length === 0 && (
            <span style={{ color: 'var(--text-muted)', fontSize: 14 }}>
              No family members added yet — add everyone below to color-code calendars and to-do lists!
            </span>
          )}
          {members.map((m) => (
            <div
              key={m.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 12px',
                borderRadius: 14,
                border: `2px solid ${m.color}`,
                background: 'var(--bg)',
              }}
            >
              <span style={{ fontSize: 20 }}>{m.avatar}</span>
              <span style={{ fontWeight: 700 }}>{m.name}</span>
              <button
                className="btn btn-sm btn-danger"
                style={{ minHeight: 30, padding: '0 8px' }}
                onClick={() => deleteMember(m.id)}
                title="Remove member"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={addMember} className="stack" style={{ marginTop: 6 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder="Add family member name..."
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
            />
            <button type="submit" className="btn btn-gold">
              <Plus size={16} /> Add Member
            </button>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
            <div className="row" style={{ gap: 6 }}>
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewMemberColor(c)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: c,
                    border: newMemberColor === c ? '3px solid var(--text)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
            <div className="row" style={{ gap: 4 }}>
              {AVATARS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setNewMemberAvatar(a)}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: newMemberAvatar === a ? 'var(--gold-soft)' : 'transparent',
                    border: newMemberAvatar === a ? '1px solid var(--gold)' : '1px solid transparent',
                    fontSize: 18,
                    cursor: 'pointer',
                  }}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>

      {/* Google Gemini Voice & Q&A Assistant */}
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title">✨ Google Gemini Voice & Smart Assistant</h3>
          {form.gemini_api_key ? (
            <span className="badge" style={{ background: 'rgba(22,163,74,0.14)', color: 'var(--success)' }}>
              ● Ready
            </span>
          ) : (
            <span className="badge">Optional (Quick Local Mode active)</span>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55 }}>
          Paste a free API key from{' '}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" style={{ color: 'var(--gold)', fontWeight: 700 }}>
            Google AI Studio
          </a>{' '}
          so anyone in the family can talk to <strong>Ask Gemini</strong> in plain English to answer questions, add
          items to Hy-Vee/Target/Menards/Amazon, schedule calendar events, or plan dinners.
        </p>
        <div className="grid-2">
          <input
            className="input"
            type="password"
            placeholder="Paste Gemini API Key (AIza...)"
            value={form.gemini_api_key || ''}
            onChange={(e) => setForm({ ...form, gemini_api_key: e.target.value })}
          />
          <select
            className="select"
            value={form.gemini_model || 'gemini-flash-lite-latest'}
            onChange={(e) => setForm({ ...form, gemini_model: e.target.value })}
          >
            <option value="gemini-flash-lite-latest">gemini-flash-lite-latest (Instant ~0.5s — Recommended)</option>
            <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fast ~1s)</option>
            <option value="gemini-3.8-flash">gemini-3.8-flash</option>
            <option value="gemini-4-neon">gemini-4-neon (Gemini 4)</option>
            <option value="gemini-flash-latest">gemini-flash-latest</option>
          </select>
        </div>
        <div>
          <button className="btn btn-gold" onClick={() => saveSettings()}>
            Save Gemini Settings
          </button>
        </div>

        <div
          className="stack"
          style={{
            gap: 8,
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>🗣️ Hub Computer Voice</span>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`pill ${accentFilter === 'all' ? 'active' : ''}`}
                style={{ padding: '3px 10px', fontSize: 12 }}
                onClick={() => setAccentFilter('all')}
              >
                All English
              </button>
              <button
                type="button"
                className={`pill ${accentFilter === 'en-GB' ? 'active' : ''}`}
                style={{ padding: '3px 10px', fontSize: 12 }}
                onClick={() => setAccentFilter('en-GB')}
              >
                🇬🇧 British Accent
              </button>
              <button
                type="button"
                className={`pill ${accentFilter === 'en-US' ? 'active' : ''}`}
                style={{ padding: '3px 10px', fontSize: 12 }}
                onClick={() => setAccentFilter('en-US')}
              >
                🇺🇸 US Accent
              </button>
            </div>
          </div>

          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ flex: 1, minWidth: 220 }}
              value={selectedVoice}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedVoice(next);
                setSavedVoiceName(next);
              }}
            >
              <option value="">Auto (Best Natural Browser Voice)</option>
              {cloudVoices.length > 0 && (
                <optgroup label="Google Cloud TTS — Quick Accent">
                  <option value="cloud:en-GB-auto">🇬🇧 Google Cloud — British Accent (Best Available)</option>
                  <option value="cloud:en-US-auto">🇺🇸 Google Cloud — US Accent (Best Available)</option>
                </optgroup>
              )}

              {(() => {
                const matchesAccent = (lang: string) =>
                  accentFilter === 'all' || lang.toLowerCase().startsWith(accentFilter.toLowerCase());
                const gbCloud = cloudVoices.filter(
                  (v) => v.languageCodes.some((c) => c.toLowerCase() === 'en-gb') && matchesAccent('en-GB')
                );
                const usCloud = cloudVoices.filter(
                  (v) => v.languageCodes.some((c) => c.toLowerCase() === 'en-us') && matchesAccent('en-US')
                );
                const otherCloud = cloudVoices.filter(
                  (v) =>
                    !v.languageCodes.some((c) => ['en-gb', 'en-us'].includes(c.toLowerCase())) &&
                    accentFilter === 'all'
                );
                const browserFiltered = [...voices]
                  .filter((v) => matchesAccent(v.lang))
                  .sort((a, b) => {
                    const aEn = a.lang.toLowerCase().startsWith('en') ? 0 : 1;
                    const bEn = b.lang.toLowerCase().startsWith('en') ? 0 : 1;
                    if (aEn !== bEn) return aEn - bEn;
                    return a.name.localeCompare(b.name);
                  });

                return (
                  <>
                    {gbCloud.length > 0 && (
                      <optgroup label={`Google Cloud TTS — British (${gbCloud.length})`}>
                        {gbCloud.map((v) => (
                          <option key={`cloud:${v.name}`} value={`cloud:${v.name}`}>
                            🇬🇧 {v.name} ({v.ssmlGender.toLowerCase()})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {usCloud.length > 0 && (
                      <optgroup label={`Google Cloud TTS — US (${usCloud.length})`}>
                        {usCloud.map((v) => (
                          <option key={`cloud:${v.name}`} value={`cloud:${v.name}`}>
                            🇺🇸 {v.name} ({v.ssmlGender.toLowerCase()})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherCloud.length > 0 && (
                      <optgroup label={`Google Cloud TTS — Other English (${otherCloud.length})`}>
                        {otherCloud.map((v) => (
                          <option key={`cloud:${v.name}`} value={`cloud:${v.name}`}>
                            {v.name} ({v.languageCodes[0]}, {v.ssmlGender.toLowerCase()})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={`Browser / Windows Voices (${browserFiltered.length})`}>
                      {browserFiltered.map((v) => (
                        <option key={`${v.name}-${v.lang}`} value={v.name}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </optgroup>
                  </>
                );
              })()}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                void speakWithHubVoice('Hello there! Welcome to the Family Hub. How can I help today?', {
                  voiceName: selectedVoice,
                  force: true,
                })
              }
            >
              <Volume2 size={15} /> Test Voice
            </button>
          </div>

          {cloudTtsStatus.needsEnableApi && (
            <div
              style={{
                fontSize: 12,
                padding: '8px 10px',
                borderRadius: 10,
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <span>
                To load all Google Cloud TTS voices, enable the{' '}
                <a
                  href={cloudTtsStatus.enableUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--gold)', fontWeight: 700 }}
                >
                  Cloud Text-to-Speech API
                </a>{' '}
                on your Google Cloud project.
              </span>
              <button type="button" className="btn btn-sm" onClick={loadCloudVoices}>
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}

          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Applies to Ask Gemini responses and timer/reminder announcements in this browser.
          </span>
        </div>
      </div>

      {/* Google Calendar Two-Way Sync */}
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title">📅 Google Calendar Two-Way Sync</h3>
          {googleStatus?.connected ? (
            <span className="badge" style={{ background: 'rgba(21,128,61,0.14)', color: 'var(--success)' }}>
              ● Connected
            </span>
          ) : (
            <span className="badge">Not Connected</span>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55 }}>
          Create a free OAuth 2.0 Web Client in <strong>Google Cloud Console</strong> (enable the{' '}
          <em>Google Calendar API</em>) and add{' '}
          <code>{window.location.origin}/api/google/callback</code> as an Authorized Redirect URI.
        </p>

        <div className="grid-2">
          <input
            className="input"
            placeholder="Google OAuth Client ID"
            value={form.google_client_id || ''}
            onChange={(e) => setForm({ ...form, google_client_id: e.target.value })}
          />
          <input
            className="input"
            type="password"
            placeholder="Google OAuth Client Secret"
            value={form.google_client_secret || ''}
            onChange={(e) => setForm({ ...form, google_client_secret: e.target.value })}
          />
        </div>

        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={connectGoogle}>
            {googleStatus?.connected ? 'Reconnect Google Account' : 'Connect Google Calendar'}
          </button>
          {googleStatus?.connected && (
            <>
              <button className="btn btn-gold" onClick={syncGoogleNow} disabled={syncing}>
                <RefreshCw size={15} /> {syncing ? 'Syncing...' : 'Sync Now'}
              </button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  await api.post('/api/google/disconnect');
                  setGoogleStatus(await api.get<GoogleStatus>('/api/google/status'));
                }}
              >
                Disconnect
              </button>
            </>
          )}
        </div>

        {googleMsg && <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--gold)' }}>{googleMsg}</div>}

        {googleStatus?.calendars && googleStatus.calendars.length > 0 && (
          <div className="stack" style={{ marginTop: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              Map Google Calendars to Family Members & runDisney Training:
            </div>
            {googleStatus.calendars.map((cal) => (
              <div
                key={cal.id}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  flexWrap: 'wrap',
                }}
              >
                <label className="row" style={{ cursor: 'pointer', flex: 1, minWidth: 180 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(cal.selected)}
                    onChange={(e) => updateCalendarMapping(cal.id, { selected: e.target.checked })}
                  />
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      background: cal.background_color || '#3B82F6',
                    }}
                  />
                  <span style={{ fontWeight: 600 }}>{cal.summary}</span>
                </label>

                <div className="row">
                  <select
                    className="select"
                    style={{ width: 170, minHeight: 36 }}
                    value={cal.member_id ?? ''}
                    onChange={(e) =>
                      updateCalendarMapping(cal.id, {
                        member_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  >
                    <option value="">Shared / Everyone</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.avatar} {m.name}
                      </option>
                    ))}
                  </select>

                  <label className="pill" style={{ minHeight: 36 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(cal.is_rundisney)}
                      onChange={(e) => updateCalendarMapping(cal.id, { is_rundisney: e.target.checked })}
                    />
                    🏃 runDisney
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Weather & NAS Photos + Sleep Mode */}
      <div className="grid-2">
        <div className="card stack">
          <h3 className="card-title">
            <CloudSun size={18} className="gold-sparkle" /> Local Weather
          </h3>
          <div style={{ fontSize: 14 }}>
            Current Location: <strong>{form.weather_city}</strong>
          </div>
          <div className="row">
            <input
              className="input"
              placeholder="Search your city (e.g. Austin, Chicago)..."
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && searchCity()}
            />
            <button className="btn" onClick={searchCity}>
              Search
            </button>
          </div>
          {cityResults.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              {cityResults.map((c, idx) => (
                <button key={idx} className="btn btn-sm" style={{ justifyContent: 'flex-start' }} onClick={() => pickCity(c)}>
                  {c.label}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <button
              className={`pill ${form.weather_units !== 'celsius' ? 'active' : ''}`}
              onClick={() => saveSettings({ weather_units: 'fahrenheit' })}
            >
              °F Fahrenheit
            </button>
            <button
              className={`pill ${form.weather_units === 'celsius' ? 'active' : ''}`}
              onClick={() => saveSettings({ weather_units: 'celsius' })}
            >
              °C Celsius
            </button>
          </div>
        </div>

        <div className="card stack">
          <h3 className="card-title">
            <FolderOpen size={18} className="gold-sparkle" /> NAS Photo Frame & Sleep Mode
          </h3>
          <label className="stack" style={{ gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>NAS / Local Photo Folder Path</span>
            <div className="row">
              <input
                className="input"
                placeholder="e.g. \\NAS\Photos\FamilyFrame or C:\Photos"
                value={form.nas_photo_path || ''}
                onChange={(e) => setForm({ ...form, nas_photo_path: e.target.value })}
              />
              <button className="btn" onClick={testNasPath}>
                Test
              </button>
            </div>
            {photoStatus?.configured && (
              <span
                style={{
                  fontSize: 12,
                  color: photoStatus.accessible ? 'var(--success)' : 'var(--danger)',
                  fontWeight: 600,
                }}
              >
                {photoStatus.accessible
                  ? `✓ Found ${photoStatus.photos.length} photos in folder`
                  : photoStatus.error}
              </span>
            )}
          </label>

          <label className="stack" style={{ gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Idle Screensaver Style</span>
            <div className="row">
              <button
                type="button"
                className={`pill ${form.screensaver_style !== 'photos' ? 'active' : ''}`}
                onClick={() => saveSettings({ screensaver_style: 'newspaper' })}
              >
                📰 Family Newspaper Gazette
              </button>
              <button
                type="button"
                className={`pill ${form.screensaver_style === 'photos' ? 'active' : ''}`}
                onClick={() => saveSettings({ screensaver_style: 'photos' })}
              >
                🖼️ Fullscreen Photo Frame
              </button>
            </div>
          </label>

          <div className="grid-2" style={{ gap: 10 }}>
            <label className="stack" style={{ gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Idle Screensaver (min, 0 = off)</span>
              <input
                className="input"
                type="number"
                min={0}
                value={form.screensaver_idle_minutes || '10'}
                onChange={(e) => setForm({ ...form, screensaver_idle_minutes: e.target.value })}
              />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Photo Interval (seconds)</span>
              <input
                className="input"
                type="number"
                min={5}
                value={form.screensaver_interval_seconds || '15'}
                onChange={(e) => setForm({ ...form, screensaver_interval_seconds: e.target.value })}
              />
            </label>
          </div>

          <div
            className="row"
            style={{
              justifyContent: 'space-between',
              padding: '10px 12px',
              borderRadius: 12,
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              flexWrap: 'wrap',
            }}
          >
            <label className="row" style={{ fontWeight: 600, fontSize: 13 }}>
              <Moon size={16} />
              <input
                type="checkbox"
                checked={form.sleep_enabled === 'true'}
                onChange={(e) => setForm({ ...form, sleep_enabled: e.target.checked ? 'true' : 'false' })}
              />
              Night Sleep Mode
            </label>
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                type="time"
                style={{ width: 115, minHeight: 36 }}
                value={form.sleep_start || '22:00'}
                onChange={(e) => setForm({ ...form, sleep_start: e.target.value })}
              />
              <span>to</span>
              <input
                className="input"
                type="time"
                style={{ width: 115, minHeight: 36 }}
                value={form.sleep_end || '06:00'}
                onChange={(e) => setForm({ ...form, sleep_end: e.target.value })}
              />
            </div>
          </div>

          <button className="btn btn-primary" onClick={() => saveSettings()}>
            Save Photo & Sleep Settings
          </button>
        </div>
      </div>
    </div>
  );
};
