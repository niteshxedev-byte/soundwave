import { searchInnerTube } from './innertubeClient';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');

export function getStreamUrl(videoId) {
  return `yt://${encodeURIComponent(String(videoId || ''))}`;
}

// ==========================================
// Session & Auth Storage Helpers
// ==========================================
export function getStoredToken() {
  try {
    return localStorage.getItem('bitchord_auth_token');
  } catch {
    return null;
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem('bitchord_user_info');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredAuth(token, user) {
  try {
    if (token) localStorage.setItem('bitchord_auth_token', token);
    if (user) localStorage.setItem('bitchord_user_info', JSON.stringify(user));
  } catch (err) {
    console.warn('[Auth] Storage save error:', err);
  }
}

export function clearStoredAuth() {
  try {
    localStorage.removeItem('bitchord_auth_token');
    localStorage.removeItem('bitchord_user_info');
  } catch (err) {
    console.warn('[Auth] Storage clear error:', err);
  }
}

export function getAuthHeaders(customUserId) {
  const token = getStoredToken();
  const user = getStoredUser();
  const userId = customUserId || user?.id || 'user-local-1';
  const headers = {
    'x-user-id': userId,
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// ==========================================
// Authentication APIs
// ==========================================
export async function registerUser({ userName, email, password }) {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName, email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Registration failed');
  }
  if (data.token && data.user) {
    setStoredAuth(data.token, data.user);
  }
  return data;
}

export async function verifyRegisterOtp({ email, otp }) {
  const res = await fetch(`${API_BASE}/auth/verify-register-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'OTP verification failed');
  }
  if (data.token && data.user) {
    setStoredAuth(data.token, data.user);
  }
  return data;
}

export async function forgotPasswordApi(email) {
  const res = await fetch(`${API_BASE}/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Failed to send reset code');
  }
  return data;
}

export async function resetPasswordApi({ email, otp, newPassword }) {
  const res = await fetch(`${API_BASE}/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Password reset failed');
  }
  return data;
}

export async function loginUser({ identifier, password }) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Login failed');
  }
  if (data.token && data.user) {
    setStoredAuth(data.token, data.user);
  }
  return data;
}

export async function fetchCurrentUser() {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      if (res.status === 401) {
        clearStoredAuth();
      }
      return null;
    }
    const data = await res.json();
    if (data.user) {
      setStoredAuth(token, data.user);
    }
    return data.user;
  } catch (err) {
    console.warn('[Auth] fetchCurrentUser error:', err.message);
    return null;
  }
}

// ==========================================
// Music Discovery & Catalog APIs
// ==========================================
export async function fetchExplore() {
  try {
    const res = await fetch(`${API_BASE}/music/explore`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.warn('[API] fetchExplore fallback:', err.message);
    return null;
  }
}

const homeFeedPromiseCache = new Map();
const albumPromiseCache = new Map();
const prefetchedTracksSet = new Set();

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
}

function addBoundedSet(set, value, maxSize) {
  if (set.has(value)) return;
  set.add(value);
  if (set.size > maxSize) {
    const oldestVal = set.values().next().value;
    set.delete(oldestVal);
  }
}

export function fetchHomeFeed(page = 1) {
  const pageNum = Math.max(1, Number(page) || 1);
  if (homeFeedPromiseCache.has(pageNum)) {
    return homeFeedPromiseCache.get(pageNum);
  }

  const promise = fetch(`${API_BASE}/music/home?page=${encodeURIComponent(pageNum)}`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json.data || { page: pageNum, quickPicks: [], sections: [], hasMore: false };
    })
    .catch((err) => {
      homeFeedPromiseCache.delete(pageNum);
      console.warn('[API] fetchHomeFeed error:', err.message);
      return { page: pageNum, quickPicks: [], sections: [], hasMore: false };
    });

  setBoundedMap(homeFeedPromiseCache, pageNum, promise, 20);
  return promise;
}

export function prefetchHomeFeed(page) {
  const pageNum = Math.max(1, Number(page) || 1);
  if (homeFeedPromiseCache.has(pageNum)) return;
  fetchHomeFeed(pageNum);
}

export async function fetchRecommendations(limit = 36, refresh = false, options = {}) {
  try {
    const res = await fetch(
      `${API_BASE}/music/recommendations?limit=${encodeURIComponent(limit)}${refresh ? '&refresh=true' : ''}`,
      { headers: getAuthHeaders(), signal: options?.signal }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return {
      recommendations: Array.isArray(data?.recommendations) ? data.recommendations : [],
      signals: data?.signals || null,
      isColdStart: Boolean(data?.isColdStart),
    };
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.warn('[API] fetchRecommendations error:', err.message);
    }
    return { recommendations: [], signals: null, isColdStart: true };
  }
}

export function prefetchTrack(videoId) {
  // Audio playback uses client-side YouTube IFrame API; no server stream prefetch needed.
  if (!videoId || prefetchedTracksSet.has(videoId)) return;
  addBoundedSet(prefetchedTracksSet, videoId, 120);
}

export async function fetchUpNext(videoId) {
  if (!videoId) return [];
  try {
    const res = await fetch(`${API_BASE}/music/upnext/${encodeURIComponent(videoId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.tracks || [];
  } catch (err) {
    console.warn('[API] fetchUpNext error:', err.message);
    return [];
  }
}

export async function searchTracks(query, options = {}) {
  if (!query) return [];
  try {
    const res = await searchInnerTube(query, options);
    return res.songs || [];
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.warn('[InnerTube] searchTracks error:', err?.message);
    }
    return [];
  }
}

export async function searchMusic(query, options = {}) {
  if (!query) return { songs: [], artists: [], albums: [], top: null, error: null, errorCode: null };
  try {
    return await searchInnerTube(query, options);
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { songs: [], artists: [], albums: [], top: null, error: null, errorCode: 'ABORTED' };
    }
    const message = err?.message || 'InnerTube search failed.';
    const errorCode = err?.code || 'INNERTUBE_ERROR';
    console.warn('[InnerTube] searchMusic error:', errorCode, message);
    return { songs: [], artists: [], albums: [], top: null, error: message, errorCode };
  }
}

export async function recordSearchHistory({ query, type = 'all' }, userId) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return null;
  try {
    const res = await fetch(`${API_BASE}/search-history`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify({ query: trimmed, type }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json.item || null;
  } catch {
    return null;
  }
}

export async function fetchSearchHistory(userId) {
  try {
    const res = await fetch(`${API_BASE}/search-history`, {
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) return [];
    const json = await res.json();
    return json.items || json.history || [];
  } catch {
    return [];
  }
}

export async function deleteSearchHistoryItem(id, userId) {
  if (!id) return false;
  try {
    const res = await fetch(`${API_BASE}/search-history/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(userId),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function clearSearchHistory(userId) {
  try {
    const res = await fetch(`${API_BASE}/search-history`, {
      method: 'DELETE',
      headers: getAuthHeaders(userId),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchArtistDetails(artistId, options = {}) {
  if (!artistId) return null;
  try {
    const res = await fetch(`${API_BASE}/music/artist/${encodeURIComponent(artistId)}`, {
      signal: options?.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.data || null;
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.warn('[API] fetchArtistDetails error:', err.message);
    }
    return null;
  }
}

export function fetchAlbumDetails(albumId) {
  if (!albumId) return Promise.resolve(null);
  if (albumPromiseCache.has(albumId)) {
    return albumPromiseCache.get(albumId);
  }

  const promise = fetch(`${API_BASE}/music/album/${encodeURIComponent(albumId)}`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json.data || null;
    })
    .catch((err) => {
      albumPromiseCache.delete(albumId);
      console.warn('[API] fetchAlbumDetails error:', err.message);
      return null;
    });

  setBoundedMap(albumPromiseCache, albumId, promise, 40);
  return promise;
}

export function prefetchAlbumDetails(albumId) {
  if (!albumId || albumPromiseCache.has(albumId)) return;
  fetchAlbumDetails(albumId);
}

export async function fetchTrackLyrics(track) {
  if (!track) return null;
  const title = track.title || '';
  const artist = track.artist || '';
  const videoId = track.videoId || track.id || '';
  const duration = track.durationSecs || 0;

  try {
    const url = `${API_BASE}/music/lyrics?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&videoId=${encodeURIComponent(videoId)}&duration=${duration}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json;
  } catch (err) {
    console.warn('[API] fetchTrackLyrics error:', err.message);
    return null;
  }
}

// ==========================================
// User Library APIs (Favorites, History, Playlists)
// ==========================================
export async function fetchFavorites(userId) {
  try {
    const res = await fetch(`${API_BASE}/library/favorites`, {
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.favorites || [];
  } catch (err) {
    console.warn('[API] fetchFavorites error:', err.message);
    return [];
  }
}

export async function toggleFavoriteApi(track, userId) {
  if (!track) return null;
  try {
    const res = await fetch(`${API_BASE}/library/favorites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify({
        songId: track.id || track.videoId,
        videoId: track.videoId || track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        cover: track.cover || '',
        duration: track.duration || '3:00',
        durationSecs: track.durationSecs || 180,
        palette: track.palette || [],
      }),
    });
    return await res.json();
  } catch (err) {
    console.warn('[API] toggleFavoriteApi error:', err.message);
    return null;
  }
}

export async function fetchFavoriteArtists(userId) {
  try {
    const res = await fetch(`${API_BASE}/library/artists`, {
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.artists || [];
  } catch (err) {
    console.warn('[API] fetchFavoriteArtists error:', err.message);
    return [];
  }
}

export async function toggleFavoriteArtistApi(artist, userId) {
  if (!artist) return null;
  try {
    const res = await fetch(`${API_BASE}/library/artists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify({
        artistId: artist.artistId || artist.id || artist.itemId,
        name: artist.name || artist.title,
        subscribers: artist.subscribers || artist.subtitle || '',
        cover: artist.heroImage || artist.cover || artist.thumbnail || '',
      }),
    });
    return await res.json();
  } catch (err) {
    console.warn('[API] toggleFavoriteArtistApi error:', err.message);
    return null;
  }
}

export async function fetchFavoriteAlbums(userId) {
  try {
    const res = await fetch(`${API_BASE}/library/albums`, {
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.albums || [];
  } catch (err) {
    console.warn('[API] fetchFavoriteAlbums error:', err.message);
    return [];
  }
}

export async function toggleFavoriteAlbumApi(album, userId) {
  if (!album) return null;
  try {
    const res = await fetch(`${API_BASE}/library/albums`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify({
        albumId: album.albumId || album.id || album.itemId,
        title: album.title || album.name,
        artist: album.artist || album.subtitle || '',
        cover: album.cover || '',
      }),
    });
    return await res.json();
  } catch (err) {
    console.warn('[API] toggleFavoriteAlbumApi error:', err.message);
    return null;
  }
}

export async function logTrackPlay(track, userId) {
  if (!track) return;
  try {
    await fetch(`${API_BASE}/library/history`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify({
        songId: track.id || track.videoId,
        videoId: track.videoId || track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        cover: track.cover || '',
        durationSecs: track.durationSecs || 0,
      }),
    });
  } catch {
    // Non-blocking history logging
  }
}

export async function fetchHistory(userId) {
  try {
    const res = await fetch(`${API_BASE}/library/history`, {
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.history || [];
  } catch (err) {
    console.warn('[API] fetchHistory error:', err.message);
    return [];
  }
}

export async function fetchPlaylists(userId) {
  try {
    const res = await fetch(`${API_BASE}/library/playlists`, {
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.playlists || [];
  } catch (err) {
    console.warn('[API] fetchPlaylists error:', err.message);
    return [];
  }
}

export async function createPlaylist(name, userId) {
  try {
    const res = await fetch(`${API_BASE}/library/playlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.playlist;
  } catch (err) {
    console.warn('[API] createPlaylist error:', err.message);
    return null;
  }
}

export async function addTrackToPlaylist(playlistId, track, userId) {
  try {
    const res = await fetch(`${API_BASE}/library/playlists/${encodeURIComponent(playlistId)}/tracks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(userId),
      },
      body: JSON.stringify(track),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.playlist;
  } catch (err) {
    console.warn('[API] addTrackToPlaylist error:', err.message);
    return null;
  }
}

export async function deletePlaylist(playlistId, userId) {
  try {
    const res = await fetch(`${API_BASE}/library/playlists/${encodeURIComponent(playlistId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(userId),
    });
    return res.ok;
  } catch (err) {
    console.warn('[API] deletePlaylist error:', err.message);
    return false;
  }
}

export async function removeTrackFromPlaylist(playlistId, songId, userId) {
  try {
    const res = await fetch(`${API_BASE}/library/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(songId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(userId),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.playlist;
  } catch (err) {
    console.warn('[API] removeTrackFromPlaylist error:', err.message);
    return null;
  }
}

// ==========================================
// Party / Listen Together APIs
// ==========================================
function generateSecureId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}`;
}

export function getOrCreateDeviceId() {
  try {
    let id = sessionStorage.getItem('bitchord_device_id');
    if (!id) {
      id = generateSecureId('tab');
      sessionStorage.setItem('bitchord_device_id', id);
    }
    return id;
  } catch {
    return generateSecureId('tab');
  }
}

export function getCurrentUserId() {
  const user = getStoredUser();
  if (user?.id) return user.id;
  try {
    let guestId = localStorage.getItem('bitchord_guest_id');
    if (!guestId) {
      guestId = generateSecureId('guest');
      localStorage.setItem('bitchord_guest_id', guestId);
    }
    return guestId;
  } catch {
    return 'guest';
  }
}

export async function createPartyApi({ userId, deviceId, displayName, initialTrack, isPlaying, positionMs } = {}) {
  const user = getStoredUser();
  const effectiveUserId = userId || user?.id || getCurrentUserId();
  const effectiveDeviceId = deviceId || getOrCreateDeviceId();
  const effectiveDisplayName = displayName || user?.userName || 'Host';

  const res = await fetch(`${API_BASE}/parties`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(effectiveUserId),
    },
    body: JSON.stringify({
      userId: effectiveUserId,
      deviceId: effectiveDeviceId,
      displayName: effectiveDisplayName,
      initialTrack,
      isPlaying,
      positionMs,
    }),
  });
  if (!res.ok) throw new Error(`Failed to create party: ${res.status}`);
  return await res.json();
}

export async function joinPartyApi(code, { userId, deviceId, displayName } = {}) {
  const user = getStoredUser();
  const effectiveUserId = userId || user?.id || getCurrentUserId();
  const effectiveDeviceId = deviceId || getOrCreateDeviceId();
  const effectiveDisplayName = displayName || user?.userName || 'Listener';

  const res = await fetch(`${API_BASE}/parties/${encodeURIComponent(code)}/join`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(effectiveUserId),
    },
    body: JSON.stringify({
      userId: effectiveUserId,
      deviceId: effectiveDeviceId,
      displayName: effectiveDisplayName,
    }),
  });
  if (!res.ok) throw new Error(`Failed to join party: ${res.status}`);
  return await res.json();
}

export async function sendPartyControlApi(code, token, action, payload = {}) {
  const res = await fetch(`${API_BASE}/parties/${encodeURIComponent(code)}/control`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      action,
      token,
      ...payload,
    }),
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.message || `HTTP ${res.status}`);
  }
  return await res.json();
}

export async function leavePartyApi(code, token) {
  try {
    const res = await fetch(`${API_BASE}/parties/${encodeURIComponent(code)}/leave`, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    return res.ok;
  } catch (err) {
    console.warn('[API] leaveParty error:', err.message);
    return false;
  }
}

export function getPartyWebSocketBase() {
  if (typeof window === 'undefined') {
    return 'ws://localhost:5000';
  }

  const isSecure = window.location.protocol === 'https:';
  const proto = isSecure ? 'wss:' : 'ws:';
  const envWs = import.meta.env.VITE_WS_URL;

  if (envWs) {
    return envWs.replace(/\/+$/, '');
  }

  if (API_BASE.startsWith('http://') || API_BASE.startsWith('https://')) {
    try {
      const apiUrl = new URL(API_BASE);
      const wsProto = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${apiUrl.host}`;
    } catch {
      // fall through
    }
  }

  // Automatically connect using current browser host (e.g. ws://localhost:5173)
  return `${proto}//${window.location.host}`;
}

export function createPartySocket(code, token, onMessage, onOpen, onClose) {
  const wsBase = getPartyWebSocketBase();
  const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : '';
  const wsUrl = `${wsBase}/ws/parties/${encodeURIComponent(code)}${tokenQuery}`;
  const protocols = token ? ['bitchord.v1', `bitchord.token.${token}`] : ['bitchord.v1'];

  let activeWs = null;
  let hasOpened = false;
  let closedByClient = false;

  try {
    activeWs = new WebSocket(wsUrl, protocols);
  } catch {
    onClose?.();
    return null;
  }

  const handleOpen = () => {
    hasOpened = true;
    onOpen?.();
  };

  const handleMessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      onMessage?.(data);
    } catch {
      // Ignore malformed WebSocket frames
    }
  };

  const handleClose = () => {
    if (!closedByClient) {
      onClose?.();
    }
  };

  activeWs.onopen = handleOpen;
  activeWs.onmessage = handleMessage;
  activeWs.onerror = () => {
    // If the proxy failed to connect and we are on a LAN IP (not port 5000), try fallback directly to port 5000
    if (!hasOpened && !closedByClient && typeof window !== 'undefined' && window.location.port !== '5000') {
      const directProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const directUrl = `${directProto}//${window.location.hostname}:5000/ws/parties/${encodeURIComponent(code)}${tokenQuery}`;
      try {
        const fallbackWs = new WebSocket(directUrl, protocols);
        activeWs = fallbackWs;
        fallbackWs.onopen = handleOpen;
        fallbackWs.onmessage = handleMessage;
        fallbackWs.onerror = handleClose;
        fallbackWs.onclose = handleClose;
        return;
      } catch {
        handleClose();
      }
    }
  };

  activeWs.onclose = handleClose;

  return {
    get readyState() {
      return activeWs ? activeWs.readyState : WebSocket.CLOSED;
    },
    send(data) {
      if (activeWs && activeWs.readyState === WebSocket.OPEN) {
        activeWs.send(data);
      }
    },
    close(codeArg, reasonArg) {
      closedByClient = true;
      if (activeWs) {
        activeWs.onopen = null;
        activeWs.onmessage = null;
        activeWs.onerror = null;
        activeWs.onclose = null;
        try {
          activeWs.close(codeArg, reasonArg);
        } catch {
          // ignore
        }
        activeWs = null;
      }
    },
  };
}

export function getDeviceLabel() {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';
  const browser = ua.includes('Edg')
    ? 'Edge'
    : ua.includes('Chrome')
    ? 'Chrome'
    : ua.includes('Firefox')
    ? 'Firefox'
    : ua.includes('Safari')
    ? 'Safari'
    : 'Browser';
  const os = ua.includes('Android')
    ? 'Android'
    : ua.includes('iPhone') || ua.includes('iPad')
    ? 'iOS'
    : ua.includes('Mac')
    ? 'macOS'
    : ua.includes('Windows')
    ? 'Windows'
    : ua.includes('Linux')
    ? 'Linux'
    : 'Desktop';
  return `${browser} on ${os}`;
}

export function createDeviceSocket(jwtToken, deviceId, deviceName, onMessage, onOpen, onClose) {
  if (!jwtToken) return null;
  const wsBase = getPartyWebSocketBase();
  const params = new URLSearchParams({
    token: jwtToken,
    deviceId: deviceId || getOrCreateDeviceId(),
    deviceName: deviceName || getDeviceLabel(),
    deviceType: 'web',
  });
  const wsUrl = `${wsBase}/ws/devices?${params.toString()}`;

  let ws ;
  try {
    ws = new WebSocket(wsUrl);
  } catch (err) {
    console.warn('[DeviceSocket] Failed to construct WebSocket:', err);
    onClose?.();
    return null;
  }

  ws.onopen = () => {
    onOpen?.();
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      onMessage?.(data);
    } catch (e) {
      console.warn('[DeviceSocket] parse error:', e);
    }
  };

  ws.onclose = () => {
    onClose?.();
  };

  return ws;
}
