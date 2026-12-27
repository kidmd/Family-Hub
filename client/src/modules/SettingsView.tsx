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
import { recordPcm16WavBase64 } from '../utils/wavRecorder';
import { FamilyMember, GoogleStatus, PhotoStatus, Settings } from '../types';
import {
  getSavedVoiceName,
  setSavedVoiceName,
  cancelHubSpeech,
  speakWithHubVoice,
} from '../utils/speechVoice';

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
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [voiceprints, setVoiceprints] = useState<
    { id: number; name: string; member_id: number | null; samples_count: number; updated_at: string }[]
  >([]);
  const [newMemberAliases, setNewMemberAliases] = useState('');
  const [memberAliasEdits, setMemberAliasEdits] = useState<Record<number, string>>({});
  const [vpName, setVpName] = useState('');
  const [vpSamples, setVpSamples] = useState<string[]>([]);
  const [vpRecording, setVpRecording] = useState(false);
  const [vpTesting, setVpTesting] = useState(false);
  const [vpStatus, setVpStatus] = useState('');
  const [micDevices, setMicDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [selectedMicId, setSelectedMicId] = useState(() => {
    try {
      return localStorage.getItem('hub_mic_device_id') || '';
    } catch {
      return '';
    }
  });

  const refreshMicDevices = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devs = await navigator.mediaDevices.enumerateDevices();
      const inputs = devs
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      setMicDevices(inputs);
      if (!selectedMicId && inputs.length > 0) {
        const anker = inputs.find((d) => /anker|powerconf/i.test(d.label));
        const chosen = anker ? anker.deviceId : inputs[0].deviceId;
        setSelectedMicId(chosen);
        try {
          localStorage.setItem('hub_mic_device_id', chosen);
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  };

  const VP_PROMPTS = [
    '“Please add milk, strawberries, and eggs to the Hy-Vee grocery list.”',
    '“What is on our family calendar for tomorrow morning and afternoon?”',
    '“Set a kitchen timer for ten minutes and check the weather forecast.”',
  ];

  const loadVoiceprints = async () => {
    try {
      const list = await api.get<
        { id: number; name: string; member_id: number | null; samples_count: number; updated_at: string }[]
      >('/api/voiceprints');
      setVoiceprints(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadVoiceprints();
    refreshMicDevices();
  }, []);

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
  const [cloudVoices, setCloudVoices] = useState<
    { name: string; languageCodes: string[]; ssmlGender: string }[]
  >([]);
  const [cloudConfigured, setCloudConfigured] = useState(false);
  const [cloudJsonInput, setCloudJsonInput] = useState('');
  const [cloudSetupMsg, setCloudSetupMsg] = useState('');
  const [showCloudSetup, setShowCloudSetup] = useState(false);
  const [usageSummary, setUsageSummary] = useState<{
    monthKey: string;
    geminiRequests: number;
    geminiInputTokens: number;
    geminiOutputTokens: number;
    geminiSearchCalls: number;
    ttsRequests: number;
    ttsChirpChars: number;
    ttsNeuralChars: number;
    ttsWavenetChars: number;
    ttsStandardChars: number;
    totalTtsChars: number;
    sttRequests?: number;
    sttSeconds?: number;
    estimatedGeminiUsd: number;
    estimatedTtsUsd: number;
    estimatedSttUsd?: number;
    estimatedTotalUsd: number;
  } | null>(null);

  // Spotify Direct OAuth
  const [spotifyStatus, setSpotifyStatus] = useState<{
    configured: boolean;
    connected: boolean;
    userName: string;
    redirectUri: string;
  } | null>(null);
  const [spotifyMsg, setSpotifyMsg] = useState('');
  const [bankStats, setBankStats] = useState<{
    totalGroups: number;
    usedGroups: number;
    remainingPuzzles: number;
  } | null>(null);
  const [bankMsg, setBankMsg] = useState('');

  // Saved Assistant Memories
  const [memories, setMemories] = useState<{ id: number; fact: string; created_at: string }[]>([]);
  const [newMemoryFact, setNewMemoryFact] = useState('');

  const loadMemories = () => {
    api
      .get<{ assistantName: string; memories: { id: number; fact: string; created_at: string }[] }>(
        '/api/assistant/memories'
      )
      .then((res) => setMemories(res.memories || []))
      .catch(() => {});
  };

  const loadUsageSummary = () => {
    api.get<typeof usageSummary>('/api/assistant/usage').then(setUsageSummary).catch(() => {});
  };

  const loadSpotifyStatus = () => {
    api.get<NonNullable<typeof spotifyStatus>>('/api/spotify/status').then(setSpotifyStatus).catch(() => {});
  };

  const loadBankStats = () => {
    api.get<NonNullable<typeof bankStats>>('/api/puzzles/connections/bank-stats').then(setBankStats).catch(() => {});
  };

  const loadCloudVoices = () => {
    api
      .get<{
        ok: boolean;
        configured?: boolean;
        voices: { name: string; languageCodes: string[]; ssmlGender: string }[];
        error?: string;
      }>('/api/assistant/tts-voices')
      .then((res) => {
        setCloudConfigured(Boolean(res.configured));
        setCloudVoices(res.voices || []);
        if (res.error) setCloudSetupMsg(res.error);
      })
      .catch(() => {});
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
    loadSpotifyStatus();
    loadBankStats();
  }, []);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    api.get<GoogleStatus>('/api/google/status').then(setGoogleStatus).catch(() => {});
    api.get<PhotoStatus>('/api/photos').then(setPhotoStatus).catch(() => {});
    loadUsageSummary();
    loadMemories();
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
      aliases: newMemberAliases.trim(),
    });
    setNewMemberName('');
    setNewMemberAliases('');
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
    await api.put('/api/settings', {
      nas_photo_path: form.nas_photo_path || '',
      nas_video_path: form.nas_video_path || '',
    });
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
                className={`pill ${form.theme_mode !== 'starlight' && form.theme_mode !== 'christmas' ? 'active' : ''}`}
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
              <button
                type="button"
                className={`pill ${form.theme_mode === 'christmas' ? 'active' : ''}`}
                onClick={() => saveSettings({ theme_mode: 'christmas' })}
              >
                🎄 Cozy Christmas
              </button>
            </div>
          </label>
          <button className="btn btn-primary" onClick={() => saveSettings()}>
            Save Hub Settings
          </button>
        </div>

        {/* Grandkid Mode (Guest Lock) */}
        <div className="card stack">
          <h3 className="card-title">🔒 Grandkid Mode (Guest Lock)</h3>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Tap the lock icon in the top bar anytime to put this device into Grandkid Mode (read-only Calendar &amp;
            Disney, create-only Draw, Puzzles, Photos without hiding, and Penny Q&amp;A only). Default PIN is{' '}
            <strong>1234</strong>.
          </p>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label className="stack" style={{ gap: 4, flex: 1, minWidth: 160 }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>New 4-Digit Parent PIN</span>
              <input
                className="input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder="4 digits (e.g. 1234)"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
            </label>
            <button
              type="button"
              className="btn btn-gold"
              disabled={newPin.length !== 4}
              onClick={async () => {
                setPinMsg('');
                try {
                  await api.put('/api/settings', { grandkid_pin: newPin });
                  setNewPin('');
                  setPinMsg('Parent PIN updated!');
                  setTimeout(() => setPinMsg(''), 3000);
                } catch (err) {
                  setPinMsg(err instanceof Error ? err.message : 'Failed to update PIN');
                }
              }}
            >
              Update PIN
            </button>
          </div>
          {pinMsg && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--success)' }}>{pinMsg}</div>}
          <label className="stack" style={{ gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>Auto-Lock After Idle (per device)</span>
            <select
              className="select"
              value={form.grandkid_autolock_minutes || '0'}
              onChange={(e) => saveSettings({ grandkid_autolock_minutes: e.target.value })}
            >
              <option value="0">Off (manual lock only)</option>
              <option value="5">After 5 minutes idle</option>
              <option value="15">After 15 minutes idle</option>
              <option value="30">After 30 minutes idle</option>
            </select>
          </label>

          {/* Adult Voiceprints Subsection */}
          <div
            className="stack"
            style={{
              gap: 10,
              marginTop: 8,
              paddingTop: 12,
              borderTop: '1px solid var(--border)',
            }}
          >
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 14 }}>🎙️ Adult Voiceprints ({voiceprints.length} enrolled)</strong>
              <select
                className="select"
                style={{ width: 'auto', minHeight: 34, fontSize: 12 }}
                value={form.grandkid_voiceprint_sensitivity || 'balanced'}
                onChange={(e) => saveSettings({ grandkid_voiceprint_sensitivity: e.target.value })}
                title="Voice match sensitivity"
              >
                <option value="strict">Sensitivity: Strict</option>
                <option value="balanced">Sensitivity: Balanced</option>
                <option value="relaxed">Sensitivity: Relaxed</option>
              </select>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Record 3 short voice samples per adult. While Grandkid Mode is locked, Penny still blocks kids from
              changing lists or calendar — but automatically allows full commands when she recognizes an enrolled adult
              voice!
            </p>
            <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={form.voiceprint_personalization_enabled !== 'false'}
                onChange={(e) =>
                  saveSettings({ voiceprint_personalization_enabled: e.target.checked ? 'true' : 'false' })
                }
              />
              <span>
                <strong>Personalize Penny by Voice</strong> (always-on — greets you by name &amp; maps “my to-do list /
                my schedule”; never blocks commands when unlocked)
              </span>
            </label>

            {/* Enrolled Adults List */}
            {voiceprints.length > 0 && (
              <div className="stack" style={{ gap: 6 }}>
                {voiceprints.map((vp) => (
                  <div
                    key={vp.id}
                    className="row"
                    style={{
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: 10,
                      background: 'var(--bg)',
                      border: '1px solid var(--border)',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 13 }}>{vp.name}</strong>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginLeft: 8 }}>
                        {vp.samples_count} sample{vp.samples_count === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {members.length > 0 && (
                        <select
                          className="select"
                          style={{ minHeight: 30, fontSize: 12, width: 'auto' }}
                          value={vp.member_id ?? ''}
                          title="Link voiceprint to a Family Member"
                          onChange={async (e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            await api.put(`/api/voiceprints/${vp.id}`, { member_id: val });
                            loadVoiceprints();
                          }}
                        >
                          <option value="">Auto-match member</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.avatar} {m.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        style={{ minHeight: 30, padding: '0 8px' }}
                        onClick={async () => {
                          await api.del(`/api/voiceprints/${vp.id}`);
                          loadVoiceprints();
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Microphone Selector */}
            {micDevices.length > 0 && (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)' }}>Mic:</span>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 200, minHeight: 34, fontSize: 12 }}
                  value={selectedMicId}
                  onChange={(e) => {
                    setSelectedMicId(e.target.value);
                    try {
                      localStorage.setItem('hub_mic_device_id', e.target.value);
                    } catch {
                      // ignore
                    }
                  }}
                >
                  {micDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Enroll New Adult */}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: 1, minWidth: 150 }}
                placeholder="Adult name (e.g. Grandpa, Grandma)"
                value={vpName}
                onChange={(e) => setVpName(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-gold"
                disabled={vpRecording || vpTesting || vpSamples.length >= 3}
                onClick={async () => {
                  setVpRecording(true);
                  setVpStatus(`🎙️ Recording sample ${vpSamples.length + 1} of 3 — speak now (3.5s)...`);
                  try {
                    const { base64, peak } = await recordPcm16WavBase64(3500, selectedMicId || undefined);
                    refreshMicDevices();
                    setVpSamples((prev) => [...prev, base64]);
                    setVpStatus(
                      `✅ Captured sample ${vpSamples.length + 1} of 3! (mic level ${Math.min(100, Math.round(peak * 100))}%)`
                    );
                  } catch (err) {
                    refreshMicDevices();
                    setVpStatus(err instanceof Error ? err.message : 'Microphone recording failed');
                  } finally {
                    setVpRecording(false);
                  }
                }}
              >
                {vpRecording ? '🎙️ Listening...' : `🎙️ Record Sample (${vpSamples.length}/3)`}
              </button>
              {vpSamples.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={!vpName.trim() || vpRecording}
                    onClick={async () => {
                      setVpStatus('Saving voiceprint...');
                      try {
                        await api.post('/api/voiceprints', { name: vpName.trim(), samples: vpSamples });
                        setVpName('');
                        setVpSamples([]);
                        setVpStatus('✅ Adult voiceprint saved!');
                        loadVoiceprints();
                      } catch (err) {
                        setVpStatus(
                          `${err instanceof Error ? err.message : 'Failed to save voiceprint'} — tap Reset Samples to try again.`
                        );
                      }
                    }}
                  >
                    Save Voiceprint
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={vpRecording}
                    onClick={() => {
                      setVpSamples([]);
                      setVpStatus('Samples cleared — ready to record again.');
                    }}
                  >
                    ↺ Reset Samples
                  </button>
                </>
              )}
              {voiceprints.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={vpRecording || vpTesting}
                  onClick={async () => {
                    setVpTesting(true);
                    setVpStatus('🎙️ Speak a sentence for 3.5 seconds to test...');
                    try {
                      const { base64 } = await recordPcm16WavBase64(3500, selectedMicId || undefined);
                      const res = await api.post<{
                        matched: boolean;
                        name: string | null;
                        score: number;
                        threshold: number;
                      }>('/api/voiceprints/verify', { audioBase64: base64 });
                      setVpStatus(
                        res.matched
                          ? `✅ Matched adult: ${res.name} (score ${Math.round(res.score * 100)}%, threshold ${Math.round(res.threshold * 100)}%)`
                          : `🔒 Not matched — stayed in Grandkid Mode (best score ${Math.round(res.score * 100)}%, needs ${Math.round(res.threshold * 100)}%)`
                      );
                    } catch (err) {
                      setVpStatus(err instanceof Error ? err.message : 'Test failed');
                    } finally {
                      setVpTesting(false);
                    }
                  }}
                >
                  {vpTesting ? 'Testing...' : '🧪 Test My Voice'}
                </button>
              )}
            </div>

            {vpSamples.length < 3 && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Sample {vpSamples.length + 1} prompt: <em>{VP_PROMPTS[vpSamples.length]}</em>
              </div>
            )}
            {vpStatus && <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)' }}>{vpStatus}</div>}
          </div>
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
          {members.map((m) => {
            const aliasVal = memberAliasEdits[m.id] !== undefined ? memberAliasEdits[m.id] : m.aliases || '';
            return (
              <div
                key={m.id}
                className="stack"
                style={{
                  gap: 6,
                  padding: '8px 12px',
                  borderRadius: 14,
                  border: `2px solid ${m.color}`,
                  background: 'var(--bg)',
                  minWidth: 210,
                }}
              >
                <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span style={{ fontSize: 20 }}>{m.avatar}</span>
                    <span style={{ fontWeight: 700 }}>{m.name}</span>
                  </div>
                  <button
                    className="btn btn-sm btn-danger"
                    style={{ minHeight: 30, padding: '0 8px' }}
                    onClick={() => deleteMember(m.id)}
                    title="Remove member"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <input
                  className="input"
                  style={{ fontSize: 12, padding: '5px 8px', minHeight: 30 }}
                  placeholder="Also called (e.g. Pat, Grandpa)"
                  value={aliasVal}
                  onChange={(e) => setMemberAliasEdits((prev) => ({ ...prev, [m.id]: e.target.value }))}
                  onBlur={async () => {
                    if ((m.aliases || '') !== aliasVal.trim()) {
                      await api.put(`/api/members/${m.id}`, { aliases: aliasVal.trim() });
                      onRefreshAll();
                    }
                  }}
                />
              </div>
            );
          })}
        </div>

        <form onSubmit={addMember} className="stack" style={{ marginTop: 6 }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 170 }}
              placeholder="Default name (e.g. Dad)..."
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
            />
            <input
              className="input"
              style={{ flex: 1, minWidth: 190 }}
              placeholder="Also called (e.g. Pat, Grandpa)..."
              value={newMemberAliases}
              onChange={(e) => setNewMemberAliases(e.target.value)}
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
          items to Hy-Vee/Target/Menards/Costco, schedule calendar events, or plan dinners.
        </p>
        <div className="grid-2">
          <input
            className="input"
            type="password"
            placeholder="Paste Gemini API Key (AIza...)"
            value={form.gemini_api_key || ''}
            onChange={(e) => setForm({ ...form, gemini_api_key: e.target.value })}
          />
          <div className="stack" style={{ gap: 6, marginTop: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Penny Voice Mode</span>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {[
                { id: 'standard', label: 'Standard (STT + TTS)' },
                { id: 'live_turn', label: 'Live (Turn-Based)' },
                { id: 'live_free', label: 'Live Duplex (Free)' },
                { id: 'live_paid', label: 'Live Duplex (Paid)' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pill ${((form as Record<string, string>).voice_mode || 'standard') === opt.id ? 'active' : ''}`}
                  onClick={() => saveSettings({ voice_mode: opt.id } as Partial<Settings>)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {((form as Record<string, string>).voice_mode || 'standard') === 'live_turn' && (
              <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Live (Turn-Based) Key:</span>
                <button
                  type="button"
                  className={`pill ${((form as Record<string, string>).live_turn_tier || 'free') === 'free' ? 'active' : ''}`}
                  onClick={() => saveSettings({ live_turn_tier: 'free' } as Partial<Settings>)}
                >
                  Free-Tier Key
                </button>
                <button
                  type="button"
                  className={`pill ${(form as Record<string, string>).live_turn_tier === 'paid' ? 'active' : ''}`}
                  onClick={() => saveSettings({ live_turn_tier: 'paid' } as Partial<Settings>)}
                >
                  Paid Key
                </button>
              </div>
            )}
            {((form as Record<string, string>).voice_mode || 'standard') !== 'standard' && (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Live Voice (English):</span>
                <select
                  className="input"
                  style={{ width: 'auto', minWidth: 160 }}
                  value={(form as Record<string, string>).gemini_live_voice || 'Aoede'}
                  onChange={(e) => saveSettings({ gemini_live_voice: e.target.value } as Partial<Settings>)}
                >
                  <optgroup label="Female">
                    <option value="Aoede">Aoede (Warm, Breezy)</option>
                    <option value="Kore">Kore (Firm, Clear)</option>
                    <option value="Leda">Leda (Youthful, Bright)</option>
                    <option value="Zephyr">Zephyr (Bright, Upbeat)</option>
                    <option value="Achernar">Achernar (Soft, Gentle)</option>
                    <option value="Autonoe">Autonoe (Bright, Optimistic)</option>
                    <option value="Callirrhoe">Callirrhoe (Easy-going)</option>
                    <option value="Despina">Despina (Smooth, Warm)</option>
                    <option value="Erinome">Erinome (Clear, Articulate)</option>
                    <option value="Gacrux">Gacrux (Mature, Steady)</option>
                    <option value="Laomedeia">Laomedeia (Upbeat, Lively)</option>
                    <option value="Pulcherrima">Pulcherrima (Forward, Expressive)</option>
                    <option value="Sulafat">Sulafat (Warm, Welcoming)</option>
                    <option value="Vindemiatrix">Vindemiatrix (Gentle, Calm)</option>
                  </optgroup>
                  <optgroup label="Male">
                    <option value="Charon">Charon (Informative, Calm)</option>
                    <option value="Fenrir">Fenrir (Excitable, Expressive)</option>
                    <option value="Orus">Orus (Firm, Steady)</option>
                    <option value="Puck">Puck (Upbeat, Friendly)</option>
                    <option value="Achird">Achird (Friendly, Casual)</option>
                    <option value="Algenib">Algenib (Gravelly, Deep)</option>
                    <option value="Algieba">Algieba (Smooth, Rich)</option>
                    <option value="Alnilam">Alnilam (Firm, Confident)</option>
                    <option value="Enceladus">Enceladus (Breathy, Soft)</option>
                    <option value="Iapetus">Iapetus (Clear, Crisp)</option>
                    <option value="Rasalgethi">Rasalgethi (Informative)</option>
                    <option value="Sadachbia">Sadachbia (Lively, Animated)</option>
                    <option value="Sadaltager">Sadaltager (Knowledgeable)</option>
                    <option value="Schedar">Schedar (Even, Balanced)</option>
                    <option value="Umbriel">Umbriel (Easy-going, Relaxed)</option>
                    <option value="Zubenelgenubi">Zubenelgenubi (Casual, Natural)</option>
                  </optgroup>
                </select>
                <select
                  className="input"
                  style={{ width: 'auto', minWidth: 150 }}
                  value={(form as Record<string, string>).gemini_live_locale || 'en-US'}
                  onChange={(e) => saveSettings({ gemini_live_locale: e.target.value } as Partial<Settings>)}
                >
                  <option value="en-US">US English (en-US)</option>
                  <option value="en-GB">UK English (en-GB)</option>
                  <option value="en-AU">Australian (en-AU)</option>
                  <option value="en-IN">Indian English (en-IN)</option>
                  <option value="de-DE">German (de-DE)</option>
                  <option value="nl-NL">Dutch (nl-NL)</option>
                  <option value="nb-NO">Norwegian (nb-NO)</option>
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const f = form as Record<string, string>;
                    const voice = encodeURIComponent(f.gemini_live_voice || 'Aoede');
                    const locale = encodeURIComponent(f.gemini_live_locale || 'en-US');
                    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
                    const ws = new WebSocket(
                      `${proto}//${window.location.host}/api/live-duplex?preview=1&voice=${voice}&locale=${locale}`
                    );
                    const playCtx = new AudioContext();
                    let nextPlayTime = 0;
                    ws.onmessage = (evt) => {
                      try {
                        const msg = JSON.parse(evt.data);
                        if (msg.type === 'audio' && msg.data) {
                          const bin = atob(msg.data);
                          const bytes = new Uint8Array(bin.length);
                          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                          const pcm16 = new Int16Array(bytes.buffer);
                          const float32 = new Float32Array(pcm16.length);
                          for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / 32768;
                          const buf = playCtx.createBuffer(1, float32.length, 24000);
                          buf.getChannelData(0).set(float32);
                          const src = playCtx.createBufferSource();
                          src.buffer = buf;
                          src.connect(playCtx.destination);
                          const startAt = Math.max(playCtx.currentTime + 0.01, nextPlayTime);
                          src.start(startAt);
                          nextPlayTime = startAt + buf.duration;
                        }
                      } catch {
                        // ignore
                      }
                    };
                    ws.onclose = () => {
                      setTimeout(() => playCtx.close().catch(() => {}), 2500);
                    };
                  }}
                >
                  🔊 Test Voice
                </button>
              </div>
            )}
            <input
              className="input"
              type="password"
              placeholder="Optional Free-Tier Live Duplex API Key (unbilled AI Studio)"
              value={(form as Record<string, string>).gemini_live_free_api_key || ''}
              onChange={(e) =>
                setForm({ ...form, gemini_live_free_api_key: e.target.value } as Settings)
              }
            />
          </div>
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

        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ fontSize: 13, fontWeight: 700, minWidth: 120 }}>Assistant Name</label>
          <input
            className="input"
            style={{ flex: 1, minWidth: 200 }}
            placeholder="e.g. Clara, Pippa, Penny, Beatrice (optional — updates Ask button too)"
            value={form.assistant_name || ''}
            onChange={(e) => setForm({ ...form, assistant_name: e.target.value })}
          />
          <button className="btn btn-gold" onClick={() => saveSettings()}>
            Save Gemini Settings
          </button>
        </div>

        {/* Penny's Backstory & Personality */}
        <div
          className="stack"
          style={{
            gap: 8,
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>📖 Penny’s Backstory &amp; Personality</strong>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const text = (form.assistant_backstory || '').trim();
                  if (text) void speakWithHubVoice(text, { force: true });
                }}
              >
                🔊 Read Backstory Aloud
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => cancelHubSpeech()}
              >
                ⏹ Stop
              </button>
              <button
                type="button"
                className="btn btn-sm btn-gold"
                onClick={() => saveSettings({ assistant_backstory: form.assistant_backstory || '' })}
              >
                Save Backstory
              </button>
            </div>
          </div>
          <textarea
            className="textarea"
            data-no-touch-keyboard="true"
            rows={6}
            placeholder="Write Penny's backstory, personality, and fun family lore..."
            value={form.assistant_backstory || ''}
            onChange={(e) => setForm({ ...form, assistant_backstory: e.target.value })}
          />
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Penny uses this as her identity across both text and Gemini Live 1 — try asking her “Hey Penny, how did you end up on our computer?”
          </div>
        </div>

        {/* Saved Family Memories (Long-Term Memory) */}
        <div
          className="stack"
          style={{
            gap: 8,
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              🧠 Saved Family Memories ({memories.length})
            </span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Say “Remember that…” by voice, or add facts below (stored privately on this Hub only)
            </span>
          </div>

          <form
            className="row"
            style={{ gap: 8 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newMemoryFact.trim()) return;
              await api.post('/api/assistant/memories', { fact: newMemoryFact.trim() });
              setNewMemoryFact('');
              loadMemories();
            }}
          >
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="e.g. Mom prefers oat milk · Our dog's vet is Dr. Smith..."
              value={newMemoryFact}
              onChange={(e) => setNewMemoryFact(e.target.value)}
            />
            <button type="submit" className="btn btn-sm btn-gold">
              <Plus size={14} /> Add Memory
            </button>
          </form>

          {memories.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              {memories.map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '7px 10px',
                    borderRadius: 10,
                    background: 'var(--surface-soft)',
                    border: '1px solid var(--border)',
                    fontSize: 13,
                  }}
                >
                  <span>• {m.fact}</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: '4px 8px', color: 'var(--danger)' }}
                    onClick={async () => {
                      await api.del(`/api/assistant/memories/${m.id}`);
                      loadMemories();
                    }}
                    title="Forget this memory"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className="stack"
          style={{
            gap: 8,
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700 }}>🗣️ Hub Computer Voice (Standard Mode Only)</span>

          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ flex: 1, minWidth: 220 }}
              value={selectedVoice}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedVoice(next);
                setSavedVoiceName(next);
                api.put('/api/settings', { hub_voice_name: next }).catch(() => {});
              }}
            >
              <option value="">Auto (Best Natural Browser Voice)</option>
              {(() => {
                const gbCloud = cloudVoices.filter((v) => v.languageCodes.some((c) => c.toLowerCase() === 'en-gb'));
                const usCloud = cloudVoices.filter((v) => v.languageCodes.some((c) => c.toLowerCase() === 'en-us'));
                const otherCloud = cloudVoices.filter(
                  (v) => !v.languageCodes.some((c) => ['en-gb', 'en-us'].includes(c.toLowerCase()))
                );
                const sortedBrowser = [...voices].sort((a, b) => {
                  const aEn = a.lang.toLowerCase().startsWith('en') ? 0 : 1;
                  const bEn = b.lang.toLowerCase().startsWith('en') ? 0 : 1;
                  if (aEn !== bEn) return aEn - bEn;
                  return a.name.localeCompare(b.name);
                });
                return (
                  <>
                    {cloudVoices.length > 0 && (
                      <optgroup label="Google Cloud TTS — Quick Accent">
                        <option value="cloud:en-GB-auto">🇬🇧 Google Cloud — British Accent (Best Available)</option>
                        <option value="cloud:en-US-auto">🇺🇸 Google Cloud — US Accent (Best Available)</option>
                      </optgroup>
                    )}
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
                    <optgroup label={`Browser / Windows Voices (${sortedBrowser.length})`}>
                      {sortedBrowser.map((v) => (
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

          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {cloudConfigured && cloudVoices.length > 0
                ? `● Google Cloud TTS connected (${cloudVoices.length} English voices · 1M chars/mo free)`
                : 'Connect a Google Cloud Service Account JSON to unlock fast Chirp 3 HD, Neural2 & WaveNet voices.'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowCloudSetup((s) => !s)}
            >
              {showCloudSetup ? 'Hide Cloud TTS Setup' : cloudConfigured ? 'Manage Cloud TTS Key' : 'Connect Google Cloud TTS'}
            </button>
          </div>

          {showCloudSetup && (
            <div
              className="stack"
              style={{
                gap: 8,
                padding: 10,
                borderRadius: 12,
                background: 'var(--bg)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700 }}>Google Cloud Service Account JSON</span>
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  Upload .json File
                  <input
                    type="file"
                    accept=".json,application/json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      file.text().then((txt) => setCloudJsonInput(txt));
                    }}
                  />
                </label>
              </div>
              <textarea
                className="input"
                rows={4}
                placeholder='Paste your Google Cloud Service Account JSON here ({"type": "service_account", ...})'
                value={cloudJsonInput}
                onChange={(e) => setCloudJsonInput(e.target.value)}
                style={{ fontFamily: 'monospace', fontSize: 11.5 }}
              />
              {cloudSetupMsg && (
                <span style={{ fontSize: 12, color: cloudVoices.length > 0 ? 'var(--success)' : '#c53030' }}>
                  {cloudSetupMsg}
                </span>
              )}
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-gold"
                  onClick={async () => {
                    setCloudSetupMsg('');
                    try {
                      const res = await api.post<{ ok: boolean; voices: { name: string; languageCodes: string[]; ssmlGender: string }[] }>(
                        '/api/assistant/tts-credentials',
                        { serviceAccountJson: cloudJsonInput }
                      );
                      setCloudConfigured(true);
                      setCloudVoices(res.voices || []);
                      setCloudJsonInput('');
                      setCloudSetupMsg(`Connected! Loaded ${res.voices?.length || 0} Google Cloud TTS voices.`);
                    } catch (err) {
                      setCloudSetupMsg(err instanceof Error ? err.message : 'Failed to connect Google Cloud TTS');
                    }
                  }}
                >
                  Save & Load Voices
                </button>
                {cloudConfigured && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      await api.post('/api/assistant/tts-credentials', { serviceAccountJson: '' });
                      setCloudConfigured(false);
                      setCloudVoices([]);
                      setCloudSetupMsg('Disconnected Google Cloud TTS.');
                    }}
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Monthly Usage & Estimated Bill */}
        <div
          className="stack"
          style={{
            gap: 8,
            paddingTop: 12,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              📊 Monthly Usage & Estimated Bill {usageSummary ? `(${usageSummary.monthKey})` : ''}
            </span>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={loadUsageSummary}>
                <RefreshCw size={13} /> Refresh
              </button>
              <a
                href="https://console.cloud.google.com/billing"
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm"
                style={{ textDecoration: 'none' }}
              >
                Cloud Billing & Invoice ↗
              </a>
              <a
                href="https://aistudio.google.com/spend"
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm"
                style={{ textDecoration: 'none' }}
              >
                AI Studio Spend ↗
              </a>
            </div>
          </div>

          {usageSummary && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <div className="card" style={{ padding: '10px 12px', background: 'var(--bg)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Estimated Hub Bill
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2, color: 'var(--success)' }}>
                  ${usageSummary.estimatedTotalUsd.toFixed(usageSummary.estimatedTotalUsd > 0 && usageSummary.estimatedTotalUsd < 0.01 ? 4 : 2)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Local estimate for {usageSummary.monthKey}
                </div>
              </div>

              <div className="card" style={{ padding: '10px 12px', background: 'var(--bg)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Gemini API
                </div>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                  {usageSummary.geminiRequests} reqs · {(usageSummary.geminiInputTokens + usageSummary.geminiOutputTokens).toLocaleString()} tokens
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Est. ${usageSummary.estimatedGeminiUsd.toFixed(4)}
                  {usageSummary.geminiSearchCalls > 0 ? ` · ${usageSummary.geminiSearchCalls} searches` : ''}
                </div>
              </div>

              <div className="card" style={{ padding: '10px 12px', background: 'var(--bg)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Google Cloud TTS
                </div>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                  {usageSummary.totalTtsChars.toLocaleString()} chars ({usageSummary.ttsRequests} clips)
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Est. ${usageSummary.estimatedTtsUsd.toFixed(2)} (1M–4M/mo free tier)
                </div>
              </div>

              <div className="card" style={{ padding: '10px 12px', background: 'var(--bg)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Google Cloud STT
                </div>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                  {((usageSummary.sttSeconds ?? 0) / 60).toFixed(1)} min ({usageSummary.sttRequests ?? 0} clips)
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Est. ${(usageSummary.estimatedSttUsd ?? 0).toFixed(2)} (60 min/mo free tier)
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Spotify Direct Search & Library */}
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title">🎵 Spotify Direct Search &amp; Library</h3>
          {spotifyStatus?.connected ? (
            <span className="badge" style={{ background: 'rgba(21,128,61,0.14)', color: 'var(--success)' }}>
              ● Connected{spotifyStatus.userName ? ` (${spotifyStatus.userName})` : ''}
            </span>
          ) : (
            <span className="badge">Not Connected</span>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55 }}>
          Create a free app in the{' '}
          <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer" style={{ color: 'var(--gold)' }}>
            Spotify Developer Dashboard
          </a>{' '}
          (enable <em>Web API</em>) and add{' '}
          <code>
            {spotifyStatus?.redirectUri ||
              `${window.location.origin.replace(/^http:\/\/localhost\b/i, 'http://127.0.0.1')}/api/spotify/callback`}
          </code>{' '}
          as a Redirect URI.
        </p>

        <div className="grid-2">
          <input
            className="input"
            placeholder="Spotify Client ID"
            value={form.spotify_client_id || ''}
            onChange={(e) => setForm({ ...form, spotify_client_id: e.target.value })}
          />
          <input
            className="input"
            type="password"
            placeholder="Spotify Client Secret"
            value={form.spotify_client_secret || ''}
            onChange={(e) => setForm({ ...form, spotify_client_secret: e.target.value })}
          />
        </div>

        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            onClick={async () => {
              setSpotifyMsg('');
              try {
                await api.put('/api/settings', {
                  spotify_client_id: (form.spotify_client_id || '').trim(),
                  spotify_client_secret: (form.spotify_client_secret || '').trim(),
                });
                const res = await api.get<{ url: string }>('/api/spotify/auth-url');
                window.location.href = res.url;
              } catch (err) {
                setSpotifyMsg(err instanceof Error ? err.message : 'Failed to start Spotify login');
              }
            }}
          >
            {spotifyStatus?.connected ? 'Reconnect Spotify' : 'Save & Connect Spotify'}
          </button>
          {spotifyStatus?.connected && (
            <button
              className="btn btn-danger"
              onClick={async () => {
                await api.post('/api/spotify/disconnect');
                loadSpotifyStatus();
              }}
            >
              Disconnect
            </button>
          )}
        </div>

        {spotifyMsg && <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{spotifyMsg}</div>}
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
            <span style={{ fontSize: 13, fontWeight: 600 }}>NAS / Local Photography Folder Path</span>
            <div className="row">
              <input
                className="input"
                placeholder="e.g. \\NAS\Photography or C:\Photos"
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
                  ? `✓ Found ${photoStatus.photoCount ?? photoStatus.photos.length} photos in folder`
                  : photoStatus.error}
              </span>
            )}
          </label>

          <div className="stack" style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>On This Day Photo Range</span>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`pill ${((form as Record<string, string>).on_this_day_range || 'today') === 'today' ? 'active' : ''}`}
                onClick={async () => {
                  await saveSettings({ on_this_day_range: 'today' } as Partial<Settings>);
                  api.get('/api/photos/on-this-day?refresh=1').catch(() => {});
                }}
              >
                Just Today
              </button>
              <button
                type="button"
                className={`pill ${(form as Record<string, string>).on_this_day_range === 'week' ? 'active' : ''}`}
                onClick={async () => {
                  await saveSettings({ on_this_day_range: 'week' } as Partial<Settings>);
                  api.get('/api/photos/on-this-day?refresh=1').catch(() => {});
                }}
              >
                Rolling Last 7 Days
              </button>
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              “Rolling Last 7 Days” combines today's On This Day photos with the cached batches from the past 6 days—new memories rotate in each day and anything older than a week drops off automatically.
            </span>
          </div>

          <div className="stack" style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Email-to-Frame (Dedicated Inbox)</span>
            <input
              className="input"
              placeholder="Dedicated email (e.g. familyframe@gmail.com)"
              value={(form as Record<string, string>).email_frame_user || ''}
              onChange={(e) => setForm({ ...form, email_frame_user: e.target.value } as Settings)}
            />
            <div className="row">
              <input
                className="input"
                type="password"
                placeholder="App Password"
                value={(form as Record<string, string>).email_frame_pass || ''}
                onChange={(e) => setForm({ ...form, email_frame_pass: e.target.value } as Settings)}
              />
              <input
                className="input"
                placeholder="IMAP Host (imap.gmail.com)"
                value={(form as Record<string, string>).email_frame_host || 'imap.gmail.com'}
                onChange={(e) => setForm({ ...form, email_frame_host: e.target.value } as Settings)}
              />
            </div>
            <div className="row">
              <button
                className="btn"
                onClick={async () => {
                  const f = form as Record<string, string>;
                  await saveSettings({
                    email_frame_user: f.email_frame_user || '',
                    email_frame_pass: f.email_frame_pass || '',
                    email_frame_host: f.email_frame_host || 'imap.gmail.com',
                  } as Partial<Settings>);
                }}
              >
                Save Email Settings
              </button>
              <button
                className="btn"
                onClick={async () => {
                  const res = await api.post<{ ok: boolean; imported: number }>('/api/photos/email-poll', {});
                  alert(`Email sync complete: imported ${res.imported} photo(s).`);
                }}
              >
                Sync Email Now
              </button>
            </div>
          </div>

          <label className="stack" style={{ gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>NAS / Local Videography Folder Path (optional)</span>
            <div className="row">
              <input
                className="input"
                placeholder="e.g. \\NAS\Videography or C:\Videos"
                value={form.nas_video_path || ''}
                onChange={(e) => setForm({ ...form, nas_video_path: e.target.value })}
              />
              <button className="btn" onClick={testNasPath}>
                Test
              </button>
            </div>
            {photoStatus?.videoConfigured && (
              <span
                style={{
                  fontSize: 12,
                  color: photoStatus.videoAccessible ? 'var(--success)' : 'var(--danger)',
                  fontWeight: 600,
                }}
              >
                {photoStatus.videoAccessible
                  ? `✓ Found ${photoStatus.videoCount ?? 0} video clips (.mp4 / .mov / .webm)`
                  : photoStatus.videoError}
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

      {/* Connections Puzzle Bank */}
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title">🧩 Connections Puzzle Bank</h3>
          {bankStats && (
            <span className="badge">
              {bankStats.remainingPuzzles} unique puzzles left ({bankStats.totalGroups.toLocaleString()} groups)
            </span>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55 }}>
          Your puzzle bank uses 1 family group + 3 classic NYT-style groups with red herrings and
          tracks used groups starting Christmas 2026. When 14 or fewer puzzles remain, the Hub will
          keep reminding you here and on the main screen. Regenerating a fresh ~2,200+ group batch
          uses a few API credits — check current AI/API pricing &amp; options at the time before
          running.
        </p>
        {bankStats && bankStats.remainingPuzzles <= 14 && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: 'rgba(200, 149, 46, 0.14)',
              border: '1px solid var(--gold)',
              fontSize: 12.5,
              lineHeight: 1.5,
            }}
          >
            <strong>Reminder:</strong> Only {bankStats.remainingPuzzles} unique puzzle
            {bankStats.remainingPuzzles === 1 ? '' : 's'} left! Regenerating will cost a few API
            credits — check current AI/API pricing &amp; options before clicking Regenerate.
          </div>
        )}
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <button
            className="btn btn-gold"
            onClick={async () => {
              setBankMsg('');
              try {
                const r = await api.post<{ message: string }>('/api/puzzles/connections/generate-bank', {});
                setBankMsg(r.message);
                onRefreshAll();
              } catch (err) {
                setBankMsg(err instanceof Error ? err.message : 'Failed to start generator');
              }
            }}
          >
            <RefreshCw size={15} /> Regenerate Fresh Connections Bank
          </button>
          <button
            className="btn btn-sm"
            onClick={() => {
              loadBankStats();
              onRefreshAll();
            }}
          >
            Refresh Count
          </button>
        </div>
        {bankMsg && <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--gold)' }}>{bankMsg}</div>}
      </div>
    </div>
  );
};
