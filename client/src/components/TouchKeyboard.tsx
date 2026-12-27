import React, { useCallback, useEffect, useState } from 'react';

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

function getFieldLabel(el: HTMLInputElement | HTMLTextAreaElement): string {
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;

  if (el.id) {
    const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    const labelText = labelEl?.textContent?.trim();
    if (labelText && labelText.length <= 60) return labelText;
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel) {
    const clone = wrappingLabel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input, textarea, select, button').forEach((n) => n.remove());
    const text = clone.textContent?.trim();
    if (text && text.length <= 60) return text;
  }

  const placeholder = el.getAttribute('placeholder')?.trim();
  if (placeholder) return placeholder;

  const name = el.getAttribute('name')?.trim();
  if (name) return name;

  return el instanceof HTMLTextAreaElement ? 'Text' : 'Input';
}

interface MirrorState {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  label: string;
  placeholder: string;
  isPassword: boolean;
  isMultiline: boolean;
}

function readMirrorState(el: HTMLInputElement | HTMLTextAreaElement): MirrorState {
  const value = el.value ?? '';
  let selectionStart = value.length;
  let selectionEnd = value.length;
  try {
    if (typeof el.selectionStart === 'number') selectionStart = el.selectionStart;
    if (typeof el.selectionEnd === 'number') selectionEnd = el.selectionEnd;
  } catch {
    // Some input types (e.g. number, email) do not expose selectionStart/End
  }
  const type = el instanceof HTMLInputElement ? (el.getAttribute('type') || 'text').toLowerCase() : 'textarea';
  return {
    value,
    selectionStart,
    selectionEnd,
    label: getFieldLabel(el),
    placeholder: el.getAttribute('placeholder') || '',
    isPassword: type === 'password',
    isMultiline: el instanceof HTMLTextAreaElement,
  };
}

