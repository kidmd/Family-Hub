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

type TargetMode = 'everywhere' | string;

export function SonosView() {
  const [rooms, setRooms] = useState<SonosRoom[]>([]);
  const [favorites, setFavorites] = useState<SonosFavorite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [target, setTarget] = useState<TargetMode>('everywhere');
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'spotify'>('all');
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
    const id = window.setInterval(() => {
      fetchStatus(false);
    }, 5000);
    return () => window.clearInterval(id);
  }, [fetchStatus]);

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
                    {activeRoom?.trackTitle || 'Nothing playing'}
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
                    {activeRoom?.trackArtist || 'Pick a Spotify playlist or favorite on the right'}
                  </div>
                  {activeRoom?.trackAlbum && (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-muted)',
                        opacity: 0.85,
                        marginTop: 3,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeRoom.trackAlbum}
                    </div>
                  )}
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

            {/* Rooms & Volume Card */}
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <Speaker size={18} style={{ color: 'var(--gold)' }} />
                  Rooms &amp; Volume
                </h3>
                {rooms.length > 1 && (
                  <button
                    className="btn btn-sm"
                    onClick={handleGroupAll}
                    disabled={busyKey !== null}
                  >
                    Group All
                  </button>
                )}
              </div>

              <div className="stack" style={{ gap: 10 }}>
                {rooms.map((room) => {
                  const vol = localVolumes[room.ip] ?? room.volume;
                  const isInGroup = activeRoom && room.coordinatorIp === activeRoom.coordinatorIp;
                  const isCoord = room.ip === room.coordinatorIp;
                  const groupSize = rooms.filter((r) => r.coordinatorIp === room.coordinatorIp).length;

                  return (
                    <div
                      key={room.ip}
                      style={{
                        background: 'var(--surface-alt)',
                        border: '1.5px solid var(--border)',
                        borderRadius: 14,
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 800, fontSize: 15 }}>{room.name}</span>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {room.model}
                          </span>
                          {room.transportState === 'PLAYING' && (
                            <span
                              className="badge"
                              style={{
                                background: 'rgba(39, 103, 73, 0.14)',
                                color: 'var(--success)',
                                fontSize: 11,
                              }}
                            >
                              Playing
                            </span>
                          )}
                          {groupSize > 1 && !isCoord && (
                            <span className="badge" style={{ fontSize: 11 }}>
                              Grouped
                            </span>
                          )}
                        </div>

                        <div className="row" style={{ gap: 6 }}>
                          {room.transportState === 'PLAYING' && (
                            <button
                              className="btn btn-sm btn-danger"
                              onClick={() => handleTransport('stop', room.coordinatorIp)}
                              disabled={busyKey !== null}
                              title={`Stop ${room.name}`}
                              style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
                            >
                              <Square size={11} fill="currentColor" />
                              Stop
                            </button>
                          )}
                          {activeRoom && room.ip !== activeRoom.coordinatorIp && (
                            <button
                              className="btn btn-sm"
                              onClick={() => handleToggleGroupMember(room)}
                              disabled={busyKey !== null}
                              style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
                            >
                              {isInGroup ? <Unlink size={12} /> : <Link2 size={12} />}
                              {isInGroup ? 'Ungroup' : 'Join'}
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
                            minHeight: 34,
                            width: 38,
                            padding: 0,
                            color: room.muted ? 'var(--danger)' : 'var(--text)',
                          }}
                        >
                          {room.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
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
                            handleVolumeCommit(room.ip, Number((e.target as HTMLInputElement).value))
                          }
                          onTouchEnd={(e) =>
                            handleVolumeCommit(room.ip, Number((e.target as HTMLInputElement).value))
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
                            width: 38,
                            textAlign: 'right',
                            fontSize: 13,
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
          </div>

          {/* Right Column: Spotify & Sonos Favorites */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h3 className="card-title">
                  <Music size={18} style={{ color: 'var(--gold)' }} />
                  Spotify &amp; Sonos Favorites
                </h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Tap to play on{' '}
                  <strong>
                    {target === 'everywhere' ? 'Everywhere' : activeRoom?.name || 'selected room'}
                  </strong>
                </div>
              </div>

              <div className="row" style={{ gap: 6 }}>
                <button
                  className={`pill ${serviceFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setServiceFilter('all')}
                  style={{ padding: '5px 12px', fontSize: 12 }}
                >
                  All ({favorites.length})
                </button>
                <button
                  className={`pill ${serviceFilter === 'spotify' ? 'active' : ''}`}
                  onClick={() => setServiceFilter('spotify')}
                  style={{ padding: '5px 12px', fontSize: 12 }}
                >
                  Spotify
                </button>
              </div>
            </div>

            <div style={{ position: 'relative', marginBottom: 14 }}>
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
                placeholder="Search favorites, playlists, stations..."
                style={{ paddingLeft: 40 }}
              />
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
                  the Sonos app and it will appear here automatically.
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
          </div>
        </div>
      )}
    </div>
  );
}
