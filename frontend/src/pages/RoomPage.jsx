import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Globe2,
  LockKeyhole,
  Mic,
  MicOff,
  ShieldAlert,
  Signal,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { api, createSocketOptions, getSocketUrl, readRoomSession, saveRoomSession } from '../api.js';
import Logo from '../components/Logo.jsx';
import CaptchaField from '../components/CaptchaField.jsx';
import ConferenceRoom from './ConferenceRoom.jsx';

export default function RoomPage({ showToast }) {
  const { roomCode: rawCode } = useParams();
  const roomCode = decodeURIComponent(rawCode || '').toUpperCase();
  const navigate = useNavigate();

  const [roomInfo, setRoomInfo] = useState(null);
  const [session, setSession] = useState(() => readRoomSession(roomCode));
  const [waiting, setWaiting] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(`sp-wait:${roomCode}`) || 'null');
    } catch {
      return null;
    }
  });
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [pageError, setPageError] = useState('');
  const [preferredMedia, setPreferredMedia] = useState({ micEnabled: true, camEnabled: true });

  useEffect(() => {
    let active = true;
    api(`/rooms/${encodeURIComponent(roomCode)}`)
      .then((data) => {
        if (active) setRoomInfo(data);
      })
      .catch((err) => {
        if (active) setPageError(err.message);
      })
      .finally(() => {
        if (active) setLoadingInfo(false);
      });
    return () => {
      active = false;
    };
  }, [roomCode]);

  useEffect(() => {
    if (!waiting || session) return undefined;
    let active = true;
    let claiming = false;

    const claim = async () => {
      if (claiming || !active) return;
      claiming = true;
      try {
        const result = await api(
          `/rooms/${encodeURIComponent(roomCode)}/waiting/${encodeURIComponent(waiting.id)}/claim`,
          {
            method: 'POST',
            body: JSON.stringify({ pollToken: waiting.pollToken }),
          }
        );
        if (!active) return;
        if (result.status === 'admitted') {
          saveRoomSession(roomCode, result);
          sessionStorage.removeItem(`sp-wait:${roomCode}`);
          setWaiting(null);
          setSession(readRoomSession(roomCode));
          showToast('You have been admitted to the room.');
        } else if (['denied', 'room_ended', 'consumed'].includes(result.status)) {
          sessionStorage.removeItem(`sp-wait:${roomCode}`);
          setWaiting(null);
          setPageError(
            result.status === 'denied'
              ? 'The host declined your request to join.'
              : 'This room is no longer available.'
          );
        }
      } catch (err) {
        if (active) setPageError(err.message);
      } finally {
        claiming = false;
      }
    };

    // Instant notification via Socket.IO
    const socket = io(getSocketUrl(), createSocketOptions());
    socket.on('connect', () => {
      socket.emit('waiting-room:subscribe', {
        requestId: waiting.id,
        pollToken: waiting.pollToken,
      });
    });
    socket.on('waiting-room:decision', ({ decision }) => {
      if (decision === 'approved') {
        claim();
      } else if (decision === 'denied') {
        sessionStorage.removeItem(`sp-wait:${roomCode}`);
        setWaiting(null);
        setPageError('The host declined your request to join.');
      }
    });

    // Gentle fallback poll (avoids hammering rate limiters)
    const timer = window.setInterval(claim, 8000);
    // Initial check in case already approved before subscribing
    claim();

    return () => {
      active = false;
      window.clearInterval(timer);
      socket.disconnect();
    };
  }, [roomCode, waiting, session, showToast]);

  async function submitJoin(name, password, captcha, mediaPrefs) {
    setPreferredMedia(mediaPrefs);
    const result = await api(`/rooms/${encodeURIComponent(roomCode)}/join`, {
      method: 'POST',
      body: JSON.stringify({
        displayName: name.trim(),
        password: password || undefined,
        ...captcha,
      }),
    });
    localStorage.setItem('sp-display-name', name.trim());
    if (result.status === 'waiting') {
      sessionStorage.setItem(`sp-wait:${roomCode}`, JSON.stringify(result.waitingRequest));
      setWaiting(result.waitingRequest);
    } else {
      saveRoomSession(roomCode, result);
      setSession(readRoomSession(roomCode));
    }
  }

  function cancelWaiting() {
    sessionStorage.removeItem(`sp-wait:${roomCode}`);
    setWaiting(null);
    navigate('/');
  }

  if (loadingInfo) {
    return (
      <div className="center-screen">
        <span className="spinner" /> Loading room…
      </div>
    );
  }

  if (waiting) {
    return <WaitingView room={roomInfo} name={waiting.displayName} onCancel={cancelWaiting} />;
  }

  if (session) {
    return (
      <ConferenceRoom
        key={`${roomCode}:${session.participant?.identity || 'guest'}`}
        roomCode={roomCode}
        roomInfo={roomInfo}
        session={session}
        initialMediaPrefs={preferredMedia}
        onSessionChange={setSession}
        showToast={showToast}
        onLeave={() => navigate('/')}
      />
    );
  }

  return (
    <PreJoin
      roomCode={roomCode}
      roomInfo={roomInfo}
      error={pageError}
      onJoin={submitJoin}
      onBack={() => navigate('/')}
      showToast={showToast}
    />
  );
}

