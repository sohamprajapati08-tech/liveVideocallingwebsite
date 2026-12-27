import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Cpu,
  Flag,
  LockKeyhole,
  LogOut,
  Radio,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { api, createSocketOptions, getSocketUrl } from '../api.js';
import Logo from '../components/Logo.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export default function AdminPage({ showToast }) {
  const [admin, setAdmin] = useState(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dashboard, setDashboard] = useState(null);
  const [tab, setTab] = useState('overview');

  // Filtering
  const [roomSearch, setRoomSearch] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState('all');
  const [reportFilter, setReportFilter] = useState('all');

  // Modals
  const [details, setDetails] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState({});

  const loadDashboard = useCallback(async () => {
    const data = await api('/admin/dashboard');
    setDashboard(data);
    return data;
  }, []);

  useEffect(() => {
    let active = true;
    api('/admin/me')
      .then(async (data) => {
        if (!active) return;
        setAdmin(data.admin);
        const result = await api('/admin/dashboard');
        if (active) setDashboard(result);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Real-time admin updates over Socket.IO
  useEffect(() => {
    if (!admin) return undefined;
    const socket = io(getSocketUrl(), createSocketOptions());
    socket.on('connect', () => {
      socket.emit('admin:subscribe', {});
    });
    socket.on('admin:refresh', () => {
      loadDashboard().catch(() => {});
    });
    socket.on('abuse:new', (report) => {
      showToast(`New abuse report in room ${report?.roomCode || ''}.`, 'warning');
      loadDashboard().catch(() => {});
    });
    return () => socket.disconnect();
  }, [admin, loadDashboard, showToast]);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAdmin(data.admin);
      setPassword('');
      await loadDashboard();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await api('/admin/logout', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      setAdmin(null);
      setDashboard(null);
    }
  }

  async function updateReport(report, nextStatus, nextNote) {
    try {
      await api(`/admin/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          adminNote: nextNote !== undefined ? nextNote : report.adminNote || '',
        }),
      });
      await loadDashboard();
      showToast('Abuse report updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function openDetails(room) {
    setDetailBusy(true);
    try {
      const result = await api(`/admin/rooms/${encodeURIComponent(room.id)}/details`);
      setDetails(result);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setDetailBusy(false);
    }
  }

  async function runConfirmedAction() {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.type === 'end-room') {
        await api(`/admin/rooms/${encodeURIComponent(confirmAction.room.id)}/end`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        showToast('Room ended for all participants.');
      } else if (confirmAction.type === 'remove-participant') {
        const p = confirmAction.participant;
        await api(
          `/admin/rooms/${encodeURIComponent(p.roomId)}/participants/${encodeURIComponent(p.identity)}/remove`,
          { method: 'POST', body: JSON.stringify({}) }
        );
        showToast(`Removed ${p.displayName}.`);
      }
      await loadDashboard();
      setConfirmAction(null);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setConfirmBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="center-screen">
        <span className="spinner" /> Checking administrator session…
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="admin-shell">
        <header className="navbar">
          <div className="container navbar-inner">
            <Logo />
            <Link to="/" className="btn btn-ghost btn-sm">
              <ArrowLeft size={16} /> Back to home
            </Link>
          </div>
        </header>
        <main className="admin-login-wrap">
          <form className="admin-login-card glass-card" onSubmit={login}>
            <div className="admin-lock-icon">
              <ShieldCheck size={26} />
            </div>
            <span className="section-kicker">RESTRICTED ACCESS</span>
            <h1>Administrator sign in</h1>
            <p className="prejoin-description">
              This dashboard is strictly separate from public guest room access.
            </p>
            <div className="field">
              <label htmlFor="admin-user">Username</label>
              <input
                className="input"
                id="admin-user"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="admin-password">Password</label>
              <input
                className="input"
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <div className="alert alert-error" role="alert">
                <ShieldAlert size={17} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}
            <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
              {busy ? (
                <>
                  <span className="spinner" /> Verifying…
                </>
              ) : (
                <>
                  Sign in <ArrowRight size={17} />
                </>
              )}
            </button>
            <p className="network-note">
              <LockKeyhole size={14} /> Guest sessions cannot access administrator endpoints.
            </p>
          </form>
        </main>
      </div>
    );
  }

  const metrics = dashboard?.metrics || {};
  const filteredRooms = (dashboard?.rooms || []).filter((room) => {
    const matchesStatus = roomStatusFilter === 'all' || room.status === roomStatusFilter;
    const q = roomSearch.trim().toLowerCase();
    const matchesSearch =
      !q || room.roomCode.toLowerCase().includes(q) || (room.title || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const filteredReports = (dashboard?.abuseReports || []).filter(
    (report) => reportFilter === 'all' || report.status === reportFilter
  );

  return (
    <div className="admin-shell">
      <header className="navbar">
        <div className="container navbar-inner">
          <Logo />
          <div className="nav-actions">
            <span className="badge badge-success">
              <ShieldCheck size={14} /> {admin.username}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="admin-main container">
        <div className="admin-header">
          <div>
            <span className="section-kicker">SP CONNECT OPERATIONS</span>
            <h1>Admin dashboard</h1>
            <p className="admin-subtitle">
              Real-time room monitoring, participant moderation, abuse reports, and server health.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              loadDashboard()
                .then(() => showToast('Dashboard refreshed.'))
                .catch((err) => showToast(err.message, 'error'))
            }
          >
            <RefreshCw size={16} /> Refresh data
          </button>
        </div>

        <nav className="admin-tabs" aria-label="Admin sections">
          {[
            ['overview', 'Overview'],
            ['rooms', 'Rooms'],
            ['participants', 'Participants'],
            ['reports', 'Abuse reports'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`admin-tab ${tab === key ? 'active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label}
              {key === 'reports' && metrics.openAbuseReports > 0 && (
                <span className="tab-count">{metrics.openAbuseReports}</span>
              )}
            </button>
          ))}
        </nav>

        {tab === 'overview' && <AdminOverview dashboard={dashboard} />}

        {tab === 'rooms' && (
          <section className="admin-panel glass-card">
            <div className="admin-toolbar">
              <h3>
                Room history <span className="badge badge-neutral">{filteredRooms.length}</span>
              </h3>
              <div className="admin-filter-row">
                <div className="admin-search">
                  <Search size={15} />
                  <input
                    className="input"
                    placeholder="Search code or title…"
                    value={roomSearch}
                    onChange={(e) => setRoomSearch(e.target.value)}
                  />
                </div>
                <select
                  className="select status-select"
                  value={roomStatusFilter}
                  onChange={(e) => setRoomStatusFilter(e.target.value)}
                  aria-label="Filter rooms by status"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="ended">Ended</option>
                </select>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Status</th>
                    <th>Participants</th>
                    <th>Settings</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRooms.length ? (
                    filteredRooms.map((room) => (
                      <tr key={room.id}>
                        <td>
                          <strong>{room.title}</strong>
                          <div className="table-secondary mono">{room.roomCode}</div>
                        </td>
                        <td>
                          <span
                            className={`badge ${room.status === 'active' ? 'badge-success' : 'badge-neutral'}`}
                          >
                            {room.status}
                          </span>
                        </td>
                        <td>
                          {room.activeParticipants} / {room.maxParticipants}
                          <div className="table-secondary">{room.totalParticipants} total joins</div>
                        </td>
                        <td>
                          <div className="badge-row-wrap">
                            {room.hasPassword && <span className="badge badge-info">Password</span>}
                            {room.isLocked && <span className="badge badge-warning">Locked</span>}
                            {room.waitingRoomEnabled && <span className="badge badge-purple">Waiting</span>}
                            {!room.hasPassword && !room.isLocked && !room.waitingRoomEnabled && (
                              <span className="table-secondary">Open</span>
                            )}
                          </div>
                        </td>
                        <td>{formatDate(room.createdAt)}</td>
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openDetails(room)}
                              disabled={detailBusy}
                            >
                              Details
                            </button>
                            {room.status === 'active' && (
                              <button
                                type="button"
                                className="btn btn-danger-soft btn-sm"
                                onClick={() => setConfirmAction({ type: 'end-room', room })}
                              >
                                End
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" className="empty-state">
                        No rooms match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'participants' && (
          <section className="admin-panel glass-card">
            <h3>
              Active participants{' '}
              <span className="badge badge-neutral">{dashboard?.activeParticipants?.length || 0}</span>
            </h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Room</th>
                    <th>Joined</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard?.activeParticipants?.length ? (
                    dashboard.activeParticipants.map((participant) => (
                      <tr key={participant.id}>
                        <td>
                          <strong>{participant.displayName}</strong>
                          {participant.isHost && <span className="badge badge-purple table-host">Host</span>}
                          <div className="table-secondary mono">{participant.identity}</div>
                        </td>
                        <td>
                          <span className="mono">{participant.roomCode}</span>
                          <div className="table-secondary">{participant.roomTitle}</div>
                        </td>
                        <td>{formatDate(participant.joinedAt)}</td>
                        <td>
                          {!participant.isHost ? (
                            <button
                              type="button"
                              className="btn btn-danger-soft btn-sm"
                              onClick={() =>
                                setConfirmAction({ type: 'remove-participant', participant })
                              }
                            >
                              Remove
                            </button>
                          ) : (
                            <span className="table-secondary">Host</span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="4" className="empty-state">
                        There are no active participants.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'reports' && (
          <section className="admin-panel glass-card">
            <div className="admin-toolbar">
              <h3>
                Abuse reports <span className="badge badge-neutral">{filteredReports.length}</span>
              </h3>
              <select
                className="select status-select"
                value={reportFilter}
                onChange={(e) => setReportFilter(e.target.value)}
                aria-label="Filter abuse reports by status"
              >
                <option value="all">All reports</option>
                <option value="open">Open</option>
                <option value="reviewing">Reviewing</option>
                <option value="resolved">Resolved</option>
                <option value="dismissed">Dismissed</option>
              </select>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Reporter & details</th>
                    <th>Room</th>
                    <th>Reason</th>
                    <th>Admin note</th>
                    <th>Submitted</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReports.length ? (
                    filteredReports.map((report) => {
                      const draft = noteDrafts[report.id] ?? report.adminNote ?? '';
                      return (
                        <tr key={report.id}>
                          <td>
                            <strong>{report.reporterName}</strong>
                            <div className="table-secondary">
                              {report.details || 'No additional details'}
                            </div>
                            {report.reportedIdentity && (
                              <div className="table-secondary mono">
                                Reported: {report.reportedIdentity}
                              </div>
                            )}
                          </td>
                          <td className="mono">{report.roomCode}</td>
                          <td style={{ textTransform: 'capitalize' }}>
                            {report.reason.replaceAll('_', ' ')}
                          </td>
                          <td>
                            <div className="note-edit-row">
                              <input
                                className="input note-input"
                                placeholder="Add internal note…"
                                value={draft}
                                onChange={(e) =>
                                  setNoteDrafts((cur) => ({ ...cur, [report.id]: e.target.value }))
                                }
                              />
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => updateReport(report, report.status, draft)}
                              >
                                Save
                              </button>
                            </div>
                          </td>
                          <td>{formatDate(report.createdAt)}</td>
                          <td>
                            <select
                              className="select status-select"
                              value={report.status}
                              onChange={(e) => updateReport(report, e.target.value, draft)}
                              aria-label={`Update status for report by ${report.reporterName}`}
                            >
                              <option value="open">Open</option>
                              <option value="reviewing">Reviewing</option>
                              <option value="resolved">Resolved</option>
                              <option value="dismissed">Dismissed</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="6" className="empty-state">
                        No abuse reports match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {details && (
          <div
            className="modal-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setDetails(null);
            }}
          >
            <div className="modal-panel modal-lg" role="dialog" aria-modal="true">
              <div className="modal-header">
                <h3>
                  Room history · <span className="mono">{details.room.roomCode}</span>
                </h3>
                <button type="button" className="icon-btn" onClick={() => setDetails(null)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <p className="modal-copy">
                {details.room.title} · {details.room.status} · Created {formatDate(details.room.createdAt)}
              </p>
              <h4 className="modal-section-title">Participants ({details.participants.length})</h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Status</th>
                      <th>Joined</th>
                      <th>Left</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.participants.map((p) => (
                      <tr key={p.id}>
                        <td>
                          {p.displayName}
                          {p.isHost ? ' · Host' : ''}
                        </td>
                        <td>{p.status}</td>
                        <td>{formatDate(p.joinedAt)}</td>
                        <td>{p.leftAt ? formatDate(p.leftAt) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h4 className="modal-section-title">Recent events</h4>
              <div className="event-list">
                {details.events.slice(0, 20).map((event) => (
                  <div key={event.id}>
                    <span>{event.eventType.replaceAll('_', ' ')}</span>
                    <time>{formatDate(event.createdAt)}</time>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <ConfirmModal
          open={Boolean(confirmAction)}
          title={
            confirmAction?.type === 'end-room'
              ? `End room ${confirmAction.room.roomCode}?`
              : `Remove ${confirmAction?.participant?.displayName}?`
          }
          message={
            confirmAction?.type === 'end-room'
              ? 'All participants will be immediately disconnected and the room will be marked as ended.'
              : 'This participant will be disconnected from the meeting and their session revoked.'
          }
          confirmLabel={confirmAction?.type === 'end-room' ? 'End room' : 'Remove'}
          danger
          busy={confirmBusy}
          onConfirm={runConfirmedAction}
          onClose={() => setConfirmAction(null)}
        />
      </main>

      <footer className="admin-footer">
        <div className="container">
          <span>
            <Shield size={14} /> Admin access is separate from guest room access.
          </span>
          <Link to="/">Return to SP CONNECT</Link>
        </div>
      </footer>
    </div>
  );
}

function AdminOverview({ dashboard }) {
  const metrics = dashboard?.metrics || {};
  const health = dashboard?.health;
  return (
    <>
      <div className="kpi-grid">
        <Kpi label="Active rooms" value={metrics.activeRooms || 0} icon={<Radio size={17} />} />
        <Kpi label="Active participants" value={metrics.activeParticipants || 0} icon={<Users size={17} />} />
        <Kpi label="Total rooms" value={metrics.totalRooms || 0} icon={<Activity size={17} />} />
        <Kpi label="Open reports" value={metrics.openAbuseReports || 0} icon={<Flag size={17} />} />
      </div>

      <div className="admin-grid-2">
        <section className="admin-panel glass-card">
          <h3>
            Server health{' '}
            <span className={`badge ${health?.status === 'ok' ? 'badge-success' : 'badge-warning'}`}>
              <span className="pulse-dot" />
              {health?.status || 'unknown'}
            </span>
          </h3>
          <div className="health-list">
            <HealthRow
              name="Database"
              value={
                health?.database?.healthy
                  ? `Healthy · ${health.database.client} · ${health.database.latencyMs} ms`
                  : 'Unavailable'
              }
              good={Boolean(health?.database?.healthy)}
            />
            <HealthRow
              name="LiveKit SFU"
              value={
                health?.livekit?.reachable
                  ? `Connected · ${health.livekit.latencyMs} ms · ${health.livekit.activeRooms} rooms`
                  : health?.livekit?.status || 'Unknown'
              }
              good={Boolean(health?.livekit?.reachable)}
            />
            <HealthRow
              name="Runtime memory"
              value={
                health?.memory
                  ? `RSS ${health.memory.rssMb} MB · Heap ${health.memory.heapUsedMb}/${health.memory.heapTotalMb} MB · Sys ${health.memory.systemUsedPercent}%`
                  : '—'
              }
              good={(health?.memory?.systemUsedPercent ?? 0) < 90}
            />
            <HealthRow
              name="Compute"
              value={
                health?.cpuCount
                  ? `${health.cpuCount} cores · Node ${health.nodeVersion || ''}`
                  : '—'
              }
              good
              icon={<Cpu size={13} />}
            />
            <HealthRow
              name="HTTPS & token TTL"
              value={`${health?.security?.httpsRequired ? 'HTTPS on' : 'HTTPS optional'} · ${health?.security?.tokenTtlSeconds || 900}s TTL · max ${health?.security?.absoluteMaxParticipants || 50}/room`}
              good={Boolean(health?.security?.httpsRequired)}
            />
            <HealthRow
              name="Uptime"
              value={`${Math.floor((health?.uptimeSeconds || 0) / 3600)}h ${Math.floor(
                ((health?.uptimeSeconds || 0) % 3600) / 60
              )}m`}
              good
            />
          </div>
        </section>

        <section className="admin-panel glass-card">
          <h3>
            Daily activity <span className="badge badge-neutral">Last 7 days</span>
          </h3>
          <div className="chart-legend">
            <span>
              <i className="legend-dot rooms" /> Rooms created
            </span>
            <span>
              <i className="legend-dot joins" /> Participant joins
            </span>
          </div>
          <ActivityChart days={dashboard?.dailyStats || []} />
        </section>
      </div>

      <section className="admin-panel glass-card">
        <h3>Recent room activity</h3>
        <div className="event-list">
          {dashboard?.recentEvents?.length ? (
            dashboard.recentEvents.slice(0, 12).map((event) => (
              <div key={event.id}>
                <span>
                  <strong>{event.eventType.replaceAll('_', ' ')}</strong>
                  <small>
                    {event.roomCode || 'Room'}
                    {event.actorIdentity ? ` · ${event.actorIdentity}` : ''}
                  </small>
                </span>
                <time>{formatDate(event.createdAt)}</time>
              </div>
            ))
          ) : (
            <div className="empty-state">No recent events.</div>
          )}
        </div>
      </section>
    </>
  );
}

function Kpi({ label, value, icon }) {
  return (
    <div className="kpi-card glass-card">
      <div className="kpi-label">
        <span>{label}</span>
        {icon}
      </div>
      <div className="kpi-value">{Number(value).toLocaleString()}</div>
    </div>
  );
}

function HealthRow({ name, value, good, icon }) {
  return (
    <div className="health-row">
      <span className="health-name">
        {icon}
        {name}
      </span>
      <span className={`health-value ${good ? 'healthy' : 'unhealthy'}`}>
        <i />
        {value}
      </span>
    </div>
  );
}

function ActivityChart({ days }) {
  if (!days.length) {
    return <div className="empty-state">Activity data appears here as rooms are used.</div>;
  }
  const max = Math.max(
    1,
    ...days.map((day) => Math.max(Number(day.rooms || 0), Number(day.joins || 0)))
  );
  return (
    <div className="chart-bars">
      {days.map((day) => {
        const rooms = Number(day.rooms || 0);
        const joins = Number(day.joins || 0);
        return (
          <div
            className="chart-col"
            key={day.date}
            title={`${day.date}: ${rooms} rooms, ${joins} joins`}
          >
            <div className="chart-pair">
              <span
                className="chart-bar rooms"
                style={{ height: `${Math.max(4, Math.round((rooms / max) * 100))}%` }}
              />
              <span
                className="chart-bar joins"
                style={{ height: `${Math.max(4, Math.round((joins / max) * 100))}%` }}
              />
            </div>
            <span className="chart-label">{String(day.date).slice(5)}</span>
          </div>
        );
      })}
    </div>
  );
}
