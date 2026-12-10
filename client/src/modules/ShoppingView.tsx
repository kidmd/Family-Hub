import React, { useMemo, useRef, useState } from 'react';
import { Check, Mic, MicOff, Plus, ShoppingBag, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api';
import { CustomList } from '../types';

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function guessAisle(itemName: string, fallback: string): string {
  const s = itemName.toLowerCase();
  if (/milk|cheese|butter|yogurt|cream|egg|sour cream|half and half/.test(s)) return 'Dairy';
  if (/apple|banana|berr|strawberr|blueberr|grape|orange|lemon|lime|lettuce|spinach|tomato|onion|potato|carrot|broccoli|avocado|pepper|salad|fruit|veggie|celery|cucumber/.test(s))
    return 'Produce';
  if (/chicken|beef|pork|steak|bacon|sausage|turkey|ham|salmon|shrimp|fish|meat|deli/.test(s)) return 'Meat & Deli';
  if (/bread|bagel|bun|roll|tortilla|muffin|donut|cake|bakery|croissant/.test(s)) return 'Bakery';
  if (/ice cream|frozen|pizza|waffle|nugget|fries/.test(s)) return 'Frozen';
  if (/paper towel|toilet paper|soap|detergent|shampoo|toothpaste|trash bag|foil|ziploc|napkin|cleaner|dish/.test(s))
    return 'Household';
  if (/pasta|rice|cereal|sauce|soup|beans|chips|cracker|coffee|tea|sugar|flour|oil|peanut butter|jelly|snack|oat|granola|salsa/.test(s))
    return 'Pantry';
  return fallback;
}

const GROCERY_CATEGORIES = [
  'Produce',
  'Dairy',
  'Meat & Deli',
  'Bakery',
  'Pantry',
  'Frozen',
  'Household',
  'Other',
];

function getStoreAccent(name: string): { color: string; soft: string } {
  const n = name.toLowerCase();
  if (n.includes('hy-vee') || n.includes('hyvee')) return { color: '#E11D48', soft: 'rgba(225, 29, 72, 0.11)' };
  if (n.includes('target')) return { color: '#EF4444', soft: 'rgba(239, 68, 68, 0.11)' };
  if (n.includes('menards')) return { color: '#16A34A', soft: 'rgba(22, 163, 74, 0.11)' };
  if (n.includes('costco')) return { color: '#005DAA', soft: 'rgba(0, 93, 170, 0.11)' };
  if (n.includes('amazon')) return { color: '#EA580C', soft: 'rgba(234, 88, 12, 0.11)' };
  return { color: '#8B5CF6', soft: 'rgba(139, 92, 246, 0.11)' };
}

interface Props {
  lists: CustomList[];
  isMobile?: boolean;
  onRefresh: () => void;
}

export const ShoppingView: React.FC<Props> = ({ lists, isMobile = false, onRefresh }) => {
  const [activeListId, setActiveListId] = useState<number | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('');
  const [newItemCat, setNewItemCat] = useState('Produce');

  const [addingStore, setAddingStore] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreIcon, setNewStoreIcon] = useState('🛍️');

  // Inline mic dictation state
  const [listening, setListening] = useState(false);
  const listeningRef = useRef(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const spokenRef = useRef('');
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  const activeList = useMemo(() => {
    if (lists.length === 0) return null;
    return lists.find((l) => l.id === activeListId) || lists[0];
  }, [lists, activeListId]);

  const accent = activeList ? getStoreAccent(activeList.name) : { color: '#E11D48', soft: 'rgba(225,29,72,0.1)' };

  const addMultipleItems = async (rawText: string) => {
    if (!activeList || !rawText.trim()) return;
    const parts = rawText
      .split(/,|\band\b/i)
      .map((s) => s.replace(/^(?:add|some|a|an)\s+/i, '').trim())
      .filter(Boolean);

    for (const part of parts) {
      await api.post(`/api/lists/${activeList.id}/items`, {
        name: part,
        quantity: parts.length === 1 ? newItemQty.trim() : '',
        category: activeList.is_grocery ? guessAisle(part, newItemCat) : 'To Buy',
      });
    }
    setNewItemName('');
    setNewItemQty('');
    onRefresh();
  };

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    await addMultipleItems(newItemName);
  };

  const stopDictationAndAdd = () => {
    listeningRef.current = false;
    setListening(false);
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    const text = spokenRef.current.trim();
    spokenRef.current = '';
    if (text) {
      addMultipleItems(text);
    }
  };

  const toggleDictation = () => {
    if (listeningRef.current) {
      stopDictationAndAdd();
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    spokenRef.current = '';
    let finalizedSoFar = '';

    const bumpSilence = () => {
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = setTimeout(() => {
        if (listeningRef.current) stopDictationAndAdd();
      }, 3500);
    };

    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const chunk = e.results[i][0]?.transcript || '';
        if (e.results[i].isFinal) {
          finalizedSoFar += (finalizedSoFar ? ', ' : '') + chunk.trim();
        } else {
          interim += chunk;
        }
      }
      const combined = `${finalizedSoFar}${finalizedSoFar && interim ? ' ' : ''}${interim}`.trim();
      spokenRef.current = combined;
      setNewItemName(combined);
      bumpSilence();
    };

    rec.onerror = (e) => {
      if (e.error === 'no-speech' && listeningRef.current) return;
      listeningRef.current = false;
      setListening(false);
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };

    rec.onend = () => {
      if (listeningRef.current) {
        try {
          rec.start();
        } catch {
          stopDictationAndAdd();
        }
      }
    };

    recRef.current = rec;
    listeningRef.current = true;
    setListening(true);
    rec.start();
  };

  const createStoreList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStoreName.trim()) return;
    const created = await api.post<CustomList>('/api/lists', {
      name: newStoreName.trim(),
      icon: newStoreIcon || '🛍️',
    });
    setNewStoreName('');
    setAddingStore(false);
    setActiveListId(created.id);
    onRefresh();
  };

  return (
    <div className="stack" style={{ height: '100%', paddingBottom: 24 }}>
      {/* Header */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 28, display: 'flex', alignItems: 'center', gap: 10 }}>
            <ShoppingBag size={26} className="gold-sparkle" /> Shopping Lists
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
            Keep every store organized in one tap — meal ingredients flow straight to Hy-Vee!
          </p>
        </div>

        <button className="btn btn-sm" onClick={() => setAddingStore(!addingStore)}>
          <Plus size={16} /> Add Store
        </button>
      </div>

      {/* Add New Store inline card */}
      {addingStore && (
        <form onSubmit={createStoreList} className="card row" style={{ padding: 14, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ width: 58, textAlign: 'center', padding: 4, fontSize: 18 }}
            value={newStoreIcon}
            onChange={(e) => setNewStoreIcon(e.target.value)}
            title="Store icon emoji"
          />
          <input
            className="input"
            style={{ flex: 1, minWidth: 180 }}
            placeholder="Store name (e.g. Costco, Trader Joe's)..."
            value={newStoreName}
            onChange={(e) => setNewStoreName(e.target.value)}
            autoFocus
            required
          />
          <button type="submit" className="btn btn-gold">
            Create Store
          </button>
          <button type="button" className="btn" onClick={() => setAddingStore(false)}>
            Cancel
          </button>
        </form>
      )}

      {/* Store Selector Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.min(Math.max(lists.length, 4), 5)}, minmax(0, 1fr))`,
          gap: isMobile ? 8 : 12,
        }}
      >
        {lists.map((l) => {
          const isSelected = activeList?.id === l.id;
          const st = getStoreAccent(l.name);
          const remaining = l.items.filter((i) => !i.checked).length;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => setActiveListId(l.id)}
              className="store-tab-card"
              title={l.name}
              aria-label={`${l.name} (${remaining} items)`}
              style={{
                borderColor: isSelected ? st.color : 'var(--border)',
                background: isSelected ? st.soft : 'var(--surface)',
                boxShadow: isSelected ? `0 8px 20px ${st.soft}` : 'var(--shadow)',
                ...(isMobile
                  ? {
                      justifyContent: 'center',
                      padding: '10px 4px',
                      position: 'relative',
                      gap: 0,
                    }
                  : {}),
              }}
            >
              <span style={{ fontSize: isMobile ? 26 : 28, lineHeight: 1 }}>{l.icon}</span>
              {isMobile ? (
                remaining > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 4,
                      right: 5,
                      minWidth: 18,
                      height: 18,
                      padding: '0 5px',
                      borderRadius: 999,
                      background: isSelected ? st.color : 'var(--navy)',
                      color: '#ffffff',
                      fontSize: 10,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      lineHeight: 1,
                    }}
                  >
                    {remaining}
                  </span>
                )
              ) : (
                <div style={{ textAlign: 'left', flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text)' }}>{l.name}</div>
                  <div style={{ fontSize: 12, color: isSelected ? st.color : 'var(--text-muted)', fontWeight: 700 }}>
                    {remaining === 0 ? 'All set ✨' : `${remaining} item${remaining === 1 ? '' : 's'}`}
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Store List Panel */}
      {activeList && (
        <div
          className="card stack"
          style={{
            flex: 1,
            borderTop: `5px solid ${accent.color}`,
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div className="row">
              <span style={{ fontSize: 28 }}>{activeList.icon}</span>
              <div>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 22 }}>{activeList.name}</h3>
                {activeList.is_grocery ? (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                    Primary Grocery Store · Organized by Aisle
                  </span>
                ) : null}
              </div>
            </div>

            <div className="row">
              <button
                className="btn btn-sm"
                onClick={async () => {
                  await api.post(`/api/lists/${activeList.id}/clear-checked`);
                  onRefresh();
                }}
              >
                <Sparkles size={14} /> Clear Checked
              </button>
              {!activeList.is_grocery && (
                <button
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    await api.del(`/api/lists/${activeList.id}`);
                    setActiveListId(null);
                    onRefresh();
                  }}
                >
                  <Trash2 size={14} /> Remove Store
                </button>
              )}
            </div>
          </div>

          {/* Quick Add Item Bar */}
          <form onSubmit={addItem} className="row" style={{ flexWrap: 'wrap' }}>
            <div className="row" style={{ flex: 2, minWidth: 220, gap: 8 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder={
                  listening
                    ? `Listening for ${activeList.name} items... (pause 3.5s or tap red mic)`
                    : `Add something to ${activeList.name}...`
                }
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
              />
              {speechSupported && (
                <button
                  type="button"
                  onClick={toggleDictation}
                  className="btn"
                  style={{
                    minWidth: 46,
                    padding: '0 14px',
                    background: listening ? '#e11d48' : 'var(--gold-soft)',
                    color: listening ? '#ffffff' : 'var(--text)',
                    borderColor: listening ? '#e11d48' : 'var(--gold)',
                    boxShadow: listening ? '0 0 0 6px rgba(225, 29, 72, 0.18)' : undefined,
                  }}
                  title={listening ? 'Stop & add dictated items' : `Dictate items straight to ${activeList.name}`}
                >
                  {listening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
              )}
            </div>
            <input
              className="input"
              style={{ width: 120 }}
              placeholder="Qty (opt.)"
              value={newItemQty}
              onChange={(e) => setNewItemQty(e.target.value)}
            />
            {activeList.is_grocery ? (
              <select
                className="select"
                style={{ width: 165 }}
                value={newItemCat}
                onChange={(e) => setNewItemCat(e.target.value)}
              >
                {GROCERY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="submit"
              className="btn"
              style={{ background: accent.color, color: '#fff', borderColor: accent.color }}
            >
              <Plus size={18} /> Add Item
            </button>
          </form>

          {/* Items grouped by aisle/category */}
          {activeList.items.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '44px 20px',
                color: 'var(--text-muted)',
                fontSize: 15,
              }}
            >
              <div style={{ fontSize: 38, marginBottom: 8 }}>{activeList.icon}</div>
              Your <strong>{activeList.name}</strong> list is empty! Type an item above to start adding.
            </div>
          ) : (
            <div className="grid-2" style={{ gap: 14 }}>
              {Array.from(new Set(activeList.items.map((i) => i.category || 'To Buy'))).map((cat) => {
                const catItems = activeList.items.filter((i) => (i.category || 'To Buy') === cat);
                return (
                  <div
                    key={cat}
                    style={{
                      background: 'var(--bg)',
                      borderRadius: 18,
                      padding: 14,
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: accent.color,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        marginBottom: 8,
                      }}
                    >
                      {cat}
                    </div>
                    <div className="stack" style={{ gap: 6 }}>
                      {catItems.map((item) => (
                        <div key={item.id} className="row" style={{ justifyContent: 'space-between' }}>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.put(`/api/list-items/${item.id}`, { checked: !item.checked });
                              onRefresh();
                            }}
                            className="row"
                            style={{
                              border: 'none',
                              background: 'transparent',
                              cursor: 'pointer',
                              padding: '6px 0',
                              flex: 1,
                              textAlign: 'left',
                              opacity: item.checked ? 0.48 : 1,
                            }}
                          >
                            <span
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 9,
                                border: `2px solid ${accent.color}`,
                                background: item.checked ? accent.color : '#fff',
                                color: '#fff',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {item.checked ? <Check size={15} /> : null}
                            </span>
                            <span
                              style={{
                                fontWeight: 700,
                                fontSize: 15,
                                textDecoration: item.checked ? 'line-through' : 'none',
                              }}
                            >
                              {item.name}
                            </span>
                            {item.quantity && <span className="badge">{item.quantity}</span>}
                          </button>
                          <button
                            className="btn btn-sm"
                            style={{ minHeight: 30, padding: '0 8px' }}
                            onClick={async () => {
                              await api.del(`/api/list-items/${item.id}`);
                              onRefresh();
                            }}
                            title="Delete item"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
