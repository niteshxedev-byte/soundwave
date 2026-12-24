let apiPromise = null;

export function loadYouTubeIframeApi() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') {
        try { prevReady(); } catch {}
      }
      resolve(window.YT);
    };

    if (!document.getElementById('bitchord-yt-api-script')) {
      const script = document.createElement('script');
      script.id = 'bitchord-yt-api-script';
      script.src = 'https://www.youtube.com/iframe_api';
      document.body.appendChild(script);
    }
  });

  return apiPromise;
}

function extractVideoId(src) {
  if (!src || typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (trimmed.startsWith('yt://')) {
    return decodeURIComponent(trimmed.slice(5));
  }
  const streamMatch = trimmed.match(/\/music\/stream\/([^/?#]+)/);
  if (streamMatch) return decodeURIComponent(streamMatch[1]);
  return trimmed;
}

export class YouTubeAudioAdapter {
  constructor(elementId, callbacks = {}) {
    this.elementId = elementId;
    this.callbacks = callbacks;
    this.player = null;
    this.ready = false;
    this._src = '';
    this._videoId = '';
    this._loadedVideoId = '';
    this._paused = true;
    this._wantPlay = false;
    this._volume = 0.75;
    this._muted = false;
    this._pendingSeek = null;
    this._lastTime = 0;
    this._duration = 0;
    this._error = null;
    this._destroyed = false;
    this._timeInterval = null;
    this._initPromise = null;
  }

  async _ensurePlayer() {
    if (this.player && this.ready) return this.player;
    if (this._initPromise) return this._initPromise;

    this._initPromise = loadYouTubeIframeApi().then((YT) => {
      if (this._destroyed || !YT?.Player) return null;
      return new Promise((resolve) => {
        const slot = document.getElementById(this.elementId);
        if (!slot) {
          resolve(null);
          return;
        }
        this.player = new YT.Player(this.elementId, {
          height: '1',
          width: '1',
          videoId: this._videoId || undefined,
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              this.ready = true;
              this._applyVolumeAndMute();
              if (this._videoId) {
                if (this._wantPlay) {
                  this._loadedVideoId = this._videoId;
                  this.player.loadVideoById({
                    videoId: this._videoId,
                    startSeconds: this._pendingSeek ?? 0,
                  });
                  this._pendingSeek = null;
                } else {
                  this._loadedVideoId = this._videoId;
                  this.player.cueVideoById({
                    videoId: this._videoId,
                    startSeconds: this._pendingSeek ?? 0,
                  });
                }
              }
              resolve(this.player);
            },
            onStateChange: (event) => {
              const state = event?.data;
              const YTState = window.YT?.PlayerState;
              if (!YTState) return;

              if (state === YTState.PLAYING) {
                this._error = null;
                this._paused = false;
                this._updateDuration();
                this._startTimePolling();
                this.callbacks.onPlay?.();
              } else if (state === YTState.PAUSED) {
                this._paused = true;
                this._stopTimePolling();
                this.callbacks.onPause?.();
              } else if (state === YTState.ENDED) {
                this._paused = true;
                this._wantPlay = false;
                this._stopTimePolling();
                this.callbacks.onEnded?.();
              } else if (state === YTState.CUED) {
                this._updateDuration();
              }
            },
            onError: (event) => {
              this._error = { code: event?.data || 4, message: 'YouTube playback error' };
              this._paused = true;
              this._wantPlay = false;
              this._stopTimePolling();
              this.callbacks.onError?.(this._error);
            },
          },
        });
      });
    });

    return this._initPromise;
  }

  _updateDuration() {
    if (!this.ready || !this.player?.getDuration) return;
    const d = Number(this.player.getDuration());
    if (Number.isFinite(d) && d > 0 && d !== this._duration) {
      this._duration = d;
      this.callbacks.onLoadedMetadata?.();
    }
  }

  _startTimePolling() {
    this._stopTimePolling();
    this._timeInterval = setInterval(() => {
      if (!this.ready || !this.player?.getCurrentTime) return;
      const t = Number(this.player.getCurrentTime());
      if (Number.isFinite(t) && t >= 0) {
        this._lastTime = t;
        this._updateDuration();
        this.callbacks.onTimeUpdate?.();
      }
    }, 250);
  }

  _stopTimePolling() {
    if (this._timeInterval) {
      clearInterval(this._timeInterval);
      this._timeInterval = null;
    }
  }

  _applyVolumeAndMute() {
    if (!this.ready || !this.player) return;
    try {
      this.player.setVolume(Math.round(this._volume * 100));
      if (this._muted) this.player.mute();
      else this.player.unMute();
    } catch {}
  }

  get src() {
    return this._src;
  }

  set src(value) {
    const nextSrc = value || '';
    const nextVid = extractVideoId(nextSrc);
    this._src = nextSrc;
    this._error = null;

    if (nextVid !== this._videoId) {
      this._videoId = nextVid;
      this._lastTime = 0;
      this._duration = 0;
      if (this.ready && this.player && nextVid) {
        this._loadedVideoId = nextVid;
        if (this._wantPlay) {
          this.player.loadVideoById({ videoId: nextVid, startSeconds: this._pendingSeek ?? 0 });
          this._pendingSeek = null;
        } else {
          this.player.cueVideoById({ videoId: nextVid, startSeconds: this._pendingSeek ?? 0 });
        }
      }
    }
  }

  get error() {
    return this._error;
  }

  get paused() {
    return this._paused;
  }

  get duration() {
    if (this.ready && this.player?.getDuration) {
      const d = Number(this.player.getDuration());
      if (Number.isFinite(d) && d > 0) return d;
    }
    return this._duration || 0;
  }

  get currentTime() {
    if (this.ready && this.player?.getCurrentTime) {
      const t = Number(this.player.getCurrentTime());
      if (Number.isFinite(t) && t >= 0) return t;
    }
    return this._pendingSeek ?? this._lastTime ?? 0;
  }

  set currentTime(sec) {
    const val = Math.max(0, Number(sec) || 0);
    this._lastTime = val;
    if (this.ready && this.player?.seekTo) {
      this._pendingSeek = null;
      try { this.player.seekTo(val, true); } catch {}
    } else {
      this._pendingSeek = val;
    }
  }

  get volume() {
    return this._volume;
  }

  set volume(v) {
    this._volume = Math.min(1, Math.max(0, Number(v) || 0));
    this._applyVolumeAndMute();
  }

  get muted() {
    return this._muted;
  }

  set muted(m) {
    this._muted = Boolean(m);
    this._applyVolumeAndMute();
  }

  async play() {
    this._wantPlay = true;
    this._paused = false;
    await this._ensurePlayer();
    if (this._destroyed || !this.ready || !this.player) return;

    if (this._videoId && this._loadedVideoId !== this._videoId) {
      this._loadedVideoId = this._videoId;
      this.player.loadVideoById({
        videoId: this._videoId,
        startSeconds: this._pendingSeek ?? 0,
      });
      this._pendingSeek = null;
      return;
    }

    if (this._pendingSeek !== null) {
      try { this.player.seekTo(this._pendingSeek, true); } catch {}
      this._pendingSeek = null;
    }
    try {
      this.player.playVideo();
    } catch {}
  }

  pause() {
    this._wantPlay = false;
    this._paused = true;
    this._stopTimePolling();
    if (this.ready && this.player?.pauseVideo) {
      try { this.player.pauseVideo(); } catch {}
    }
  }

  removeAttribute(attr) {
    if (attr === 'src') {
      this._src = '';
      this._videoId = '';
      this._loadedVideoId = '';
    }
  }

  load() {}

  destroy() {
    this._destroyed = true;
    this._stopTimePolling();
    if (this.player?.destroy) {
      try { this.player.destroy(); } catch {}
    }
    this.player = null;
    this.ready = false;
  }
}
