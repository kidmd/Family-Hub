import React, { useEffect, useState } from 'react';

const ALPHA_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const NUM_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
  ['.', ',', '?', '!', "'", '#', '+', '='],
];

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'password', 'tel', 'number', '']);

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export const TouchKeyboard: React.FC = () => {
  const [target, setTarget] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [shift, setShift] = useState(false);
  const [numMode, setNumMode] = useState(false);

  useEffect(() => {
    // Only show on desktop/kiosk touchscreens (phones/tablets use their own OS keyboard)
    const isDesktopKiosk = () => window.innerWidth >= 900;

    const handleFocusIn = (e: FocusEvent) => {
      if (!isDesktopKiosk()) return;
      const el = e.target;
      if (el instanceof HTMLTextAreaElement) {
        if (el.readOnly || el.disabled) return;
        setTarget(el);
        setShift(el.value.length === 0);
      } else if (el instanceof HTMLInputElement) {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (!TEXT_INPUT_TYPES.has(type) || el.readOnly || el.disabled) return;
        setTarget(el);
        setShift(el.value.length === 0);
      }
    };

    document.addEventListener('focusin', handleFocusIn);
    return () => document.removeEventListener('focusin', handleFocusIn);
  }, []);

  if (!target) return null;

  const insertChar = (ch: string) => {
    if (!target || !document.body.contains(target)) {
      setTarget(null);
      return;
    }
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    const out = !numMode && shift ? ch.toUpperCase() : ch;
    const next = target.value.slice(0, start) + out + target.value.slice(end);
    setNativeValue(target, next);
    try {
      target.setSelectionRange(start + out.length, start + out.length);
    } catch {
      // number/email inputs may not support selectionRange
    }
    if (shift && !numMode) setShift(false);
  };

  const handleBackspace = () => {
    if (!target || !document.body.contains(target)) {
      setTarget(null);
      return;
    }
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    if (start !== end) {
      const next = target.value.slice(0, start) + target.value.slice(end);
      setNativeValue(target, next);
      try {
        target.setSelectionRange(start, start);
      } catch {
        // ignore
      }
    } else if (start > 0) {
      const next = target.value.slice(0, start - 1) + target.value.slice(end);
      setNativeValue(target, next);
      try {
        target.setSelectionRange(start - 1, start - 1);
      } catch {
        // ignore
      }
    }
  };

  const handleEnter = () => {
    if (!target) return;
    if (target instanceof HTMLTextAreaElement) {
      insertChar('\n');
    } else {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      target.blur();
      setTarget(null);
    }
  };

  const rows = numMode ? NUM_ROWS : ALPHA_ROWS;

  return (
    <div
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 68,
        transform: 'translateX(-50%)',
        zIndex: 450,
        width: 'min(860px, 96vw)',
        background: 'rgba(22, 27, 46, 0.96)',
        border: '1.5px solid rgba(246, 201, 103, 0.65)',
        borderRadius: 16,
        padding: '10px 12px',
        boxShadow: '0 18px 48px rgba(0, 0, 0, 0.55)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        userSelect: 'none',
      }}
    >
      {rows.map((row, rIdx) => (
        <div key={rIdx} style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
          {rIdx === 2 && !numMode && (
            <button
              type="button"
              onClick={() => setShift((s) => !s)}
              style={{
                minWidth: 64,
                height: 44,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.2)',
                background: shift ? '#f4d35e' : 'rgba(255,255,255,0.12)',
                color: shift ? '#1f1c18' : '#fff',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              ⇧ Shift
            </button>
          )}
          {row.map((k) => {
            const label = !numMode && shift ? k.toUpperCase() : k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => insertChar(k)}
                style={{
                  flex: '1 1 0',
                  maxWidth: 68,
                  height: 44,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.16)',
                  background: 'rgba(255,255,255,0.1)',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 16,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            );
          })}
          {rIdx === 2 && (
            <button
              type="button"
              onClick={handleBackspace}
              style={{
                minWidth: 68,
                height: 44,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(220, 38, 38, 0.35)',
                color: '#fff',
                fontWeight: 700,
                fontSize: 16,
                cursor: 'pointer',
              }}
            >
              ⌫
            </button>
          )}
        </div>
      ))}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
        <button
          type="button"
          onClick={() => setNumMode((n) => !n)}
          style={{
            minWidth: 74,
            height: 42,
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.2)',
            background: 'rgba(255,255,255,0.14)',
            color: '#fff',
            fontWeight: 700,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          {numMode ? 'ABC' : '123'}
        </button>
        <button
          type="button"
          onClick={() => insertChar(' ')}
          style={{
            flex: 1,
            maxWidth: 420,
            height: 42,
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.16)',
            background: 'rgba(255,255,255,0.1)',
            color: '#fff',
            fontWeight: 600,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          Space
        </button>
        <button
          type="button"
          onClick={handleEnter}
          style={{
            minWidth: 84,
            height: 42,
            borderRadius: 10,
            border: '1px solid rgba(246, 201, 103, 0.7)',
            background: 'rgba(246, 201, 103, 0.28)',
            color: '#ffe8a3',
            fontWeight: 700,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          {target instanceof HTMLTextAreaElement ? 'Return' : 'Enter'}
        </button>
        <button
          type="button"
          onClick={() => {
            target.blur();
            setTarget(null);
          }}
          style={{
            minWidth: 74,
            height: 42,
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.2)',
            background: 'rgba(255,255,255,0.14)',
            color: '#fff',
            fontWeight: 700,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          Hide ⌨
        </button>
      </div>
    </div>
  );
};