export const TouchKeyboard: React.FC = () => {
  const [target, setTarget] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [mirror, setMirror] = useState<MirrorState | null>(null);
  const [shift, setShift] = useState(false);
  const [numMode, setNumMode] = useState(false);

  const syncMirror = useCallback((el: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (!el || !document.body.contains(el)) {
      setTarget(null);
      setMirror(null);
      return;
    }
    setMirror(readMirrorState(el));
  }, []);

  const closeKeyboard = useCallback(() => {
    setTarget((prev) => {
      if (prev && document.activeElement === prev) {
        prev.blur();
      }
      return null;
    });
    setMirror(null);
  }, []);

  useEffect(() => {
    // Only show on desktop/kiosk touchscreens (phones/tablets use their own OS keyboard)
    const isDesktopKiosk = () => window.innerWidth >= 900;

    const handleFocusIn = (e: FocusEvent) => {
      if (!isDesktopKiosk()) return;
      const el = e.target;
      if (el instanceof HTMLTextAreaElement) {
        if (el.readOnly || el.disabled || el.dataset.noTouchKeyboard === 'true') return;
        setTarget(el);
        setMirror(readMirrorState(el));
        setShift(el.value.length === 0);
        setNumMode(false);
      } else if (el instanceof HTMLInputElement) {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (!TEXT_INPUT_TYPES.has(type) || el.readOnly || el.disabled) return;
        setTarget(el);
        setMirror(readMirrorState(el));
        setShift(el.value.length === 0 && type !== 'number' && type !== 'tel' && type !== 'email');
        setNumMode(type === 'number' || type === 'tel');
      }
    };

    const handleFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget;
      // Ignore if focus immediately moves to another editable input (focusin will swap target)
      if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) return;
      // Delay briefly so React state updates / button clicks inside keyboard finish cleanly
      window.setTimeout(() => {
        const active = document.activeElement;
        if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
        setTarget(null);
        setMirror(null);
      }, 0);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeKeyboard();
      }
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeKeyboard]);

  // Keep the preview synced if the user also types on a physical keyboard or clicks inside the field
  useEffect(() => {
    if (!target) return;
    const handleSync = () => syncMirror(target);
    target.addEventListener('input', handleSync);
    target.addEventListener('keyup', handleSync);
    target.addEventListener('click', handleSync);
    target.addEventListener('select', handleSync);
    return () => {
      target.removeEventListener('input', handleSync);
      target.removeEventListener('keyup', handleSync);
      target.removeEventListener('click', handleSync);
      target.removeEventListener('select', handleSync);
    };
  }, [target, syncMirror]);

  if (!target || !mirror) return null;

  const insertChar = (ch: string) => {
    if (!target || !document.body.contains(target)) {
      closeKeyboard();
      return;
    }
    let start = target.value.length;
    let end = target.value.length;
    try {
      start = target.selectionStart ?? target.value.length;
      end = target.selectionEnd ?? target.value.length;
    } catch {
      // fallback to end
    }
    const out = !numMode && shift ? ch.toUpperCase() : ch;
    const next = target.value.slice(0, start) + out + target.value.slice(end);
    setNativeValue(target, next);
    try {
      target.setSelectionRange(start + out.length, start + out.length);
    } catch {
      // number/email inputs may not support selectionRange
    }
    syncMirror(target);
    if (shift && !numMode) setShift(false);
  };

  const handleBackspace = () => {
    if (!target || !document.body.contains(target)) {
      closeKeyboard();
      return;
    }
    let start = target.value.length;
    let end = target.value.length;
    try {
      start = target.selectionStart ?? target.value.length;
      end = target.selectionEnd ?? target.value.length;
    } catch {
      // fallback to end
    }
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
    syncMirror(target);
  };

  const handleClear = () => {
    if (!target || !document.body.contains(target)) {
      closeKeyboard();
      return;
    }
    setNativeValue(target, '');
    try {
      target.setSelectionRange(0, 0);
    } catch {
      // ignore
    }
    setShift(!numMode);
    syncMirror(target);
  };

  const handleEnter = () => {
    if (!target) return;
    if (target instanceof HTMLTextAreaElement) {
      insertChar('\n');
    } else {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      closeKeyboard();
    }
  };

  const displayText = mirror.isPassword ? '•'.repeat(mirror.value.length) : mirror.value;
  const before = displayText.slice(0, mirror.selectionStart);
  const selected = displayText.slice(mirror.selectionStart, mirror.selectionEnd);
  const after = displayText.slice(mirror.selectionEnd);
  const rows = numMode ? NUM_ROWS : ALPHA_ROWS;

  return (
    <>
      {/* Dimmed backdrop behind the keyboard modal; tapping it closes the keyboard */}
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          closeKeyboard();
        }}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(8, 11, 22, 0.55)',
          backdropFilter: 'blur(3px)',
          zIndex: 440,
        }}
      />

      {/* Centered modal dock: live text box above, QWERTY keyboard directly underneath */}
      <div
        role="dialog"
        aria-label={`On-screen keyboard for ${mirror.label}`}
        onMouseDown={(e) => e.preventDefault()}
        style={{
          position: 'fixed',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 450,
          width: 'min(880px, 95vw)',
          maxHeight: '92vh',
          background: 'rgba(20, 25, 42, 0.98)',
          border: '1.5px solid rgba(246, 201, 103, 0.72)',
          borderRadius: 20,
          padding: '14px 16px',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          userSelect: 'none',
        }}
      >
        {/* Header row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: '0.02em',
              color: '#f6c967',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {mirror.label}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {mirror.value.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                style={{
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'rgba(255,255,255,0.1)',
                  color: 'rgba(255,255,255,0.9)',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={closeKeyboard}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 8,
                border: '1px solid rgba(246, 201, 103, 0.75)',
                background: 'rgba(246, 201, 103, 0.25)',
                color: '#ffe8a3',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Done
            </button>
          </div>
        </div>

        {/* Live mirrored text preview box above the keyboard */}
        <div
          style={{
            minHeight: mirror.isMultiline ? 92 : 48,
            maxHeight: mirror.isMultiline ? 160 : 64,
            overflowY: 'auto',
            padding: '10px 14px',
            borderRadius: 12,
            background: 'rgba(10, 14, 26, 0.9)',
            border: '1px solid rgba(246, 201, 103, 0.45)',
            color: '#ffffff',
            fontSize: 18,
            lineHeight: 1.45,
            whiteSpace: mirror.isMultiline ? 'pre-wrap' : 'pre',
            wordBreak: 'break-word',
          }}
        >
          {displayText.length === 0 ? (
            <>
              <span
                style={{
                  display: 'inline-block',
                  width: 2,
                  height: '1.15em',
                  background: '#f6c967',
                  verticalAlign: 'text-bottom',
                  marginRight: 2,
                }}
              />
              <span style={{ color: 'rgba(255,255,255,0.4)' }}>
                {mirror.placeholder || 'Start typing...'}
              </span>
            </>
          ) : (
            <>
              <span>{before}</span>
              {selected ? (
                <span style={{ background: 'rgba(246, 201, 103, 0.35)', borderRadius: 3 }}>
                  {selected}
                </span>
              ) : (
                <span
                  style={{
                    display: 'inline-block',
                    width: 2,
                    height: '1.15em',
                    background: '#f6c967',
                    verticalAlign: 'text-bottom',
                    margin: '0 1px',
                  }}
                />
              )}
              <span>{after}</span>
            </>
          )}
        </div>

        {/* QWERTY / Symbol keys */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {rows.map((row, rIdx) => (
            <div key={rIdx} style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
              {rIdx === 2 && !numMode && (
                <button
                  type="button"
                  onClick={() => setShift((s) => !s)}
                  style={{
                    minWidth: 70,
                    height: 46,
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
                      maxWidth: 72,
                      height: 46,
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.16)',
                      background: 'rgba(255,255,255,0.1)',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: 17,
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
                    minWidth: 72,
                    height: 46,
                    borderRadius: 10,
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(220, 38, 38, 0.35)',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 17,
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
                minWidth: 78,
                height: 44,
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
                maxWidth: 440,
                height: 44,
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
                minWidth: 90,
                height: 44,
                borderRadius: 10,
                border: '1px solid rgba(246, 201, 103, 0.7)',
                background: 'rgba(246, 201, 103, 0.28)',
                color: '#ffe8a3',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              {mirror.isMultiline ? 'Return' : 'Enter'}
            </button>
            <button
              type="button"
              onClick={closeKeyboard}
              style={{
                minWidth: 78,
                height: 44,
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
      </div>
    </>
  );
};
