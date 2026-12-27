export const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function createSocketOptions() {
  return {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: true,
  };
}

export function getSocketUrl() {
  return API_BASE || undefined;
}

export async function api(path, { sessionToken, ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (sessionToken) headers.set('X-Room-Session', sessionToken);

  const response = await fetch(`${API_BASE}/api${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : {};
  if (!response.ok) {
    if (response.status === 404 && !contentType.includes('application/json')) {
      throw new Error(
        'Backend API not found (404). Make sure the Node.js server is deployed and VITE_API_BASE_URL points to it.'
      );
    }
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}

export function saveRoomSession(roomCode, result) {
  sessionStorage.setItem(
    `sp-room:${roomCode}`,
    JSON.stringify({
      sessionToken: result.sessionToken,
      participant: result.participant,
      livekit: result.livekit,
    })
  );
}

export function readRoomSession(roomCode) {
  try {
    return JSON.parse(sessionStorage.getItem(`sp-room:${roomCode}`) || 'null');
  } catch {
    return null;
  }
}

export function clearRoomSession(roomCode) {
  sessionStorage.removeItem(`sp-room:${roomCode}`);
}
