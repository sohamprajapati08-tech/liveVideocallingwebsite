import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { api } from '../api.js';

export default function ReportModal({
  open,
  onClose,
  roomCode,
  sessionToken,
  reporterName,
  participants = [],
  myIdentity,
  showToast,
}) {
  const [reason, setReason] = useState('harassment');
  const [reportedIdentity, setReportedIdentity] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const otherParticipants = participants.filter((entry) => entry.identity !== myIdentity);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/abuse-reports', {
        method: 'POST',
        sessionToken,
        body: JSON.stringify({
          roomCode,
          reporterName: reporterName || 'Guest',
          reportedIdentity: reportedIdentity || undefined,
          reason,
          details: details.trim() || undefined,
        }),
      });
      showToast('Report submitted for administrator review.');
      setDetails('');
      setReportedIdentity('');
      onClose();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="modal-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
        <div className="modal-header">
          <h3 id="report-modal-title" className="modal-title-inline">
            <Flag size={18} /> Report a concern
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close report dialog">
            <X size={18} />
          </button>
        </div>

        <p className="modal-copy">
          Reports are sent privately to SP CONNECT administrators. Never include passwords or sensitive personal information.
        </p>

        <div className="stack-gap">
          <div className="field">
            <label htmlFor="report-reason">Reason</label>
            <select
              className="select"
              id="report-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              <option value="harassment">Harassment or abusive behavior</option>
              <option value="inappropriate_content">Inappropriate video or screen share</option>
              <option value="spam">Spam or disruptive joining</option>
              <option value="unauthorized_recording">Suspected unauthorized recording</option>
              <option value="security_threat">Security threat or phishing</option>
              <option value="other">Other concern</option>
            </select>
          </div>

          {otherParticipants.length > 0 && (
            <div className="field">
              <label htmlFor="report-participant">
                Participant <span className="field-hint">Optional</span>
              </label>
              <select
                className="select"
                id="report-participant"
                value={reportedIdentity}
                onChange={(e) => setReportedIdentity(e.target.value)}
              >
                <option value="">General room report</option>
                {otherParticipants.map((p) => (
                  <option key={p.identity} value={p.identity}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label htmlFor="report-details">
              Additional details <span className="field-hint">Optional</span>
            </label>
            <textarea
              id="report-details"
              className="textarea"
              maxLength={1000}
              placeholder="Briefly describe what happened…"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? (
              <>
                <span className="spinner" /> Submitting…
              </>
            ) : (
              'Submit report'
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
