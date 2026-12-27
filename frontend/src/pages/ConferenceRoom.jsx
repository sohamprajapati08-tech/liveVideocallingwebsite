import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Copy,
  DoorOpen,
  Eye,
  Flag,
  Globe2,
  Link2,
  LockKeyhole,
  LogOut,
  Mic,
  MicOff,
  MonitorUp,
  RefreshCw,
  ShieldAlert,
  SwitchCamera,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { Room, RoomEvent, Track, VideoPresets } from 'livekit-client';
import { io } from 'socket.io-client';
import { api, clearRoomSession, createSocketOptions, getSocketUrl, saveRoomSession } from '../api.js';
import Logo from '../components/Logo.jsx';
import InviteModal from '../components/InviteModal.jsx';
import ReportModal from '../components/ReportModal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import ParticipantTile, {
  RoomAudioRenderer,
  getTrackPublication,
} from '../components/ParticipantTile.jsx';
import ParticipantsSidebar from '../components/ParticipantsSidebar.jsx';

function buildParticipantList(room) {
  if (!room) return [];
  return [
    { participant: room.localParticipant, isLocal: true },
    ...Array.from(room.remoteParticipants.values()).map((participant) => ({
      participant,
      isLocal: false,
    })),
  ];
}

export default function ConferenceRoom({
  roomCode,
  roomInfo,
  session,
  initialMediaPrefs,
  onSessionChange,
  showToast,
  onLeave,
}) {
  const leavingRef = useRef(false);
  const socketRef = useRef(null);
  const lkRoomRef = useRef(null);
  const facingModeRef = useRef('user');
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const [lkRoom, setLkRoom] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [dbParticipants, setDbParticipants] = useState([]);
  const [myPermissions, setMyPermissions] = useState({
    canPublishAudio: session.participant?.canPublishAudio !== false,
    canPublishVideo: session.participant?.canPublishVideo !== false,
    canScreenShare: session.participant?.canScreenShare !== false,
  });

  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState('connecting');
  const [connectError, setConnectError] = useState('');
  const [fatalExit, setFatalExit] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);

  const [micOn, setMicOn] = useState(initialMediaPrefs?.micEnabled !== false);
  const [cameraOn, setCameraOn] = useState(initialMediaPrefs?.camEnabled !== false);
  const [screenOn, setScreenOn] = useState(false);
  const [speakerView, setSpeakerView] = useState(false);
  const [sidebar, setSidebar] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 960 : true));
  const [activeSpeakerIds, setActiveSpeakerIds] = useState(() => new Set());
  const [primarySpeaker, setPrimarySpeaker] = useState('');

  const [waitingRequests, setWaitingRequests] = useState([]);
  const [roomSettings, setRoomSettings] = useState(roomInfo || {});
  const [inviteOpen, setInviteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [copyDone, setCopyDone] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const isHost = Boolean(session.participant?.isHost);
  const identity = session.participant?.identity;
  const hostIdentity = roomSettings?.hostIdentity || roomInfo?.hostIdentity;

  const directoryByIdentity = useMemo(() => {
    const map = new Map();
    for (const p of dbParticipants) map.set(p.identity, p);
    return map;
  }, [dbParticipants]);

  const syncLocalMediaState = useCallback((roomInstance) => {
    if (!roomInstance) return;
    setMicOn(Boolean(roomInstance.localParticipant.isMicrophoneEnabled));
    setCameraOn(Boolean(roomInstance.localParticipant.isCameraEnabled));
    setScreenOn(Boolean(roomInstance.localParticipant.isScreenShareEnabled));
  }, []);

  // Main LiveKit + Socket.IO lifecycle
  useEffect(() => {
    let mounted = true;
    let instance = null;
    let tokenRefreshTimer = null;

    const updateParticipants = () => {
      if (mounted && instance) {
        setParticipants(buildParticipantList(instance));
        syncLocalMediaState(instance);
      }
    };

    const scheduleTokenRefresh = (expiresAtIso) => {
      if (tokenRefreshTimer) window.clearTimeout(tokenRefreshTimer);
      if (!expiresAtIso) return;
      const msUntilRefresh = Math.max(30000, new Date(expiresAtIso).getTime() - Date.now() - 60000);
      tokenRefreshTimer = window.setTimeout(async () => {
        if (!mounted || leavingRef.current) return;
        try {
          const refreshed = await api(`/rooms/${encodeURIComponent(roomCode)}/token`, {
            method: 'POST',
            sessionToken: sessionRef.current.sessionToken,
            body: JSON.stringify({}),
          });
          const nextSession = {
            ...sessionRef.current,
            livekit: refreshed.livekit,
            participant: refreshed.participant,
          };
          saveRoomSession(roomCode, nextSession);
          onSessionChange(nextSession);
          scheduleTokenRefresh(refreshed.livekit?.expiresAt);
        } catch {
          // Next reconnect attempt will handle token error honestly
        }
      }, msUntilRefresh);
    };

    // Single Socket.IO connection for the entire room session
    const socket = io(getSocketUrl(), createSocketOptions());
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('room:subscribe', { sessionToken: sessionRef.current.sessionToken }, (res) => {
        if (!res?.ok && mounted && !leavingRef.current) {
          setConnectError(res?.error || 'Unable to subscribe to room updates.');
        }
      });
    });

    socket.on('participants:updated', ({ participants: list }) => {
      if (mounted && Array.isArray(list)) {
        setDbParticipants(list);
      }
    });

    socket.on('room:updated', ({ room }) => {
      if (mounted && room) setRoomSettings(room);
    });

    socket.on('room:ended', ({ reason }) => {
      if (!mounted) return;
      setFatalExit(true);
      setConnectError(
        reason === 'ended_by_admin'
          ? 'An administrator ended this room.'
          : 'The host ended this room for all participants.'
      );
      setConnection('disconnected');
      lkRoomRef.current?.disconnect();
    });

    socket.on('moderation:kicked', ({ targetIdentity }) => {
      if (targetIdentity === identity && mounted) {
        setFatalExit(true);
        setConnectError('You were removed from this room by the host or an administrator.');
        setConnection('disconnected');
        lkRoomRef.current?.disconnect();
      }
    });

    socket.on('moderation:mute-request', ({ targetIdentity, muted }) => {
      if (targetIdentity === identity && mounted && muted) {
        lkRoomRef.current?.localParticipant.setMicrophoneEnabled(false).catch(() => {});
        setMicOn(false);
        showToast('Your microphone was muted by the host.', 'warning');
      }
    });

    socket.on('moderation:permissions-updated', ({ targetIdentity, participant: updated }) => {
      if (!mounted || !updated) return;
      if (targetIdentity === identity) {
        setMyPermissions({
          canPublishAudio: updated.canPublishAudio !== false,
          canPublishVideo: updated.canPublishVideo !== false,
          canScreenShare: updated.canScreenShare !== false,
        });
        const local = lkRoomRef.current?.localParticipant;
        if (local) {
          if (updated.canPublishAudio === false) {
            local.setMicrophoneEnabled(false).catch(() => {});
            setMicOn(false);
          }
          if (updated.canPublishVideo === false) {
            local.setCameraEnabled(false).catch(() => {});
            setCameraOn(false);
          }
          if (updated.canScreenShare === false) {
            local.setScreenShareEnabled(false).catch(() => {});
            setScreenOn(false);
          }
        }
        showToast('The host updated your media permissions.', 'info');
      }
    });

    socket.on('waiting-room:new', (request) => {
      if (mounted && isHost) {
        setWaitingRequests((items) => [...items.filter((i) => i.id !== request.id), request]);
        showToast(`${request.displayName} is waiting to join.`, 'info');
      }
    });

    socket.on('waiting-room:updated', ({ requests }) => {
      if (mounted && isHost && Array.isArray(requests)) {
        setWaitingRequests(requests);
      }
    });

    // Load initial DB room state
    api(`/rooms/${encodeURIComponent(roomCode)}/state`, {
      sessionToken: sessionRef.current.sessionToken,
    })
      .then((data) => {
        if (!mounted) return;
        setRoomSettings(data.room);
        setDbParticipants(data.participants || []);
        setWaitingRequests(data.waitingRequests || []);
        if (data.participant) {
          setMyPermissions({
            canPublishAudio: data.participant.canPublishAudio !== false,
            canPublishVideo: data.participant.canPublishVideo !== false,
            canScreenShare: data.participant.canScreenShare !== false,
          });
        }
      })
      .catch((err) => {
        if (mounted) {
          setConnectError(err.message);
          setFatalExit(true);
        }
      });

    async function connectLiveKit() {
      setLoading(true);
      setConnectError('');
      setConnection('connecting');

      try {
        let currentSession = sessionRef.current;
        if (!currentSession.livekit?.token || reconnectTick > 0) {
          const refreshed = await api(`/rooms/${encodeURIComponent(roomCode)}/token`, {
            method: 'POST',
            sessionToken: currentSession.sessionToken,
            body: JSON.stringify({}),
          });
          currentSession = {
            ...currentSession,
            livekit: refreshed.livekit,
            participant: refreshed.participant,
          };
          saveRoomSession(roomCode, currentSession);
          onSessionChange(currentSession);
        }

        if (!currentSession.livekit?.configured || !currentSession.livekit?.token) {
          throw new Error(
            'LiveKit SFU is not configured on the backend yet. Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in .env to enable real-time audio and video calling.'
          );
        }

        const preferredCodec = currentSession.livekit.preferredVideoCodec || 'vp8';
        const customIceServers = Array.isArray(currentSession.livekit.iceServers)
          ? currentSession.livekit.iceServers
          : [];

        instance = new Room({
          adaptiveStream: true,
          dynacast: true,
          stopLocalTrackOnUnpublish: true,
          audioCaptureDefaults: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          videoCaptureDefaults: {
            resolution: VideoPresets.h720.resolution,
          },
          publishDefaults: {
            videoCodec: preferredCodec,
            simulcast: true,
            dtx: true,
            red: true,
            videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360, VideoPresets.h720],
          },
        });
        lkRoomRef.current = instance;

        instance.on(RoomEvent.ParticipantConnected, updateParticipants);
        instance.on(RoomEvent.ParticipantDisconnected, updateParticipants);
        instance.on(RoomEvent.TrackSubscribed, updateParticipants);
        instance.on(RoomEvent.TrackUnsubscribed, updateParticipants);
        instance.on(RoomEvent.TrackPublished, updateParticipants);
        instance.on(RoomEvent.TrackUnpublished, updateParticipants);
        instance.on(RoomEvent.LocalTrackPublished, updateParticipants);
        instance.on(RoomEvent.LocalTrackUnpublished, (pub) => {
          updateParticipants();
          if (pub.source === Track.Source.ScreenShare && mounted) {
            setScreenOn(false);
            showToast('Screen sharing stopped.', 'info');
          }
        });
        instance.on(RoomEvent.TrackMuted, updateParticipants);
        instance.on(RoomEvent.TrackUnmuted, updateParticipants);
        instance.on(RoomEvent.ConnectionQualityChanged, updateParticipants);
        instance.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
          if (!mounted) return;
          setActiveSpeakerIds(new Set(speakers.map((s) => s.identity)));
          const remoteSpeaker = speakers.find((s) => s.identity !== identity);
          setPrimarySpeaker(remoteSpeaker?.identity || speakers[0]?.identity || '');
        });
        instance.on(RoomEvent.ConnectionStateChanged, (state) => {
          if (mounted && !leavingRef.current) {
            setConnection(String(state).toLowerCase());
          }
        });
        instance.on(RoomEvent.Reconnecting, () => {
          if (mounted) showToast('Connection interrupted. Reconnecting…', 'warning');
        });
        instance.on(RoomEvent.Reconnected, () => {
          if (mounted) {
            setConnection('connected');
            showToast('Reconnected to the meeting.');
            updateParticipants();
          }
        });
        instance.on(RoomEvent.MediaDevicesError, (err) => {
          if (mounted) {
            showToast(`Media device error: ${err.message || 'Check camera/mic permissions.'}`, 'error');
          }
        });
        instance.on(RoomEvent.Disconnected, () => {
          if (mounted && !leavingRef.current) {
            setConnection('disconnected');
          }
        });

        const connectOptions = customIceServers.length
          ? { rtcConfig: { iceServers: customIceServers } }
          : undefined;

        await instance.connect(
          currentSession.livekit.livekitUrl,
          currentSession.livekit.token,
          connectOptions
        );

        if (!mounted) {
          instance.disconnect();
          return;
        }

        setLkRoom(instance);
        setConnection('connected');
        updateParticipants();
        scheduleTokenRefresh(currentSession.livekit.expiresAt);

        const wantMic =
          currentSession.participant?.canPublishAudio !== false &&
          initialMediaPrefs?.micEnabled !== false;
        const wantCam =
          currentSession.participant?.canPublishVideo !== false &&
          initialMediaPrefs?.camEnabled !== false;

        const mediaErrors = [];
        if (wantMic) {
          try {
            await instance.localParticipant.setMicrophoneEnabled(true);
          } catch (err) {
            mediaErrors.push(`microphone (${err.name === 'NotAllowedError' ? 'permission denied' : err.message})`);
          }
        }
        if (wantCam) {
          try {
            await instance.localParticipant.setCameraEnabled(true);
          } catch (err) {
            mediaErrors.push(`camera (${err.name === 'NotAllowedError' ? 'permission denied' : err.message})`);
          }
        }
        if (mounted) {
          syncLocalMediaState(instance);
          if (mediaErrors.length) {
            showToast(`Joined without ${mediaErrors.join(' and ')}. You can enable them later.`, 'warning');
          }
          setLoading(false);
        }
      } catch (err) {
        if (mounted) {
          setConnectError(err.message);
          setConnection('disconnected');
          setLoading(false);
        }
      }
    }

    connectLiveKit();

    return () => {
      mounted = false;
      if (tokenRefreshTimer) window.clearTimeout(tokenRefreshTimer);
      socket.disconnect();
      socketRef.current = null;
      if (instance) {
        instance.disconnect();
        lkRoomRef.current = null;
      }
    };
  }, [roomCode, reconnectTick]);

  // Emit lightweight media presence over the single existing socket
  useEffect(() => {
    if (!socketRef.current?.connected || leavingRef.current) return;
    socketRef.current.emit('room:media-state', {
      micEnabled: micOn,
      camEnabled: cameraOn,
      screenSharing: screenOn,
    });
  }, [micOn, cameraOn, screenOn]);

  async function toggleMic() {
    if (!lkRoom) return;
    if (!micOn && !myPermissions.canPublishAudio) {
      showToast('The host has disabled your microphone permission.', 'warning');
      return;
    }
    try {
      const next = !micOn;
      await lkRoom.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch (err) {
      showToast(
        err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow access in your browser settings.'
          : `Microphone error: ${err.message}`,
        'error'
      );
    }
  }

  async function toggleCamera() {
    if (!lkRoom) return;
    if (!cameraOn && !myPermissions.canPublishVideo) {
      showToast('The host has disabled your camera permission.', 'warning');
      return;
    }
    try {
      const next = !cameraOn;
      await lkRoom.localParticipant.setCameraEnabled(next);
      setCameraOn(next);
    } catch (err) {
      showToast(
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow access in your browser settings.'
          : `Camera error: ${err.message}`,
        'error'
      );
    }
  }

  async function toggleScreenShare() {
    if (!lkRoom) return;
    if (!screenOn && !myPermissions.canScreenShare) {
      showToast('The host has disabled screen sharing for your account.', 'warning');
      return;
    }
    if (!screenOn && !navigator.mediaDevices?.getDisplayMedia) {
      showToast('Screen sharing is not supported by this browser or device.', 'warning');
      return;
    }
    try {
      const next = !screenOn;
      await lkRoom.localParticipant.setScreenShareEnabled(next, {
        audio: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'include',
      });
      setScreenOn(next);
      if (next) showToast('You are now sharing your screen.');
    } catch (err) {
      setScreenOn(false);
      if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
        showToast('Screen-sharing permission was cancelled or denied.', 'warning');
      } else {
        showToast(`Screen sharing unavailable: ${err.message}`, 'error');
      }
    }
  }

  async function switchCamera() {
    if (!lkRoom) return;
    try {
      const inputs = await navigator.mediaDevices.enumerateDevices();
      const cameras = inputs.filter((d) => d.kind === 'videoinput' && d.deviceId);
      if (cameras.length >= 2) {
        const currentId = lkRoom.localParticipant
          .getTrackPublication(Track.Source.Camera)
          ?.track?.mediaStreamTrack?.getSettings()?.deviceId;
        const currentIdx = cameras.findIndex((d) => d.deviceId === currentId);
        const nextDevice = cameras[(currentIdx + 1) % cameras.length];
        await lkRoom.switchActiveDevice('videoinput', nextDevice.deviceId);
        showToast(`Switched camera${nextDevice.label ? `: ${nextDevice.label}` : ''}.`);
        return;
      }

      // Mobile facingMode fallback when enumerateDevices returns <2 IDs
      const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
      const camPub = lkRoom.localParticipant.getTrackPublication(Track.Source.Camera);
      if (camPub?.track?.restartTrack) {
        await camPub.track.restartTrack({ facingMode: nextFacing });
        facingModeRef.current = nextFacing;
        showToast(`Switched to ${nextFacing === 'user' ? 'front' : 'rear'} camera.`);
      } else {
        showToast('No alternate camera was detected on this device.', 'warning');
      }
    } catch (err) {
      showToast(`Could not switch camera: ${err.message}`, 'error');
    }
  }

  async function leave(endRoom = false) {
    if (actionBusy) return;
    setActionBusy(true);
    leavingRef.current = true;
    setConnection('leaving');
    try {
      if (endRoom && isHost) {
        await api(`/rooms/${encodeURIComponent(roomCode)}/end`, {
          method: 'POST',
          sessionToken: session.sessionToken,
          body: JSON.stringify({}),
        });
      } else {
        await api(`/rooms/${encodeURIComponent(roomCode)}/leave`, {
          method: 'POST',
          sessionToken: session.sessionToken,
          body: JSON.stringify({}),
        });
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      lkRoomRef.current?.disconnect();
      socketRef.current?.disconnect();
      clearRoomSession(roomCode);
      setActionBusy(false);
      setEndConfirmOpen(false);
      onLeave();
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/room/${encodeURIComponent(roomCode)}`);
      setCopyDone(true);
      showToast('Invitation link copied.');
      window.setTimeout(() => setCopyDone(false), 1800);
    } catch {
      showToast('Clipboard access blocked. Open Invite to copy manually.', 'error');
    }
  }

  async function handleMuteParticipant(targetIdentity, muted) {
    try {
      await api(`/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(targetIdentity)}/mute`, {
        method: 'POST',
        sessionToken: session.sessionToken,
        body: JSON.stringify({ muted }),
      });
      showToast('Participant mute request sent.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleRemoveParticipant(targetIdentity, displayName) {
    try {
      await api(`/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(targetIdentity)}/remove`, {
        method: 'POST',
        sessionToken: session.sessionToken,
        body: JSON.stringify({}),
      });
      showToast(`${displayName || 'Participant'} removed from room.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleUpdatePermissions(targetIdentity, permissions) {
    try {
      const result = await api(
        `/rooms/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(targetIdentity)}/permissions`,
        {
          method: 'PATCH',
          sessionToken: session.sessionToken,
          body: JSON.stringify(permissions),
        }
      );
      setDbParticipants((items) =>
        items.map((p) => (p.identity === targetIdentity ? result.participant : p))
      );
      showToast('Participant permissions updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleUpdateSetting(key, value) {
    const prev = roomSettings;
    setRoomSettings((cur) => ({ ...cur, [key]: value }));
    try {
      const result = await api(`/rooms/${encodeURIComponent(roomCode)}/settings`, {
        method: 'PATCH',
        sessionToken: session.sessionToken,
        body: JSON.stringify({ [key]: value }),
      });
      setRoomSettings(result.room);
      showToast('Room setting updated.');
    } catch (err) {
      setRoomSettings(prev);
      showToast(err.message, 'error');
    }
  }

  async function handleDecideWaiting(requestId, decision) {
    try {
      const result = await api(
        `/rooms/${encodeURIComponent(roomCode)}/waiting/${encodeURIComponent(requestId)}/${decision}`,
        {
          method: 'POST',
          sessionToken: session.sessionToken,
          body: JSON.stringify({}),
        }
      );
      setWaitingRequests(result.pending || []);
      showToast(decision === 'approve' ? 'Participant admitted.' : 'Join request denied.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const screenEntry = participants.find(({ participant }) =>
    getTrackPublication(participant, Track.Source.ScreenShare)
  );
  const focusEntry =
    participants.find(({ participant }) => participant.identity === primarySpeaker) || participants[0];
  const filmstripEntries = participants.filter(
    (entry) => entry.participant.identity !== focusEntry?.participant.identity
  );

  const connectionLabel =
    connection === 'connected'
      ? 'Connected'
      : connection === 'reconnecting' || connection === 'signalreconnecting'
        ? 'Reconnecting…'
        : connection === 'connecting'
          ? 'Connecting…'
          : connection === 'leaving'
            ? 'Leaving…'
            : 'Disconnected';

  const gridCountClass =
    participants.length <= 4 ? `count-${Math.max(1, participants.length)}` : 'count-many';

  const renderTile = (entry, { compact = false } = {}) => {
    const id = entry.participant.identity;
    const tileMic = entry.isLocal ? micOn : Boolean(entry.participant.isMicrophoneEnabled);
    const tileCam = entry.isLocal ? cameraOn : Boolean(entry.participant.isCameraEnabled);
    return (
      <ParticipantTile
        key={id}
        entry={entry}
        source={Track.Source.Camera}
        compact={compact}
        speaking={activeSpeakerIds.has(id)}
        isMe={id === identity}
        micEnabled={tileMic}
        camEnabled={tileCam}
      />
    );
  };

  return (
    <div className="room-shell">
      <header className="room-topbar">
        <div className="room-topbar-left">
          <Logo small />
          <span className="room-title-text">{roomSettings?.title || roomInfo?.title || 'SP CONNECT Room'}</span>
          <button type="button" className="room-code-pill" onClick={() => setInviteOpen(true)} title="Share or view QR code">
            <span className="pulse-dot" />
            <span>{roomCode}</span>
            {copyDone ? <Check size={14} /> : <Link2 size={14} />}
          </button>
          {roomSettings?.isLocked && (
            <span className="badge badge-warning desktop-label">
              <LockKeyhole size={12} /> Locked
            </span>
          )}
        </div>

        <div className="room-topbar-right">
          <span className={`connection-status ${connection}`}>
            <span className="status-dot" />
            {connectionLabel}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copyInvite} title="Copy invitation link">
            {copyDone ? <Check size={15} /> : <Copy size={15} />}
            <span className="desktop-label">{copyDone ? 'Copied' : 'Copy link'}</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReportOpen(true)} title="Report a concern">
            <Flag size={15} />
            <span className="desktop-label">Report</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSidebar((open) => !open)}
            title="Toggle participants sidebar"
          >
            <Users size={16} />
            <span>{participants.length || dbParticipants.length}</span>
            {isHost && waitingRequests.length > 0 && (
              <span className="inline-wait-dot">{waitingRequests.length}</span>
            )}
          </button>
        </div>
      </header>

      {roomSettings?.isPublic && (
        <div className="room-banner-stack">
          <div className="room-banner room-banner-warn">
            <span className="banner-msg">
              <Globe2 size={15} />
              <span>Public room warning: anyone with the invitation link may join.</span>
            </span>
            <button type="button" className="icon-btn" onClick={() => setInviteOpen(true)} aria-label="Open invite dialog">
              <Copy size={14} />
            </button>
          </div>
        </div>
      )}

      {connectError && (
        <div className="room-banner-stack">
          <div className="room-banner room-banner-error" role="alert">
            <span className="banner-msg">
              <ShieldAlert size={16} />
              <span>{connectError}</span>
            </span>
            <div className="banner-actions">
              {!fatalExit && session.livekit?.configured && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => setReconnectTick((t) => t + 1)}
                >
                  <RefreshCw size={14} /> Reconnect
                </button>
              )}
              {(fatalExit || !session.livekit?.configured) && (
                <Link to="/" className="btn btn-sm btn-secondary" onClick={() => clearRoomSession(roomCode)}>
                  Return home
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {loading && !connectError && (
        <div className="connecting-overlay">
          <span className="spinner" />
          <strong>Connecting to your room…</strong>
          <span>Allow camera and microphone permissions when prompted by your browser.</span>
        </div>
      )}

      <div className="room-workspace">
        <section className="room-stage">
          {screenEntry ? (
            <div className="speaker-layout">
              <div className="screen-stage-wrap">
                <ParticipantTile
                  entry={screenEntry}
                  source={Track.Source.ScreenShare}
                  isScreenStage
                  isMe={screenEntry.participant.identity === identity}
                />
                <span className="screen-stage-badge">
                  <MonitorUp size={15} />
                  {screenEntry.isLocal
                    ? 'You are sharing your screen'
                    : `${screenEntry.participant.name || 'Participant'} is sharing`}
                </span>
              </div>
              <div className="filmstrip">{participants.map((entry) => renderTile(entry, { compact: true }))}</div>
            </div>
          ) : speakerView && participants.length > 1 ? (
            <div className="speaker-layout">
              <div className="speaker-main">{focusEntry && renderTile(focusEntry)}</div>
              <div className="filmstrip">{filmstripEntries.map((entry) => renderTile(entry, { compact: true }))}</div>
            </div>
          ) : (
            <div className={`video-grid ${gridCountClass}`}>
              {participants.map((entry) => renderTile(entry))}
              {participants.length === 0 && (
                <div className="empty-video-state">
                  <div className="preview-orbit">
                    <Users size={36} />
                  </div>
                  <strong>{connectError ? 'Media server unavailable' : 'Preparing conference stage'}</strong>
                  <span>
                    {connectError ||
                      'Grant camera and microphone permissions when prompted to start your video call.'}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        {sidebar && (
          <ParticipantsSidebar
            participants={participants}
            dbParticipants={dbParticipants}
            directoryByIdentity={directoryByIdentity}
            isHost={isHost}
            hostIdentity={hostIdentity}
            waitingRequests={waitingRequests}
            roomSettings={roomSettings}
            localMediaState={{ micOn, cameraOn, screenOn }}
            onClose={() => setSidebar(false)}
            onCopyInvite={copyInvite}
            onOpenInvite={() => setInviteOpen(true)}
            onDecideWaiting={handleDecideWaiting}
            onMuteParticipant={handleMuteParticipant}
            onRemoveParticipant={handleRemoveParticipant}
            onUpdatePermissions={handleUpdatePermissions}
            onUpdateSetting={handleUpdateSetting}
          />
        )}
      </div>

      {/* Single audio renderer prevents double audio during screen sharing */}
      <RoomAudioRenderer participants={participants} />

      <footer className="control-bar-wrap">
        <div className="control-bar">
          <ControlButton
            icon={micOn ? <Mic size={19} /> : <MicOff size={19} />}
            label={micOn ? 'Mute' : 'Unmute'}
            off={!micOn}
            onClick={toggleMic}
            disabled={!lkRoom || (!micOn && !myPermissions.canPublishAudio)}
          />
          <ControlButton
            icon={cameraOn ? <Video size={19} /> : <VideoOff size={19} />}
            label={cameraOn ? 'Stop video' : 'Start video'}
            off={!cameraOn}
            onClick={toggleCamera}
            disabled={!lkRoom || (!cameraOn && !myPermissions.canPublishVideo)}
          />
          <ControlButton
            icon={<MonitorUp size={19} />}
            label={screenOn ? 'Stop share' : 'Share screen'}
            active={screenOn}
            onClick={toggleScreenShare}
            disabled={!lkRoom || (!screenOn && !myPermissions.canScreenShare)}
          />
          <ControlButton
            icon={<SwitchCamera size={19} />}
            label="Flip cam"
            onClick={switchCamera}
            disabled={!lkRoom}
          />
          <ControlButton
            icon={speakerView ? <Users size={19} /> : <Eye size={19} />}
            label={speakerView ? 'Gallery' : 'Speaker view'}
            active={speakerView}
            onClick={() => setSpeakerView((v) => !v)}
          />
          <ControlButton
            icon={<Link2 size={18} />}
            label="Invite"
            onClick={() => setInviteOpen(true)}
          />
          {isHost && (
            <ControlButton
              icon={<LogOut size={18} />}
              label="End room"
              danger
              onClick={() => setEndConfirmOpen(true)}
              disabled={actionBusy}
            />
          )}
          <ControlButton
            icon={<DoorOpen size={19} />}
            label="Leave"
            danger={!isHost}
            onClick={() => leave(false)}
            disabled={actionBusy}
          />
        </div>
      </footer>

      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roomCode={roomCode}
        roomTitle={roomSettings?.title || roomInfo?.title}
        isPublic={Boolean(roomSettings?.isPublic)}
        hasPassword={Boolean(roomSettings?.hasPassword)}
        showToast={showToast}
      />

      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        roomCode={roomCode}
        sessionToken={session.sessionToken}
        reporterName={session.participant?.displayName || 'Guest'}
        participants={dbParticipants}
        myIdentity={identity}
        showToast={showToast}
      />

      <ConfirmModal
        open={endConfirmOpen}
        title="End room for everyone?"
        message="This will immediately disconnect all participants and close this room permanently."
        confirmLabel="End room"
        danger
        busy={actionBusy}
        onConfirm={() => leave(true)}
        onClose={() => setEndConfirmOpen(false)}
      />
    </div>
  );
}

function ControlButton({ icon, label, onClick, off, active, danger, disabled }) {
  return (
    <button
      type="button"
      className={`ctrl-btn ${off ? 'off' : ''} ${active ? 'active' : ''} ${danger ? 'leave' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      {icon}
      <span className="ctrl-label">{label}</span>
    </button>
  );
}
