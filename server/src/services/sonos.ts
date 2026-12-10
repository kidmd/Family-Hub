import net from 'node:net';
import os from 'node:os';

export interface SonosRoom {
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

export interface SonosFavorite {
  id: string;
  title: string;
  uri: string;
  metadata: string;
  albumArtUrl: string;
  serviceLabel: string;
}

interface DiscoveredDevice {
  ip: string;
  uuid: string;
  name: string;
  model: string;
}

let cachedDevices: { devices: DiscoveredDevice[]; expiresAt: number } | null = null;

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractTag(xml: string, tag: string): string {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tag}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tag}>`, 'i');
  const m = xml.match(re);
  return m ? xmlUnescape(m[1].trim()) : '';
}

function resolveArtUrl(raw: string, speakerIp: string): string {
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('/')) return `http://${speakerIp}:1400${raw}`;
  return `http://${speakerIp}:1400/${raw}`;
}

function getLocalSubnets(): string[] {
  const subnets = new Set<string>();
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const addr of list || []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('100.') || addr.address.startsWith('169.254.')) continue;
      const parts = addr.address.split('.');
      if (parts.length === 4) {
        subnets.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
      }
    }
  }
  if (subnets.size === 0) subnets.add('192.168.1');
  return Array.from(subnets);
}

function probePort1400(ip: string, timeoutMs = 450): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => finish(true));
    sock.on('timeout', () => finish(false));
    sock.on('error', () => finish(false));
    sock.connect(1400, ip);
  });
}

