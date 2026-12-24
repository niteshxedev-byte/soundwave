import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation, useParams } from 'react-router-dom';
import gsap from 'gsap';
import { getTrackLyrics, getTrackPalette } from './musicData';
import { safeDecodeURIComponent, clampFiniteNumber } from './utils/player';
import { getPlaybackTime, setPlaybackTime } from './utils/playbackTime';
import { YouTubeAudioAdapter } from './utils/ytAudioPlayer';
import {
  fetchExplore,
  fetchTrackLyrics,
  fetchFavorites,
  toggleFavoriteApi,
  logTrackPlay,
  createPartyApi,
  joinPartyApi,
  leavePartyApi,
  sendPartyControlApi,
  createPartySocket,
  searchMusic,
  fetchUpNext,
  prefetchTrack,
  fetchHistory,
  fetchSearchHistory,
  deleteSearchHistoryItem,
  clearSearchHistory,
  fetchPlaylists,
  getStoredUser,
  getStoredToken,
  getOrCreateDeviceId,
  getDeviceLabel,
  createDeviceSocket,
  getStreamUrl,
  fetchCurrentUser,
  clearStoredAuth,
} from './services/api';

import Sidebar from './components/Sidebar';
import Header from './components/Header';
import PlayerBar from './components/PlayerBar';
import HomeView from './components/HomeView';

const FullScreenPlayer = lazy(() => import('./components/FullScreenPlayer'));
const ListenTogetherModal = lazy(() => import('./components/ListenTogetherModal'));
const SearchOverlay = lazy(() => import('./components/SearchOverlay'));
const AuthModal = lazy(() => import('./components/AuthModal'));
const ArtistView = lazy(() => import('./components/ArtistView'));
const AlbumView = lazy(() => import('./components/AlbumView'));
const PlaylistView = lazy(() => import('./components/PlaylistView'));
const RadioView = lazy(() => import('./components/RadioView'));
const LibraryView = lazy(() => import('./components/LibraryView'));
const UpNextDrawer = lazy(() => import('./components/UpNextDrawer'));

