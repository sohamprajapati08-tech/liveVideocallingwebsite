import { useEffect, useState } from 'react';
import { Check, Copy, Globe2, Link2, LockKeyhole, Share2, X } from 'lucide-react';
import QRCode from 'qrcode';

export default function InviteModal({ open, onClose, roomCode, roomTitle, isPublic, hasPassword, showToast }) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedField, setCopiedField] = useState('');

  const inviteUrl = `${window.location.origin}/room/${encodeURIComponent(roomCode)}`;

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 210,
      margin: 1,
      color: { dark: '#0B132B', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, inviteUrl]);

  if (!open) return null;

  async function copyValue(value, field, message) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      showToast(message);
      window.setTimeout(() => setCopiedField(''), 1800);
    } catch {
      showToast('Clipboard access denied. Copy the link manually.', 'error');
    }
  }

  async function nativeShare() {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: `Join ${roomTitle || 'SP CONNECT Room'}`,
        text: `Join my SP CONNECT video meeting. Room code: ${roomCode}`,
        url: inviteUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="invite-modal-title">
        <div className="modal-header">
          <h3 id="invite-modal-title" className="modal-title-inline">
            <Link2 size={18} /> Invite participants
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close invite dialog">
            <X size={18} />
          </button>
        </div>

        <p className="modal-copy">
          Share the code, link, or QR code below. No phone number or account is required to join.
        </p>

        {isPublic && (
          <div className="public-warning" style={{ marginBottom: 16 }}>
            <Globe2 size={16} />
            <span>
              Public room warning: anyone with this link or code can join.
              {hasPassword ? ' A room password is also required.' : ' Consider locking the room or adding a waiting room.'}
            </span>
          </div>
        )}

        {!isPublic && hasPassword && (
          <div className="alert alert-info" style={{ marginBottom: 16 }}>
            <LockKeyhole size={16} />
            <span>This room is password protected. Share the password separately.</span>
          </div>
        )}

        {qrDataUrl && (
          <div className="invite-qr-wrap" style={{ marginBottom: 18 }}>
            <img src={qrDataUrl} alt={`QR code to join room ${roomCode}`} width={186} height={186} />
          </div>
        )}

        <div className="field" style={{ marginBottom: 12 }}>
          <label htmlFor="invite-code-val">Room code</label>
          <div className="copy-input-group">
            <input id="invite-code-val" className="input input-mono" readOnly value={roomCode} />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => copyValue(roomCode, 'code', 'Room code copied.')}
            >
              {copiedField === 'code' ? <Check size={16} /> : <Copy size={16} />}
              {copiedField === 'code' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="invite-link-val">Invitation link</label>
          <div className="copy-input-group">
            <input id="invite-link-val" className="input" readOnly value={inviteUrl} />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => copyValue(inviteUrl, 'link', 'Invitation link copied.')}
            >
              {copiedField === 'link' ? <Check size={16} /> : <Copy size={16} />}
              {copiedField === 'link' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="modal-actions">
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button type="button" className="btn btn-secondary" onClick={nativeShare}>
              <Share2 size={16} /> Share
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
