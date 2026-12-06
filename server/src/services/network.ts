import os from 'node:os';
import QRCode from 'qrcode';

export function getLocalIpAddresses(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const list of Object.values(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

export async function getCompanionQrInfo(port: number) {
  const ips = getLocalIpAddresses();
  const primaryIp = ips[0] || 'localhost';
  const url = `http://${primaryIp}:${port}`;
  const qrDataUrl = await QRCode.toDataURL(url, {
    width: 260,
    margin: 2,
    color: {
      dark: '#141B38',
      light: '#FFFFFF',
    },
  });
  return { url, ips, qrDataUrl };
}
