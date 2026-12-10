import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Mic,
  MicOff,
  ShoppingCart,
  Timer,
  UtensilsCrossed,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { CustomList, Recipe } from '../types';
import { cancelHubSpeech, speakWithHubVoice } from '../utils/speechVoice';

interface Props {
  recipe: Recipe | null;
  lists: CustomList[];
  onClose: () => void;
  onRefresh: () => void;
}

interface DetectedTimer {
  label: string;
  seconds: number;
}

function detectStepTimers(stepText: string, recipeName: string): DetectedTimer[] {
  const found: DetectedTimer[] = [];
  const seen = new Set<number>();
  const regex = /(\d+(?:\.\d+)?)\s*(?:-|to\s+\d+\s*)?(hours?|hrs?|hr|minutes?|mins?|min|seconds?|secs?|sec)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(stepText)) !== null) {
    const val = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    if (!Number.isFinite(val) || val <= 0) continue;
    let seconds = 0;
    let shortLabel = '';
    if (unit.startsWith('h')) {
      seconds = Math.round(val * 3600);
      shortLabel = `${val}h`;
    } else if (unit.startsWith('m')) {
      seconds = Math.round(val * 60);
      shortLabel = `${val}m`;
    } else {
      seconds = Math.round(val);
      shortLabel = `${val}s`;
    }
    if (seconds > 0 && !seen.has(seconds)) {
      seen.add(seconds);
      found.push({
        label: `${recipeName} (${shortLabel})`,
        seconds,
      });
    }
  }
  return found;
}