function PreJoin({ roomCode, roomInfo, error, onJoin, onBack, showToast }) {
  const [name, setName] = useState(() => localStorage.getItem('sp-display-name') || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [captcha, setCaptcha] = useState({});
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  // Optional local camera/mic preview state
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [previewActive, setPreviewActive] = useState(false);
  const [camEnabled, setCamEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [previewError, setPreviewError] = useState('');

  const stopPreview = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setPreviewActive(false);
  };

  useEffect(() => () => stopPreview(), []);

  async function startPreview() {
    setPreviewError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setPreviewError('Camera/microphone preview requires a supported browser over HTTPS or localhost.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      stream.getVideoTracks().forEach((t) => { t.enabled = camEnabled; });
      stream.getAudioTracks().forEach((t) => { t.enabled = micEnabled; });
      setPreviewActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      setPreviewError(
        err.name === 'NotAllowedError'
          ? 'Camera or microphone permission was denied. You can still join without media and grant access later.'
          : `Unable to start preview: ${err.message}`
      );
    }
  }

  useEffect(() => {
    if (previewActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [previewActive]);

  function togglePreviewCam() {
    const next = !camEnabled;
    setCamEnabled(next);
    streamRef.current?.getVideoTracks().forEach((t) => { t.enabled = next; });
  }

  function togglePreviewMic() {
    const next = !micEnabled;
    setMicEnabled(next);
    streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = next; });
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setJoinError('');
    stopPreview();
    try {
      await onJoin(name, password, captcha, { micEnabled, camEnabled });
    } catch (err) {
      setJoinError(err.message);
      setCaptchaResetKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(roomCode);
      showToast('Room code copied.');
    } catch {
      showToast('Could not copy room code.', 'error');
    }
  }

  const roomEnded = roomInfo?.status === 'ended';

  return (
    <div className="prejoin-page">
      <header className="navbar">
        <div className="container navbar-inner">
          <Logo />
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            <ArrowLeft size={17} /> Back
          </button>
        </div>
      </header>
      <main className="prejoin-main">
        <div className="prejoin-card glass-card">
          <div className="prejoin-intro">
            <div className={`prejoin-preview ${previewActive && camEnabled ? '' : 'preview-illustration'}`}>
              {previewActive && camEnabled ? (
                <video ref={videoRef} autoPlay playsInline muted />
              ) : (
                <>
                  <div className="preview-orbit">
                    {previewActive ? <VideoOff size={38} /> : <Video size={40} />}
                  </div>
                  <div className="preview-dots">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <span>{previewActive ? 'Camera paused' : 'Check your setup before joining'}</span>
                </>
              )}
              <div className="prejoin-preview-controls">
                {previewActive ? (
                  <>
                    <button
                      type="button"
                      className={`btn btn-sm ${micEnabled ? 'btn-secondary' : 'btn-danger-soft'}`}
                      onClick={togglePreviewMic}
                      aria-label={micEnabled ? 'Mute preview microphone' : 'Unmute preview microphone'}
                    >
                      {micEnabled ? <Mic size={16} /> : <MicOff size={16} />}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${camEnabled ? 'btn-secondary' : 'btn-danger-soft'}`}
                      onClick={togglePreviewCam}
                      aria-label={camEnabled ? 'Turn off preview camera' : 'Turn on preview camera'}
                    >
                      {camEnabled ? <Video size={16} /> : <VideoOff size={16} />}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={stopPreview}>
                      Stop test
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={startPreview}>
                    <Video size={15} /> Test camera & mic
                  </button>
                )}
              </div>
            </div>

            {previewError && <div className="alert alert-info">{previewError}</div>}

            {roomInfo?.isPublic && (
              <div className="public-warning">
                <Globe2 size={17} />
                <span>Public room warning: anyone with this invitation link may join.</span>
              </div>
            )}

            <div className="room-invite-summary">
              <span className="section-kicker">ROOM CODE</span>
              <div className="prejoin-code-row">
                <strong className="mono">{roomCode}</strong>
                <button type="button" className="icon-btn" onClick={copyCode} aria-label="Copy room code">
                  <Copy size={15} />
                </button>
              </div>
              <span>
                {roomInfo
                  ? `${roomInfo.activeParticipants} / ${roomInfo.maxParticipants} participants · ${roomInfo.status}`
                  : 'SP CONNECT Room'}
              </span>
            </div>
          </div>

          <form className="prejoin-form" onSubmit={submit}>
            <span className="section-kicker">READY TO JOIN</span>
            <h1>{roomInfo?.title || 'Join this room'}</h1>
            <p className="prejoin-description">
              Enter your display name. Camera and microphone permissions will be requested when you enter the room.
            </p>
            <div className="field">
              <label htmlFor="join-name">Display name</label>
              <input
                id="join-name"
                className="input"
                autoFocus
                required
                minLength="2"
                maxLength="40"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </div>

            {roomInfo?.hasPassword && (
              <div className="field">
                <label htmlFor="join-password">
                  <span>
                    <LockKeyhole size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    Room password
                  </span>
                </label>
                <input
                  id="join-password"
                  className="input"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}

            <CaptchaField onChange={setCaptcha} resetKey={captchaResetKey} />

            {(error || joinError) && (
              <div className="alert alert-error" role="alert">
                <ShieldAlert size={18} style={{ flexShrink: 0 }} />
                <span>{joinError || error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-lg btn-block"
              disabled={
                busy ||
                name.trim().length < 2 ||
                !roomInfo ||
                roomEnded ||
                roomInfo.isFull ||
                roomInfo.isLocked
              }
            >
              {busy ? (
                <>
                  <span className="spinner" /> Joining…
                </>
              ) : (
                <>
                  Join room <ArrowRight size={18} />
                </>
              )}
            </button>

            {roomEnded && <p className="field-hint">This room has ended and is no longer accepting guests.</p>}
            {roomInfo?.isFull && !roomEnded && (
              <p className="field-hint">This room has reached its maximum participant limit.</p>
            )}
            {roomInfo?.isLocked && !roomEnded && (
              <p className="field-hint">This room is currently locked by the host.</p>
            )}

            <p className="network-note">
              <Signal size={14} style={{ flexShrink: 0 }} />
              <span>A reachable internet or private network connection is required for calls.</span>
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}

function WaitingView({ room, name, onCancel }) {
  return (
    <div className="prejoin-page">
      <header className="navbar">
        <div className="container navbar-inner">
          <Logo />
        </div>
      </header>
      <main className="prejoin-main">
        <div className="waiting-card glass-card">
          <div className="waiting-radar">
            <Users size={28} />
          </div>
          <span className="section-kicker">WAITING ROOM</span>
          <h1>You&apos;re in the waiting room, {name}.</h1>
          <p className="prejoin-description">
            The host has been notified. Keep this tab open and you&apos;ll enter automatically when approved.
          </p>
          <span className="badge badge-warning">
            <span className="pulse-dot" /> Waiting for host approval
          </span>
          <strong>{room?.title || 'SP CONNECT Room'}</strong>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel and return home
          </button>
          <Link to="/" className="sr-only">
            Return home
          </Link>
        </div>
      </main>
    </div>
  );
}
