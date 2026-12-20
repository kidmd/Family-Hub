import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Disc3,
  Home,
  Link2,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  Speaker,
  Square,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface SonosRoom {
  ip: string;
  uuid: string;
  name: string;
  model: string;
  volume: number;
  muted: boolean;
  coordinatorIp: string;
  coordinatorUuid: string;
  groupName: string;
  transportState: string;
  trackTitle: string;
  trackArtist: string;
  trackAlbum: string;
  albumArtUrl: string;
}

interface SonosFavorite {
  id: string;
  title: string;
  uri: string;
  metadata: string;
  albumArtUrl: string;
  serviceLabel: string;
}

interface SpotifyItem {
  id: string;
  kind: 'track' | 'album' | 'playlist';
  title: string;
  subtitle: string;
  uri: string;
  imageUrl: string;
}

type TargetMode = 'everywhere' | string;
type BrowseTab = 'favorites' | 'library' | 'search';

function cleanTrackDisplay(val?: string): string {
  const s = (val || '').trim();
  if (!s) return '';
  if (/^(https?:|x-|aac:|mp3:|hls:|rtsp:|ZPSTR_)/i.test(s)) return '';
  if (/:\/\//.test(s)) return '';
  if (/[?&].*(sid=|flags=|sn=|stationId=|collectionId=|publisherId=|aw_)/i.test(s)) return '';
  if (/\.(mp3|aac|m3u8|pls|flac)(\?|$)/i.test(s)) return '';
  return s;
}

export function SonosView() {
  const [rooms, setRooms] = useState<SonosRoom[]>([]);
  const [favorites, setFavorites] = useState<SonosFavorite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [target, setTarget] = useState<TargetMode>('everywhere');
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'spotify'>('all');
  const [browseTab, setBrowseTab] = useState<BrowseTab>('favorites');
  const [spotifyConnected, setSpotifyConnected] = useState(false);
  const [spotifySearchQuery, setSpotifySearchQuery] = useState('');
  const [spotifySearching, setSpotifySearching] = useState(false);
  const [spotifyResults, setSpotifyResults] = useState<{
    tracks: SpotifyItem[];
    playlists: SpotifyItem[];
    albums: SpotifyItem[];
  } | null>(null);
  const [spotifyLibrary, setSpotifyLibrary] = useState<{
    playlists: SpotifyItem[];
    albums: SpotifyItem[];
    likedTracks: SpotifyItem[];
  } | null>(null);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [localVolumes, setLocalVolumes] = useState<Record<string, number>>({});
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    window.setTimeout(() => {
      setStatusMsg((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const fetchStatus = useCallback(async (forceRefresh = false) => {
    try {
      if (forceRefresh) setRefreshing(true);
      const res = await fetch(`/api/sonos/status${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { rooms: SonosRoom[]; favorites: SonosFavorite[] };
      setRooms(data.rooms || []);
      setFavorites(data.favorites || []);
      setLocalVolumes((prev) => {
        const next = { ...prev };
        for (const r of data.rooms || []) {
          next[r.ip] = r.volume;
        }
        return next;
      });
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load Sonos speakers');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus(false);
    fetch('/api/spotify/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSpotifyConnected(Boolean(d.connected));
      })
      .catch(() => {});
    const id = window.setInterval(() => {
      fetchStatus(false);
    }, 5000);
    return () => window.clearInterval(id);
  }, [fetchStatus]);

  const loadSpotifyLibrary = useCallback(async () => {
    if (!spotifyConnected) return;
    setLoadingLibrary(true);
    try {
      const res = await fetch('/api/spotify/library');
      if (!res.ok) throw new Error('Failed to load Spotify library');
      setSpotifyLibrary(await res.json());
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Spotify library error');
    } finally {
      setLoadingLibrary(false);
    }
  }, [spotifyConnected]);

  useEffect(() => {
    if (browseTab === 'library' && spotifyConnected && !spotifyLibrary) {
      loadSpotifyLibrary();
    }
  }, [browseTab, spotifyConnected, spotifyLibrary, loadSpotifyLibrary]);

  const handleSpotifySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = spotifySearchQuery.trim();
    if (!q) return;
    setSpotifySearching(true);
    try {
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(q)}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Spotify search failed');
      }
      setSpotifyResults(await res.json());
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Spotify search failed');
    } finally {
      setSpotifySearching(false);
    }
  };

  const handlePlaySpotifyItem = async (item: SpotifyItem) => {
    if (!activeRoom) {
      showToast('err', 'No Sonos speaker selected');
      return;
    }
    setBusyKey(`sp-${item.id}`);
    try {
      const coordinatorIp =
        target === 'everywhere' ? rooms[0]?.ip || activeRoom.coordinatorIp : activeRoom.coordinatorIp;
      const roomIps = target === 'everywhere' ? rooms.map((r) => r.ip) : undefined;
      const res = await fetch('/api/sonos/play-spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coordinatorIp,
          spotifyUri: item.uri,
          title: item.title,
          roomIps,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to play Spotify item');
      }
      const targetLabel = target === 'everywhere' ? 'Everywhere' : activeRoom.name;
      showToast('ok', `Playing "${item.title}" on ${targetLabel}`);
      await fetchStatus(false);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not play Spotify item');
    } finally {
      setBusyKey(null);
    }
  };

  const activeRoom = useMemo(() => {
    if (rooms.length === 0) return null;
    if (target !== 'everywhere') {
      const selected = rooms.find((r) => r.ip === target);
      if (selected) {
        return rooms.find((r) => r.ip === selected.coordinatorIp) || selected;
      }
    }
    const playing = rooms.find((r) => r.transportState === 'PLAYING');
    if (playing) {
      return rooms.find((r) => r.ip === playing.coordinatorIp) || playing;
    }
    return rooms.find((r) => r.ip === r.coordinatorIp) || rooms[0];
  }, [rooms, target]);

  const activeGroupMembers = useMemo(() => {
    if (!activeRoom) return [];
    return rooms.filter((r) => r.coordinatorIp === activeRoom.coordinatorIp);
  }, [rooms, activeRoom]);

  const speakerGroups = useMemo(() => {
    const byCoord = new Map<string, SonosRoom[]>();
    for (const r of rooms) {
      const list = byCoord.get(r.coordinatorIp) || [];
      list.push(r);
      byCoord.set(r.coordinatorIp, list);
    }
    return Array.from(byCoord.entries())
      .map(([coordinatorIp, members]) => {
        const sorted = [...members].sort((a, b) => {
          if (a.ip === coordinatorIp) return -1;
          if (b.ip === coordinatorIp) return 1;
          return a.name.localeCompare(b.name);
        });
        const coord = sorted[0];
        return {
          coordinatorIp,
          coordinator: coord,
          members: sorted,
        };
      })
      .sort((a, b) => {
        // Playing groups first, then multi-room groups, then alphabetical
        const aPlaying = a.coordinator.transportState === 'PLAYING' ? 0 : 1;
        const bPlaying = b.coordinator.transportState === 'PLAYING' ? 0 : 1;
        if (aPlaying !== bPlaying) return aPlaying - bPlaying;
        if (a.members.length !== b.members.length) return b.members.length - a.members.length;
        return a.coordinator.name.localeCompare(b.coordinator.name);
      });
  }, [rooms]);

  const isPlaying = activeRoom?.transportState === 'PLAYING';

  const filteredFavorites = useMemo(() => {
    return favorites.filter((f) => {
      if (serviceFilter === 'spotify' && !f.serviceLabel.toLowerCase().includes('spotify')) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          f.title.toLowerCase().includes(q) ||
          f.serviceLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [favorites, serviceFilter, searchQuery]);

  const handleTransport = async (
    action: 'play' | 'pause' | 'stop' | 'next' | 'previous',
    targetIp?: string
  ) => {
    const ip = targetIp || activeRoom?.coordinatorIp;
    if (!ip) return;
    setBusyKey(`transport-${action}-${ip}`);
    try {
      const res = await fetch('/api/sonos/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip, action }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Command failed');
      }
      await fetchStatus(false);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Playback control failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleVolumeCommit = async (ip: string, volume: number) => {
    try {
      const res = await fetch('/api/sonos/volume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip, volume }),
      });
      if (!res.ok) throw new Error('Volume update failed');
      setRooms((prev) => prev.map((r) => (r.ip === ip ? { ...r, volume } : r)));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to change volume');
    }
  };

  const handleToggleMute = async (room: SonosRoom) => {
    const nextMuted = !room.muted;
    setRooms((prev) => prev.map((r) => (r.ip === room.ip ? { ...r, muted: nextMuted } : r)));
    try {
      const res = await fetch('/api/sonos/volume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip: room.ip, muted: nextMuted }),
      });
      if (!res.ok) throw new Error('Mute toggle failed');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to toggle mute');
      fetchStatus(false);
    }
  };

  const handleToggleGroupMember = async (room: SonosRoom) => {
    if (!activeRoom) return;
    const isInActiveGroup = room.coordinatorIp === activeRoom.coordinatorIp;
    setBusyKey(`group-${room.ip}`);
    try {
      if (isInActiveGroup && room.ip !== activeRoom.coordinatorIp) {
        const res = await fetch('/api/sonos/group', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'ungroup', ip: room.ip }),
        });
        if (!res.ok) throw new Error('Ungroup failed');
        showToast('ok', `Removed ${room.name} from group`);
      } else if (!isInActiveGroup) {
        const res = await fetch('/api/sonos/group', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            coordinatorIp: activeRoom.coordinatorIp,
            memberIps: [room.ip],
          }),
        });
        if (!res.ok) throw new Error('Group failed');
        showToast('ok', `Grouped ${room.name} with ${activeRoom.name}`);
      }
      await fetchStatus(false);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Grouping failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUngroupAll = async () => {
    const groupedMembers = rooms.filter((r) => r.ip !== r.coordinatorIp);
    if (groupedMembers.length === 0) {
      showToast('ok', 'All speakers are already ungrouped');
      return;
    }
    setBusyKey('ungroup-all');
    try {
      await Promise.all(
        groupedMembers.map((r) =>
          fetch('/api/sonos/group', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'ungroup', ip: r.ip }),
          })
        )
      );
      showToast('ok', 'Ungrouped all speakers');
      await fetchStatus(false);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Ungroup all failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleGroupAll = async () => {
    if (!activeRoom || rooms.length < 2) return;
    setBusyKey('group-all');
    try {
      const memberIps = rooms
        .filter((r) => r.ip !== activeRoom.coordinatorIp)
        .map((r) => r.ip);
      const res = await fetch('/api/sonos/group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coordinatorIp: activeRoom.coordinatorIp,
          memberIps,
        }),
      });
      if (!res.ok) throw new Error('Failed to group all speakers');
      showToast('ok', 'All speakers grouped together');
      await fetchStatus(false);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to group all speakers');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePlayFavorite = async (fav: SonosFavorite) => {
    if (!activeRoom) {
      showToast('err', 'No Sonos speaker selected');
      return;
    }
    setBusyKey(`fav-${fav.id}`);
    try {
      const coordinatorIp =
        target === 'everywhere' ? rooms[0]?.ip || activeRoom.coordinatorIp : activeRoom.coordinatorIp;
      const roomIps = target === 'everywhere' ? rooms.map((r) => r.ip) : undefined;

      const res = await fetch('/api/sonos/play-favorite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coordinatorIp,
          uri: fav.uri,
          metadata: fav.metadata,
          roomIps,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to start playback');
      }
      const targetLabel = target === 'everywhere' ? 'Everywhere' : activeRoom.name;
      showToast('ok', `Playing "${fav.title}" on ${targetLabel}`);
      await fetchStatus(false);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not play favorite');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '56px 24px' }}>
        <RefreshCw size={30} style={{ color: 'var(--gold)', marginBottom: 10 }} />
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-muted)' }}>
          Scanning network for Sonos speakers...
        </div>
      </div>
    );
  }

  return (
    <div className="stack" style={{ paddingBottom: 28 }}>
      {/* Header Row */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontSize: 28,
              fontWeight: 900,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Music size={24} style={{ color: 'var(--gold)' }} />
            Sonos &amp; Spotify
          </h2>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            Control speakers and stream Spotify favorites anywhere in the house
          </div>
        </div>

        <div className="row" style={{ gap: 10 }}>
          {statusMsg && (
            <span
              className="badge"
              style={{
                background:
                  statusMsg.type === 'ok'
                    ? 'rgba(39, 103, 73, 0.14)'
                    : 'rgba(197, 48, 48, 0.14)',
                color: statusMsg.type === 'ok' ? 'var(--success)' : 'var(--danger)',
                padding: '6px 12px',
              }}
            >
              {statusMsg.text}
            </span>
          )}
          <button
            className="btn btn-sm"
            onClick={() => fetchStatus(true)}
            disabled={refreshing}
          >
            <RefreshCw size={15} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Play-To Target Bar */}
      {rooms.length > 0 && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--text-muted)',
              marginRight: 4,
            }}
          >
            Play To:
          </span>

          <button
            className={`pill ${target === 'everywhere' ? 'active' : ''}`}
            onClick={() => setTarget('everywhere')}
          >
            <Home size={14} />
            Everywhere ({rooms.length})
          </button>

          {rooms.map((room) => {
            const roomPlaying = room.transportState === 'PLAYING';
            return (
              <button
                key={room.ip}
                className={`pill ${target === room.ip ? 'active' : ''}`}
                onClick={() => setTarget(room.ip)}
              >
                <Speaker size={14} />
                <span>{room.name}</span>
                {roomPlaying && (
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: '#2f9e44',
                      display: 'inline-block',
                    }}
                    title="Playing"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {rooms.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <Speaker size={36} style={{ color: 'var(--text-muted)', marginBottom: 8 }} />
          <h3 style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)' }}>
            No Sonos Speakers Found
          </h3>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--text-muted)' }}>
            Make sure your Sonos speakers are powered on and on the same network, then click Refresh.
          </p>
        </div>
      ) : (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          {/* Left Column: Now Playing + Rooms & Volume */}
          <div className="stack">
            {/* Now Playing Card */}
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <Radio size={18} style={{ color: 'var(--gold)' }} />
                  Now Playing
                </h3>
                <div className="row" style={{ gap: 6 }}>
                  <span
                    className="badge"
                    style={{
                      background: isPlaying ? 'rgba(39, 103, 73, 0.14)' : 'var(--surface-alt)',
                      color: isPlaying ? 'var(--success)' : 'var(--text-muted)',
                    }}
                  >
                    {isPlaying
                      ? 'Playing'
                      : activeRoom?.transportState === 'PAUSED_PLAYBACK'
                      ? 'Paused'
                      : 'Ready'}
                  </span>
                  {activeRoom && (
                    <span className="badge">
                      {activeGroupMembers.length > 1
                        ? `${activeRoom.name} + ${activeGroupMembers.length - 1}`
                        : activeRoom.name}
                    </span>
                  )}
                </div>
              </div>

              <div className="row" style={{ gap: 18, alignItems: 'center' }}>
                <div
                  style={{
                    width: 116,
                    height: 116,
                    borderRadius: 18,
                    overflow: 'hidden',
                    flexShrink: 0,
                    background:
                      'linear-gradient(135deg, var(--surface-alt) 0%, var(--gold-soft) 100%)',
                    border: '1.5px solid var(--border)',
                    boxShadow: '0 8px 20px rgba(35, 31, 26, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {activeRoom?.albumArtUrl ? (
                    <img
                      src={activeRoom.albumArtUrl}
                      alt={activeRoom.trackTitle || 'Album art'}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Disc3 size={44} style={{ color: 'var(--gold)' }} />
                  )}
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: 22,
                      fontWeight: 800,
                      lineHeight: 1.25,
                      color: 'var(--text)',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {cleanTrackDisplay(activeRoom?.trackTitle) || 'Nothing playing'}
                  </div>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      marginTop: 5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {cleanTrackDisplay(activeRoom?.trackArtist) ||
                      (cleanTrackDisplay(activeRoom?.trackTitle)
                        ? ''
                        : 'Pick a Spotify playlist or favorite on the right')}
                  </div>
                </div>
              </div>

              <div
                className="row"
                style={{
                  justifyContent: 'center',
                  gap: 14,
                  marginTop: 20,
                  paddingTop: 16,
                  borderTop: '1.5px solid var(--border)',
                }}
              >
                <button
                  className="btn"
                  onClick={() => handleTransport('previous')}
                  disabled={busyKey !== null}
                  title="Previous track"
                  style={{ width: 48, height: 48, padding: 0 }}
                >
                  <SkipBack size={19} />
                </button>
                <button
                  className="btn btn-gold"
                  onClick={() => handleTransport(isPlaying ? 'pause' : 'play')}
                  disabled={busyKey !== null}
                  title={isPlaying ? 'Pause' : 'Play'}
                  style={{ width: 58, height: 58, padding: 0 }}
                >
                  {isPlaying ? (
                    <Pause size={24} fill="currentColor" />
                  ) : (
                    <Play size={24} fill="currentColor" />
                  )}
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => handleTransport('stop')}
                  disabled={busyKey !== null}
                  title="Stop playback"
                  style={{ width: 48, height: 48, padding: 0 }}
                >
                  <Square size={18} fill="currentColor" />
                </button>
                <button
                  className="btn"
                  onClick={() => handleTransport('next')}
                  disabled={busyKey !== null}
                  title="Next track"
                  style={{ width: 48, height: 48, padding: 0 }}
                >
                  <SkipForward size={19} />
                </button>
              </div>
            </div>

            {/* Active Groups & Speakers Card */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">
                    <Speaker size={18} style={{ color: 'var(--gold)' }} />
                    Speaker Groups ({speakerGroups.length})
                  </h3>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    Each group plays independently — click a group to control it
                  </div>
                </div>
                {rooms.length > 1 && (
                  <div className="row" style={{ gap: 8 }}>
                    <button
                      className="btn btn-sm"
                      onClick={handleGroupAll}
                      disabled={busyKey !== null}
                    >
                      Group All
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={handleUngroupAll}
                      disabled={busyKey !== null}
                    >
                      Ungroup All
                    </button>
                  </div>
                )}
              </div>

              <div className="stack" style={{ gap: 12 }}>
                {speakerGroups.map((group) => {
                  const coord = group.coordinator;
                  const groupPlaying = coord.transportState === 'PLAYING';
                  const groupPaused = coord.transportState === 'PAUSED_PLAYBACK';
                  const isGroupSelected =
                    target !== 'everywhere' && group.members.some((m) => m.ip === target);
                  const isMulti = group.members.length > 1;

                  return (
                    <div
                      key={group.coordinatorIp}
                      style={{
                        background: 'var(--surface-alt)',
                        border: isGroupSelected
                          ? '2px solid var(--gold)'
                          : '1.5px solid var(--border)',
                        borderRadius: 16,
                        padding: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {/* Group Listening Header */}
                      <div
                        className="row"
                        style={{
                          justifyContent: 'space-between',
                          gap: 10,
                          paddingBottom: 10,
                          borderBottom: '1px solid var(--border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setTarget(group.coordinatorIp)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            flex: 1,
                            minWidth: 0,
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                          title="Click to select this group"
                        >
                          <div
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 10,
                              overflow: 'hidden',
                              flexShrink: 0,
                              background: 'var(--surface)',
                              border: '1px solid var(--border)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {coord.albumArtUrl ? (
                              <img
                                src={coord.albumArtUrl}
                                alt={coord.trackTitle || coord.name}
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                              />
                            ) : (
                              <Disc3 size={20} style={{ color: 'var(--gold)' }} />
                            )}
                          </div>

                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--text)' }}>
                                {isMulti
                                  ? `${coord.name} + ${group.members.length - 1}`
                                  : coord.name}
                              </span>
                              <span
                                className="badge"
                                style={{
                                  fontSize: 10,
                                  padding: '2px 7px',
                                  background: groupPlaying
                                    ? 'rgba(39, 103, 73, 0.14)'
                                    : 'var(--surface)',
                                  color: groupPlaying ? 'var(--success)' : 'var(--text-muted)',
                                }}
                              >
                                {groupPlaying ? 'Playing' : groupPaused ? 'Paused' : 'Idle'}
                              </span>
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: 'var(--text-muted)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                marginTop: 2,
                              }}
                            >
                              {coord.trackTitle
                                ? `${coord.trackTitle}${coord.trackArtist ? ` · ${coord.trackArtist}` : ''}`
                                : 'Nothing playing'}
                            </div>
                          </div>
                        </button>

                        {/* Group Transport Quick Actions */}
                        <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                          {(groupPlaying || groupPaused || coord.trackTitle) && (
                            <button
                              className="btn btn-sm"
                              onClick={() =>
                                handleTransport(groupPlaying ? 'pause' : 'play', group.coordinatorIp)
                              }
                              disabled={busyKey !== null}
                              title={groupPlaying ? 'Pause group' : 'Play group'}
                              style={{ minHeight: 32, width: 34, padding: 0 }}
                            >
                              {groupPlaying ? (
                                <Pause size={14} fill="currentColor" />
                              ) : (
                                <Play size={14} fill="currentColor" />
                              )}
                            </button>
                          )}
                          {(groupPlaying || groupPaused) && (
                            <button
                              className="btn btn-sm btn-danger"
                              onClick={() => handleTransport('stop', group.coordinatorIp)}
                              disabled={busyKey !== null}
                              title="Stop group"
                              style={{ minHeight: 32, width: 34, padding: 0 }}
                            >
                              <Square size={12} fill="currentColor" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Speakers inside this group */}
                      <div className="stack" style={{ gap: 8 }}>
                        {group.members.map((room) => {
                          const vol = localVolumes[room.ip] ?? room.volume;
                          const isInActiveTargetGroup =
                            activeRoom && room.coordinatorIp === activeRoom.coordinatorIp;

                          return (
                            <div
                              key={room.ip}
                              style={{
                                background: 'var(--surface)',
                                border: '1px solid var(--border)',
                                borderRadius: 12,
                                padding: '8px 10px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 6,
                              }}
                            >
                              <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 700, fontSize: 13 }}>{room.name}</span>
                                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                    {room.model}
                                  </span>
                                </div>

                                <div className="row" style={{ gap: 6 }}>
                                  {isMulti && (
                                    <button
                                      className="btn btn-sm"
                                      onClick={async () => {
                                        setBusyKey(`ungroup-${room.ip}`);
                                        try {
                                          const res = await fetch('/api/sonos/group', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ action: 'ungroup', ip: room.ip }),
                                          });
                                          if (!res.ok) throw new Error('Ungroup failed');
                                          showToast('ok', `Separated ${room.name}`);
                                          await fetchStatus(false);
                                        } catch (err) {
                                          showToast(
                                            'err',
                                            err instanceof Error ? err.message : 'Ungroup failed'
                                          );
                                        } finally {
                                          setBusyKey(null);
                                        }
                                      }}
                                      disabled={busyKey !== null}
                                      style={{ minHeight: 28, padding: '0 8px', fontSize: 11 }}
                                      title={`Separate ${room.name} into its own zone`}
                                    >
                                      <Unlink size={11} />
                                      Ungroup
                                    </button>
                                  )}

                                  {activeRoom && !isInActiveTargetGroup && (
                                    <button
                                      className="btn btn-sm"
                                      onClick={() => handleToggleGroupMember(room)}
                                      disabled={busyKey !== null}
                                      style={{ minHeight: 28, padding: '0 8px', fontSize: 11 }}
                                      title={`Join ${activeRoom.name}`}
                                    >
                                      <Link2 size={11} />
                                      Join {activeRoom.name}
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="row" style={{ gap: 10 }}>
                                <button
                                  className="btn btn-sm"
                                  onClick={() => handleToggleMute(room)}
                                  title={room.muted ? 'Unmute' : 'Mute'}
                                  style={{
                                    minHeight: 30,
                                    width: 34,
                                    padding: 0,
                                    color: room.muted ? 'var(--danger)' : 'var(--text)',
                                  }}
                                >
                                  {room.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                                </button>

                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  value={vol}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    setLocalVolumes((prev) => ({ ...prev, [room.ip]: val }));
                                  }}
                                  onMouseUp={(e) =>
                                    handleVolumeCommit(
                                      room.ip,
                                      Number((e.target as HTMLInputElement).value)
                                    )
                                  }
                                  onTouchEnd={(e) =>
                                    handleVolumeCommit(
                                      room.ip,
                                      Number((e.target as HTMLInputElement).value)
                                    )
                                  }
                                  style={{
                                    flex: 1,
                                    accentColor: 'var(--gold)',
                                    cursor: 'pointer',
                                    height: 6,
                                  }}
                                />

                                <span
                                  style={{
                                    width: 36,
                                    textAlign: 'right',
                                    fontSize: 12,
                                    fontWeight: 700,
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {vol}%
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Spotify & Sonos Favorites */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h3 className="card-title">
                  <Music size={18} style={{ color: 'var(--gold)' }} />
                  Spotify &amp; Sonos
                </h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Tap any item to play on{' '}
                  <strong>
                    {target === 'everywhere' ? 'Everywhere' : activeRoom?.name || 'selected room'}
                  </strong>
                </div>
              </div>

              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button
                  className={`pill ${browseTab === 'favorites' ? 'active' : ''}`}
                  onClick={() => setBrowseTab('favorites')}
                  style={{ padding: '5px 12px', fontSize: 12 }}
                >
                  Sonos Favorites ({favorites.length})
                </button>
                <button
                  className={`pill ${browseTab === 'library' ? 'active' : ''}`}
                  onClick={() => setBrowseTab('library')}
                  style={{ padding: '5px 12px', fontSize: 12 }}
                >
                  My Library
                </button>
                <button
                  className={`pill ${browseTab === 'search' ? 'active' : ''}`}
                  onClick={() => setBrowseTab('search')}
                  style={{ padding: '5px 12px', fontSize: 12 }}
                >
                  <Search size={12} /> Search Spotify
                </button>
              </div>
            </div>

            {browseTab === 'favorites' && (
              <>
                <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
                    <Search
                      size={16}
                      style={{
                        position: 'absolute',
                        left: 14,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--text-muted)',
                      }}
                    />
                    <input
                      type="text"
                      className="input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter favorites, playlists, stations..."
                      style={{ paddingLeft: 40 }}
                    />
                  </div>
                  <button
                    className={`pill ${serviceFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setServiceFilter('all')}
                    style={{ padding: '6px 12px', fontSize: 12 }}
                  >
                    All
                  </button>
                  <button
                    className={`pill ${serviceFilter === 'spotify' ? 'active' : ''}`}
                    onClick={() => setServiceFilter('spotify')}
                    style={{ padding: '6px 12px', fontSize: 12 }}
                  >
                    Spotify
                  </button>
                </div>

                {filteredFavorites.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '42px 16px', color: 'var(--text-muted)' }}>
                    <Music size={32} style={{ opacity: 0.5, marginBottom: 8 }} />
                    <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
                      {favorites.length === 0
                        ? 'No Sonos Favorites found yet'
                        : 'No favorites match your search'}
                    </div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      Save any Spotify playlist or radio station to <strong>Sonos Favorites</strong> in
                      the Sonos app, or connect Spotify in Settings to search everything directly.
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                      gap: 10,
                      maxHeight: 540,
                      overflowY: 'auto',
                      paddingRight: 2,
                    }}
                  >
                    {filteredFavorites.map((fav) => {
                      const isSpotify = fav.serviceLabel.toLowerCase().includes('spotify');
                      const isStarting = busyKey === `fav-${fav.id}`;

                      return (
                        <button
                          key={fav.id}
                          onClick={() => handlePlayFavorite(fav)}
                          disabled={busyKey !== null}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: 10,
                            borderRadius: 14,
                            border: '1.5px solid var(--border)',
                            background: 'var(--surface-alt)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            transition: 'transform 0.15s, border-color 0.15s',
                          }}
                        >
                          <div
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: 10,
                              overflow: 'hidden',
                              flexShrink: 0,
                              background: 'var(--surface)',
                              border: '1px solid var(--border)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {fav.albumArtUrl ? (
                              <img
                                src={fav.albumArtUrl}
                                alt={fav.title}
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                              />
                            ) : isStarting ? (
                              <RefreshCw size={18} style={{ color: 'var(--gold)' }} />
                            ) : (
                              <Play size={18} style={{ color: 'var(--gold)' }} fill="currentColor" />
                            )}
                          </div>

                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontSize: 14,
                                fontWeight: 700,
                                color: 'var(--text)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {fav.title}
                            </div>
                            <span
                              className="badge"
                              style={{
                                marginTop: 4,
                                fontSize: 10,
                                padding: '2px 8px',
                                background: isSpotify
                                  ? 'rgba(39, 103, 73, 0.14)'
                                  : 'var(--gold-soft)',
                                color: isSpotify ? 'var(--success)' : 'var(--text)',
                              }}
                            >
                              {fav.serviceLabel}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {browseTab === 'library' && (
              !spotifyConnected ? (
                <div style={{ textAlign: 'center', padding: '42px 16px', color: 'var(--text-muted)' }}>
                  <Music size={34} style={{ color: 'var(--gold)', marginBottom: 8 }} />
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
                    Connect Spotify in Settings
                  </div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    Go to <strong>Settings → Spotify Direct Search &amp; Library</strong> to link your
                    Spotify account and browse all your playlists, albums, and liked songs here.
                  </div>
                </div>
              ) : loadingLibrary ? (
                <div style={{ textAlign: 'center', padding: '42px 16px', color: 'var(--text-muted)' }}>
                  <RefreshCw size={26} style={{ color: 'var(--gold)', marginBottom: 8 }} />
                  <div>Loading your Spotify library...</div>
                </div>
              ) : (
                <div className="stack" style={{ maxHeight: 560, overflowY: 'auto', gap: 16 }}>
                  {[
                    { heading: 'Your Playlists', items: spotifyLibrary?.playlists || [] },
                    { heading: 'Saved Albums', items: spotifyLibrary?.albums || [] },
                    { heading: 'Liked Songs', items: spotifyLibrary?.likedTracks || [] },
                  ].map((section) =>
                    section.items.length > 0 ? (
                      <div key={section.heading}>
                        <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 8 }}>
                          {section.heading} ({section.items.length})
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
                          {section.items.map((item) => (
                            <button
                              key={`${item.kind}-${item.id}`}
                              onClick={() => handlePlaySpotifyItem(item)}
                              disabled={busyKey !== null}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                padding: 8,
                                borderRadius: 12,
                                border: '1.5px solid var(--border)',
                                background: 'var(--surface-alt)',
                                textAlign: 'left',
                                cursor: 'pointer',
                              }}
                            >
                              <div style={{ width: 46, height: 46, borderRadius: 8, overflow: 'hidden', flexShrink: 0, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                {item.imageUrl ? (
                                  <img src={item.imageUrl} alt={item.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                ) : (
                                  <Play size={16} style={{ color: 'var(--gold)' }} fill="currentColor" />
                                )}
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {item.title}
                                </div>
                                <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {item.subtitle}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null
                  )}
                </div>
              )
            )}

            {browseTab === 'search' && (
              !spotifyConnected ? (
                <div style={{ textAlign: 'center', padding: '42px 16px', color: 'var(--text-muted)' }}>
                  <Search size={34} style={{ color: 'var(--gold)', marginBottom: 8 }} />
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
                    Connect Spotify in Settings
                  </div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    Go to <strong>Settings → Spotify Direct Search &amp; Library</strong> to search
                    any song, artist, album, or playlist on Spotify!
                  </div>
                </div>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  <form onSubmit={handleSpotifySearch} className="row" style={{ gap: 8 }}>
                    <div style={{ position: 'relative', flex: 1 }}>
                      <Search
                        size={16}
                        style={{
                          position: 'absolute',
                          left: 14,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-muted)',
                        }}
                      />
                      <input
                        type="text"
                        className="input"
                        value={spotifySearchQuery}
                        onChange={(e) => setSpotifySearchQuery(e.target.value)}
                        placeholder="Search any song, artist, album, or playlist on Spotify..."
                        style={{ paddingLeft: 40 }}
                      />
                    </div>
                    <button type="submit" className="btn btn-gold" disabled={spotifySearching}>
                      {spotifySearching ? 'Searching...' : 'Search'}
                    </button>
                  </form>

                  {spotifyResults && (
                    <div className="stack" style={{ maxHeight: 500, overflowY: 'auto', gap: 14 }}>
                      {[
                        { heading: 'Songs', items: spotifyResults.tracks },
                        { heading: 'Playlists', items: spotifyResults.playlists },
                        { heading: 'Albums', items: spotifyResults.albums },
                      ].map((section) =>
                        section.items.length > 0 ? (
                          <div key={section.heading}>
                            <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 8 }}>
                              {section.heading}
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
                              {section.items.map((item) => (
                                <button
                                  key={`${item.kind}-${item.id}`}
                                  onClick={() => handlePlaySpotifyItem(item)}
                                  disabled={busyKey !== null}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 10,
                                    padding: 8,
                                    borderRadius: 12,
                                    border: '1.5px solid var(--border)',
                                    background: 'var(--surface-alt)',
                                    textAlign: 'left',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <div style={{ width: 46, height: 46, borderRadius: 8, overflow: 'hidden', flexShrink: 0, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {item.imageUrl ? (
                                      <img src={item.imageUrl} alt={item.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                    ) : (
                                      <Play size={16} style={{ color: 'var(--gold)' }} fill="currentColor" />
                                    )}
                                  </div>
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {item.title}
                                    </div>
                                    <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {item.subtitle}
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null
                      )}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
