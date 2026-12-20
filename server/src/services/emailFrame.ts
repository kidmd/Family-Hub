import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { db, getSetting } from '../db/database.js';
import { analyzeAndStorePhoto, PhotoMetadataRow } from './photoAnalyzer.js';
import { resolveNasPhotoPath, saveUploadedPhoto } from './photos.js';

const MEDIA_EXT_RE = /\.(jpe?g|png|webp|gif|mp4|mov|webm)$/i;
let pollerTimer: NodeJS.Timeout | null = null;
let polling = false;

export async function pollEmailFrameOnce(onNewPhotos?: () => void): Promise<number> {
  if (polling) return 0;
  const user = getSetting('email_frame_user', '').trim();
  const pass = getSetting('email_frame_pass', '').trim();
  const host = getSetting('email_frame_host', 'imap.gmail.com').trim() || 'imap.gmail.com';
  if (!user || !pass) return 0;

  polling = true;
  let imported = 0;
  const client = new ImapFlow({
    host,
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ seen: false }, { uid: true });
      if (Array.isArray(uids) && uids.length > 0) {
        for (const uid of uids.slice(0, 20)) {
          const msg = await client.fetchOne(uid, { source: true }, { uid: true });
          if (!msg || typeof msg === 'boolean' || !msg.source) continue;
          const parsed = await simpleParser(msg.source);
          const fromAddr = parsed.from?.value?.[0];
          const senderEmail = fromAddr?.address || '';
          const senderName = fromAddr?.name || senderEmail.split('@')[0] || 'Family';
          const caption = (parsed.subject || '').trim();

          for (const att of parsed.attachments || []) {
            const filename = att.filename || 'email-photo.jpg';
            if (!MEDIA_EXT_RE.test(filename) && !att.contentType?.startsWith('image/')) continue;
            const base64 = att.content.toString('base64');
            const saved = await saveUploadedPhoto({ name: filename, base64 });
            const resolved = resolveNasPhotoPath(saved.id);
            if (resolved) {
              await analyzeAndStorePhoto(saved.id, saved.name, resolved, 'Email', {
                senderName,
                senderEmail,
                caption,
              });
            }
            imported++;
          }
          await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
    if (imported > 0 && onNewPhotos) onNewPhotos();
  } catch (err) {
    console.error('[EmailFrame] Poll error:', err);
  } finally {
    polling = false;
  }
  return imported;
}

export function startEmailFramePoller(onNewPhotos?: () => void): void {
  if (pollerTimer) clearInterval(pollerTimer);
  const pollMinutes = Math.max(1, Number(getSetting('email_frame_poll_min', '5')) || 5);
  pollerTimer = setInterval(() => {
    pollEmailFrameOnce(onNewPhotos).catch(() => {});
  }, pollMinutes * 60 * 1000);
}

export async function sendThanksEmail(photoId: string): Promise<{ ok: boolean; error?: string }> {
  const row = db.prepare('SELECT * FROM photo_metadata WHERE id = ?').get(photoId) as unknown as
    | PhotoMetadataRow
    | undefined;
  if (!row?.sender_email) {
    return { ok: false, error: 'No sender email recorded for this photo.' };
  }
  const user = getSetting('email_frame_user', '').trim();
  const pass = getSetting('email_frame_pass', '').trim();
  const smtpHost = getSetting('email_frame_smtp_host', 'smtp.gmail.com').trim() || 'smtp.gmail.com';
  if (!user || !pass) {
    return { ok: false, error: 'Email-to-Frame credentials are not configured in Settings.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    const hubName = getSetting('hub_name', 'Family Hub');
    await transporter.sendMail({
      from: `"${hubName}" <${user}>`,
      to: row.sender_email,
      subject: row.caption ? `Re: ${row.caption} ❤️` : `Thanks for sharing your photo! ❤️`,
      text: `Hi ${row.sender_name || 'there'},\n\nSomeone just tapped ❤️ Send Thanks on your photo on the ${hubName}!\n\nThanks for sharing memories with the family!`,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to send email' };
  }
}
