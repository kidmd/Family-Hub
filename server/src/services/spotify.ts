import { getSetting, setSetting } from '../db/database.js';

export interface SpotifyItem {
  id: string;
  kind: 'track' | 'album' | 'playlist';
  title: string;
  subtitle: string;
  uri: string;
  imageUrl: string;
}

const SCOPES = [
  'user-read-private',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

function getRedirectUri(reqOrigin?: string): string {
  let base = (reqOrigin || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  base = base.replace(/^http:\/\/localhost\b/i, 'http://127.0.0.1');
  return `${base}/api/spotify/callback`;
}

export function getSpotifyStatus(reqOrigin?: string) {
  const clientId = getSetting('spotify_client_id', '').trim();
  const clientSecret = getSetting('spotify_client_secret', '').trim();
  const refreshToken = getSetting('spotify_refresh_token', '').trim();
  const userName = getSetting('spotify_user_name', '').trim();
  return {
    configured: Boolean(clientId && clientSecret),
    connected: Boolean(clientId && clientSecret && refreshToken),
    userName,
    redirectUri: getRedirectUri(reqOrigin),
  };
}

export function getSpotifyAuthUrl(reqOrigin?: string): string {
  const clientId = getSetting('spotify_client_id', '').trim();
  if (!clientId) throw new Error('Spotify Client ID is not saved in Settings yet.');
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri(reqOrigin),
    scope: SCOPES,
    show_dialog: 'true',
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function handleSpotifyCallback(code: string, reqOrigin?: string): Promise<string> {
  const clientId = getSetting('spotify_client_id', '').trim();
  const clientSecret = getSetting('spotify_client_secret', '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('Spotify Client ID and Secret are not configured.');
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: getRedirectUri(reqOrigin),
  });

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || 'Spotify token exchange failed');
  }

  const expiresAt = Date.now() + Math.max(60, (tokenJson.expires_in || 3600) - 60) * 1000;
  setSetting('spotify_access_token', tokenJson.access_token);
  if (tokenJson.refresh_token) setSetting('spotify_refresh_token', tokenJson.refresh_token);
  setSetting('spotify_token_expires_at', String(expiresAt));

  const meRes = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    signal: AbortSignal.timeout(8000),
  });
  let displayName = 'Spotify Account';
  if (meRes.ok) {
    const me = (await meRes.json()) as { display_name?: string; id?: string };
    displayName = me.display_name || me.id || displayName;
  }
  setSetting('spotify_user_name', displayName);
  return displayName;
}

export function disconnectSpotify(): void {
  setSetting('spotify_access_token', '');
  setSetting('spotify_refresh_token', '');
  setSetting('spotify_token_expires_at', '');
  setSetting('spotify_user_name', '');
}

async function getValidAccessToken(): Promise<string> {
  const clientId = getSetting('spotify_client_id', '').trim();
  const clientSecret = getSetting('spotify_client_secret', '').trim();
  const refreshToken = getSetting('spotify_refresh_token', '').trim();
  const cachedToken = getSetting('spotify_access_token', '').trim();
  const expiresAt = Number(getSetting('spotify_token_expires_at', '0') || '0');

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Spotify is not connected yet. Connect it in Settings.');
  }
  if (cachedToken && Date.now() < expiresAt) {
    return cachedToken;
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });
  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || 'Spotify token refresh failed');
  }
  const nextExp = Date.now() + Math.max(60, (json.expires_in || 3600) - 60) * 1000;
  setSetting('spotify_access_token', json.access_token);
  if (json.refresh_token) setSetting('spotify_refresh_token', json.refresh_token);
  setSetting('spotify_token_expires_at', String(nextExp));
  return json.access_token;
}

