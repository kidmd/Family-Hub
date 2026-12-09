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

type TargetMode = 'everywhere' | string; // 'everywhere' or room ip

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
          if (next[r.ip] === undefined) next[r.ip] = r.volume;
          else next[r.ip] = r.volume;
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

  // Pick the active coordinator IP for transport & display
  const activeRoom = useMemo(() => {
    if (rooms.length === 0) return null;
    if (target !== 'everywhere') {
      const selected = rooms.find((r) => r.ip === target);
      if (selected) {
        return rooms.find((r) => r.ip === selected.coordinatorIp) || selected;
      }
    }
    // In 'everywhere' mode, prefer a currently playing coordinator, otherwise first room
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

  const handleTransport = async (action: 'play' | 'pause' | 'next' | 'previous') => {
    if (!activeRoom) return;
    setBusyKey(`transport-${action}`);
    try {
      const res = await fetch('/api/sonos/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip: activeRoom.coordinatorIp, action }),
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
      <div className="flex flex-col items-center justify-center h-96 gap-3 text-slate-400">
        <RefreshCw className="animate-spin text-emerald-400" size={32} />
        <p className="text-sm font-medium">Scanning network for Sonos speakers...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
              <Music size={22} />
            </span>
            Sonos &amp; Spotify
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Control speakers and stream Spotify favorites anywhere in the house
          </p>
        </div>

        <div className="flex items-center gap-2">
          {statusMsg && (
            <div
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
          <button
            onClick={() => fetchStatus(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 text-sm font-medium border border-slate-700/60 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Target Room Selector Bar */}
      {rooms.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-slate-900/60 border border-slate-800/80 rounded-2xl p-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-2">
            Play To:
          </span>
          <button
            onClick={() => setTarget('everywhere')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
              target === 'everywhere'
                ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700/80'
            }`}
          >
            <Home size={16} />
            Everywhere ({rooms.length})
          </button>

          {rooms.map((room) => {
            const isSelected = target === room.ip;
            const roomPlaying = room.transportState === 'PLAYING';
            return (
              <button
                key={room.ip}
                onClick={() => setTarget(room.ip)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                  isSelected
                    ? 'bg-sky-500 text-slate-950 font-semibold shadow-lg shadow-sky-500/20'
                    : 'bg-slate-800/70 text-slate-200 hover:bg-slate-700/80'
                }`}
              >
                <Speaker size={15} />
                <span>{room.name}</span>
                {roomPlaying && (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isSelected ? 'bg-slate-950 animate-pulse' : 'bg-emerald-400 animate-pulse'
                    }`}
                    title="Playing"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {rooms.length === 0 ? (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
          <Speaker size={40} className="mx-auto text-slate-500" />
          <h2 className="text-lg font-semibold text-white">No Sonos Speakers Found</h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Make sure your Sonos speakers are powered on and connected to the same local network, then click Refresh.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Now Playing + Room Volumes & Grouping */}
          <div className="lg:col-span-5 space-y-5">
            {/* Now Playing Card */}
            <div className="bg-gradient-to-br from-slate-900/90 to-slate-900/60 border border-slate-800/90 rounded-2xl p-5 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Radio size={14} />
                  {isPlaying ? 'Now Playing' : 'Ready'}
                </span>
                {activeRoom && (
                  <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700/60">
                    {activeGroupMembers.length > 1
                      ? `${activeRoom.name} + ${activeGroupMembers.length - 1}`
                      : activeRoom.name}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-4">
                <div className="w-24 h-24 rounded-2xl overflow-hidden bg-slate-800 flex-shrink-0 border border-slate-700/60 flex items-center justify-center shadow-md">
                  {activeRoom?.albumArtUrl ? (
                    <img
                      src={activeRoom.albumArtUrl}
                      alt={activeRoom.trackTitle || 'Album art'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Disc3
                      size={40}
                      className={`text-slate-500 ${isPlaying ? 'animate-spin' : ''}`}
                      style={isPlaying ? { animationDuration: '6s' } : undefined}
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold text-white truncate">
                    {activeRoom?.trackTitle || 'Nothing playing'}
                  </h2>
                  <p className="text-sm text-slate-300 truncate mt-0.5">
                    {activeRoom?.trackArtist || 'Pick a playlist or station on the right'}
                  </p>
                  {activeRoom?.trackAlbum && (
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {activeRoom.trackAlbum}
                    </p>
                  )}
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex items-center justify-center gap-4 mt-5 pt-4 border-t border-slate-800/80">
                <button
                  onClick={() => handleTransport('previous')}
                  disabled={busyKey !== null}
                  className="p-3 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition cursor-pointer disabled:opacity-50"
                  title="Previous track"
                >
                  <SkipBack size={20} />
                </button>
                <button
                  onClick={() => handleTransport(isPlaying ? 'pause' : 'play')}
                  disabled={busyKey !== null}
                  className="p-4 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25 transition cursor-pointer disabled:opacity-50"
                  title={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
                </button>
                <button
                  onClick={() => handleTransport('next')}
                  disabled={busyKey !== null}
                  className="p-3 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition cursor-pointer disabled:opacity-50"
                  title="Next track"
                >
                  <SkipForward size={20} />
                </button>
              </div>
            </div>

            {/* Speakers & Volume Controls */}
            <div className="bg-slate-900/70 border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                  Rooms &amp; Volume
                </h3>
                {rooms.length > 1 && (
                  <button
                    onClick={handleGroupAll}
                    disabled={busyKey !== null}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-slate-700/60 transition cursor-pointer disabled:opacity-50"
                  >
                    Group All
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {rooms.map((room) => {
                  const vol = localVolumes[room.ip] ?? room.volume;
                  const isInGroup = activeRoom && room.coordinatorIp === activeRoom.coordinatorIp;
                  const isCoord = room.ip === room.coordinatorIp;
                  const groupSize = rooms.filter((r) => r.coordinatorIp === room.coordinatorIp).length;

                  return (
                    <div
                      key={room.ip}
                      className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/50 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white text-sm truncate">
                              {room.name}
                            </span>
                            {room.transportState === 'PLAYING' && (
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                Playing
                              </span>
                            )}
                            {groupSize > 1 && !isCoord && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                                Grouped
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400">{room.model}</p>
                        </div>

                        {activeRoom && room.ip !== activeRoom.coordinatorIp && (
                          <button
                            onClick={() => handleToggleGroupMember(room)}
                            disabled={busyKey !== null}
                            className={`flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border transition cursor-pointer disabled:opacity-50 ${
                              isInGroup
                                ? 'bg-sky-500/15 border-sky-500/30 text-sky-300 hover:bg-rose-500/15 hover:border-rose-500/30 hover:text-rose-300'
                                : 'bg-slate-700/60 border-slate-600/60 text-slate-300 hover:bg-emerald-500/20 hover:border-emerald-500/40 hover:text-emerald-300'
                            }`}
                            title={isInGroup ? 'Ungroup speaker' : `Group with ${activeRoom.name}`}
                          >
                            {isInGroup ? <Unlink size={12} /> : <Link2 size={12} />}
                            {isInGroup ? 'Ungroup' : 'Join'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => handleToggleMute(room)}
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            room.muted
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-slate-700/60 text-slate-300 hover:text-white'
                          }`}
                          title={room.muted ? 'Unmute' : 'Mute'}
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
                          className="flex-1 accent-emerald-400 cursor-pointer h-2 rounded-lg"
                        />

                        <span className="w-9 text-right text-xs font-mono text-slate-300">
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
          <div className="lg:col-span-7 bg-slate-900/70 border border-slate-800/90 rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  Spotify &amp; Sonos Favorites
                </h3>
                <p className="text-xs text-slate-400">
                  Tap any playlist or station to stream to{' '}
                  <span className="text-emerald-400 font-semibold">
                    {target === 'everywhere' ? 'Everywhere' : activeRoom?.name || 'selected room'}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex rounded-xl bg-slate-800/90 p-1 border border-slate-700/60">
                  <button
                    onClick={() => setServiceFilter('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      serviceFilter === 'all'
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All ({favorites.length})
                  </button>
                  <button
                    onClick={() => setServiceFilter('spotify')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      serviceFilter === 'spotify'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Spotify
                  </button>
                </div>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search favorites, playlists, radio stations..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500/60"
              />
            </div>

            {filteredFavorites.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-2">
                <Music size={34} className="text-slate-600" />
                <p className="text-sm font-medium text-slate-300">
                  {favorites.length === 0
                    ? 'No Sonos Favorites found yet'
                    : 'No favorites match your filter'}
                </p>
                <p className="text-xs text-slate-400 max-w-sm">
                  Open the Sonos app on your phone and save any Spotify playlist, album, or radio station to{' '}
                  <span className="text-slate-200 font-medium">Sonos Favorites</span> — it will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredFavorites.map((fav) => {
                  const isSpotify = fav.serviceLabel.toLowerCase().includes('spotify');
                  const isStarting = busyKey === `fav-${fav.id}`;

                  return (
                    <button
                      key={fav.id}
                      onClick={() => handlePlayFavorite(fav)}
                      disabled={busyKey !== null}
                      className="group flex items-center gap-3 p-3 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 hover:border-emerald-500/40 text-left transition cursor-pointer disabled:opacity-60"
                    >
                      <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-900 flex-shrink-0 border border-slate-700/50 flex items-center justify-center relative">
                        {fav.albumArtUrl ? (
                          <img
                            src={fav.albumArtUrl}
                            alt={fav.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Music size={22} className="text-slate-500" />
                        )}
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                          {isStarting ? (
                            <RefreshCw size={18} className="text-emerald-400 animate-spin" />
                          ) : (
                            <Play size={20} className="text-emerald-400" fill="currentColor" />
                          )}
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate group-hover:text-emerald-300 transition">
                          {fav.title}
                        </p>
                        <span
                          className={`inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            isSpotify
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                              : 'bg-slate-700/70 text-slate-300'
                          }`}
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
