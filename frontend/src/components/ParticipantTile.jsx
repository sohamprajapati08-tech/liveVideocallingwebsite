import { useEffect, useRef, useState } from 'react';
import { AudioLines, Maximize2, MicOff, Minimize2, VideoOff } from 'lucide-react';
import { Track } from 'livekit-client';

export function getTrackPublication(participant, source) {
  return (
    Array.from(participant?.trackPublications?.values() || []).find(
      (publication) => publication.source === source && publication.track
    ) || null
  );
}

export function SignalBars({ quality }) {
  const normalized = String(quality || '').toLowerCase();
  const level =
    normalized === 'excellent' || normalized === 'good' || normalized === 'poor'
      ? normalized
      : normalized === 'lost'
        ? 'poor'
        : 'unknown';
  const label =
    level === 'unknown' ? 'Measuring connection' : `Connection quality: ${normalized}`;

  return (
    <span className={`signal-bars ${level}`} title={label} aria-label={label}>
      <i />
      <i />
      <i />
    </span>
  );
}

export default function ParticipantTile({
  entry,
  source = Track.Source.Camera,
  compact = false,
  speaking = false,
  isMe = false,
  micEnabled = true,
  camEnabled = true,
  isScreenStage = false,
}) {
  const tileRef = useRef(null);
  const videoRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const participant = entry?.participant;
  const isLocal = Boolean(entry?.isLocal);
  const publication = getTrackPublication(participant, source);
  const isMutedTrack = Boolean(publication?.isMuted);
  const hasVideo = Boolean(publication?.track && !isMutedTrack && (source !== Track.Source.Camera || camEnabled));

  useEffect(() => {
    const el = videoRef.current;
    const track = publication?.track;
    if (!track || !el) return undefined;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [publication?.track, hasVideo]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === tileRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  async function toggleFullscreen() {
    const el = tileRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen?.();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (videoRef.current?.webkitEnterFullscreen) {
        videoRef.current.webkitEnterFullscreen();
      }
    } catch {
      // Ignore browser fullscreen restrictions
    }
  }

  const displayName = participant?.name || 'Guest';
  const initials = displayName.trim().slice(0, 1).toUpperCase() || '?';

  return (
    <div
      ref={tileRef}
      className={`video-tile ${compact ? 'compact' : ''} ${speaking ? 'speaking' : ''} ${
        isScreenStage ? 'screen-tile' : ''
      }`}
    >
      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          className={isLocal && source === Track.Source.Camera ? 'mirrored' : ''}
        />
      ) : (
        <div className="video-avatar-fallback">
          <div className="avatar-circle">{initials}</div>
          {!compact && <span className="avatar-fallback-label">{displayName}</span>}
        </div>
      )}

      <div className="tile-overlay-top">
        <div className="tile-top-left">
          {speaking && !isScreenStage && (
            <span className="badge badge-success">
              <AudioLines size={12} /> Speaking
            </span>
          )}
        </div>
        <button
          type="button"
          className="tile-icon-btn"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Exit full screen' : 'View full screen'}
          aria-label={isFullscreen ? `Exit full screen for ${displayName}` : `View ${displayName} full screen`}
        >
          {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      </div>

      {!isScreenStage && (
        <div className="tile-overlay-bottom">
          <div className="tile-nameplate">
            <span>
              {displayName}
              {isMe ? ' (you)' : ''}
            </span>
          </div>
          <div className="tile-status-icons">
            {!micEnabled && <MicOff size={13} className="status-icon-off" title="Microphone muted" />}
            {!camEnabled && <VideoOff size={13} className="status-icon-off" title="Camera off" />}
            <SignalBars quality={participant?.connectionQuality} />
          </div>
        </div>
      )}
    </div>
  );
}

export function RoomAudioRenderer({ participants }) {
  const remoteEntries = participants.filter((entry) => !entry.isLocal);
  return (
    <div className="sr-only" aria-hidden="true">
      {remoteEntries.map(({ participant }) => {
        const audioPubs = Array.from(participant.trackPublications?.values() || []).filter(
          (pub) => pub.kind === Track.Kind.Audio && pub.track
        );
        return audioPubs.map((pub) => (
          <RemoteAudioTrack key={pub.trackSid || `${participant.identity}-${pub.source}`} track={pub.track} />
        ));
      })}
    </div>
  );
}

function RemoteAudioTrack({ track }) {
  const audioRef = useRef(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!track || !el) return undefined;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <audio ref={audioRef} autoPlay />;
}