export const CookingModeModal: React.FC<Props> = ({ recipe, lists, onClose, onRefresh }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [checkedIngs, setCheckedIngs] = useState<Set<number>>(new Set());
  const [autoRead, setAutoRead] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [targetStoreId, setTargetStoreId] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const voiceActiveRef = useRef(false);

  const steps = useMemo(() => {
    if (!recipe) return [];
    if (recipe.steps && recipe.steps.length > 0) return recipe.steps;
    if (recipe.notes?.trim()) {
      const split = recipe.notes
        .split(/\r?\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return split.length > 0 ? split : [recipe.notes.trim()];
    }
    return ['No step-by-step instructions saved yet for this recipe.'];
  }, [recipe]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3200);
  };

  useEffect(() => {
    setStepIdx(0);
    setCheckedIngs(new Set());
    setShowPhoto(false);
    const grocery = lists.find((l) => l.is_grocery) || lists[0];
    if (grocery) setTargetStoreId(grocery.id);
    return () => {
      cancelHubSpeech();
    };
  }, [recipe, lists]);

  useEffect(() => {
    if (recipe && autoRead && steps[stepIdx]) {
      void speakWithHubVoice(`Step ${stepIdx + 1}. ${steps[stepIdx]}`, { force: true });
    }
  }, [stepIdx, autoRead, recipe, steps]);

  const startTimer = useCallback(
    async (t: DetectedTimer) => {
      try {
        await api.post('/api/timers', {
          kind: 'timer',
          label: t.label,
          duration_seconds: t.seconds,
        });
        flash(`⏱️ Started ${t.label} timer!`);
        onRefresh();
      } catch {
        flash('Could not start timer');
      }
    },
    [onRefresh]
  );

  // Hands-free browser voice commands while cooking ("next step", "go back", "repeat", "ingredients", "start timer")
  useEffect(() => {
    voiceActiveRef.current = voiceActive;
    if (!voiceActive || !recipe) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: { isFinal: boolean; [j: number]: { transcript: string } } } }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: { isFinal: boolean; [j: number]: { transcript: string } } } }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      flash('Hands-free browser speech not supported here—use buttons or Hey Jarvis');
      setVoiceActive(false);
      return;
    }

    const rec = new Rec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        const cmd = (e.results[i][0]?.transcript || '').toLowerCase().trim();
        if (!cmd) continue;
        if (/\b(next|forward|continue)\b/.test(cmd)) {
          setStepIdx((prev) => Math.min(steps.length - 1, prev + 1));
        } else if (/\b(previous|back|last step)\b/.test(cmd)) {
          setStepIdx((prev) => Math.max(0, prev - 1));
        } else if (/\b(repeat|read step|read it|again)\b/.test(cmd)) {
          void speakWithHubVoice(`Step ${stepIdx + 1}. ${steps[stepIdx]}`, { force: true });
        } else if (/\bingredients\b/.test(cmd)) {
          const listText = recipe.ingredients
            .map((ing) => `${ing.quantity ? ing.quantity + ' ' : ''}${ing.name}`)
            .join(', ');
          void speakWithHubVoice(
            listText ? `You need: ${listText}` : 'No ingredients listed.',
            { force: true }
          );
        } else if (/\btimer\b/.test(cmd)) {
          const timers = detectStepTimers(steps[stepIdx] || '', recipe.name);
          if (timers[0]) void startTimer(timers[0]);
        } else if (/\b(stop talking|quiet|silence)\b/.test(cmd)) {
          cancelHubSpeech();
        }
      }
    };
    rec.onend = () => {
      if (voiceActiveRef.current) {
        try {
          rec.start();
        } catch {
          // ignore
        }
      }
    };
    try {
      rec.start();
      recognitionRef.current = rec;
    } catch {
      setVoiceActive(false);
    }

    return () => {
      voiceActiveRef.current = false;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    };
  }, [voiceActive, recipe, steps, stepIdx, startTimer]);

  if (!recipe) return null;

  const currentStep = steps[stepIdx] || '';
  const stepTimers = detectStepTimers(currentStep, recipe.name);

  const sendMissingToStore = async () => {
    const storeId = targetStoreId || lists[0]?.id;
    if (!storeId) return;
    const missing = (recipe.ingredients || []).filter((_, idx) => !checkedIngs.has(idx));
    if (missing.length === 0) {
      flash('All ingredients are checked off!');
      return;
    }
    for (const ing of missing) {
      await api.post(`/api/lists/${storeId}/items`, {
        name: ing.name,
        category: ing.category || 'Other',
        quantity: ing.quantity || '',
      });
    }
    const storeName = lists.find((l) => l.id === storeId)?.name || 'shopping list';
    flash(`Added ${missing.length} ingredients to ${storeName}!`);
    onRefresh();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 250,
        background: 'var(--bg)',
        backgroundImage: 'var(--bg-accent)',
        display: 'flex',
        flexDirection: 'column',
        padding: '18px 24px',
        gap: 16,
        overflow: 'hidden',
      }}
    >
      {/* Top Bar */}
      <div
        className="card"
        style={{
          padding: '14px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div className="row" style={{ gap: 12 }}>
          <UtensilsCrossed size={24} style={{ color: 'var(--gold)' }} />
          <div>
            <h1
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: 'clamp(22px, 2.5vw, 32px)',
                fontWeight: 900,
              }}
            >
              {recipe.name}
            </h1>
            {recipe.tags && (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 700 }}>
                {recipe.tags}
              </div>
            )}
          </div>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {toast && (
            <span className="badge" style={{ padding: '7px 14px', fontSize: 13 }}>
              {toast}
            </span>
          )}
          {recipe.photo_filename && (
            <button className="btn" onClick={() => setShowPhoto((v) => !v)}>
              <ImageIcon size={17} />
              {showPhoto ? 'Hide Original Card' : 'View Original Card'}
            </button>
          )}
          <button
            className={`btn ${autoRead ? 'btn-gold' : ''}`}
            onClick={() => setAutoRead((v) => !v)}
            title="Automatically speak each step when you advance"
          >
            <Volume2 size={17} />
            Auto-Read: {autoRead ? 'ON' : 'OFF'}
          </button>
          <button
            className={`btn ${voiceActive ? 'btn-primary' : ''}`}
            onClick={() => setVoiceActive((v) => !v)}
            title='Say "Next step", "Go back", "Repeat", "Ingredients", or "Start timer"'
          >
            {voiceActive ? <Mic size={17} /> : <MicOff size={17} />}
            {voiceActive ? 'Voice: Listening' : 'Hands-Free Voice'}
          </button>
          <button
            className="btn btn-danger"
            onClick={() => {
              cancelHubSpeech();
              setVoiceActive(false);
              onClose();
            }}
          >
            <X size={18} /> Exit
          </button>
        </div>
      </div>

      {/* Main Content Split: Ingredients (Left) + Giant Step View (Right) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: 'minmax(270px, 0.9fr) 1.6fr',
          gap: 18,
        }}
      >
        {/* Ingredients Panel */}
        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            padding: 18,
          }}
        >
          <div className="card-header" style={{ marginBottom: 10 }}>
            <h2 className="card-title" style={{ fontSize: 21 }}>
              Ingredients ({recipe.ingredients?.length || 0})
            </h2>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(recipe.ingredients || []).length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 16 }}>No ingredients listed.</div>
            ) : (
              recipe.ingredients.map((ing, idx) => {
                const done = checkedIngs.has(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setCheckedIngs((prev) => {
                        const next = new Set(prev);
                        if (next.has(idx)) next.delete(idx);
                        else next.add(idx);
                        return next;
                      });
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1.5px solid var(--border)',
                      background: done ? 'var(--surface-alt)' : 'var(--bg)',
                      opacity: done ? 0.55 : 1,
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: 18,
                      fontWeight: 700,
                      textDecoration: done ? 'line-through' : 'none',
                    }}
                  >
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        border: '2px solid var(--gold)',
                        background: done ? 'var(--gold)' : 'transparent',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        color: '#231f1a',
                      }}
                    >
                      {done && <Check size={15} strokeWidth={3} />}
                    </span>
                    <span>
                      {ing.quantity ? <strong>{ing.quantity} </strong> : null}
                      {ing.name}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {(recipe.ingredients?.length || 0) > 0 && lists.length > 0 && (
            <div className="row" style={{ marginTop: 12, paddingTop: 12, borderTop: '1.5px solid var(--border)' }}>
              <select
                className="select"
                value={targetStoreId ?? ''}
                onChange={(e) => setTargetStoreId(Number(e.target.value))}
                style={{ flex: 1 }}
              >
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.icon} {l.name}
                  </option>
                ))}
              </select>
              <button className="btn btn-gold" onClick={sendMissingToStore}>
                <ShoppingCart size={16} /> Add Missing
              </button>
            </div>
          )}
        </div>

        {/* Giant Step-by-Step Stage */}
        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            minHeight: 0,
            padding: '24px 28px',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span className="badge" style={{ fontSize: 15, padding: '6px 14px' }}>
              STEP {stepIdx + 1} OF {steps.length}
            </span>

            <button
              className="btn"
              onClick={() =>
                void speakWithHubVoice(`Step ${stepIdx + 1}. ${currentStep}`, { force: true })
              }
            >
              <Volume2 size={18} /> Read Step Aloud
            </button>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              overflowY: 'auto',
              padding: '18px 0',
              gap: 18,
            }}
          >
            <div
              style={{
                fontSize: 'clamp(26px, 3vw, 38px)',
                fontWeight: 800,
                lineHeight: 1.4,
                color: 'var(--text)',
              }}
            >
              {currentStep}
            </div>

            {stepTimers.length > 0 && (
              <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
                {stepTimers.map((t, i) => (
                  <button
                    key={i}
                    className="btn btn-gold"
                    onClick={() => startTimer(t)}
                    style={{ minHeight: 54, fontSize: 18, padding: '0 22px' }}
                  >
                    <Timer size={20} /> Start {t.label.split('(')[1]?.replace(')', '')} Timer
                  </button>
                ))}
              </div>
            )}

            {voiceActive && (
              <div style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 700 }}>
                🎙️ Voice commands: <em>“Next step”</em> · <em>“Go back”</em> · <em>“Repeat”</em> ·{' '}
                <em>“Ingredients”</em> · <em>“Start timer”</em>
              </div>
            )}
          </div>

          {/* Giant Across-the-Kitchen Step Navigation */}
          <div
            className="row"
            style={{
              justifyContent: 'space-between',
              paddingTop: 16,
              borderTop: '1.5px solid var(--border)',
              gap: 14,
            }}
          >
            <button
              className="btn"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              style={{ minHeight: 60, flex: 1, fontSize: 20, opacity: stepIdx === 0 ? 0.45 : 1 }}
            >
              <ChevronLeft size={24} /> Previous Step
            </button>
            <button
              className="btn btn-primary"
              disabled={stepIdx >= steps.length - 1}
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              style={{
                minHeight: 60,
                flex: 1,
                fontSize: 20,
                opacity: stepIdx >= steps.length - 1 ? 0.45 : 1,
              }}
            >
              Next Step <ChevronRight size={24} />
            </button>
          </div>
        </div>
      </div>

      {/* Original Recipe Card Photo Lightbox */}
      {showPhoto && recipe.photo_filename && (
        <div className="modal-backdrop" onClick={() => setShowPhoto(false)}>
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 820, textAlign: 'center' }}
          >
            <div className="card-header">
              <h3 className="card-title">📸 Original Recipe Card — {recipe.name}</h3>
              <button className="btn btn-sm" onClick={() => setShowPhoto(false)}>
                Close
              </button>
            </div>
            <img
              src={`/api/recipe-photos/${encodeURIComponent(recipe.photo_filename)}`}
              alt={recipe.name}
              style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: 12 }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
