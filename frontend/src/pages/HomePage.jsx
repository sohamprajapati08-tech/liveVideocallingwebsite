import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  DoorOpen,
  ExternalLink,
  Flag,
  Globe2,
  LockKeyhole,
  MonitorUp,
  Radio,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Signal,
  Sparkles,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { api, createSocketOptions, getSocketUrl, saveRoomSession } from '../api.js';
import Logo from '../components/Logo.jsx';
import CaptchaField from '../components/CaptchaField.jsx';

function extractRoomCode(rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const match = parsed.pathname.match(/\/room\/([^/]+)/i);
    if (match) return decodeURIComponent(match[1]).toUpperCase();
  } catch {
    const pathMatch = trimmed.match(/\/room\/([A-Za-z0-9-]+)/i);
    if (pathMatch) return pathMatch[1].toUpperCase();
  }
  return trimmed.toUpperCase();
}

export default function HomePage({ showToast }) {
  const navigate = useNavigate();
  const roomCodeInputRef = useRef(null);
  const nameInputRef = useRef(null);

  const [displayName, setDisplayName] = useState(() => localStorage.getItem('sp-display-name') || '');
  const [roomCode, setRoomCode] = useState('');
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [publicRoom, setPublicRoom] = useState(true);
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [capacity, setCapacity] = useState(16);
  const [captcha, setCaptcha] = useState({});
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [showOptions, setShowOptions] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [stats, setStats] = useState({
    activeRooms: 0,
    activeParticipants: 0,
    totalSessions: 0,
    maxParticipantsPerRoom: 50,
  });

  useEffect(() => {
    let active = true;
    api('/stats')
      .then((data) => {
        if (active) setStats((prev) => ({ ...prev, ...data }));
      })
      .catch(() => {});

    const socket = io(getSocketUrl(), createSocketOptions());
    socket.on('connect', () => {
      if (active) setSocketConnected(true);
    });
    socket.on('disconnect', () => {
      if (active) setSocketConnected(false);
    });
    socket.on('stats:update', (data) => {
      if (active) setStats((prev) => ({ ...prev, ...data }));
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, []);

  const maxCap = Math.max(2, Number(stats.maxParticipantsPerRoom) || 50);

  async function handleCreateRoom(event) {
    event?.preventDefault();
    setError('');

    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setError('Please enter a display name (at least 2 characters).');
      nameInputRef.current?.focus();
      return;
    }

    setBusyAction('create');
    try {
      localStorage.setItem('sp-display-name', cleanName);
      const result = await api('/rooms', {
        method: 'POST',
        body: JSON.stringify({
          displayName: cleanName,
          title: title.trim() || undefined,
          isPublic: publicRoom,
          waitingRoomEnabled: waitingRoom,
          password: password || undefined,
          maxParticipants: Math.min(maxCap, Math.max(2, Number(capacity) || 16)),
          ...captcha,
        }),
      });
      saveRoomSession(result.room.roomCode, result);
      navigate(`/room/${encodeURIComponent(result.room.roomCode)}`);
    } catch (err) {
      setError(err.message);
      setCaptchaResetKey((k) => k + 1);
      showToast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  }

  async function handleJoinRoom(event) {
    event?.preventDefault();
    setError('');

    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setError('Please enter a display name (at least 2 characters).');
      nameInputRef.current?.focus();
      return;
    }

    const code = extractRoomCode(roomCode);
    if (code.length < 6) {
      setError('Enter a valid room code or paste an invitation link to join.');
      roomCodeInputRef.current?.focus();
      return;
    }

    setBusyAction('join');
    try {
      localStorage.setItem('sp-display-name', cleanName);
      const result = await api(`/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        body: JSON.stringify({
          displayName: cleanName,
          password: password || undefined,
          ...captcha,
        }),
      });
      if (result.status === 'waiting') {
        sessionStorage.setItem(`sp-wait:${result.room.roomCode}`, JSON.stringify(result.waitingRequest));
      } else {
        saveRoomSession(result.room.roomCode, result);
      }
      navigate(`/room/${encodeURIComponent(result.room.roomCode)}`);
    } catch (err) {
      setError(err.message);
      setCaptchaResetKey((k) => k + 1);
      showToast(err.message, 'error');
    } finally {
      setBusyAction('');
    }
  }

  const busy = Boolean(busyAction);

  return (
    <main className="home-page">
      <header className="navbar">
        <div className="container navbar-inner">
          <Logo />
          <nav className="nav-links" aria-label="Main navigation">
            <a href="#features">Features</a>
            <a href="#how-it-works">How it works</a>
            <a href="#security">Security</a>
          </nav>
          <div className="nav-actions">
            <span className={`network-live ${socketConnected ? '' : 'network-syncing'}`}>
              <span className="pulse-dot" />
              {socketConnected ? 'Live stats connected' : 'Connecting stats'}
            </span>
            <Link className="btn btn-ghost btn-sm admin-link" to="/admin">
              <Shield size={15} /> Admin
            </Link>
          </div>
        </div>
      </header>

      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <Sparkles size={15} /> NO PHONE NUMBER · NO SIM · NO MANDATORY LOGIN
            </div>
            <h1 className="hero-title">
              Professional video rooms.
              <br />
              <span className="gradient-text">Built for instant connection.</span>
            </h1>
            <p className="hero-subtitle">
              Create or join encrypted browser-based video meetings with just a display name and room code.
              Powered by WebRTC and LiveKit SFU with screen sharing, host moderation, and adaptive streaming.
            </p>
            <div className="hero-pills">
              <span className="hero-pill">
                <Zap size={15} /> Cryptographic room codes
              </span>
              <span className="hero-pill">
                <ShieldCheck size={15} /> Short-lived SFU tokens
              </span>
              <span className="hero-pill">
                <Globe2 size={15} /> Mobile & desktop browsers
              </span>
            </div>
            <div className="stats-strip" aria-label="Live participant statistics">
              <StatTile value={stats.activeParticipants} label="Active participants" icon={<Users size={17} />} />
              <StatTile value={stats.activeRooms} label="Active rooms" icon={<Radio size={17} />} />
              <StatTile value={stats.totalSessions} label="Total joins" icon={<Activity size={17} />} />
            </div>
          </div>

          <form
            className="action-card glass-card"
            onSubmit={(event) => {
              if (roomCode.trim().length >= 6) {
                handleJoinRoom(event);
              } else {
                handleCreateRoom(event);
              }
            }}
          >
            <div className="action-card-header">
              <span className="section-kicker" style={{ marginBottom: 4 }}>
                START IN SECONDS
              </span>
              <h2>Create or join a meeting</h2>
            </div>

            <div className="action-form">
              <div className="field">
                <label htmlFor="display-name">Display name</label>
                <input
                  ref={nameInputRef}
                  id="display-name"
                  className="input"
                  required
                  minLength="2"
                  maxLength="40"
                  autoComplete="nickname"
                  placeholder="Enter your name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="room-code">
                  Room code or invitation link <span className="field-hint">To join an existing room</span>
                </label>
                <input
                  ref={roomCodeInputRef}
                  id="room-code"
                  className="input input-mono"
                  maxLength="120"
                  placeholder="ABCD-EFGH-JKLM"
                  value={roomCode}
                  onChange={(e) => setRoomCode(extractRoomCode(e.target.value))}
                />
              </div>

              <div className="action-btn-row">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={handleCreateRoom}
                  disabled={busy}
                >
                  {busyAction === 'create' ? (
                    <>
                      <span className="spinner" /> Creating…
                    </>
                  ) : (
                    <>
                      <Video size={18} /> Create Room
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-lg"
                  onClick={handleJoinRoom}
                  disabled={busy}
                >
                  {busyAction === 'join' ? (
                    <>
                      <span className="spinner" /> Joining…
                    </>
                  ) : (
                    <>
                      <DoorOpen size={18} /> Join Room <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                className="advanced-toggle"
                onClick={() => setShowOptions((open) => !open)}
                aria-expanded={showOptions}
              >
                <span>Room security & options (title, password, waiting room)</span>
                <ChevronDown size={16} className={showOptions ? 'rotate-icon' : ''} />
              </button>

              {showOptions && (
                <div className="advanced-panel">
                  <div className="field">
                    <label htmlFor="room-title">
                      Room title <span className="field-hint">Optional · Create only</span>
                    </label>
                    <input
                      id="room-title"
                      className="input"
                      maxLength="80"
                      placeholder={`${displayName.trim() || 'Your'}'s Room`}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="room-password">
                      Room password <span className="field-hint">Optional</span>
                    </label>
                    <input
                      id="room-password"
                      className="input"
                      type="password"
                      maxLength="128"
                      autoComplete="new-password"
                      placeholder="Leave blank for open access"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <Toggle
                    label="Public room"
                    detail="Anyone with the invite link may join"
                    checked={publicRoom}
                    onChange={setPublicRoom}
                  />
                  <Toggle
                    label="Waiting room"
                    detail="Host approves each guest before entry"
                    checked={waitingRoom}
                    onChange={setWaitingRoom}
                  />
                  <div className="field">
                    <label htmlFor="capacity">
                      Max participants <span className="field-hint">2–{maxCap}</span>
                    </label>
                    <input
                      id="capacity"
                      className="input"
                      type="number"
                      min="2"
                      max={maxCap}
                      value={capacity}
                      onChange={(e) => setCapacity(Math.max(2, Math.min(maxCap, Number(e.target.value) || 2)))}
                    />
                  </div>
                </div>
              )}

              <CaptchaField onChange={setCaptcha} resetKey={captchaResetKey} />

              {error && (
                <div className="alert alert-error" role="alert">
                  <ShieldAlert size={18} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              {publicRoom && (
                <div className="public-warning">
                  <Globe2 size={17} />
                  <span>
                    Public room warning: anyone with the invitation link may join. Do not share sensitive
                    information in public rooms.
                  </span>
                </div>
              )}
            </div>

            <p className="network-note">
              <Signal size={14} style={{ flexShrink: 0 }} />
              <span>Internet or a reachable local/private network is required for live communication.</span>
            </p>
          </form>
        </div>
      </section>

      <section id="features" className="section">
        <div className="container">
          <SectionHeader
            kicker="BUILT FOR BETTER CONVERSATIONS"
            title="Everything you need. Nothing in your way."
            body="Real-time WebRTC media with modern moderation, adaptive quality, and zero mandatory registration."
          />
          <div className="features-grid">
            <Feature
              icon={<Video size={21} />}
              title="Adaptive HD video"
              body="LiveKit SFU with Opus audio, VP8/H.264 video, dynacast, and adaptive streaming across devices."
            />
            <Feature
              icon={<MonitorUp size={21} />}
              title="Flexible screen sharing"
              body="Share your entire screen, an application window, or a browser tab with clean full-screen viewing."
            />
            <Feature
              icon={<Users size={21} />}
              title="Host moderation"
              body="Live participants sidebar, waiting room approvals, room lock, remote mute, permissions, and end-for-all."
            />
            <Feature
              icon={<LockKeyhole size={21} />}
              title="Guest-first security"
              body="No phone number, SIM, or OTP needed. Backend issues short-lived LiveKit tokens; API secrets stay server-side."
            />
            <Feature
              icon={<Signal size={21} />}
              title="Resilient connections"
              body="Automatic reconnection handling, live connection quality indicators, and optional STUN/TURN support."
            />
            <Feature
              icon={<Flag size={21} />}
              title="Abuse reporting & admin"
              body="Integrated reporting flow and a separately authenticated administrator dashboard for oversight and health."
            />
          </div>
        </div>
      </section>

      <section id="how-it-works" className="section section-muted">
        <div className="container">
          <SectionHeader
            kicker="HOW IT WORKS"
            title="Start a call in three simple steps."
            body="Open in any modern desktop or mobile browser connected to the internet or your private network."
          />
          <div className="steps-grid">
            <Step
              number="01"
              title="Create or enter a code"
              body="Generate a random high-entropy invitation link and QR code, or paste a room code you received."
            />
            <Step
              number="02"
              title="Check your camera & mic"
              body="Choose a display name, grant browser permissions, and preview your audio and video before entering."
            />
            <Step
              number="03"
              title="Meet & collaborate"
              body="Switch between Gallery and Active Speaker views, share your screen, and manage participants in real time."
            />
          </div>
        </div>
      </section>

      <section id="security" className="section">
        <div className="container">
          <div className="trust-banner glass-card">
            <div>
              <span className="section-kicker">SECURITY & PRIVACY</span>
              <h2>Engineered for real-world trust.</h2>
              <p className="trust-copy">
                Room capacity is enforced server-side based on your configured LiveKit SFU limits. Camera and
                microphone media are never permanently stored in the database.
              </p>
              <div className="trust-list">
                <span className="trust-item">
                  <Check size={16} /> No permanent media recordings
                </span>
                <span className="trust-item">
                  <Check size={16} /> HTTPS required in production
                </span>
                <span className="trust-item">
                  <Check size={16} /> Rate limiting, CORS & XSS defenses
                </span>
                <span className="trust-item">
                  <Check size={16} /> Separate admin authentication
                </span>
              </div>
            </div>
            <div className="tech-stack-grid">
              <div className="tech-chip">
                <strong>WebRTC + SFU</strong>
                <span>LiveKit media routing</span>
              </div>
              <div className="tech-chip">
                <strong>Opus · VP8 / H.264</strong>
                <span>Adaptive media codecs</span>
              </div>
              <div className="tech-chip">
                <strong>STUN / TURN</strong>
                <span>NAT traversal ready</span>
              </div>
              <div className="tech-chip">
                <strong>SQLite / PostgreSQL</strong>
                <span>Dev & production storage</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="container">
          <div className="footer-inner">
            <div className="footer-brand">
              <Logo small />
              <p>Professional browser-based video conferencing without phone numbers or mandatory accounts.</p>
            </div>
            <div className="footer-links">
              <a href="#features">Features</a>
              <a href="#how-it-works">How it works</a>
              <a href="#security">Security</a>
              <Link to="/admin">Admin dashboard</Link>
              <a href="https://docs.livekit.io/" target="_blank" rel="noreferrer">
                LiveKit docs <ExternalLink size={13} />
              </a>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} SP CONNECT</span>
            <span>Internet or a reachable local/private network is required for live video calling.</span>
          </div>
        </div>
      </footer>
    </main>
  );
}

function StatTile({ value, label, icon }) {
  return (
    <div className="stat-tile">
      <div className="stat-label">
        {icon}
        <span>{label}</span>
      </div>
      <div className="stat-value">{Number(value || 0).toLocaleString()}</div>
    </div>
  );
}

function Toggle({ label, detail, checked, onChange }) {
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

function SectionHeader({ kicker, title, body }) {
  return (
    <div className="section-header">
      <span className="section-kicker">{kicker}</span>
      <h2>{title}</h2>
      <p>{body}</p>
    </div>
  );
}

function Feature({ icon, title, body }) {
  return (
    <article className="feature-card glass-card">
      <div className="feature-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{body}</p>
    </article>
  );
}

function Step({ number, title, body }) {
  return (
    <article className="step-card glass-card">
      <span className="step-number">{number}</span>
      <h3>{title}</h3>
      <p>{body}</p>
    </article>
  );
}
