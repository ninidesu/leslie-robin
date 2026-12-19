(() => {
  const icons = {
    play: '<path fill="currentColor" stroke="none" d="M6 4.6a1 1 0 0 1 1.5-.86l12.2 7.4a1 1 0 0 1 0 1.72l-12.2 7.4A1 1 0 0 1 6 19.4Z"/>',
    pause: '<path stroke-width="4" d="M8 5v14M16 5v14"/>',
    sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
    muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',
    expand: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
    shrink: '<path d="M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5"/>'
  };

  function icon(name) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  }

  function setButton(button, name, label) {
    button.innerHTML = icon(name);
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  function clock(seconds) {
    return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
  }

  function syncSlider(slider, value, label) {
    slider.value = value;
    slider.setAttribute("aria-valuetext", label);
    slider.style.setProperty("--filled", (value / slider.max * 100) + "%");
  }

  window.enhanceReel = function enhanceReel(video) {
    const frame = video.parentElement;
    if (frame.classList.contains("reel-player")) return;
    const controls = document.createElement("div");
    controls.className = "reel-controls";
    controls.innerHTML = `
      <input class="reel-seek" aria-label="Seek" type="range" min="0" max="1" value="0" step="0.1" disabled>
      <div class="reel-actions">
        <button type="button" class="reel-play"></button>
        <span class="reel-time"></span>
        <button type="button" class="reel-sound"></button>
        <input class="reel-volume" aria-label="Volume" type="range" min="0" max="1" step="0.01">
        <button type="button" class="reel-fullscreen"></button>
      </div>`;
    const play = controls.querySelector(".reel-play");
    const mute = controls.querySelector(".reel-sound");
    const volume = controls.querySelector(".reel-volume");
    const seek = controls.querySelector(".reel-seek");
    const time = controls.querySelector(".reel-time");
    const fullscreen = controls.querySelector(".reel-fullscreen");
    const cue = document.createElement("span");
    cue.className = "reel-play-cue";
    cue.innerHTML = icon("play");
    cue.setAttribute("aria-hidden", "true");

    let hovering = false;
    let keyboardFocus = false;
    let dragging = false;
    let hideTimer;

    function updateControls() {
      clearTimeout(hideTimer);
      if (hovering || keyboardFocus || dragging) {
        controls.classList.add("is-visible");
      } else if (video.paused) {
        controls.classList.remove("is-visible");
      } else {
        controls.classList.add("is-visible");
        hideTimer = setTimeout(() => controls.classList.remove("is-visible"), 2300);
      }
    }

    function syncPlayback() {
      cue.hidden = !video.paused;
      setButton(play, video.paused ? "play" : "pause", video.paused ? "Play" : "Pause");
      updateControls();
    }

    async function togglePlayback() {
      if (!video.paused) {
        video.pause();
        return;
      }
      // Pause synchronously so rapid clicks cannot start two soundtracks.
      for (const other of document.querySelectorAll(".reel-player video")) {
        if (other !== video && !other.paused) other.pause();
      }
      try {
        await video.play();
      } catch (error) {
        if (error.name !== "AbortError" && video.isConnected) syncPlayback();
      }
    }

    function syncTime() {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      seek.disabled = !duration;
      seek.max = duration || 1;
      const elapsed = clock(video.currentTime);
      time.textContent = elapsed + " / " + clock(duration);
      syncSlider(seek, video.currentTime, time.textContent);
    }

    function syncVolume() {
      const level = video.muted ? 0 : video.volume;
      setButton(mute, level ? "sound" : "muted", level ? "Mute" : "Unmute");
      syncSlider(volume, level, Math.round(level * 100) + "%");
    }

    function toggleMute() {
      if (!video.volume) {
        video.volume = 1;
        video.muted = false;
      } else {
        video.muted = !video.muted;
      }
    }

    function syncFullscreen() {
      const expanded = (document.fullscreenElement || document.webkitFullscreenElement) === frame;
      setButton(fullscreen, expanded ? "shrink" : "expand", expanded ? "Exit fullscreen" : "Fullscreen");
    }

    async function toggleFullscreen() {
      try {
        if (document.fullscreenElement === frame) {
          await document.exitFullscreen();
        } else if (document.webkitFullscreenElement === frame) {
          document.webkitExitFullscreen();
        } else if (frame.requestFullscreen && document.fullscreenEnabled) {
          await frame.requestFullscreen();
        } else if (frame.webkitRequestFullscreen && document.webkitFullscreenEnabled) {
          frame.webkitRequestFullscreen();
        } else {
          video.webkitEnterFullscreen?.();
        }
      } catch {
        syncFullscreen();
      }
    }

    frame.addEventListener("pointerenter", event => {
      if (event.pointerType === "touch") return;
      hovering = true;
      updateControls();
    });
    frame.addEventListener("pointerleave", event => {
      if (event.pointerType === "touch") return;
      hovering = false;
      updateControls();
    });
    frame.addEventListener("pointerdown", () => {
      keyboardFocus = false;
    });
    controls.addEventListener("focusin", event => {
      keyboardFocus = event.target.matches(":focus-visible");
      updateControls();
    });
    controls.addEventListener("focusout", event => {
      if (!keyboardFocus || controls.contains(event.relatedTarget)) return;
      keyboardFocus = false;
      updateControls();
    });
    // Keep the bar visible even when a captured drag extends past the card.
    controls.addEventListener("pointerdown", event => {
      if (!event.target.matches("input[type=range]")) return;
      event.target.setPointerCapture(event.pointerId);
      dragging = true;
      updateControls();
    });
    controls.addEventListener("lostpointercapture", () => {
      dragging = false;
      updateControls();
    });
    video.addEventListener("click", () => {
      // A tap on a playing reel first restores its hidden controls.
      if (!video.paused && !controls.classList.contains("is-visible")) {
        updateControls();
        return;
      }
      togglePlayback();
    });
    controls.addEventListener("click", updateControls);
    play.addEventListener("click", togglePlayback);
    mute.addEventListener("click", toggleMute);
    fullscreen.addEventListener("click", toggleFullscreen);
    seek.addEventListener("input", () => {
      video.currentTime = seek.valueAsNumber;
      syncTime();
    });
    volume.addEventListener("input", () => {
      video.volume = volume.valueAsNumber;
      video.muted = video.volume === 0;
      syncVolume();
    });

    // The player owns all listeners, so filtering a card out releases its controls.
    for (const event of ["play", "pause", "ended"]) video.addEventListener(event, syncPlayback);
    for (const event of ["durationchange", "timeupdate", "loadedmetadata"]) video.addEventListener(event, syncTime);
    video.addEventListener("volumechange", syncVolume);
    frame.addEventListener("fullscreenchange", syncFullscreen);
    frame.addEventListener("webkitfullscreenchange", syncFullscreen);
    frame.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      keyboardFocus = true;
      updateControls();
      const key = event.key.toLowerCase();
      if (key === "m") toggleMute();
      else if (key === "f") toggleFullscreen();
      else if (key === "k") togglePlayback();
      else if (event.target === seek && ["arrowleft", "arrowright"].includes(key)) {
        video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (key === "arrowleft" ? -5 : 5)));
      } else return;
      event.preventDefault();
    });

    frame.classList.add("reel-player");
    frame.setAttribute("role", "group");
    frame.setAttribute("aria-label", video.title || "Video player");
    frame.append(cue, controls);
    syncTime();
    syncVolume();
    syncFullscreen();
    syncPlayback();
    video.controls = false;
  };
})();
