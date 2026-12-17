// Test double for the YouTube IFrame API. Like the real player it emits state-change
// events for API-driven changes as well as user-driven ones (which is what makes naive
// sync implementations loop). Exposes window.__mock with "user" actions for tests.
(() => {
  const PS = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  class Player {
    constructor(el, opts) {
      this.o = opts;
      this.state = -1;
      this.t = 0;
      this.since = performance.now();
      this.rate = 1;
      this.vid = null;
      this.loads = 0;
      this.node = document.createElement('div');
      this.node.style.cssText = 'width:100%;height:100%;background:#1b2340;color:#fff;font:14px monospace;padding:12px';
      el.replaceWith(this.node);
      window.__mock = this;
      window.__mockCreated = (window.__mockCreated || 0) + 1;
      setTimeout(() => opts.events.onReady({ target: this }), 40);
    }
    _cur() {
      return this.state === 1 ? this.t + ((performance.now() - this.since) / 1000) * this.rate : this.t;
    }
    _set(state) {
      this.t = this._cur();
      this.since = performance.now();
      this.state = state;
      this.node.textContent = `${this.vid} state=${state} t=${this.t.toFixed(1)}`;
      setTimeout(() => this.o.events.onStateChange({ data: state }), 25);
    }
    loadVideoById(a) { this.loads++; this.vid = a.videoId; this.t = a.startSeconds || 0; this._set(3); setTimeout(() => this._set(1), 120); }
    cueVideoById(a) { this.vid = a.videoId; this.t = a.startSeconds || 0; this._set(5); }
    playVideo() { this._set(1); }
    pauseVideo() { this._set(2); }
    stopVideo() { this._set(5); }
    seekTo(t) {
      const was = this.state;
      this.t = t; this.since = performance.now();
      if (was === 1) { this._set(3); setTimeout(() => this._set(1), 80); }
    }
    getCurrentTime() { return this._cur(); }
    getPlayerState() { return this.state; }
    isMuted() { return !!this._muted; }
    mute() { this._muted = true; }
    unMute() { this._muted = false; }
    getPlaybackRate() { return this.rate; }
    setPlaybackRate(r) {
      this.t = this._cur(); this.since = performance.now(); this.rate = r;
      setTimeout(() => this.o.events.onPlaybackRateChange({ data: r }), 20);
    }
    destroy() {}
    // ---- simulated user actions / faults ----
    userPause() { this._set(2); }
    userPlay() { this._set(1); }
    userSeek(t) { this.seekTo(t); }
    userRate(r) { this.setPlaybackRate(r); }
    end() { this._set(0); }
    driftBy(sec) { this.t += sec; }
  }
  window.YT = { Player, PlayerState: PS };
  setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 0);
})();
