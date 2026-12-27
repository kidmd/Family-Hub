import React, { useEffect, useState } from 'react';
import { Delete, Lock, X } from 'lucide-react';
import { api } from '../api';

interface Props {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export const PinModal: React.FC<Props> = ({ open, onClose, onUnlocked }) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (open) {
      setDigits('');
      setError('');
      setChecking(false);
    }
  }, [open]);

  if (!open) return null;

  const submitPin = async (pin: string) => {
    setChecking(true);
    setError('');
    try {
      const res = await api.post<{ ok: boolean }>('/api/grandkid/verify-pin', { pin });
      if (res?.ok) {
        setDigits('');
        onUnlocked();
      } else {
        setError('Incorrect PIN — try again.');
        setDigits('');
      }
    } catch {
      setError('Could not verify PIN right now.');
      setDigits('');
    } finally {
      setChecking(false);
    }
  };

  const handleDigit = (d: string) => {
    if (checking || digits.length >= 4) return;
    const next = digits + d;
    setDigits(next);
    setError('');
    if (next.length === 4) {
      submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (checking) return;
    setDigits((prev) => prev.slice(0, -1));
    setError('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal stack"
        style={{ maxWidth: 360, textAlign: 'center', gap: 16 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            <Lock size={18} className="gold-sparkle" /> Unlock Parent Mode
          </h3>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          Enter the 4-digit Parent PIN to exit Grandkid Mode.
        </div>

        {/* PIN Dots */}
        <div className="row" style={{ justifyContent: 'center', gap: 14, padding: '6px 0' }}>
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < digits.length;
            return (
              <div
                key={idx}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  border: '2px solid var(--gold)',
                  background: filled ? 'var(--gold)' : 'transparent',
                  transition: 'background 0.12s ease',
                }}
              />
            );
          })}
        </div>

        {error && (
          <div style={{ color: '#c53030', fontSize: 13, fontWeight: 700, minHeight: 18 }}>{error}</div>
        )}

        {/* Touchscreen Numeric Keypad */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              className="btn"
              disabled={checking}
              onClick={() => handleDigit(d)}
              style={{
                justifyContent: 'center',
                fontSize: 22,
                fontWeight: 700,
                minHeight: 58,
              }}
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            disabled={checking}
            onClick={() => {
              setDigits('');
              setError('');
            }}
            style={{ justifyContent: 'center', fontSize: 14, fontWeight: 700, minHeight: 58 }}
          >
            Clear
          </button>
          <button
            type="button"
            className="btn"
            disabled={checking}
            onClick={() => handleDigit('0')}
            style={{
              justifyContent: 'center',
              fontSize: 22,
              fontWeight: 700,
              minHeight: 58,
            }}
          >
            0
          </button>
          <button
            type="button"
            className="btn"
            disabled={checking}
            onClick={handleBackspace}
            title="Backspace"
            style={{ justifyContent: 'center', minHeight: 58 }}
          >
            <Delete size={20} />
          </button>
        </div>
      </div>
    </div>
  );
};