export async function searchSpotify(query: string): Promise<{
  tracks: SpotifyItem[];
  playlists: SpotifyItem[];
  albums: SpotifyItem[];
}> {
  const q = query.trim();
  if (!q) return { tracks: [], playlists: [], albums: [] };

  const token = await getValidAccessToken();
  const params = new URLSearchParams({
    q,
    type: 'track,playlist,album',
    limit: '10',
  });
  const res = await fetch(`https://api.spotify.com/v1/search?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Spotify search failed (${res.status}): ${text.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    tracks?: {
      items?: {
        id: string;
        name: string;
        uri: string;
        artists?: { name: string }[];
        album?: { name?: string; images?: { url: string }[] };
      }[];
    };
    playlists?: {
      items?: ({
        id: string;
        name: string;
        uri: string;
        owner?: { display_name?: string };
        tracks?: { total?: number };
        images?: { url: string }[];
      } | null)[];
    };
    albums?: {
      items?: {
        id: string;
        name: string;
        uri: string;
        artists?: { name: string }[];
        images?: { url: string }[];
      }[];
    };
  };

  const tracks: SpotifyItem[] = (data.tracks?.items || []).map((t) => ({
    id: t.id,
    kind: 'track',
    title: t.name,
    subtitle: (t.artists || []).map((a) => a.name).join(', ') || t.album?.name || 'Track',
    uri: t.uri,
    imageUrl: t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || '',
  }));

  const playlists: SpotifyItem[] = (data.playlists?.items || [])
    .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id && p.uri))
    .map((p) => ({
      id: p.id,
      kind: 'playlist',
      title: p.name,
      subtitle: p.owner?.display_name ? `Playlist · ${p.owner.display_name}` : 'Spotify Playlist',
      uri: p.uri,
      imageUrl: p.images?.[0]?.url || '',
    }));

  const albums: SpotifyItem[] = (data.albums?.items || []).map((a) => ({
    id: a.id,
    kind: 'album',
    title: a.name,
    subtitle: (a.artists || []).map((ar) => ar.name).join(', ') || 'Album',
    uri: a.uri,
    imageUrl: a.images?.[1]?.url || a.images?.[0]?.url || '',
  }));

  return { tracks, playlists, albums };
}

export async function getSpotifyLibrary(): Promise<{
  playlists: SpotifyItem[];
  albums: SpotifyItem[];
  likedTracks: SpotifyItem[];
}> {
  const token = await getValidAccessToken();
  const headers = { Authorization: `Bearer ${token}` };

  const [plRes, alRes, trRes] = await Promise.all([
    fetch('https://api.spotify.com/v1/me/playlists?limit=50', { headers, signal: AbortSignal.timeout(10000) }),
    fetch('https://api.spotify.com/v1/me/albums?limit=25', { headers, signal: AbortSignal.timeout(10000) }),
    fetch('https://api.spotify.com/v1/me/tracks?limit=25', { headers, signal: AbortSignal.timeout(10000) }),
  ]);

  const playlists: SpotifyItem[] = [];
  if (plRes.ok) {
    const plData = (await plRes.json()) as {
      items?: ({
        id: string;
        name: string;
        uri: string;
        owner?: { display_name?: string };
        tracks?: { total?: number };
        images?: { url: string }[];
      } | null)[];
    };
    for (const p of plData.items || []) {
      if (!p || !p.id) continue;
      playlists.push({
        id: p.id,
        kind: 'playlist',
        title: p.name,
        subtitle: p.tracks?.total ? `${p.tracks.total} tracks` : 'Playlist',
        uri: p.uri,
        imageUrl: p.images?.[0]?.url || '',
      });
    }
  }

  const albums: SpotifyItem[] = [];
  if (alRes.ok) {
    const alData = (await alRes.json()) as {
      items?: {
        album?: {
          id: string;
          name: string;
          uri: string;
          artists?: { name: string }[];
          images?: { url: string }[];
        };
      }[];
    };
    for (const entry of alData.items || []) {
      const a = entry.album;
      if (!a) continue;
      albums.push({
        id: a.id,
        kind: 'album',
        title: a.name,
        subtitle: (a.artists || []).map((ar) => ar.name).join(', ') || 'Album',
        uri: a.uri,
        imageUrl: a.images?.[1]?.url || a.images?.[0]?.url || '',
      });
    }
  }

  const likedTracks: SpotifyItem[] = [];
  if (trRes.ok) {
    const trData = (await trRes.json()) as {
      items?: {
        track?: {
          id: string;
          name: string;
          uri: string;
          artists?: { name: string }[];
          album?: { images?: { url: string }[] };
        };
      }[];
    };
    for (const entry of trData.items || []) {
      const t = entry.track;
      if (!t) continue;
      likedTracks.push({
        id: t.id,
        kind: 'track',
        title: t.name,
        subtitle: (t.artists || []).map((a) => a.name).join(', ') || 'Liked Song',
        uri: t.uri,
        imageUrl: t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || '',
      });
    }
  }

  return { playlists, albums, likedTracks };
}
