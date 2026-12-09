import React, { useState } from 'react';
import { Camera, CheckCircle2, Upload, X } from 'lucide-react';
import { api } from '../api';

interface Props {
  open: boolean;
  onClose: () => void;
  onUploaded: () => void;
}

export const PhotoUploadModal: React.FC<Props> = ({ open, onClose, onUploaded }) => {
  const [selectedFiles, setSelectedFiles] = useState<{ name: string; preview: string; base64: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  if (!open) return null;

  const handleFilePick = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setStatusMsg('');
    setErrorMsg('');
    const files = Array.from(fileList).slice(0, 10);
    Promise.all(
      files.map(
        (file) =>
          new Promise<{ name: string; preview: string; base64: string }>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = String(reader.result || '');
              const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
              resolve({ name: file.name, preview: dataUrl, base64 });
            };
            reader.readAsDataURL(file);
          })
      )
    ).then((loaded) => {
      setSelectedFiles((prev) => [...prev, ...loaded].slice(0, 10));
    });
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0 || uploading) return;
    setUploading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      let uploadedCount = 0;
      for (const f of selectedFiles) {
        await api.post('/api/photos/upload', {
          files: [{ name: f.name, base64: f.base64 }],
        });
        uploadedCount++;
      }
      setSelectedFiles([]);
      setStatusMsg(`Uploaded ${uploadedCount} photo${uploadedCount === 1 ? '' : 's'} to Family Hub!`);
      onUploaded();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" style={{ maxWidth: 500, width: '94vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Camera size={20} style={{ color: 'var(--gold)' }} />
            <h3 style={{ margin: 0 }}>Send Photos to Hub</h3>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
          Choose photos from your camera roll (or snap a new one) to add them straight to the Family Hub photo frame.
        </p>

        <label className="btn btn-gold" style={{ cursor: 'pointer', justifyContent: 'center' }}>
          <Upload size={16} /> Choose Photos / Camera
          <input
            type="file"
            accept="image/*"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => handleFilePick(e.target.files)}
          />
        </label>

        {selectedFiles.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 8,
              maxHeight: 220,
              overflowY: 'auto',
            }}
          >
            {selectedFiles.map((f, idx) => (
              <div
                key={`${f.name}-${idx}`}
                style={{
                  position: 'relative',
                  aspectRatio: '1',
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: '1px solid var(--border)',
                }}
              >
                <img src={f.preview} alt={f.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <button
                  type="button"
                  onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove photo"
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    border: 'none',
                    background: 'rgba(0,0,0,0.65)',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 13,
                    lineHeight: 1,
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {statusMsg && (
          <div className="row" style={{ gap: 6, color: 'var(--success)', fontSize: 13, fontWeight: 700 }}>
            <CheckCircle2 size={16} /> {statusMsg}
          </div>
        )}

        {errorMsg && <div style={{ color: '#b91c1c', fontSize: 13, fontWeight: 600 }}>{errorMsg}</div>}

        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-gold"
            disabled={selectedFiles.length === 0 || uploading}
            onClick={handleUpload}
          >
            {uploading ? 'Uploading…' : `Upload ${selectedFiles.length || ''} Photo${selectedFiles.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
