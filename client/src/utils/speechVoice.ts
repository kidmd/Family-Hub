export const VOICE_STORAGE_KEY = 'hub_voice_name';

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

export function pickSpeechVoice(
  voices?: SpeechSynthesisVoice[],
  preferredName?: string
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const list = voices && voices.length > 0 ? voices : window.speechSynthesis.getVoices();
  if (list.length === 0) return null;

  const target = (preferredName ?? getSavedVoiceName()).trim();
  if (target) {
    const exact = list.find((v) => v.name === target);
    if (exact) return exact;
    const ci = list.find((v) => v.name.toLowerCase() === target.toLowerCase());
    if (ci) return ci;
  }

  const english = list.filter((v) => v.lang.toLowerCase().startsWith('en'));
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

export function speakWithHubVoice(
  text: string,
  options: { rate?: number; pitch?: number; cancel?: boolean; voiceName?: string; force?: boolean } = {}
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  if (!options.force && localStorage.getItem('hub_speak_aloud') === 'false') return;
  try {
    if (options.cancel !== false) {
      window.speechSynthesis.cancel();
    }
    const utter = new SpeechSynthesisUtterance(text);
    const chosen = pickSpeechVoice(undefined, options.voiceName);
    if (chosen) utter.voice = chosen;
    utter.rate = options.rate ?? 1.0;
    utter.pitch = options.pitch ?? 1.02;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis errors
  }
}
