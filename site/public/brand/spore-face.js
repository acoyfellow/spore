export function mountSporeFace(svg, opts = {}) {
  if (!svg) return () => {};
  const maskCut = svg.querySelector("[data-facemask]");
  const eyesGroup = svg.querySelector("[data-face-eyes]");
  const e1 = svg.querySelector("[data-e1]");
  const e2 = svg.querySelector("[data-e2]");
  const e3 = svg.querySelector("[data-e3]");
  const body = svg.querySelector("[data-face-body]");

  const reduced =
    typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reach = opts.reach ?? 440;

  let tx = 0;
  let ty = 0;
  let cx = 0;
  let cy = 0;
  let tAwake = opts.alwaysAwake ? 1 : 0;
  let cAwake = opts.alwaysAwake ? 1 : 0;
  let blink = 0;
  let bounce = 0;
  let raf = 0;
  let blinkTimer = 0;
  let idleTimer = 0;
  let lastPointerAt = 0;
  let destroyed = false;

  const restMask = { x: 41.5, y: 23.5, r: 19.5 };
  const restEyes = [
    { x: 38.2, y: 23.8, rx: 3.1, ry: 3.1 },
    { x: 47.4, y: 28.4, rx: 2.5, ry: 2.5 },
    { x: 45.2, y: 16.4, rx: 1.5, ry: 1.5 },
  ];
  const frontEyes = [
    { x: 26.2, y: 33.4, rx: 3.1, ry: 3.3 },
    { x: 37.8, y: 33.4, rx: 2.7, ry: 2.9 },
    { x: 32.0, y: 24.4, rx: 1.55, ry: 1.55 },
  ];

  const lerp = (a, b, t) => a + (b - a) * t;

  const render = () => {
    const k = cAwake;
    const mx = lerp(restMask.x, 32 + cx * 5.8, k);
    const my = lerp(restMask.y, 32 + cy * 5.4, k);
    const mr = lerp(restMask.r, 17.6, k);

    if (maskCut) {
      maskCut.setAttribute("cx", mx.toFixed(2));
      maskCut.setAttribute("cy", my.toFixed(2));
      maskCut.setAttribute("r", mr.toFixed(2));
    }

    const lookOffX = cx * 7.6 * k;
    const lookOffY = cy * 6.8 * k;
    const blinkFactor = blink > 0.5 ? 0.16 : 1;

    const nodes = [e1, e2, e3];
    for (let i = 0; i < 3; i++) {
      const el = nodes[i];
      if (!el) continue;
      const ex = lerp(restEyes[i].x, frontEyes[i].x + lookOffX, k);
      const ey = lerp(restEyes[i].y, frontEyes[i].y + lookOffY, k);
      const rx = lerp(restEyes[i].rx, frontEyes[i].rx, k);
      const ry = lerp(restEyes[i].ry, frontEyes[i].ry, k) * blinkFactor;
      el.setAttribute("cx", ex.toFixed(2));
      el.setAttribute("cy", ey.toFixed(2));
      el.setAttribute("rx", rx.toFixed(2));
      el.setAttribute("ry", ry.toFixed(2));
    }

    if (eyesGroup) {
      eyesGroup.setAttribute("transform", "");
    }

    if (body) {
      const sx = 1 + bounce * 0.11;
      const sy = 1 - bounce * 0.1;
      body.setAttribute(
        "transform",
        `translate(32 32) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-32 -32)`
      );
    }
  };

  const tick = () => {
    raf = 0;
    if (destroyed) return;
    cx += (tx - cx) * 0.14;
    cy += (ty - cy) * 0.14;
    cAwake += (tAwake - cAwake) * 0.11;
    bounce *= 0.78;
    render();
    const active =
      Math.abs(tx - cx) > 0.003 ||
      Math.abs(ty - cy) > 0.003 ||
      Math.abs(tAwake - cAwake) > 0.003 ||
      Math.abs(bounce) > 0.004;
    if (active) raf = requestAnimationFrame(tick);
  };

  const wakeLoop = () => {
    if (!raf && !destroyed) raf = requestAnimationFrame(tick);
  };

  const scheduleBlink = () => {
    if (destroyed) return;
    blinkTimer = window.setTimeout(() => {
      if (destroyed) return;
      if (cAwake > 0.3) {
        blink = 1;
        wakeLoop();
        window.setTimeout(() => {
          blink = 0;
          wakeLoop();
        }, 120);
      }
      scheduleBlink();
    }, 2200 + Math.random() * 2600);
  };

  const scheduleIdle = () => {
    if (destroyed || !opts.alwaysAwake) return;
    idleTimer = window.setTimeout(() => {
      if (destroyed) return;
      if (Date.now() - lastPointerAt > 1800) {
        const angle = Math.random() * Math.PI * 2;
        const mag = 0.25 + Math.random() * 0.55;
        tx = Math.cos(angle) * mag;
        ty = Math.sin(angle) * mag * 0.7;
        tAwake = Math.random() < 0.18 ? 0.25 : 1;
        wakeLoop();
      }
      scheduleIdle();
    }, 1900 + Math.random() * 1900);
  };

  const onMove = (ev) => {
    if (reduced) return;
    lastPointerAt = Date.now();
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const mx = rect.left + rect.width / 2;
    const my = rect.top + rect.height / 2;
    const dx = ev.clientX - mx;
    const dy = ev.clientY - my;
    const dist = Math.hypot(dx, dy);
    const norm = Math.max(dist, 1);
    const mag = Math.min(1, dist / (reach * 0.65));
    tx = (dx / norm) * mag;
    ty = (dy / norm) * mag;
    if (opts.alwaysAwake) {
      tAwake = 1;
    } else {
      tAwake = dist < reach ? Math.min(1, 1 - Math.max(0, dist - 70) / (reach - 70)) : 0;
    }
    wakeLoop();
  };

  const onLeave = () => {
    tx = 0;
    ty = 0;
    if (!opts.alwaysAwake) tAwake = 0;
    wakeLoop();
  };

  const onPoke = () => {
    if (reduced) return;
    bounce = 1;
    tAwake = 1;
    blink = 1;
    wakeLoop();
    window.setTimeout(() => {
      blink = 0;
      wakeLoop();
    }, 125);
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerleave", onLeave, { passive: true });
  svg.addEventListener("pointerdown", onPoke);
  render();
  if (!reduced) {
    scheduleBlink();
    scheduleIdle();
  }

  return () => {
    destroyed = true;
    if (raf) cancelAnimationFrame(raf);
    if (blinkTimer) clearTimeout(blinkTimer);
    if (idleTimer) clearTimeout(idleTimer);
    window.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerleave", onLeave);
    svg.removeEventListener("pointerdown", onPoke);
  };
}
