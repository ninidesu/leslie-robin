// The preview is a transparent turntable rendered from this same Three.js scene.
(() => {
  const box = document.getElementById("vanity");
  const preview = box.querySelector("video");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let canvas, worker, draw, ready = false, busy = false, visible = false;
  let width, height, ratio, frameId, scrollTimer, last = 0, time = 0, moving = false;
  let input = [], dirty = true;

  // The turntable's maximum angular speed matches the 90-second live orbit.
  function previewPose() {
    const seconds = moving && Number.isFinite(preview.duration) ? preview.duration : 0;
    const phase = seconds ? preview.currentTime * 2 * Math.PI / seconds : 0;
    return {angle:Math.sin(phase) * seconds / 90, direction:Math.cos(phase) < 0 ? -1 : 1};
  }
  function syncPreview() {
    if (!visible || ready || motion.matches || document.hidden) {
      preview.pause();
      if (ready || motion.matches) {
        moving = false;
        box.classList.remove("moving");
      }
    } else if (preview.paused && !preview.error) {
      preview.play().catch(() => {}); // Autoplay may be disabled on battery saver.
    }
  }
  preview.addEventListener("playing", () => {
    if (ready || motion.matches || !visible || document.hidden) return syncPreview();
    if (moving) return;
    // Some browsers decode VP9 without alpha. Keep the transparent still there.
    const test = document.createElement("canvas");
    test.width = test.height = 1;
    const ctx = test.getContext("2d");
    ctx.drawImage(preview, 0, 0);
    if (ctx.getImageData(0, 0, 1, 1).data[3] > 0) {
      preview.pause();
      return;
    }
    moving = true;
    box.classList.add("moving");
  });

  function schedule() {
    if (!draw || busy || frameId || document.hidden) return;
    if (!ready && scrollTimer) return;
    if (ready && (!visible || (motion.matches && !dirty))) return;
    frameId = requestAnimationFrame(frame);
  }

  function frame(stamp) {
    frameId = 0;
    if (ready ? !visible : scrollTimer) return;
    // Keep the orbit moving while scrolling. Only new shader work yields to scroll.
    const interval = scrollTimer ? 1000 / 20 : 1000 / 30;
    if (ready && !dirty && stamp - last < interval - 1) return schedule();
    if (ready && last && !motion.matches) time += Math.min((stamp - last) / 1000, .08);
    last = ready ? stamp : 0;
    busy = true;
    dirty = false;
    const events = input;
    input = [];
    draw({width, height, ratio, time, events, scrolling:!!scrollTimer, reduce:motion.matches,
      pose:ready ? null : previewPose()});
  }

  function rendered({hover, warming}) {
    busy = false;
    if (warming) return schedule();
    if (!ready) {
      ready = true;
      box.classList.add("ready");
      syncPreview();
    }
    const cursor = hover ? "pointer" : "";
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    schedule();
  }

  function size() {
    width = box.clientWidth;
    height = box.clientHeight;
    ratio = Math.min(devicePixelRatio, 1.5);
    dirty = true;
    schedule();
  }

  function pointer(event) {
    const {type, clientX, clientY} = event;
    if (type === "pointerdown") canvas.setPointerCapture(event.pointerId);
    const r = canvas.getBoundingClientRect();
    const point = {type, clientX, x:2 * (clientX - r.left) / r.width - 1,
      y:1 - 2 * (clientY - r.top) / r.height};
    if (type === "pointermove" && input.at(-1)?.type === type) input.pop();
    input.push(point);
    dirty = true;
    schedule();
  }

  function addCanvas() {
    canvas = document.createElement("canvas");
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointerleave", "pointercancel"]) {
      canvas.addEventListener(type, pointer);
    }
    box.append(canvas);
  }

  function stop() {
    worker?.terminate();
    worker = draw = null;
    cancelAnimationFrame(frameId);
    frameId = 0;
    busy = ready = false;
    box.classList.remove("ready");
    canvas?.remove();
    syncPreview();
  }

  async function fallback() {
    stop();
    try {
      // Older browsers without worker WebGL keep the same model and controls.
      for (const src of ["assets/three.r128.min.js", "scenes.js"]) {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = src;
          script.onload = resolve;
          script.onerror = reject;
          document.head.append(script);
        });
      }
      if (window.requestIdleCallback) await new Promise(resolve => requestIdleCallback(resolve, {timeout:600}));
      addCanvas();
      const render = await createVanity(canvas);
      canvas.addEventListener("webglcontextlost", stop);
      draw = data => {
        try { rendered(render(data)); } catch { stop(); }
      };
      schedule();
    } catch {
      stop(); // Keep the turntable when WebGL is unavailable.
    }
  }

  new ResizeObserver(size).observe(box);
  // Both the video and the first WebGL frame load at startup. Advance their
  // clocks only while the artwork is actually visible below the sticky header.
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= .01;
    last = 0;
    syncPreview();
    schedule();
  }, {threshold:.01, rootMargin:`-${document.querySelector(".bar").offsetHeight}px 0px 0px`}).observe(box);
  document.addEventListener("visibilitychange", () => { last = 0; syncPreview(); schedule(); });
  motion.addEventListener("change", () => { dirty = true; last = 0; syncPreview(); schedule(); });
  addEventListener("scroll", () => {
    if (!visible && !scrollTimer && ready) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => { scrollTimer = 0; schedule(); }, 90);
  }, {passive:true});

  size();
  if (!window.Worker || !HTMLCanvasElement.prototype.transferControlToOffscreen) return void fallback();
  try {
    addCanvas();
    worker = new Worker("scenes.js");
    const surface = canvas.transferControlToOffscreen();
    worker.onerror = event => { event.preventDefault(); fallback(); };
    worker.onmessage = ({data}) => {
      if (data.lost) stop();
      else if (data.fallback) fallback();
      else rendered(data);
    };
    worker.postMessage({surface}, [surface]);
    draw = data => worker.postMessage(data);
    schedule();
  } catch {
    fallback();
  }
})();