async function fetchDeviceDescription(ip: string): Promise<DiscoveredDevice | null> {
  try {
    const res = await fetch(`http://${ip}:1400/xml/device_description.xml`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const xml = await res.text();
    if (!/Sonos/i.test(xml)) return null;
    const name = extractTag(xml, 'roomName') || ip;
    const model = extractTag(xml, 'modelName') || 'Sonos';
    const udn = extractTag(xml, 'UDN');
    const uuid = udn.replace(/^uuid:/i, '');
    if (!uuid) return null;
    return { ip, uuid, name, model };
  } catch {
    return null;
  }
}

export async function discoverSonosDevices(force = false): Promise<DiscoveredDevice[]> {
  if (!force && cachedDevices && Date.now() < cachedDevices.expiresAt && cachedDevices.devices.length > 0) {
    return cachedDevices.devices;
  }

  const subnets = getLocalSubnets();
  const candidateIps: string[] = [];
  for (const sub of subnets) {
    for (let i = 1; i <= 254; i++) {
      candidateIps.push(`${sub}.${i}`);
    }
  }

  const openIps: string[] = [];
  await Promise.all(
    candidateIps.map(async (ip) => {
      if (await probePort1400(ip)) openIps.push(ip);
    })
  );

  const described = await Promise.all(openIps.map(fetchDeviceDescription));
  const devices = described
    .filter((d): d is DiscoveredDevice => d !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  cachedDevices = { devices, expiresAt: Date.now() + 5 * 60 * 1000 };
  return devices;
}

async function soapCall(ip: string, path: string, serviceType: string, action: string, innerBody: string): Promise<string> {
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:${action} xmlns:u="${serviceType}">
      ${innerBody}
    </u:${action}>
  </s:Body>
</s:Envelope>`;

  const res = await fetch(`http://${ip}:1400${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      SOAPACTION: `"${serviceType}#${action}"`,
    },
    body: envelope,
    signal: AbortSignal.timeout(4000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Sonos ${action} failed (${res.status}): ${text.slice(0, 180)}`);
  }
  return text;
}

async function getGroupTopologyMap(seedIp: string): Promise<Map<string, { coordinatorUuid: string; coordinatorIp: string; groupName: string }>> {
  const map = new Map<string, { coordinatorUuid: string; coordinatorIp: string; groupName: string }>();
  try {
    const resp = await soapCall(
      seedIp,
      '/ZoneGroupTopology/Control',
      'urn:schemas-upnp-org:service:ZoneGroupTopology:1',
      'GetZoneGroupState',
      ''
    );
    const stateXml = extractTag(resp, 'ZoneGroupState');
    const groupMatches = [...stateXml.matchAll(/<ZoneGroup\s+Coordinator="([^"]+)"[^>]*>([\s\S]*?)<\/ZoneGroup>/g)];
    for (const gm of groupMatches) {
      const coordUuid = gm[1];
      const membersXml = gm[2];
      const members = [...membersXml.matchAll(/<ZoneGroupMember\s+([^>]+?)\/>/g)].map((m) => {
        const attrs = m[1];
        const uuid = (attrs.match(/UUID="([^"]+)"/) || [])[1] || '';
        const loc = (attrs.match(/Location="http:\/\/([^:\/]+)/) || [])[1] || '';
        const zoneName = (attrs.match(/ZoneName="([^"]+)"/) || [])[1] || '';
        const invisible = /Invisible="1"/.test(attrs);
        return { uuid, ip: loc, zoneName, invisible };
      });
      const coord = members.find((x) => x.uuid === coordUuid) || members[0];
      if (!coord) continue;
      const visibleNames = members.filter((x) => !x.invisible).map((x) => x.zoneName);
      const groupName =
        visibleNames.length > 1 ? `${coord.zoneName} + ${visibleNames.length - 1}` : coord.zoneName;
      for (const mem of members) {
        if (!mem.invisible && mem.uuid) {
          map.set(mem.uuid, {
            coordinatorUuid: coord.uuid,
            coordinatorIp: coord.ip,
            groupName,
          });
        }
      }
    }
  } catch {
    // fallback if topology call fails
  }
  return map;
}

async function getVolumeAndMute(ip: string): Promise<{ volume: number; muted: boolean }> {
  try {
    const [volXml, muteXml] = await Promise.all([
      soapCall(
        ip,
        '/MediaRenderer/RenderingControl/Control',
        'urn:schemas-upnp-org:service:RenderingControl:1',
        'GetVolume',
        '<InstanceID>0</InstanceID><Channel>Master</Channel>'
      ),
      soapCall(
        ip,
        '/MediaRenderer/RenderingControl/Control',
        'urn:schemas-upnp-org:service:RenderingControl:1',
        'GetMute',
        '<InstanceID>0</InstanceID><Channel>Master</Channel>'
      ),
    ]);
    return {
      volume: Number(extractTag(volXml, 'CurrentVolume') || 0),
      muted: extractTag(muteXml, 'CurrentMute') === '1',
    };
  } catch {
    return { volume: 0, muted: false };
  }
}

function cleanSonosText(val: string): string {
  const s = (val || '').trim();
  if (!s) return '';
  if (/^(https?:|x-|aac:|mp3:|hls:|rtsp:|ZPSTR_)/i.test(s)) return '';
  if (/:\/\//.test(s)) return '';
  if (/[?&].*(sid=|flags=|sn=|stationId=|collectionId=|publisherId=|aw_)/i.test(s)) return '';
  if (/\.(mp3|aac|m3u8|pls|flac)(\?|$)/i.test(s)) return '';
  return s;
}

async function getPlaybackInfo(
  coordinatorIp: string,
  favorites: SonosFavorite[] = []
): Promise<{
  transportState: string;
  trackTitle: string;
  trackArtist: string;
  trackAlbum: string;
  albumArtUrl: string;
}> {
  try {
    const [tXml, pXml, mXml] = await Promise.all([
      soapCall(
        coordinatorIp,
        '/MediaRenderer/AVTransport/Control',
        'urn:schemas-upnp-org:service:AVTransport:1',
        'GetTransportInfo',
        '<InstanceID>0</InstanceID>'
      ),
      soapCall(
        coordinatorIp,
        '/MediaRenderer/AVTransport/Control',
        'urn:schemas-upnp-org:service:AVTransport:1',
        'GetPositionInfo',
        '<InstanceID>0</InstanceID>'
      ),
      soapCall(
        coordinatorIp,
        '/MediaRenderer/AVTransport/Control',
        'urn:schemas-upnp-org:service:AVTransport:1',
        'GetMediaInfo',
        '<InstanceID>0</InstanceID>'
      ).catch(() => ''),
    ]);
    const transportState = extractTag(tXml, 'CurrentTransportState') || 'STOPPED';
    const meta = extractTag(pXml, 'TrackMetaData');
    const mediaMeta = extractTag(mXml, 'CurrentURIMetaData');
    const currentUri = extractTag(mXml, 'CurrentURI') || extractTag(pXml, 'TrackURI');

    const rawTitle = cleanSonosText(extractTag(meta, 'title'));
    const streamContent = cleanSonosText(extractTag(meta, 'streamContent'));
    const mediaTitle = cleanSonosText(extractTag(mediaMeta, 'title'));
    const matchedFav = currentUri ? favorites.find((f) => f.uri === currentUri) : undefined;

    const trackTitle = rawTitle || streamContent || mediaTitle || matchedFav?.title || '';

    let trackArtist = cleanSonosText(extractTag(meta, 'creator'));
    if (!trackArtist && mediaTitle && mediaTitle !== trackTitle) {
      trackArtist = mediaTitle;
    } else if (!trackArtist && streamContent && streamContent !== trackTitle) {
      trackArtist = streamContent;
    }

    const trackAlbum = cleanSonosText(extractTag(meta, 'album'));
    const rawArt = extractTag(meta, 'albumArtURI') || extractTag(mediaMeta, 'albumArtURI');
    const albumArtUrl = resolveArtUrl(rawArt, coordinatorIp) || matchedFav?.albumArtUrl || '';

    return {
      transportState,
      trackTitle,
      trackArtist,
      trackAlbum,
      albumArtUrl,
    };
  } catch {
    return {
      transportState: 'STOPPED',
      trackTitle: '',
      trackArtist: '',
      trackAlbum: '',
      albumArtUrl: '',
    };
  }
}

export async function getSonosFavorites(seedIp?: string): Promise<SonosFavorite[]> {
  const devices = await discoverSonosDevices();
  const ip = seedIp || devices[0]?.ip;
  if (!ip) return [];

  try {
    const resp = await soapCall(
      ip,
      '/MediaServer/ContentDirectory/Control',
      'urn:schemas-upnp-org:service:ContentDirectory:1',
      'Browse',
      `<ObjectID>FV:2</ObjectID>
       <BrowseFlag>BrowseDirectChildren</BrowseFlag>
       <Filter>*</Filter>
       <StartingIndex>0</StartingIndex>
       <RequestedCount>50</RequestedCount>
       <SortCriteria></SortCriteria>`
    );
    const didl = extractTag(resp, 'Result');
    const itemMatches = [...didl.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)];
    return itemMatches
      .map((m, idx) => {
        const block = m[1];
        const title = extractTag(block, 'title');
        const uri = extractTag(block, 'res');
        const metadata = extractTag(block, 'resMD');
        const rawArt = extractTag(block, 'albumArtURI');
        const serviceLabel = /spotify/i.test(uri) || /spotify/i.test(metadata)
          ? 'Spotify'
          : /apple/i.test(uri)
          ? 'Apple Music'
          : /sirius/i.test(uri)
          ? 'SiriusXM'
          : /tunein|radio/i.test(uri)
          ? 'Radio'
          : 'Sonos';
        return {
          id: `fav-${idx}`,
          title,
          uri,
          metadata,
          albumArtUrl: resolveArtUrl(rawArt, ip),
          serviceLabel,
        };
      })
      .filter((f) => f.title && f.uri);
  } catch {
    return [];
  }
}

export async function getSonosStatus(forceRefresh = false): Promise<{
  rooms: SonosRoom[];
  favorites: SonosFavorite[];
}> {
  const devices = await discoverSonosDevices(forceRefresh);
  if (devices.length === 0) return { rooms: [], favorites: [] };

  const [topology, favorites] = await Promise.all([
    getGroupTopologyMap(devices[0].ip),
    getSonosFavorites(devices[0].ip),
  ]);

  const uniqueCoordIps = Array.from(
    new Set(
      devices.map((d) => topology.get(d.uuid)?.coordinatorIp || d.ip)
    )
  );

  const playbackByCoord = new Map<string, Awaited<ReturnType<typeof getPlaybackInfo>>>();
  await Promise.all(
    uniqueCoordIps.map(async (cIp) => {
      playbackByCoord.set(cIp, await getPlaybackInfo(cIp, favorites));
    })
  );

  const rooms = await Promise.all(
    devices.map(async (d) => {
      const vol = await getVolumeAndMute(d.ip);
      const group = topology.get(d.uuid);
      const coordinatorIp = group?.coordinatorIp || d.ip;
      const coordinatorUuid = group?.coordinatorUuid || d.uuid;
      const pb = playbackByCoord.get(coordinatorIp) || {
        transportState: 'STOPPED',
        trackTitle: '',
        trackArtist: '',
        trackAlbum: '',
        albumArtUrl: '',
      };
      return {
        ip: d.ip,
        uuid: d.uuid,
        name: d.name,
        model: d.model,
        volume: vol.volume,
        muted: vol.muted,
        coordinatorIp,
        coordinatorUuid,
        groupName: group?.groupName || d.name,
        ...pb,
      };
    })
  );

  return { rooms, favorites };
}

export async function controlTransport(
  ip: string,
  action: 'play' | 'pause' | 'stop' | 'next' | 'previous'
): Promise<void> {
  const devices = await discoverSonosDevices();
  const topology = devices[0] ? await getGroupTopologyMap(devices[0].ip) : new Map();
  const dev = devices.find((d) => d.ip === ip);
  const targetIp = (dev && topology.get(dev.uuid)?.coordinatorIp) || ip;

  const soapAction =
    action === 'play'
      ? 'Play'
      : action === 'pause'
      ? 'Pause'
      : action === 'stop'
      ? 'Stop'
      : action === 'next'
      ? 'Next'
      : 'Previous';
  const extra = action === 'play' ? '<Speed>1</Speed>' : '';
  await soapCall(
    targetIp,
    '/MediaRenderer/AVTransport/Control',
    'urn:schemas-upnp-org:service:AVTransport:1',
    soapAction,
    `<InstanceID>0</InstanceID>${extra}`
  );
}

export async function setRoomVolume(ip: string, opts: { volume?: number; muted?: boolean }): Promise<void> {
  if (opts.volume !== undefined) {
    const v = Math.max(0, Math.min(100, Math.round(opts.volume)));
    await soapCall(
      ip,
      '/MediaRenderer/RenderingControl/Control',
      'urn:schemas-upnp-org:service:RenderingControl:1',
      'SetVolume',
      `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${v}</DesiredVolume>`
    );
  }
  if (opts.muted !== undefined) {
    await soapCall(
      ip,
      '/MediaRenderer/RenderingControl/Control',
      'urn:schemas-upnp-org:service:RenderingControl:1',
      'SetMute',
      `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>${opts.muted ? 1 : 0}</DesiredMute>`
    );
  }
}

export async function ungroupRoom(ip: string): Promise<void> {
  await soapCall(
    ip,
    '/MediaRenderer/AVTransport/Control',
    'urn:schemas-upnp-org:service:AVTransport:1',
    'BecomeCoordinatorOfStandaloneGroup',
    '<InstanceID>0</InstanceID>'
  );
}

export async function groupRooms(coordinatorIp: string, memberIps: string[]): Promise<void> {
  const devices = await discoverSonosDevices();
  const coord = devices.find((d) => d.ip === coordinatorIp);
  if (!coord) throw new Error('Coordinator speaker not found');

  const rinconUri = `x-rincon:${coord.uuid}`;
  await Promise.all(
    memberIps
      .filter((mIp) => mIp !== coordinatorIp)
      .map((mIp) =>
        soapCall(
          mIp,
          '/MediaRenderer/AVTransport/Control',
          'urn:schemas-upnp-org:service:AVTransport:1',
          'SetAVTransportURI',
          `<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(rinconUri)}</CurrentURI><CurrentURIMetaData></CurrentURIMetaData>`
        )
      )
  );
}

export async function playSonosFavorite(opts: {
  coordinatorIp: string;
  uri: string;
  metadata: string;
  roomIps?: string[];
}): Promise<void> {
  const devices = await discoverSonosDevices();
  const targetIps = opts.roomIps && opts.roomIps.length > 0 ? opts.roomIps : [opts.coordinatorIp];

  // Ungroup any speakers not in targetIps that might currently be attached to coordinator, and group targetIps
  if (opts.roomIps && opts.roomIps.length > 0) {
    const others = devices.filter((d) => !targetIps.includes(d.ip));
    await Promise.all(others.map((o) => ungroupRoom(o.ip).catch(() => {})));
    if (targetIps.length > 1) {
      await groupRooms(opts.coordinatorIp, targetIps);
    } else {
      await ungroupRoom(opts.coordinatorIp).catch(() => {});
    }
  }

  const coord = devices.find((d) => d.ip === opts.coordinatorIp);
  const useQueue = /^(x-rincon-cpcontainer:|x-rincon-playlist:|x-sonos-spotify:)/i.test(opts.uri);

  if (useQueue && coord) {
    // Playlists/albums (including Spotify playlists) must be queued and played from x-rincon-queue
    await soapCall(
      opts.coordinatorIp,
      '/MediaRenderer/AVTransport/Control',
      'urn:schemas-upnp-org:service:AVTransport:1',
      'RemoveAllTracksFromQueue',
      '<InstanceID>0</InstanceID>'
    ).catch(() => {});

    await soapCall(
      opts.coordinatorIp,
      '/MediaRenderer/AVTransport/Control',
      'urn:schemas-upnp-org:service:AVTransport:1',
      'AddURIToQueue',
      `<InstanceID>0</InstanceID>
       <EnqueuedURI>${xmlEscape(opts.uri)}</EnqueuedURI>
       <EnqueuedURIMetaData>${xmlEscape(opts.metadata || '')}</EnqueuedURIMetaData>
       <DesiredFirstTrackNumberEnqueued>0</DesiredFirstTrackNumberEnqueued>
       <EnqueueAsNext>1</EnqueueAsNext>`
    );

    await soapCall(
      opts.coordinatorIp,
      '/MediaRenderer/AVTransport/Control',
      'urn:schemas-upnp-org:service:AVTransport:1',
      'SetAVTransportURI',
      `<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(
        `x-rincon-queue:${coord.uuid}#0`
      )}</CurrentURI><CurrentURIMetaData></CurrentURIMetaData>`
    );
  } else {
    await soapCall(
      opts.coordinatorIp,
      '/MediaRenderer/AVTransport/Control',
      'urn:schemas-upnp-org:service:AVTransport:1',
      'SetAVTransportURI',
      `<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(opts.uri)}</CurrentURI><CurrentURIMetaData>${xmlEscape(
        opts.metadata || ''
      )}</CurrentURIMetaData>`
    );
  }

  await soapCall(
    opts.coordinatorIp,
    '/MediaRenderer/AVTransport/Control',
    'urn:schemas-upnp-org:service:AVTransport:1',
    'Play',
    '<InstanceID>0</InstanceID><Speed>1</Speed>'
  );
}

let cachedSpotifySn: string | null = null;

async function detectSpotifySn(seedIp: string): Promise<string> {
  if (cachedSpotifySn) return cachedSpotifySn;
  try {
    const favs = await getSonosFavorites(seedIp);
    for (const f of favs) {
      if (/spotify/i.test(f.uri)) {
        const m = f.uri.match(/[?&]sn=(\d+)/i);
        if (m) {
          cachedSpotifySn = m[1];
          return cachedSpotifySn;
        }
      }
    }
  } catch {
    // ignore
  }
  return '1';
}

export async function playSpotifyUri(opts: {
  coordinatorIp: string;
  spotifyUri: string;
  title?: string;
  roomIps?: string[];
}): Promise<void> {
  const sn = await detectSpotifySn(opts.coordinatorIp);
  const cleanTitle = xmlEscape(opts.title || 'Spotify');
  const m = opts.spotifyUri.match(/^spotify:(track|album|playlist):([A-Za-z0-9]+)$/);
  if (!m) {
    throw new Error(`Unsupported Spotify URI: ${opts.spotifyUri}`);
  }
  const kind = m[1];
  const id = m[2];
  const encodedPath = encodeURIComponent(`spotify:${kind}:${id}`);

  let sonosUri = '';
  let didlId = '';
  let parentId = '';
  let upnpClass = '';

  if (kind === 'track') {
    sonosUri = `x-sonos-spotify:${encodedPath}?sid=12&flags=8224&sn=${sn}`;
    didlId = `00032020${encodedPath}`;
    parentId = '00020000spotify';
    upnpClass = 'object.item.audioItem.musicTrack';
  } else if (kind === 'album') {
    sonosUri = `x-rincon-cpcontainer:1004206c${encodedPath}?sid=12&flags=8300&sn=${sn}`;
    didlId = `1004206c${encodedPath}`;
    parentId = '10052064spotify';
    upnpClass = 'object.container.album.musicAlbum';
  } else {
    sonosUri = `x-rincon-cpcontainer:1006206c${encodedPath}?sid=12&flags=8300&sn=${sn}`;
    didlId = `1006206c${encodedPath}`;
    parentId = '10082064spotify';
    upnpClass = 'object.container.playlistContainer';
  }

  const metadata = `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="${didlId}" parentID="${parentId}" restricted="true"><dc:title>${cleanTitle}</dc:title><upnp:class>${upnpClass}</upnp:class><desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON3079_X_#Svc3079-0-Token</desc></item></DIDL-Lite>`;

  await playSonosFavorite({
    coordinatorIp: opts.coordinatorIp,
    uri: sonosUri,
    metadata,
    roomIps: opts.roomIps,
  });
}
