import { useRef, useState } from 'react';
import { api, uploadFile } from '../api.js';
import { toast } from '../hooks.js';

export default function Composer({ open, onClose, onCreated }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [caption, setCaption] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  if (!open) return null;

  function reset() {
    setFile(null);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setCaption('');
    setProgress(0);
    setBusy(false);
  }

  function choose(event) {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    if (chosen.size > 60 * 1024 * 1024) {
      toast('A fájl túl nagy (max. 60 MB).', 'error');
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setFile(chosen);
    setPreview(URL.createObjectURL(chosen));
  }

  async function submit(event) {
    event.preventDefault();
    if (!file) {
      toast('Válassz ki egy videót vagy képet.', 'error');
      return;
    }
    setBusy(true);
    try {
      const uploaded = await uploadFile(file, setProgress);
      const data = await api.post('/posts', {
        mediaUrl: uploaded.url,
        caption,
        kind: uploaded.kind,
      });
      toast('A bejegyzés elkészült! ❄', 'success');
      onCreated?.(data.post);
      reset();
      onClose();
    } catch (error) {
      toast(error.message, 'error');
      setBusy(false);
    }
  }

  function close() {
    if (busy) return;
    reset();
    onClose();
  }

  const isVideo = file?.type?.startsWith('video/');

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Új bejegyzés">
      <form className="modal card" onSubmit={submit}>
        <header className="modal-head">
          <h2>Új bejegyzés</h2>
          <button type="button" className="btn-icon btn-ghost" onClick={close} aria-label="Bezárás">
            ✕
          </button>
        </header>

        <div className="composer-drop" onClick={() => inputRef.current?.click()}>
          {preview ? (
            isVideo ? (
              <video src={preview} controls playsInline className="composer-preview" />
            ) : (
              <img src={preview} alt="Előnézet" className="composer-preview" />
            )
          ) : (
            <div className="composer-empty">
              <span className="composer-icon">❄</span>
              <strong>Videó vagy kép kiválasztása</strong>
              <span className="muted">MP4, WEBM, MOV (max. 60 MB) vagy JPG, PNG, WEBP, GIF (max. 10 MB)</span>
            </div>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif"
            onChange={choose}
            hidden
          />
        </div>

        <label className="field">
          <span className="label">Leírás</span>
          <textarea
            className="textarea"
            value={caption}
            maxLength={300}
            onChange={(event) => setCaption(event.target.value)}
            placeholder="Írj valami havasat… #hotiktok"
            rows={3}
          />
          <span className="hint">{caption.length}/300</span>
        </label>

        {busy && (
          <div className="progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span className="progress-text">{progress}%</span>
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
            Mégse
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !file}>
            {busy ? 'Feltöltés…' : 'Közzététel ❄'}
          </button>
        </div>
      </form>
    </div>
  );
}
