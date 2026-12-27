import { useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  ShieldCheck,
  UserMinus,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { SignalBars } from './ParticipantTile.jsx';

export default function ParticipantsSidebar({
  participants,
  dbParticipants = [],
  directoryByIdentity,
  isHost,
  hostIdentity,
  waitingRequests,
  roomSettings,
  localMediaState,
  onClose,
  onCopyInvite,
  onOpenInvite,
  onDecideWaiting,
  onMuteParticipant,
  onRemoveParticipant,
  onUpdatePermissions,
  onUpdateSetting,
}) {
  const displayedCount = participants.length || dbParticipants.length;

  return (
    <aside className="room-sidebar" aria-label="Participants and room controls">
      <div className="sidebar-header">
        <h3>
          <Users size={17} /> Participants <span className="badge badge-purple">{displayedCount}</span>
        </h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close participants sidebar">
          <X size={17} />
        </button>
      </div>

      <div className="sidebar-scroll">
        <div className="sidebar-section-title">In this room</div>
        {participants.length > 0
          ? participants.map((entry) => {
              const id = entry.participant.identity;
              const dbRecord = directoryByIdentity.get(id) || {};
              const micEnabled = entry.isLocal
                ? localMediaState.micOn
                : Boolean(entry.participant.isMicrophoneEnabled);
              const camEnabled = entry.isLocal
                ? localMediaState.cameraOn
                : Boolean(entry.participant.isCameraEnabled);
              const sharing = entry.isLocal
                ? localMediaState.screenOn
                : Boolean(entry.participant.isScreenShareEnabled);

              return (
                <ParticipantRow
                  key={id}
                  participant={entry.participant}
                  isLocal={entry.isLocal}
                  isHost={isHost}
                  isRoomHost={id === hostIdentity || Boolean(dbRecord.isHost)}
                  micEnabled={micEnabled}
                  camEnabled={camEnabled}
                  screenSharing={sharing}
                  permissions={{
                    canPublishAudio: dbRecord.canPublishAudio !== false,
                    canPublishVideo: dbRecord.canPublishVideo !== false,
                    canScreenShare: dbRecord.canScreenShare !== false,
                  }}
                  onMute={onMuteParticipant}
                  onRemove={onRemoveParticipant}
                  onUpdatePermissions={onUpdatePermissions}
                />
              );
            })
          : dbParticipants.map((record) => (
              <div key={record.identity} className="participant-row">
                <div className="participant-row-top">
                  <div className="participant-meta">
                    <span className="participant-mini-avatar">
                      {(record.displayName || '?').slice(0, 1).toUpperCase()}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="participant-name">{record.displayName}</div>
                      <div className="participant-sub">
                        {record.isHost ? (
                          <>
                            <ShieldCheck size={12} /> Host
                          </>
                        ) : (
                          'Guest'
                        )}{' '}
                        · <span>Joining media…</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}

        {isHost && waitingRequests.length > 0 && (
          <>
            <div className="sidebar-section-title waiting-heading">
              <span>Waiting room</span>
              <span className="badge badge-warning">{waitingRequests.length}</span>
            </div>
            {waitingRequests.map((request) => (
              <div key={request.id} className="waiting-request">
                <span className="participant-mini-avatar">
                  {request.displayName?.[0]?.toUpperCase() || '?'}
                </span>
                <div className="waiting-request-copy">
                  <strong>{request.displayName}</strong>
                  <span>Waiting to join</span>
                </div>
                <button
                  type="button"
                  className="icon-btn approve-btn"
                  aria-label={`Approve ${request.displayName}`}
                  title="Approve"
                  onClick={() => onDecideWaiting(request.id, 'approve')}
                >
                  <Check size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn deny-btn"
                  aria-label={`Deny ${request.displayName}`}
                  title="Deny"
                  onClick={() => onDecideWaiting(request.id, 'deny')}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </>
        )}

        {isHost && (
          <div className="host-settings">
            <div className="sidebar-section-title">Host room controls</div>
            <SidebarToggle
              label="Lock room"
              detail="Block new guests from joining"
              checked={Boolean(roomSettings?.isLocked)}
              onChange={(v) => onUpdateSetting('isLocked', v)}
            />
            <SidebarToggle
              label="Waiting room"
              detail="Approve guests before entry"
              checked={Boolean(roomSettings?.waitingRoomEnabled)}
              onChange={(v) => onUpdateSetting('waitingRoomEnabled', v)}
            />
            <SidebarToggle
              label="Allow guest mic"
              detail="Default for new participants"
              checked={roomSettings?.defaultCanPublishAudio !== false}
              onChange={(v) => onUpdateSetting('defaultCanPublishAudio', v)}
            />
            <SidebarToggle
              label="Allow guest camera"
              detail="Default for new participants"
              checked={roomSettings?.defaultCanPublishVideo !== false}
              onChange={(v) => onUpdateSetting('defaultCanPublishVideo', v)}
            />
            <SidebarToggle
              label="Allow screen share"
              detail="Default for new participants"
              checked={roomSettings?.defaultCanScreenShare !== false}
              onChange={(v) => onUpdateSetting('defaultCanScreenShare', v)}
            />
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <span>
          Capacity {displayedCount} / {roomSettings?.maxParticipants || 16}
        </span>
        <div className="sidebar-footer-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenInvite} title="Invite with QR code">
            <Link2 size={14} /> Invite
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCopyInvite}>
            <Copy size={14} /> Copy
          </button>
        </div>
      </div>
    </aside>
  );
}

function SidebarToggle({ label, detail, checked, onChange }) {
  return (
    <label className="toggle-row">
      <span className="toggle-meta">
        <span className="toggle-title">{label}</span>
        <span className="toggle-desc">{detail}</span>
      </span>
      <span className="switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="switch-track" />
      </span>
    </label>
  );
}

function ParticipantRow({
  participant,
  isLocal,
  isHost,
  isRoomHost,
  micEnabled,
  camEnabled,
  screenSharing,
  permissions,
  onMute,
  onRemove,
  onUpdatePermissions,
}) {
  const canModerate = isHost && !isLocal && !isRoomHost;
  const [expanded, setExpanded] = useState(false);

  const name = participant.name || 'Guest';
  const quality = String(participant.connectionQuality || '').toLowerCase();
  const connectionText =
    quality === 'poor' || quality === 'lost'
      ? 'Weak signal'
      : quality === 'good'
        ? 'Good'
        : quality === 'excellent'
          ? 'Excellent'
          : 'Connected';

  return (
    <div className="participant-row">
      <div className="participant-row-top">
        <div className="participant-meta">
          <span className="participant-mini-avatar">{name.slice(0, 1).toUpperCase()}</span>
          <div style={{ minWidth: 0 }}>
            <div className="participant-name">
              {name}
              {isLocal ? ' (you)' : ''}
            </div>
            <div className="participant-sub">
              {isRoomHost ? (
                <>
                  <ShieldCheck size={12} /> Host
                </>
              ) : isLocal ? (
                'You'
              ) : (
                'Guest'
              )}{' '}
              · <span className={quality === 'poor' || quality === 'lost' ? 'network-poor' : 'network-good'}>{connectionText}</span>
            </div>
          </div>
        </div>

        <div className="participant-badges">
          <span className={`media-pill ${micEnabled ? 'on' : 'off'}`} title={micEnabled ? 'Mic on' : 'Mic muted'}>
            {micEnabled ? <Mic size={12} /> : <MicOff size={12} />}
          </span>
          <span className={`media-pill ${camEnabled ? 'on' : 'off'}`} title={camEnabled ? 'Camera on' : 'Camera off'}>
            {camEnabled ? <Video size={12} /> : <VideoOff size={12} />}
          </span>
          {screenSharing && (
            <span className="media-pill share" title="Sharing screen">
              <MonitorUp size={12} />
            </span>
          )}
          <SignalBars quality={participant.connectionQuality} />
          {canModerate && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setExpanded((open) => !open)}
              aria-label={`Manage ${name}`}
              aria-expanded={expanded}
            >
              <MoreHorizontal size={16} />
            </button>
          )}
        </div>
      </div>

      {expanded && canModerate && (
        <div className="participant-moderation-panel">
          <div className="participant-controls">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onMute(participant.identity, true)}
            >
              <MicOff size={13} /> Mute
            </button>
            <button
              type="button"
              className="btn btn-danger-soft btn-sm"
              onClick={() => onRemove(participant.identity, name)}
            >
              <UserMinus size={13} /> Remove
            </button>
          </div>
          <div className="perm-toggles">
            <label className="perm-chip">
              <input
                type="checkbox"
                checked={permissions.canPublishAudio}
                onChange={(e) =>
                  onUpdatePermissions(participant.identity, { canPublishAudio: e.target.checked })
                }
              />
              <span>Audio</span>
            </label>
            <label className="perm-chip">
              <input
                type="checkbox"
                checked={permissions.canPublishVideo}
                onChange={(e) =>
                  onUpdatePermissions(participant.identity, { canPublishVideo: e.target.checked })
                }
              />
              <span>Video</span>
            </label>
            <label className="perm-chip">
              <input
                type="checkbox"
                checked={permissions.canScreenShare}
                onChange={(e) =>
                  onUpdatePermissions(participant.identity, { canScreenShare: e.target.checked })
                }
              />
              <span>Share</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