const formatTime = (secs) => {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const getNextIndex = (idx, total, shuffle) => {
  if (shuffle) {
    return (idx * 5 + 3) % total;
  }
  return (idx + 1) % total;
};

function ArtistRouteView({ selectedArtist, onClose, onPlaySong, onSelectAlbum, currentTrack, isPlaying }) {
  const { id } = useParams();
  const decodedId = id ? safeDecodeURIComponent(id) : '';
  const meta = selectedArtist?.id === decodedId ? selectedArtist : null;
  if (!decodedId) return null;
  return (
    <ArtistView
      artistId={decodedId}
      artistName={meta?.name}
      artistThumbnail={meta?.thumbnail}
      onClose={onClose}
      onPlaySong={onPlaySong}
      onSelectAlbum={onSelectAlbum}
      currentTrack={currentTrack}
      isPlaying={isPlaying}
    />
  );
}

function AlbumRouteView({ selectedAlbum, onClose, onPlaySong, onSelectArtist, currentTrack, isPlaying }) {
  const { id } = useParams();
  const decodedId = id ? safeDecodeURIComponent(id) : '';
  const meta = selectedAlbum?.id === decodedId ? selectedAlbum : null;
  if (!decodedId) return null;
  return (
    <AlbumView
      albumId={decodedId}
      initialAlbum={meta}
      onClose={onClose}
      onPlaySong={onPlaySong}
      onSelectArtist={onSelectArtist}
      currentTrack={currentTrack}
      isPlaying={isPlaying}
    />
  );
}

function PlaylistRouteView({ selectedPlaylist, onClose, onPlaySong, currentTrack, isPlaying, onUpdatePlaylist }) {
  const { id } = useParams();
  const decodedId = id ? safeDecodeURIComponent(id) : '';
  const [resolvedPlaylist, setResolvedPlaylist] = useState(
    selectedPlaylist && (selectedPlaylist.id === decodedId || selectedPlaylist._id === decodedId)
      ? selectedPlaylist
      : null
  );

  useEffect(() => {
    if (selectedPlaylist && (selectedPlaylist.id === decodedId || selectedPlaylist._id === decodedId)) {
      setResolvedPlaylist(selectedPlaylist);
      return;
    }
    if (!decodedId) return;
    fetchPlaylists().then((pls) => {
      const match = (pls || []).find((p) => (p.id || p._id) === decodedId);
      if (match) setResolvedPlaylist(match);
    });
  }, [decodedId, selectedPlaylist]);

  if (!resolvedPlaylist) return null;
  return (
    <PlaylistView
      playlist={resolvedPlaylist}
      onClose={onClose}
      onPlaySong={onPlaySong}
      currentTrack={currentTrack}
      isPlaying={isPlaying}
      onUpdatePlaylist={(updated) => {
        setResolvedPlaylist(updated);
        onUpdatePlaylist?.(updated);
      }}
    />
  );
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));

  const activeNav = useMemo(() => {
    const p = location.pathname.toLowerCase();
    if (p.startsWith('/new')) return 'New';
    if (p.startsWith('/radio')) return 'Radio';
    if (p.startsWith('/library')) return 'Library';
    return 'Home';
  }, [location.pathname]);
  const [currentTrack, setCurrentTrack] = useState(null);
  const currentTrackRef = useRef(currentTrack);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  const [duration, setDuration] = useState(0);
  const durationRef = useRef(duration);
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);
  const [volume, setVolume] = useState(75);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [isRepeat, setIsRepeat] = useState(false);
  const [isFavorited, setIsFavorited] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  // BitChord Backend Dynamic Data (Live from API — zero hardcoded JSON)
  const [heroItems, setHeroItems] = useState([]);
  const [songsList, setSongsList] = useState([]);
  const [albumsList, setAlbumsList] = useState([]);
  const [queue, setQueue] = useState([]);
  const [historyList, setHistoryList] = useState([]);
  const [searchHistory, setSearchHistory] = useState([]);
  const [isExploreLoading, setIsExploreLoading] = useState(true);

  // BitChord Listen Together & Search State
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState(null);
  const [selectedAlbum, setSelectedAlbum] = useState(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [isPartyModalOpen, setIsPartyModalOpen] = useState(false);
  const [partyState, setPartyState] = useState(null);
  const partyStateRef = useRef(partyState);
  useEffect(() => {
    partyStateRef.current = partyState;
  }, [partyState]);
  const [liveLyrics, setLiveLyrics] = useState({});
  const [favoriteIds, setFavoriteIds] = useState(new Set());
  const partySocketRef = useRef(null);
  const partyReconnectTimerRef = useRef(null);
  const isManuallyLeftPartyRef = useRef(false);
  const pingIntervalRef = useRef(null);
  const connectPartyRef = useRef(null);

  // Authentication State
  const [user, setUser] = useState(() => (typeof window !== 'undefined' ? getStoredUser() : null));
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('signin');

  // Same-Account Device Handoff State (Spotify Connect-style)
  const myDeviceId = useMemo(() => (typeof window !== 'undefined' ? getOrCreateDeviceId() : 'web-ssr'), []);
  const [accountDevices, setAccountDevices] = useState([]);
  const [activeDeviceId, setActiveDeviceId] = useState(null);
  const activeDeviceIdRef = useRef(null);
  const deviceSocketRef = useRef(null);

  const syncPlaybackFromDeviceState = useCallback(async (playback, targetActiveDeviceId, isSelfEcho = false) => {
    const isThisDeviceActive = targetActiveDeviceId ? targetActiveDeviceId === myDeviceId : true;

    if (!isThisDeviceActive && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }

    if (!playback) return;

    if (playback.track && playback.track.videoId) {
      const incomingTrack = {
        ...playback.track,
        id: playback.track.id || playback.track.videoId,
        videoId: playback.track.videoId,
        title: playback.track.title || 'Unknown Track',
        artist: playback.track.artist || 'Unknown Artist',
        cover: playback.track.cover || playback.track.thumbnailUrl || '',
        durationSecs: playback.track.durationSecs || Math.round((playback.track.durationMs || 180000) / 1000),
      };
      setCurrentTrack((prev) => (prev?.videoId === incomingTrack.videoId ? prev : incomingTrack));
      setDuration(incomingTrack.durationSecs || 180);
    }

    const posSec = Math.max(0, (playback.positionMs || 0) / 1000);
    if (!isSelfEcho && typeof playback.positionMs === 'number') {
      setPlaybackTime(posSec);
    }

    if (!isSelfEcho && typeof playback.isPlaying === 'boolean') {
      setIsPlaying(playback.isPlaying);
    }

    if (!isSelfEcho && isThisDeviceActive && audioRef.current && playback.track?.videoId) {
      const audio = audioRef.current;
      const expectedUrl = getStreamUrl(playback.track.videoId);
      const isNewSrc = !audio.src || !audio.src.endsWith(expectedUrl) || audio.error;
      if (isNewSrc) {
        audio.src = expectedUrl;
      }
      if (isNewSrc || Math.abs(audio.currentTime - posSec) > 1.5) {
        audio.currentTime = posSec;
      }
      if (playback.isPlaying) {
        if (!isVideoModeActiveRef.current && audio.paused) {
          audio.play().catch(() => {});
        }
      } else if (!audio.paused) {
        audio.pause();
      }
    }
  }, [myDeviceId]);

  useEffect(() => {
    const token = getStoredToken();
    if (!user?.id || !token) {
      setAccountDevices([]);
      setActiveDeviceId(null);
      activeDeviceIdRef.current = null;
      if (deviceSocketRef.current) {
        deviceSocketRef.current.close();
        deviceSocketRef.current = null;
      }
      return;
    }

    let isUnmounted = false;
    let reconnectTimer = null;
    let pingTimer = null;

    const connect = () => {
      if (isUnmounted) return;
      const ws = createDeviceSocket(
        token,
        myDeviceId,
        getDeviceLabel(),
        (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'welcome' || msg.type === 'devices') {
            if (Array.isArray(msg.devices)) setAccountDevices(msg.devices);
            if ('activeDeviceId' in msg) {
              setActiveDeviceId(msg.activeDeviceId);
              activeDeviceIdRef.current = msg.activeDeviceId;
            }
            if (msg.playback) {
              syncPlaybackFromDeviceState(msg.playback, msg.activeDeviceId);
            }
          } else if (msg.type === 'handoff' || msg.type === 'state') {
            if (Array.isArray(msg.devices)) setAccountDevices(msg.devices);
            if ('activeDeviceId' in msg && msg.activeDeviceId) {
              setActiveDeviceId(msg.activeDeviceId);
              activeDeviceIdRef.current = msg.activeDeviceId;
            }
            if (msg.playback) {
              const isSelfEcho = msg.type === 'state' && msg.fromDeviceId === myDeviceId;
              syncPlaybackFromDeviceState(msg.playback, msg.activeDeviceId || activeDeviceIdRef.current, isSelfEcho);
            }
          } else if (msg.type === 'search_history:added' && msg.item) {
            setSearchHistory((prev) => [msg.item, ...prev.filter((i) => i.id !== msg.item.id)].slice(0, 20));
          } else if (msg.type === 'search_history:deleted' && msg.id) {
            setSearchHistory((prev) => prev.filter((i) => i.id !== msg.id));
          } else if (msg.type === 'search_history:cleared') {
            setSearchHistory([]);
          }
        },
        () => {
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 10000);
        },
        () => {
          if (pingTimer) clearInterval(pingTimer);
          if (!isUnmounted) {
            reconnectTimer = setTimeout(connect, 2000);
          }
        }
      );
      deviceSocketRef.current = ws;
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (deviceSocketRef.current) {
        deviceSocketRef.current.close();
        deviceSocketRef.current = null;
      }
    };
  }, [user?.id, myDeviceId, syncPlaybackFromDeviceState]);

  const handleTransferPlayback = useCallback((targetDeviceId, play = true) => {
    if (!targetDeviceId || !deviceSocketRef.current || deviceSocketRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    setActiveDeviceId(targetDeviceId);
    activeDeviceIdRef.current = targetDeviceId;
    if (targetDeviceId !== myDeviceId && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    const track = currentTrackRef.current;
    const durSecs = durationRef.current || track?.durationSecs || 180;
    deviceSocketRef.current.send(JSON.stringify({
      type: 'handoff',
      targetDeviceId,
      play,
      playback: track ? {
        track: {
          videoId: track.videoId,
          title: track.title,
          artist: track.artist,
          cover: track.cover,
          thumbnailUrl: track.cover,
          durationSecs: durSecs,
          durationMs: durSecs * 1000,
        },
        positionMs: Math.floor((getPlaybackTime() || 0) * 1000),
        isPlaying: typeof play === 'boolean' ? play : isPlayingRef.current,
      } : null,
    }));
  }, [myDeviceId]);

  // Remote Control Mode Clock: advance currentTime smoothly when another device is playing
  useEffect(() => {
    const isRemoteDevice = Boolean(activeDeviceId && activeDeviceId !== myDeviceId);
    if (!isRemoteDevice || !isPlaying) return;

    let lastTick = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const deltaSec = (now - lastTick) / 1000;
      lastTick = now;
      const maxDur = durationRef.current || 0;
      const next = getPlaybackTime() + deltaSec;
      setPlaybackTime(maxDur > 0 ? Math.min(maxDur, next) : next);
    }, 250);

    return () => clearInterval(timer);
  }, [activeDeviceId, myDeviceId, isPlaying]);

  // Verify and sync authentication profile on mount
  useEffect(() => {
    fetchCurrentUser().then((profile) => {
      if (profile) {
        setUser(profile);
      }
    });
  }, []);

  const handleOpenAuth = useCallback((mode = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  }, []);

  const handleAuthSuccess = useCallback((authData) => {
    setUser(authData.user);
    // Refresh user-scoped favorites and history
    fetchFavorites(authData.user?.id).then((favs) => {
      if (Array.isArray(favs)) {
        const idSet = new Set(favs.map((f) => f.songId || f.videoId));
        setFavoriteIds(idSet);
        if (idSet.has(currentTrack?.id || currentTrack?.videoId)) {
          setIsFavorited(true);
        } else {
          setIsFavorited(false);
        }
      }
    });
    fetchHistory(authData.user?.id).then((hist) => {
      if (Array.isArray(hist)) setHistoryList(hist);
    });
  }, [currentTrack]);

  const handleLogout = useCallback(() => {
    clearStoredAuth();
    setUser(null);
    // Reload guest favorites and history
    fetchFavorites('user-local-1').then((favs) => {
      if (Array.isArray(favs)) {
        setFavoriteIds(new Set(favs.map((f) => f.songId || f.videoId)));
      }
    });
    fetchHistory('user-local-1').then((hist) => {
      if (Array.isArray(hist)) setHistoryList(hist);
    });
  }, []);

  // Load playback and search history from backend
  useEffect(() => {
    fetchHistory().then((hist) => {
      if (Array.isArray(hist)) setHistoryList(hist);
    });
    fetchSearchHistory(user?.id).then((items) => {
      if (Array.isArray(items)) setSearchHistory(items);
    });
  }, [user?.id]);

  // Fetch real Up Next recommendations whenever current track changes
  useEffect(() => {
    const vid = currentTrack?.videoId || currentTrack?.id;
    if (vid) {
      fetchUpNext(vid).then((recTracks) => {
        if (recTracks && recTracks.length > 0) {
          const currentId = currentTrack?.videoId || currentTrack?.id;
          const filteredRecs = recTracks.filter(
            (t) => (t.id || t.videoId) !== currentId
          );
          if (filteredRecs.length > 0) {
            setQueue(filteredRecs);
          }
        }
      });
    }
  }, [currentTrack?.videoId, currentTrack?.id]);

  const handleSelectArtist = useCallback(async (artistObj) => {
    if (!artistObj) return;
    if (artistObj.id) {
      setSelectedArtist(artistObj);
      navigate(`/artist/${encodeURIComponent(artistObj.id)}`);
    } else if (artistObj.name) {
      const res = await searchMusic(artistObj.name);
      if (res?.artists?.length > 0) {
        setSelectedArtist(res.artists[0]);
        navigate(`/artist/${encodeURIComponent(res.artists[0].id)}`);
      } else {
        const fallback = { id: `artist-${Date.now()}`, name: artistObj.name };
        setSelectedArtist(fallback);
        navigate(`/artist/${encodeURIComponent(fallback.id)}`);
      }
    }
  }, [navigate]);

  const handleSelectAlbum = useCallback((albumObj) => {
    if (!albumObj) return;
    setSelectedAlbum(albumObj);
    if (albumObj.id) {
      navigate(`/album/${encodeURIComponent(albumObj.id)}`);
    }
  }, [navigate]);

  const pageContainerRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const scrollContentRef = useRef(null);
  const fetchedLyricsKeysRef = useRef(new Set());
  const sidebarResizeTimerRef = useRef(null);
  const audioRef = useRef(null);

  // 1. Initial Load: Fetch live explore data from backend
  const loadExplore = useCallback(() => {
    setIsExploreLoading(true);
    return fetchExplore()
      .then((data) => {
        if (data?.hero?.length) setHeroItems(data.hero);
        if (data?.bestNewSongs?.length) {
          setSongsList(data.bestNewSongs);
          setQueue((prev) => (prev.length === 0 ? data.bestNewSongs.slice(1) : prev));
          if (!currentTrackRef.current) {
            const first = data.bestNewSongs[0];
            setCurrentTrack(first);
            setDuration(first.durationSecs || 180);
            if (audioRef.current && !audioRef.current.src && first.videoId) {
              audioRef.current.src = getStreamUrl(first.videoId);
            }
          }
        }
        if (data?.newThisWeek?.length) setAlbumsList(data.newThisWeek);
      })
      .finally(() => {
        setIsExploreLoading(false);
      });
  }, []);

  useEffect(() => {
    loadExplore();
  }, [loadExplore]);

  // 2. Fetch favorites once on mount / auth change and derive isFavorited locally
  useEffect(() => {
    let active = true;
    fetchFavorites().then((favs) => {
      if (!active || !Array.isArray(favs)) return;
      const idSet = new Set(favs.map((f) => f.songId || f.videoId));
      setFavoriteIds(idSet);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    const activeId = currentTrack?.id || currentTrack?.videoId;
    setIsFavorited(Boolean(activeId && favoriteIds.has(activeId)));
  }, [currentTrack?.id, currentTrack?.videoId, favoriteIds]);

  const cacheLyricsBounded = useCallback((key, lines) => {
    setLiveLyrics((prev) => {
      const entries = Object.entries(prev).filter(([k]) => k !== key);
      if (entries.length >= 24) {
        entries.shift();
      }
      entries.push([key, lines]);
      return Object.fromEntries(entries);
    });
  }, []);

  // 3. Fetch real synced lyrics for current track (no liveLyrics dep loop)
  useEffect(() => {
    const trackKey = currentTrack?.id || currentTrack?.videoId;
    if (!trackKey || fetchedLyricsKeysRef.current.has(trackKey)) return;
    fetchedLyricsKeysRef.current.add(trackKey);
    fetchTrackLyrics(currentTrack).then((res) => {
      if (res?.lines?.length) {
        cacheLyricsBounded(trackKey, res.lines);
      }
    });
  }, [currentTrack, cacheLyricsBounded]);

  // 3b. Prefetch next track in queue (stream URL + lyrics) for instant gapless transitions
  useEffect(() => {
    const nextTrack = queue?.[0];
    if (!nextTrack) return;
    const nextVid = nextTrack.videoId || nextTrack.id;
    if (!nextVid) return;
    prefetchTrack(nextVid);
    if (!fetchedLyricsKeysRef.current.has(nextVid)) {
      fetchedLyricsKeysRef.current.add(nextVid);
      fetchTrackLyrics(nextTrack).then((res) => {
        if (res?.lines?.length) {
          cacheLyricsBounded(nextVid, res.lines);
        }
      });
    }
  }, [queue, cacheLyricsBounded]);

  const handleResize = useCallback(() => {}, []);

  const toggleSidebar = useCallback(() => {
    setIsSidebarOpen((prev) => !prev);
  }, []);

  // Keyboard shortcut: Cmd/Ctrl + B to toggle Sidebar ON/OFF
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);

  // Safe GSAP Entrance Animations
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo('.anim-fade-in',
        { opacity: 0, y: 12 },
        {
          opacity: 1,
          y: 0,
          duration: 0.45,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'opacity,transform',
        }
      );

      gsap.fromTo('#full-music-bar',
        { y: 80, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.65, ease: 'power3.out', delay: 0.1 }
      );
    }, pageContainerRef);

    return () => ctx.revert();
  }, []);

  // Client-side YouTube IFrame audio adapter (replaces server-side /api/music/stream/*)
  const audioCallbacksRef = useRef({});

  useEffect(() => {
    const adapter = new YouTubeAudioAdapter('bitchord-yt-audio-slot', {
      onTimeUpdate: () => audioCallbacksRef.current.onTimeUpdate?.(),
      onLoadedMetadata: () => audioCallbacksRef.current.onLoadedMetadata?.(),
      onPlay: () => audioCallbacksRef.current.onPlay?.(),
      onPause: () => audioCallbacksRef.current.onPause?.(),
      onEnded: () => audioCallbacksRef.current.onEnded?.(),
      onError: (err) => audioCallbacksRef.current.onError?.(err),
    });
    audioRef.current = adapter;
    if (currentTrackRef.current?.videoId && !adapter.src) {
      adapter.src = getStreamUrl(currentTrackRef.current.videoId);
    }
    return () => {
      adapter.destroy();
      if (audioRef.current === adapter) audioRef.current = null;
    };
  }, []);

  // Unmount cleanup for party socket and timers
  useEffect(() => {
    return () => {
      if (sidebarResizeTimerRef.current) clearTimeout(sidebarResizeTimerRef.current);
      if (partyReconnectTimerRef.current) clearTimeout(partyReconnectTimerRef.current);
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      if (partySocketRef.current) {
        try {
          partySocketRef.current.close();
        } catch { }
        partySocketRef.current = null;
      }
    };
  }, []);

  // Initial Audio Stream Setup (populated dynamically once explore data loads)
  useEffect(() => {
    const audio = audioRef.current;
    const vid = currentTrack?.videoId;
    if (audio && !audio.src && vid) {
      audio.src = getStreamUrl(vid);
    }
  }, [currentTrack?.videoId]);

  const isVideoModeActiveRef = useRef(false);

  // Volume & Mute Sync (strictly prevent background audio from un-muting during Video Mode)
  useEffect(() => {
    if (audioRef.current) {
      if (isVideoModeActiveRef.current) {
        audioRef.current.muted = true;
        audioRef.current.pause();
      } else {
        audioRef.current.volume = isMuted ? 0 : volume / 100;
        audioRef.current.muted = isMuted;
      }
    }
  }, [volume, isMuted]);

  const handleTimeUpdate = useCallback(() => {
    if (audioRef.current) {
      setPlaybackTime(audioRef.current.currentTime);
    }
  }, []);

  const handleLoadedMetadata = () => {
    if (audioRef.current && audioRef.current.duration) {
      setDuration(Math.floor(audioRef.current.duration));
    }
  };

  const handleVideoModeChange = useCallback((inVideo, resumeTime = null, shouldResumePlay = false) => {
    isVideoModeActiveRef.current = !!inVideo;
    if (inVideo) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.muted = true;
      }
      setIsPlaying(false);
    } else {
      if (audioRef.current) {
        audioRef.current.muted = isMuted;
        const validResume = typeof resumeTime === 'number' && !isNaN(resumeTime) && resumeTime >= 0 ? resumeTime : null;
        if (validResume !== null) {
          setPlaybackTime(validResume);
          try {
            audioRef.current.currentTime = validResume;
          } catch (e) { }
        }
        if (shouldResumePlay) {
          const vid = currentTrack?.videoId || 'QWfHUU4tz5c';
          const expectedUrl = getStreamUrl(vid);
          if (!audioRef.current.src || !audioRef.current.src.endsWith(expectedUrl) || audioRef.current.error) {
            audioRef.current.src = expectedUrl;
          }
          const startPlayback = async () => {
            try {
              if (validResume !== null && validResume > 0) {
                audioRef.current.currentTime = validResume;
                setPlaybackTime(validResume);
              }
              await audioRef.current.play();
              if (validResume !== null && validResume > 0) {
                audioRef.current.currentTime = validResume;
                setPlaybackTime(validResume);
              }
              setIsPlaying(true);
            } catch (err) {
              if (err.name !== 'AbortError') {
                console.warn('[Audio resume error]', err.message);
              }
            }
          };
          startPlayback();
        }
      }
    }
  }, [isMuted, currentTrack]);

  const sendPartyControl = useCallback((action, payload = {}) => {
    const active = partyStateRef.current;
    if (!active?.code) return;

    if (active.party?.hostOnlyControl && !active.you?.isHost) {
      console.warn('[PartyControl] Only the host may control playback in this room');
      return;
    }

    const frame = {
      type: 'control',
      action,
      ...payload,
    };

    if (partySocketRef.current && partySocketRef.current.readyState === 1) {
      partySocketRef.current.send(JSON.stringify(frame));
    } else {
      if (active.code && active.token && connectPartyRef.current) {
        connectPartyRef.current(active.code, active.token);
      }
      sendPartyControlApi(active.code, active.token, action, payload).catch((err) => {
        console.warn('[PartyControl REST fallback error]', err.message);
      });
    }
  }, []);

  const playSong = async (song) => {
    if (!song) return;
    const trackVideoId = song.videoId || (song.id && !song.id.startsWith('song-') && !song.id.startsWith('hero-') && !song.id.startsWith('album-') ? song.id : null) || 'QWfHUU4tz5c';
    const streamUrl = getStreamUrl(trackVideoId);

    let coverUrl = song.cover || song.bgImage;
    if (!coverUrl || coverUrl.includes('cream-mw2')) {
      coverUrl = `https://i.ytimg.com/vi/${trackVideoId}/hqdefault.jpg`;
    }
    if (coverUrl && typeof coverUrl === 'string' && (coverUrl.includes('googleusercontent.com') || coverUrl.includes('ggpht.com'))) {
      coverUrl = coverUrl.replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
    }

    const normalizedSong = {
      ...song,
      id: song.id || trackVideoId,
      videoId: trackVideoId,
      title: song.title || 'Selected Track',
      artist: song.artist || song.subtitle || 'Unknown Artist',
      cover: coverUrl,
      durationSecs: song.durationSecs || 180,
      duration: song.duration || '3:00',
      audioSrc: streamUrl,
      palette: song.palette || ['#5A2518', '#7F361F', '#A84F2B', '#27120C', '#BD683D', '#3F1A10'],
    };

    setCurrentTrack(normalizedSong);
    setPlaybackTime(0);
    setDuration(normalizedSong.durationSecs || 180);

    const isRemoteDevice = Boolean(activeDeviceIdRef.current && activeDeviceIdRef.current !== myDeviceId);

    // Direct audio loading and play on user gesture (skipped when another account device is active)
    if (audioRef.current) {
      const audio = audioRef.current;

      if (isRemoteDevice) {
        audio.pause();
        setPlaybackTime(0);
        setIsPlaying(true);
      } else {
        const isSameSrc = audio.src && audio.src.endsWith(streamUrl);

        // Re-assign src if new track or if audio element was in an error state
        if (!isSameSrc || audio.error) {
          audio.src = streamUrl;
        }

        audio.currentTime = 0;

        if (isVideoModeActiveRef.current) {
          // When in Video Mode, keep background audio strictly muted & paused to prevent audio clash
          audio.pause();
          audio.muted = true;
          setPlaybackTime(0);
          setIsPlaying(true);
        } else {
          try {
            const playPromise = audio.play();
            if (playPromise !== undefined) {
              await playPromise;
              audio.currentTime = 0;
              setPlaybackTime(0);
              setIsPlaying(true);
            }
          } catch (err) {
            if (err.name !== 'AbortError') {
              console.warn('[Audio Playback]', err.message);
            }
          }
        }
      }
    }

    // Sync favorite status
    const trackKey = normalizedSong.id || normalizedSong.videoId;
    setIsFavorited(favoriteIds.has(trackKey));

    // Save play history to backend and local state
    logTrackPlay(normalizedSong);
    setHistoryList((prev) => {
      const filtered = prev.filter(
        (item) => (item.songId || item.id) !== (normalizedSong.id || normalizedSong.videoId)
      );
      return [normalizedSong, ...filtered].slice(0, 30);
    });

    // Remove from upcoming queue if it was in the queue
    setQueue((prev) =>
      prev.filter(
        (t) => (t.id || t.videoId) !== (normalizedSong.id || normalizedSong.videoId)
      )
    );

    // Fetch dynamic synced lyrics from backend
    if (!liveLyrics[trackKey]) {
      fetchTrackLyrics(normalizedSong).then((res) => {
        if (res?.lines?.length) {
          setLiveLyrics((prev) => ({ ...prev, [trackKey]: res.lines }));
        }
      });
    }

    // If connected to Listen Together party, broadcast setTrack
    if (partyStateRef.current?.code) {
      sendPartyControl('setTrack', {
        track: {
          videoId: trackVideoId,
          title: normalizedSong.title,
          artist: normalizedSong.artist,
          thumbnailUrl: normalizedSong.cover,
          durationMs: (normalizedSong.durationSecs || 180) * 1000,
        },
        positionMs: 0,
        isPlaying: true,
      });
    }

    // Sync track across same-account devices
    if (deviceSocketRef.current?.readyState === WebSocket.OPEN) {
      deviceSocketRef.current.send(JSON.stringify({
        type: 'control',
        action: 'setTrack',
        track: {
          videoId: trackVideoId,
          title: normalizedSong.title,
          artist: normalizedSong.artist,
          cover: normalizedSong.cover,
          thumbnailUrl: normalizedSong.cover,
          durationSecs: normalizedSong.durationSecs || 180,
          durationMs: (normalizedSong.durationSecs || 180) * 1000,
        },
        positionMs: 0,
        isPlaying: true,
      }));
    }
  };

  const playNext = () => {
    if (queue.length > 0) {
      const nextTrack = queue[0];
      setQueue((prev) => prev.slice(1));
      playSong(nextTrack);
      return;
    }
    if (!songsList.length) return;
    const currentId = currentTrack?.id || currentTrack?.videoId;
    const idx = songsList.findIndex((s) => (s.id || s.videoId) === currentId);
    const nextIdx = getNextIndex(idx >= 0 ? idx : 0, songsList.length, isShuffle);
    playSong(songsList[nextIdx]);
  };

  const playPrev = () => {
    if (!songsList.length) return;
    const currentId = currentTrack?.id || currentTrack?.videoId;
    const idx = songsList.findIndex((s) => (s.id || s.videoId) === currentId);
    const prevIdx = (idx - 1 + songsList.length) % songsList.length;
    playSong(songsList[prevIdx]);
  };

  const handleEnded = () => {
    if (isRepeat) {
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => { });
      }
    } else {
      playNext();
    }
  };

  audioCallbacksRef.current = {
    onTimeUpdate: handleTimeUpdate,
    onLoadedMetadata: handleLoadedMetadata,
    onPlay: () => {
      if (!isVideoModeActiveRef.current) setIsPlaying(true);
    },
    onPause: () => {
      const isRemote = Boolean(activeDeviceIdRef.current && activeDeviceIdRef.current !== myDeviceId);
      if (!isVideoModeActiveRef.current && !isRemote) setIsPlaying(false);
    },
    onEnded: handleEnded,
    onError: (err) => {
      if (!isVideoModeActiveRef.current) {
        console.warn('[Audio] Playback error:', err);
        setIsPlaying(false);
      }
    },
  };

  const togglePlay = async () => {
    const isRemoteDevice = Boolean(activeDeviceIdRef.current && activeDeviceIdRef.current !== myDeviceId);

    gsap.fromTo('.play-btn-circle',
      { scale: 0.8 },
      { scale: 1, duration: 0.3, ease: 'back.out(2.5)' }
    );

    if (isRemoteDevice) {
      const nextPlaying = !isPlaying;
      setIsPlaying(nextPlaying);

      const liveTime = getPlaybackTime();
      if (deviceSocketRef.current?.readyState === WebSocket.OPEN) {
        deviceSocketRef.current.send(JSON.stringify({
          type: 'control',
          action: nextPlaying ? 'play' : 'pause',
          positionMs: Math.floor(liveTime * 1000),
        }));
      }

      if (partyStateRef.current?.code) {
        sendPartyControl(nextPlaying ? 'play' : 'pause', {
          positionMs: liveTime * 1000,
        });
      }
      return;
    }

    if (!audioRef.current) return;

    const isCurrentlyPaused = audioRef.current.paused;
    const liveTime = getPlaybackTime();

    if (isCurrentlyPaused) {
      const vid = currentTrack?.videoId || 'QWfHUU4tz5c';
      const expectedUrl = getStreamUrl(vid);
      if (!audioRef.current.src || !audioRef.current.src.endsWith(expectedUrl) || audioRef.current.error) {
        audioRef.current.src = expectedUrl;
      }
      try {
        const playPromise = audioRef.current.play();
        if (playPromise !== undefined) {
          await playPromise;
          if (liveTime > 0 && Math.abs(audioRef.current.currentTime - liveTime) > 1.5) {
            audioRef.current.currentTime = liveTime;
          }
          setIsPlaying(true);
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.warn('[Audio] play error:', err.message);
        }
      }
    } else {
      audioRef.current.pause();
      setIsPlaying(false);
    }

    // Sync play/pause across same-account devices
    if (deviceSocketRef.current?.readyState === WebSocket.OPEN) {
      deviceSocketRef.current.send(JSON.stringify({
        type: 'control',
        action: isCurrentlyPaused ? 'play' : 'pause',
        positionMs: Math.floor(liveTime * 1000),
      }));
    }

    // If in party, send play/pause control
    if (partyStateRef.current?.code) {
      sendPartyControl(isCurrentlyPaused ? 'play' : 'pause', {
        positionMs: liveTime * 1000,
      });
    }
  };

  const toggleFavorite = async () => {
    if (!currentTrack) return;
    const nextFav = !isFavorited;
    setIsFavorited(nextFav);
    gsap.fromTo('#heart-btn',
      { scale: 1.4 },
      { scale: 1, duration: 0.35, ease: 'back.out(2.5)' }
    );

    const trackKey = currentTrack.id || currentTrack.videoId;
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (nextFav) next.add(trackKey);
      else next.delete(trackKey);
      return next;
    });

    // Persist to MongoDB
    await toggleFavoriteApi(currentTrack);
  };

  const handleSeek = useCallback((e) => {
    const rawVal = typeof e === 'number' ? e : e?.target?.value;
    const dur = durationRef.current;
    const maxDur = Number.isFinite(dur) && dur > 0 ? dur : 36000;
    const val = clampFiniteNumber(rawVal, 0, maxDur, 0);
    const isRemoteDevice = Boolean(activeDeviceIdRef.current && activeDeviceIdRef.current !== myDeviceId);
    setPlaybackTime(val);
    if (!isRemoteDevice && audioRef.current && !isVideoModeActiveRef.current) {
      audioRef.current.currentTime = val;
    }

    // Sync seek across same-account devices
    if (deviceSocketRef.current?.readyState === WebSocket.OPEN) {
      deviceSocketRef.current.send(JSON.stringify({
        type: 'control',
        action: 'seek',
        positionMs: Math.floor(val * 1000),
      }));
    }

    // If in party, send seek control
    if (partyStateRef.current?.code) {
      sendPartyControl('seek', {
        positionMs: val * 1000,
      });
    }
  }, [myDeviceId]);

  const handleNavClick = (id) => {
    if (id === 'Search') {
      setIsSearchOpen(true);
      return;
    }
    if (id === 'ListenTogether') {
      setIsPartyModalOpen(true);
      return;
    }
    const routeMap = {
      Home: '/',
      New: '/new',
      Radio: '/radio',
      Library: '/library',
    };
    navigate(routeMap[id] || '/');
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Open Listen Together modal automatically when visiting /party/:code
  useEffect(() => {
    const match = location.pathname.match(/^\/party\/([A-Za-z0-9]+)/i);
    if (match) {
      setIsPartyModalOpen(true);
    }
  }, [location.pathname]);

  // Listen Together Party Handlers
  const handlePartyPlaybackSync = useCallback((pb) => {
    if (!pb) return;

    // 1. Keep Listen Together modal updated with real-time playback
    setPartyState((prev) => prev ? {
      ...prev,
      party: {
        ...prev.party,
        playback: pb,
      },
    } : null);

    const incomingVideoId = pb.track?.videoId || pb.track?.id;
    const currentVideoId = currentTrackRef.current?.videoId || currentTrackRef.current?.id;
    const targetSec = pb.positionMs !== undefined ? Math.max(0, Math.floor(pb.positionMs / 1000)) : 0;

    const expectedStreamUrl = incomingVideoId ? getStreamUrl(incomingVideoId) : null;
    const isAudioLoadedForThisTrack = expectedStreamUrl && audioRef.current?.src && audioRef.current.src.endsWith(expectedStreamUrl);

    // 2. If new track received from party
    if (incomingVideoId && (incomingVideoId !== currentVideoId || !isAudioLoadedForThisTrack)) {
      const streamUrl = expectedStreamUrl;
      const newTrack = {
        id: incomingVideoId,
        videoId: incomingVideoId,
        title: pb.track.title || 'Party Track',
        artist: pb.track.artist || 'Unknown Artist',
        cover: pb.track.thumbnailUrl || pb.track.cover || `https://i.ytimg.com/vi/${incomingVideoId}/hqdefault.jpg`,
        durationSecs: pb.track.durationMs ? Math.floor(pb.track.durationMs / 1000) : 180,
        duration: pb.track.durationMs ? formatTime(Math.floor(pb.track.durationMs / 1000)) : '3:00',
        audioSrc: streamUrl,
        palette: currentTrackRef.current?.palette || ['#5A2518', '#7F361F', '#A84F2B', '#27120C'],
      };

      setCurrentTrack(newTrack);
      setDuration(newTrack.durationSecs);
      setPlaybackTime(targetSec);
      setIsPlaying(Boolean(pb.isPlaying));

      if (audioRef.current && !isVideoModeActiveRef.current) {
        if (!isAudioLoadedForThisTrack || audioRef.current.error) {
          audioRef.current.src = streamUrl;
        }
        audioRef.current.currentTime = targetSec;
        if (pb.isPlaying) {
          audioRef.current.play().catch((err) => {
            console.warn('[Party Playback AutoPlay]', err.message);
          });
        } else {
          audioRef.current.pause();
        }
      }
      return;
    }

    // 3. Same track: update play/pause state and adjust drift only if > 2.5s
    setIsPlaying(Boolean(pb.isPlaying));
    if (audioRef.current && !isVideoModeActiveRef.current) {
      if (pb.isPlaying) {
        if (audioRef.current.paused) {
          audioRef.current.play().catch(() => {});
        }
      } else {
        if (!audioRef.current.paused) {
          audioRef.current.pause();
        }
      }

      if (pb.positionMs !== undefined) {
        if (Math.abs(audioRef.current.currentTime - targetSec) > 2.5) {
          audioRef.current.currentTime = targetSec;
          setPlaybackTime(targetSec);
        }
      }
    }
  }, []);

  const connectParty = useCallback((code, token) => {
    isManuallyLeftPartyRef.current = false;
    if (partyReconnectTimerRef.current) {
      clearTimeout(partyReconnectTimerRef.current);
      partyReconnectTimerRef.current = null;
    }
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (partySocketRef.current) {
      try {
        partySocketRef.current.close();
      } catch (e) {}
      partySocketRef.current = null;
    }

    const ws = createPartySocket(
      code,
      token,
      (msg) => {
        if (msg.type === 'welcome') {
          if (msg.party?.playback) {
            handlePartyPlaybackSync(msg.party.playback);
          }
          if (msg.party?.hostOnlyControl !== undefined) {
            setPartyState((prev) => prev ? {
              ...prev,
              party: { ...prev.party, hostOnlyControl: msg.party.hostOnlyControl },
            } : null);
          }
        } else if (msg.type === 'state' && msg.playback) {
          handlePartyPlaybackSync(msg.playback);
          if (msg.hostOnlyControl !== undefined) {
            setPartyState((prev) => prev ? {
              ...prev,
              party: { ...prev.party, hostOnlyControl: msg.hostOnlyControl },
            } : null);
          }
        } else if (msg.type === 'members' && msg.members) {
          setPartyState((prev) => prev ? {
            ...prev,
            party: { ...prev.party, members: msg.members },
          } : null);
        }
      },
      () => {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'sync' }));
        }
        if (pingIntervalRef.current) {
          clearInterval(pingIntervalRef.current);
        }
        pingIntervalRef.current = setInterval(() => {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'ping', clientMs: Date.now() }));
          }
        }, 10000);
      },
      () => {
        if (pingIntervalRef.current) {
          clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }
        if (!isManuallyLeftPartyRef.current && partyStateRef.current?.code === code) {
          partyReconnectTimerRef.current = setTimeout(() => {
            connectParty(code, token);
          }, 1500);
        }
      }
    );
    partySocketRef.current = ws;
  }, [handlePartyPlaybackSync]);

  useEffect(() => {
    connectPartyRef.current = connectParty;
  }, [connectParty]);

  const handleCreateParty = async (displayName) => {
    const trackVideoId = currentTrack?.videoId || currentTrack?.id;
    const initialTrack = trackVideoId ? {
      videoId: trackVideoId,
      title: currentTrack.title,
      artist: currentTrack.artist,
      thumbnailUrl: currentTrack.cover,
      durationMs: (currentTrack.durationSecs || 180) * 1000,
    } : null;

    const data = await createPartyApi({
      userId: user?.id,
      displayName: displayName || user?.userName,
      initialTrack,
      isPlaying,
      positionMs: getPlaybackTime() * 1000,
    });
    setPartyState(data);
    connectParty(data.code, data.token);
  };

  const handleJoinParty = async (code, displayName) => {
    // Unlock and prime HTML5 audio on mobile/LAN device click gesture
    if (audioRef.current) {
      try {
        const dummyPlay = audioRef.current.play();
        if (dummyPlay !== undefined) {
          dummyPlay.then(() => {
            // Audio context unlocked
          }).catch(() => {});
        }
      } catch (e) {}
    }

    const data = await joinPartyApi(code, {
      userId: user?.id,
      displayName: displayName || user?.userName,
    });
    setPartyState(data);
    connectParty(data.code, data.token);

    if (data.party?.playback) {
      handlePartyPlaybackSync(data.party.playback);
    }
  };

  const handleLeaveParty = async () => {
    isManuallyLeftPartyRef.current = true;
    if (partyReconnectTimerRef.current) {
      clearTimeout(partyReconnectTimerRef.current);
      partyReconnectTimerRef.current = null;
    }
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    const currentParty = partyStateRef.current;
    if (partySocketRef.current) {
      try {
        partySocketRef.current.close();
      } catch (e) {}
      partySocketRef.current = null;
    }
    setPartyState(null);
    if (currentParty?.code && currentParty?.token) {
      await leavePartyApi(currentParty.code, currentParty.token);
    }
  };

  const handleToggleHostOnly = () => {
    if (partyStateRef.current?.party) {
      const nextEnabled = !partyStateRef.current.party.hostOnlyControl;
      setPartyState((prev) => prev ? {
        ...prev,
        party: { ...prev.party, hostOnlyControl: nextEnabled },
      } : null);
      sendPartyControl('setHostOnlyControl', { enabled: nextEnabled });
    }
  };

  // Split songs into 4 columns of 4 rows each
  const songColumns = useMemo(() => [
    songsList.slice(0, 4),
    songsList.slice(4, 8),
    songsList.slice(8, 12),
    songsList.slice(12, 16),
  ], [songsList]);

  const enrichedCurrentTrack = useMemo(() => {
    if (!currentTrack) return null;
    const key = currentTrack.id || currentTrack.videoId;
    return {
      ...currentTrack,
      lyrics: liveLyrics[key] || getTrackLyrics(currentTrack),
      palette: getTrackPalette(currentTrack),
    };
  }, [currentTrack, liveLyrics]);

  return (
    <div
      ref={pageContainerRef}
      className="flex bg-[#121212] w-screen h-screen overflow-hidden font-sans text-[#FFFFFF] antialiased select-none"
    >
      {/* Left Navigation Sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        onToggle={toggleSidebar}
        activeNav={activeNav}
        onNavClick={handleNavClick}
        onResize={handleResize}
        user={user}
        onOpenAuth={handleOpenAuth}
        onLogout={handleLogout}
      />

      {/* Scrollable Main Content Area (Locomotive Scroll Wrapper) */}
      <div
        ref={scrollContainerRef}
        data-scroll-container
        className="relative flex-1 pb-36 min-w-0 h-full overflow-y-auto"
      >
        {/* Top Minimal Bar */}
        <Header
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={toggleSidebar}
          onNavClick={handleNavClick}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenParty={() => setIsPartyModalOpen(true)}
          partyCode={partyState?.code}
          user={user}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />

        {/* Main Content Body (Client-Side Routes) */}
        <Suspense fallback={null}>
        <Routes>
          <Route
            path="/"
            element={
              <HomeView
                onPlaySong={playSong}
                onSelectAlbum={handleSelectAlbum}
                onSelectArtist={handleSelectArtist}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                history={historyList}
                heroItems={heroItems}
                albumsList={albumsList}
                songColumns={songColumns}
                isExploreLoading={isExploreLoading}
                onRetryExplore={loadExplore}
              />
            }
          />
          <Route
            path="/home"
            element={<Navigate to="/" replace />}
          />
          <Route
            path="/new"
            element={
              <HomeView
                onPlaySong={playSong}
                onSelectAlbum={handleSelectAlbum}
                onSelectArtist={handleSelectArtist}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                history={historyList}
                heroItems={heroItems}
                albumsList={albumsList}
                songColumns={songColumns}
                isExploreLoading={isExploreLoading}
                onRetryExplore={loadExplore}
              />
            }
          />
          <Route
            path="/radio"
            element={<RadioView onPlaySong={playSong} />}
          />
          <Route
            path="/library"
            element={
              <LibraryView
                onPlaySong={playSong}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onSelectPlaylist={(pl) => {
                  setSelectedPlaylist(pl);
                  navigate(`/playlist/${encodeURIComponent(pl.id || pl._id)}`);
                }}
                onSelectArtist={handleSelectArtist}
                onSelectAlbum={handleSelectAlbum}
                onToggleFavoriteGlobal={() => {
                  fetchFavorites().then((favs) => {
                    if (Array.isArray(favs)) {
                      setFavoriteIds(new Set(favs.map((f) => f.songId || f.videoId)));
                    }
                  });
                }}
              />
            }
          />
          <Route
            path="/party/:code"
            element={
              <HomeView
                onPlaySong={playSong}
                onSelectAlbum={handleSelectAlbum}
                onSelectArtist={handleSelectArtist}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                history={historyList}
                heroItems={heroItems}
                albumsList={albumsList}
                songColumns={songColumns}
                isExploreLoading={isExploreLoading}
                onRetryExplore={loadExplore}
              />
            }
          />
          <Route
            path="/artist/:id"
            element={
              <ArtistRouteView
                selectedArtist={selectedArtist}
                onClose={() => {
                  setSelectedArtist(null);
                  navigate(-1);
                }}
                onPlaySong={playSong}
                onSelectAlbum={handleSelectAlbum}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
              />
            }
          />
          <Route
            path="/album/:id"
            element={
              <AlbumRouteView
                selectedAlbum={selectedAlbum}
                onClose={() => {
                  setSelectedAlbum(null);
                  navigate(-1);
                }}
                onPlaySong={playSong}
                onSelectArtist={handleSelectArtist}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
              />
            }
          />
          <Route
            path="/playlist/:id"
            element={
              <PlaylistRouteView
                selectedPlaylist={selectedPlaylist}
                onClose={() => {
                  setSelectedPlaylist(null);
                  navigate(-1);
                }}
                onPlaySong={playSong}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onUpdatePlaylist={(updated) => setSelectedPlaylist(updated)}
              />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </div>

      {/* Client-side YouTube IFrame Audio Slot (no server stream proxy) */}
      <div
        id="bitchord-yt-audio-slot"
        className="fixed bottom-0 left-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
        aria-hidden="true"
      />

      {/* Detail views are now route-driven (/artist/:id, /album/:id, /playlist/:id) */}

      {/* 4. Full-Width Apple Music Player Bar (z-[55] docks above Artist, Album & Playlist) */}
      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        isFavorited={isFavorited}
        isShuffle={isShuffle}
        isRepeat={isRepeat}
        showQueue={showQueue}
        duration={duration}
        volume={volume}
        isMuted={isMuted}
        onTogglePlay={togglePlay}
        onToggleFavorite={toggleFavorite}
        onToggleShuffle={() => setIsShuffle(!isShuffle)}
        onToggleRepeat={() => setIsRepeat(!isRepeat)}
        onToggleQueue={() => setShowQueue(!showQueue)}
        onPrev={playPrev}
        onNext={playNext}
        onSeek={handleSeek}
        onVolumeChange={(e) => {
          setVolume(Number(e.target.value));
          if (isMuted) setIsMuted(false);
        }}
        onToggleMute={() => setIsMuted(!isMuted)}
        onMaximize={() => setIsMaximized(true)}
        formatTime={formatTime}
        accountDevices={accountDevices}
        activeDeviceId={activeDeviceId}
        myDeviceId={myDeviceId}
        onTransferPlayback={handleTransferPlayback}
      />

      {/* 5. Apple Music & BitChord Fullscreen Now Playing Overlay */}
      {currentTrack && isMaximized && (
        <Suspense fallback={null}>
          <FullScreenPlayer
            isOpen={isMaximized}
            onClose={() => setIsMaximized(false)}
            currentTrack={enrichedCurrentTrack}
            isPlaying={isPlaying}
            isFavorited={isFavorited}
            isShuffle={isShuffle}
            isRepeat={isRepeat}
            duration={duration}
            volume={volume}
            isMuted={isMuted}
            queue={queue}
            onTogglePlay={togglePlay}
            onToggleFavorite={toggleFavorite}
            onToggleShuffle={() => setIsShuffle(!isShuffle)}
            onToggleRepeat={() => setIsRepeat(!isRepeat)}
            onPrev={playPrev}
            onNext={playNext}
            onSeek={handleSeek}
            onVolumeChange={(e) => {
              setVolume(Number(e.target.value));
              if (isMuted) setIsMuted(false);
            }}
            onToggleMute={() => setIsMuted(!isMuted)}
            onPlayTrack={playSong}
            onVideoModeChange={handleVideoModeChange}
            formatTime={formatTime}
          />
        </Suspense>
      )}

      {/* 6. Live Search Modal Overlay with Artist, Album & Song Results */}
      {isSearchOpen && (
        <Suspense fallback={null}>
          <SearchOverlay
            isOpen={isSearchOpen}
            onClose={() => setIsSearchOpen(false)}
            onPlaySong={playSong}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            searchHistory={searchHistory}
            onSearchRecorded={(item) =>
              setSearchHistory((prev) => [item, ...prev.filter((i) => i.id !== item.id)].slice(0, 20))
            }
            onDeleteSearchHistory={async (id) => {
              const ok = await deleteSearchHistoryItem(id, user?.id);
              if (ok) setSearchHistory((prev) => prev.filter((i) => i.id !== id));
            }}
            onClearSearchHistory={async () => {
              const ok = await clearSearchHistory(user?.id);
              if (ok) setSearchHistory([]);
            }}
          />
        </Suspense>
      )}

      {/* 7. Listen Together Party Room Modal */}
      {isPartyModalOpen && (
        <Suspense fallback={null}>
          <ListenTogetherModal
            isOpen={isPartyModalOpen}
            onClose={() => setIsPartyModalOpen(false)}
            partyState={partyState}
            onCreateParty={handleCreateParty}
            onJoinParty={handleJoinParty}
            onLeaveParty={handleLeaveParty}
            onToggleHostOnly={handleToggleHostOnly}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            user={user}
            onOpenAuth={handleOpenAuth}
          />
        </Suspense>
      )}

      {/* 11. Up Next Queue Drawer */}
      {showQueue && (
        <Suspense fallback={null}>
          <UpNextDrawer
            isOpen={showQueue}
            onClose={() => setShowQueue(false)}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            queue={queue}
            onPlaySong={playSong}
            onRemoveFromQueue={(idx) => setQueue((prev) => prev.filter((_, i) => i !== idx))}
            onClearQueue={() => setQueue([])}
          />
        </Suspense>
      )}

      {/* 12. Authentication Modal (Sign In / Create Account) */}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            initialMode={authModalMode}
            onAuthSuccess={handleAuthSuccess}
          />
        </Suspense>
      )}
    </div>
  );
}
