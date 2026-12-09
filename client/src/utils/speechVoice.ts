import { api } from '../api';

export const VOICE_STORAGE_KEY = 'hub_voice_name';
export const BRITISH_ACCENT_STORAGE_KEY = 'hub_british_accent';

let activeCloudAudio: HTMLAudioElement | null = null;

export function getSavedVoiceName(): string {
  try {
    return localStorage.getItem(VOICE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedVoiceName(name: string): void {
  try {
    if (name) localStorage.setItem(VOICE_STORAGE_KEY, name);
    else localStorage.removeItem(VOICE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getBritishAccent(): boolean {
  try {
    return localStorage.getItem(BRITISH_ACCENT_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setBritishAccent(enabled: boolean): void {
  try {
    localStorage.setItem(BRITISH_ACCENT_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function cancelHubSpeech(): void {
  if (activeCloudAudio) {
    try {
      activeCloudAudio.pause();
      activeCloudAudio.src = '';
    } catch {
      // ignore
    }
    activeCloudAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function pickSpeechVoice(
  voices?: SpeechSynthesisVoice[],
  preferredName?: string
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const list = voices && voices.length > 0 ? voices : window.speechSynthesis.getVoices();
  if (list.length === 0) return null;

  const target = (preferredName ?? getSavedVoiceName()).trim();
  if (target && !target.startsWith('cloud:')) {
    const exact = list.find((v) => v.name === target);
    if (exact) return exact;
    const ci = list.find((v) => v.name.toLowerCase() === target.toLowerCase());
    if (ci) return ci;
  }

  const english = list.filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (getBritishAccent() || target.startsWith('cloud:en-GB')) {
    const uk = english.find((v) => v.lang.toLowerCase() === 'en-gb' || /uk|british/i.test(v.name));
    if (uk) return uk;
  }

  const preferredPatterns = [
    /aria.*natural|jenny.*natural|emma.*natural|ava.*natural/i,
    /natural/i,
    /neural/i,
    /google us english/i,
    /google.*english/i,
    /samantha|karen|moira/i,
  ];
  for (const pat of preferredPatterns) {
    const found = english.find((v) => pat.test(v.name));
    if (found) return found;
  }
  return english[0] || list[0] || null;
}

function speakWithBrowserVoice(
  text: string,
  options: { rate?: number; pitch?: number; cancel?: boolean; voiceName?: string } = {}
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    if (options.cancel !== false) {
      window.speechSynthesis.cancel();
    }
    const spoken = text
      .replace(/\breinsvold's\b/gi, "Rhinesvold's")
      .replace(/\breinsvolds\b/gi, 'Rhinesvolds')
      .replace(/\breinsvold\b/gi, 'Rhinesvold');
    const utter = new SpeechSynthesisUtterance(spoken);
    const chosen = pickSpeechVoice(undefined, options.voiceName);
    if (chosen) utter.voice = chosen;
    utter.rate = options.rate ?? 1.0;
    utter.pitch = options.pitch ?? 1.02;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis errors
  }
}

export async function speakWithHubVoice(
  text: string,
  options: { rate?: number; pitch?: number; cancel?: boolean; voiceName?: string; force?: boolean } = {}
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!options.force && localStorage.getItem('hub_speak_aloud') === 'false') return;
  const clean = text.trim();
  if (!clean) return;

  const chosenVoice = (options.voiceName ?? getSavedVoiceName()).trim();

  if (options.cancel !== false) {
    cancelHubSpeech();
  }

  if (chosenVoice.startsWith('cloud:')) {
    const cloudVoice = chosenVoice.slice('cloud:'.length);
    try {
      const res = await api.post<{ audioContent: string; mimeType?: string }>('/api/assistant/tts', {
        text: clean,
        voiceName: cloudVoice,
        britishAccent: getBritishAccent(),
      });
      if (res?.audioContent) {
        const mime = res.mimeType || 'audio/wav';
        const audio = new Audio(`data:${mime};base64,${res.audioContent}`);
        activeCloudAudio = audio;
        audio.onended = () => {
          if (activeCloudAudio === audio) activeCloudAudio = null;
        };
        await audio.play();
        return;
      }
    } catch {
      // Fall back to browser voice if Cloud TTS fails or is offline
    }
  }

  speakWithBrowserVoice(clean, options);
}
