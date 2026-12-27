import React, { useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Eraser, Pencil, Pin, RotateCcw, Save } from 'lucide-react';
import { api } from '../api';
import { Doodle } from '../types';

const PEN_COLORS = [
  '#141D38',
  '#C9A23F',
  '#DC2626',
  '#2563EB',
  '#059669',
  '#7C3AED',
  '#EC4899',
  '#EA580C',
  '#0891B2',
];

const BRUSH_SIZES = [
  { label: 'Fine', size: 3 },
  { label: 'Medium', size: 7 },
  { label: 'Thick', size: 14 },
  { label: 'Marker', size: 24 },
];

interface Props {
  doodles: Doodle[];
  grandkidMode?: boolean;
  onRefresh: () => void;
}

export const DrawingPadView: React.FC<Props> = ({ doodles, grandkidMode = false, onRefresh }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [color, setColor] = useState(PEN_COLORS[0]);
  const [brushSize, setBrushSize] = useState(7);
  const [erasing, setErasing] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [pinToHome, setPinToHome] = useState(true);
  const [editingDoodleId, setEditingDoodleId] = useState<number | null>(null);
  const [galleryTab, setGalleryTab] = useState<'active' | 'archived'>('active');
  const [savedMsg, setSavedMsg] = useState('');

  const activeDoodles = doodles.filter((d) => !d.archived);
  const archivedDoodles = doodles.filter((d) => Boolean(d.archived));
  const visibleDoodles = !grandkidMode && galleryTab === 'archived' ? archivedDoodles : activeDoodles;

  const daysLeftOnHome = (d: Doodle): number | null => {
    if (!d.pinned || d.archived) return null;
    const raw = d.pinned_at || d.created_at;
    if (!raw) return null;
    const ms = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z').getTime();
    if (!Number.isFinite(ms)) return null;
    const elapsedDays = (Date.now() - ms) / (1000 * 60 * 60 * 24);
    return Math.max(1, Math.ceil(7 - elapsedDays));
  };

  const initWhiteCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  useEffect(() => {
    initWhiteCanvas();
  }, []);

  const pushSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const snap = canvas.toDataURL('image/png');
    setHistory((prev) => [...prev.slice(-15), snap]);
  };

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    pushSnapshot();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = erasing ? '#FFFFFF' : color;
    ctx.lineWidth = erasing ? brushSize * 2.2 : brushSize;
    setDrawing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setDrawing(false);
  };

  const undo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
    img.src = last;
  };

  const clearCanvas = () => {
    pushSnapshot();
    initWhiteCanvas();
    setEditingDoodleId(null);
  };

  const loadDoodleForEdit = (d: Doodle) => {
    if (grandkidMode) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    pushSnapshot();
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      initWhiteCanvas();
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = d.filename.startsWith('data:') ? d.filename : `/doodles/${d.filename}?t=${Date.now()}`;
    setEditingDoodleId(d.id);
    setTitle(d.title);
    setAuthor(d.author || '');
    setPinToHome(Boolean(d.pinned));
  };

  const saveDoodle = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    if (editingDoodleId) {
      await api.put(`/api/doodles/${editingDoodleId}`, {
        title: title.trim() || 'Family Doodle',
        author: author.trim(),
        dataUrl,
        pinned: pinToHome,
      });
      setSavedMsg('Updated Doodle! 🎨');
    } else {
      await api.post('/api/doodles', {
        title: title.trim() || 'Family Doodle',
        author: author.trim(),
        dataUrl,
        pinned: pinToHome,
      });
      setTitle('');
      setSavedMsg('Saved to Family Gallery! 🎨');
    }
    setTimeout(() => setSavedMsg(''), 2500);
    onRefresh();
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: 16, height: '100%', minHeight: 0 }}>
      {/* Main Canvas Area — fits 100% in viewport so all controls & Save Doodle stay visible with zero scroll */}
      <div className="card stack" style={{ padding: 12, gap: 10, height: '100%', minHeight: 0, overflow: 'hidden' }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, flexShrink: 0 }}>
          {/* Colors */}
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setColor(c);
                  setErasing(false);
                }}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  background: c,
                  border: !erasing && color === c ? '3px solid var(--gold)' : '2px solid #fff',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
                  cursor: 'pointer',
                }}
              />
            ))}
            <button
              type="button"
              className={`pill ${erasing ? 'active' : ''}`}
              style={{ padding: '5px 11px' }}
              onClick={() => setErasing(!erasing)}
            >
              <Eraser size={15} /> Eraser
            </button>
          </div>

          {/* Brush sizes & Actions */}
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {BRUSH_SIZES.map((b) => (
              <button
                key={b.label}
                type="button"
                className={`pill ${brushSize === b.size ? 'active' : ''}`}
                style={{ padding: '5px 11px' }}
                onClick={() => setBrushSize(b.size)}
              >
                {b.label}
              </button>
            ))}
            <button type="button" className="btn btn-sm" onClick={undo} disabled={history.length === 0}>
              <RotateCcw size={14} /> Undo
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={clearCanvas}>
              Clear
            </button>
          </div>
        </div>

        {/* Canvas — flexes cleanly between top tools and bottom save bar */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            borderRadius: 14,
            overflow: 'hidden',
            border: '2px solid var(--border)',
            background: '#FFFFFF',
          }}
        >
          <canvas
            ref={canvasRef}
            width={1200}
            height={720}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              touchAction: 'none',
              cursor: erasing ? 'cell' : 'crosshair',
            }}
          />
        </div>

        {/* Save Bar */}
        <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, flexShrink: 0 }}>
          <div className="row" style={{ flex: 1, minWidth: 220, gap: 8 }}>
            <input
              className="input"
              style={{ minHeight: 38, padding: '6px 12px' }}
              placeholder="Title (e.g. Castle Sketch)..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              className="input"
              style={{ width: 130, minHeight: 38, padding: '6px 12px' }}
              placeholder="Artist name"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label className="pill" style={{ padding: '5px 11px' }}>
              <input type="checkbox" checked={pinToHome} onChange={(e) => setPinToHome(e.target.checked)} />
              Pin to Home
            </label>
            <button type="button" className="btn btn-sm btn-gold" onClick={saveDoodle}>
              <Save size={15} /> {editingDoodleId ? 'Update Doodle' : 'Save Doodle'}
            </button>
          </div>
        </div>
        {savedMsg && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--success)', flexShrink: 0 }}>{savedMsg}</div>}
      </div>

      {/* Saved Family Doodle Gallery */}
      <div className="card stack" style={{ overflowY: 'auto', height: '100%', minHeight: 0, padding: 14 }}>
        <div className="stack" style={{ gap: 8, flexShrink: 0 }}>
          <h3 className="card-title">🎨 Family Gallery ({activeDoodles.length})</h3>
          {!grandkidMode && (
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`pill ${galleryTab === 'active' ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center', fontSize: 12, padding: '6px 8px' }}
                onClick={() => setGalleryTab('active')}
              >
                Active ({activeDoodles.length})
              </button>
              <button
                type="button"
                className={`pill ${galleryTab === 'archived' ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center', fontSize: 12, padding: '6px 8px' }}
                onClick={() => setGalleryTab('archived')}
              >
                <Archive size={13} /> Archived ({archivedDoodles.length})
              </button>
            </div>
          )}
        </div>
        {visibleDoodles.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>
            {galleryTab === 'archived'
              ? 'No archived doodles yet. Archived drawings stay here safely and can be restored anytime!'
              : <>Draw something on the whiteboard and tap <strong>Save Doodle</strong> to keep it or pin it to the Home dashboard!</>}
          </div>
        ) : (
          visibleDoodles.map((d) => {
            const left = daysLeftOnHome(d);
            return (
              <div
                key={d.id}
                style={{
                  borderRadius: 14,
                  border:
                    editingDoodleId === d.id
                      ? '2.5px solid var(--navy)'
                      : d.pinned && !d.archived
                      ? '2px solid var(--gold)'
                      : '1.5px solid var(--border)',
                  overflow: 'hidden',
                  background: '#fff',
                  flexShrink: 0,
                  opacity: d.archived ? 0.92 : 1,
                }}
              >
                <img
                  src={
                    d.filename.startsWith('data:')
                      ? d.filename
                      : `/doodles/${d.filename}${d.version ? `?v=${d.version}` : ''}`
                  }
                  alt={d.title}
                  onClick={grandkidMode ? undefined : () => loadDoodleForEdit(d)}
                  style={{ width: '100%', display: 'block', cursor: grandkidMode ? 'default' : 'pointer' }}
                  title={grandkidMode ? d.title : 'Tap to edit this doodle'}
                />
                <div
                  className="stack"
                  style={{
                    gap: 6,
                    padding: '8px 10px',
                    background: 'var(--surface)',
                  }}
                >
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{d.title}</div>
                      {d.author && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>by {d.author}</div>}
                    </div>
                    {left !== null && (
                      <span className="badge" style={{ fontSize: 10, padding: '2px 6px', flexShrink: 0 }}>
                        {left}d left
                      </span>
                    )}
                  </div>
                  {!grandkidMode && (
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 1, minHeight: 32, padding: '0 8px', fontSize: 12 }}
                        title="Edit this doodle"
                        onClick={() => loadDoodleForEdit(d)}
                      >
                        <Pencil size={13} /> Edit
                      </button>
                      {d.archived ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-gold"
                          style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
                          title="Restore back to Active gallery"
                          onClick={async () => {
                            await api.put(`/api/doodles/${d.id}`, { archived: false });
                            onRefresh();
                          }}
                        >
                          <ArchiveRestore size={13} /> Restore
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={`btn btn-sm ${d.pinned ? 'btn-gold' : ''}`}
                            style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
                            title={d.pinned ? 'Unpin from Home' : 'Pin to Home (7 days)'}
                            onClick={async () => {
                              await api.put(`/api/doodles/${d.id}`, { pinned: !d.pinned });
                              onRefresh();
                            }}
                          >
                            <Pin size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
                            title="Move to Archived folder (never deleted)"
                            onClick={async () => {
                              if (editingDoodleId === d.id) setEditingDoodleId(null);
                              await api.del(`/api/doodles/${d.id}`);
                              onRefresh();
                            }}
                          >
                            <Archive size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
