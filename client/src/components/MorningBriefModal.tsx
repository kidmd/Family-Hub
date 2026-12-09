import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CloudSun, RefreshCw, Square, Sun, Trophy, UtensilsCrossed, Volume2, X } from 'lucide-react';
import { api } from '../api';
import { cancelHubSpeech, speakWithHubVoice } from '../utils/speechVoice';

interface MorningBriefResponse {
  script: string;
  generatedAt: string;
  summary: {
    weatherLine: string;
    eventsCount: number;
    sportsCount: number;
    dinner: string;
  };
}

interface Props {
  open: boolean;
  onClose: () => void;
}

export const MorningBriefModal: React.FC<Props> = ({ open, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [brief, setBrief] = useState<MorningBriefResponse | null>(null);

  const loadAndSpeak = useCallback(async () => {
    setLoading(true);
    setError('');
    cancelHubSpeech();
    try {
      const data = await api.post<MorningBriefResponse>('/api/assistant/morning-brief', {});
      setBrief(data);
      if (data.script) {
        speakWithHubVoice(data.script, { force: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate morning briefing');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadAndSpeak();
    } else {
      cancelHubSpeech();
    }
  }, [open, loadAndSpeak]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="card-header" style={{ marginBottom: 16 }}>
          <h3 className="card-title">
            <Sun size={20} style={{ color: 'var(--gold)' }} />
            Morning Briefing
          </h3>
          <button
            className="btn btn-sm"
            onClick={() => {
              cancelHubSpeech();
              onClose();
            }}
            style={{ width: 36, minHeight: 36, padding: 0 }}
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)' }}>
            <RefreshCw size={28} style={{ color: 'var(--gold)', marginBottom: 10 }} />
            <div style={{ fontWeight: 700, fontSize: 15 }}>
              Gathering weather, calendar, and sports scores...
            </div>
          </div>
        ) : error ? (
          <div
            style={{
              padding: 16,
              borderRadius: 14,
              background: 'rgba(197, 48, 48, 0.1)',
              color: 'var(--danger)',
              fontWeight: 700,
              fontSize: 14,
            }}
          >
            {error}
          </div>
        ) : brief ? (
          <div className="stack" style={{ gap: 14 }}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="badge">
                <CloudSun size={13} /> Weather
              </span>
              <span className="badge">
                <Calendar size={13} /> {brief.summary.eventsCount} Event
                {brief.summary.eventsCount === 1 ? '' : 's'}
              </span>
              <span className="badge">
                <Trophy size={13} /> {brief.summary.sportsCount} Sports Update
                {brief.summary.sportsCount === 1 ? '' : 's'}
              </span>
              {brief.summary.dinner && (
                <span className="badge">
                  <UtensilsCrossed size={13} /> {brief.summary.dinner}
                </span>
              )}
            </div>

            <div
              style={{
                background: 'var(--surface-alt)',
                border: '1.5px solid var(--border)',
                borderRadius: 16,
                padding: '16px 18px',
                fontSize: 16,
                lineHeight: 1.6,
                fontWeight: 600,
                color: 'var(--text)',
              }}
            >
              {brief.script}
            </div>

            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div className="row" style={{ gap: 8 }}>
                <button
                  className="btn btn-gold"
                  onClick={() => speakWithHubVoice(brief.script, { force: true })}
                >
                  <Volume2 size={16} />
                  Speak Again
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => cancelHubSpeech()}
                >
                  <Square size={14} fill="currentColor" />
                  Stop
                </button>
              </div>

              <button className="btn" onClick={loadAndSpeak}>
                <RefreshCw size={15} />
                Refresh
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
