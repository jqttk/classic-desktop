/* Classic Desktop: Federn, Fenster, Sheet, Menüs. Keine Abhängigkeiten. */
const CM = (() => {
  document.documentElement.classList.add("js");

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  const lerp = (a, b, t) => a + (b - a) * t;

  const LOOK = { radius: 10 }; // wie --cm-radius
  // Antwort in Sekunden, Dämpfung 1 = kein Überschwingen
  const MOTION = {
    open: { response: .25, damping: 1 },
    close: { response: .2, damping: 1 },
    settle: { response: .22, damping: 1 },
    throw: { response: .28, damping: .9 },
  };

  /* ---------- Federn ---------- */

  const active = new Set();
  let last = 0;

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 15);
    last = now;
    const changed = new Set();
    const rested = [];
    for (const s of active) {
      if (s.step(dt)) { active.delete(s); rested.push(s); }
      changed.add(s.render);
    }
    for (const render of changed) render();
    for (const s of rested) if (!active.has(s)) s.done?.();
    if (active.size) requestAnimationFrame(frame);
  }

  class Spring {
    constructor(value, render, eps = .1) {
      Object.assign(this, { value, to: value, v: 0, render, eps, done: null });
    }
    set(to, motion = MOTION.settle, { velocity = this.v, done = null } = {}) {
      this.to = to;
      this.done = done;
      if (reduced.matches) { this.jump(to); done?.(); return; }
      this.v = velocity;
      this.tune(motion);
      if (!active.size) { last = performance.now(); requestAnimationFrame(frame); }
      active.add(this);
    }
    tune({ response, damping }) {
      this.k = (2 * Math.PI / response) ** 2;
      this.c = 4 * Math.PI * damping / response;
    }
    step(dt) {
      for (let n = Math.max(1, Math.ceil(dt * 480)), h = dt / n; n--;) {
        this.v += (this.k * (this.to - this.value) - this.c * this.v) * h;
        this.value += this.v * h;
      }
      const rest = Math.abs(this.v) < this.eps * 10 && Math.abs(this.to - this.value) < this.eps;
      if (rest) { this.value = this.to; this.v = 0; }
      return rest;
    }
    jump(value) {
      active.delete(this);
      this.value = this.to = value;
      this.v = 0;
      this.render();
    }
  }

  // Je weiter man zieht, desto weniger gibt das Fenster nach.
  const rubberband = (over, size) => Math.sign(over) * (1 - 1 / (Math.abs(over) * .55 / size + 1)) * size;
  const resist = (v, lo, hi, size) => v < lo ? lo + rubberband(v - lo, size) : v > hi ? hi + rubberband(v - hi, size) : v;

  /* Ziehen und Werfen. target: { x, y } als Federn, bounds() → { x0, y0, x1, y1, w, h }
     onrelease(vx, vy) → true, wenn der Aufrufer das Loslassen selbst übernimmt */
  function draggable(handle, { x, y, bounds, ignore, motion = () => null, onmove, onrelease }) {
    let grab = null, track = [];
    handle.addEventListener("pointerdown", e => {
      if (e.button || (ignore && e.target.closest(ignore))) return;
      handle.setPointerCapture(e.pointerId);
      x.jump(x.value);
      y.jump(y.value);
      grab = { dx: e.clientX - x.value, dy: e.clientY - y.value };
      track = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
    });
    handle.addEventListener("pointermove", e => {
      if (!grab) return;
      const b = bounds();
      x.jump(resist(e.clientX - grab.dx, b.x0, b.x1, b.w));
      y.jump(resist(e.clientY - grab.dy, b.y0, b.y1, b.h));
      onmove?.(grab);
      track.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      while (e.timeStamp - track[0].t > 80) track.shift();
    });
    const release = e => {
      if (!grab) return;
      grab = null;
      const a = track[0], z = track[track.length - 1];
      const dt = (z.t - a.t) / 1000;
      const still = !dt || e.timeStamp - z.t > 60 || e.type === "pointercancel";
      const vx = still ? 0 : (z.x - a.x) / dt, vy = still ? 0 : (z.y - a.y) / dt;
      if (onrelease?.(vx, vy)) return;
      const thrown = Math.hypot(vx, vy) > 120;
      const b = bounds(), m = motion() || (thrown ? MOTION.throw : MOTION.settle);
      x.set(clamp(x.value + vx * .16, b.x0, b.x1), m, { velocity: vx });
      y.set(clamp(y.value + vy * .16, b.y0, b.y1), m, { velocity: vy });
    };
    handle.addEventListener("pointerup", release);
    handle.addEventListener("pointercancel", release);
  }

  const visibleRect = el => {
    const r = el?.isConnected && el.getBoundingClientRect();
    return r && r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? r : null;
  };

  /* ---------- Fläche mit Fenstern ----------
     inset(): Abstand der Fenster zum Rand; compact(): genau ein Fenster, füllt die Fläche;
     home(id): Element, in das ein Fenster ohne sichtbaren Auslöser zurückkehrt */

  const MIN = { w: 340, h: 180 }; // kleinste Fenstergröße

  function desk(el, { inset, compact = () => false, home = () => null, onchange = () => {} }) {
    const windows = new Map();
    let z = 10;

    const area = () => {
      const i = inset();
      return { x: i.left, y: i.top, w: el.clientWidth - i.left - i.right, h: el.clientHeight - i.top - i.bottom };
    };
    const front = () => [...windows.values()].filter(w => w.isOpen).sort((a, b) => b.z - a.z)[0];

    function changed() {
      const f = front();
      for (const w of windows.values()) w.el.classList.toggle("is-front", w === f);
      onchange(f);
    }

    class Win {
      constructor(node, frame) {
        this.el = node;
        this.id = node.id;
        this.title = node.querySelector(".cm-titlebar h2").textContent;
        this.frame = frame;
        this.isOpen = this.isMinimized = this.isZoomed = false;
        this.z = this.hold = 0;
        const render = () => this.render();
        for (const key of ["x", "y", "w", "h"]) this[key] = new Spring(0, render);
        this.p = new Spring(0, render, .002);
        this.body = node.querySelector(".cm-body");

        node.tabIndex = -1;
        node.setAttribute("role", "dialog");
        node.setAttribute("aria-label", this.title);
        const bar = node.querySelector(".cm-titlebar");
        const lights = document.createElement("div");
        lights.className = "cm-lights";
        for (const [label, act] of [["Schließen", "close"], ["Im Dock ablegen", "minimize"], ["Zoomen", "zoom"]]) {
          const b = document.createElement("button");
          b.type = "button";
          b.title = label;
          b.setAttribute("aria-label", label);
          b.dataset.act = act;
          b.onclick = () => this[act]();
          lights.append(b);
        }
        bar.prepend(lights);

        node.addEventListener("pointerdown", () => this.focus(), true);
        node.addEventListener("focusin", () => this.focus());
        bar.addEventListener("dblclick", e => e.target.closest("button") || this.zoom());
        draggable(bar, {
          x: this.x, y: this.y, ignore: "button",
          bounds: () => this.bounds(),
          // Kleiner Schirm: Nach unten ziehen verkleinert das Fenster unter dem Finger, loslassen schließt es
          onmove: grab => {
            if (this.full && !this.pulled()) this.hold = clamp((grab.dx - el.getBoundingClientRect().left) / this.full.w, 0, 1);
          },
          onrelease: (vx, vy) => {
            if (!compact()) return false;
            const a = area();
            if (this.y.value - a.y + vy * .16 > 130) {
              this.x.set(this.x.value + vx * .16, MOTION.throw, { velocity: vx });
              this.y.set(this.y.value + vy * .16, MOTION.throw, { velocity: vy });
              this.close();
            } else {
              this.x.set(a.x, MOTION.throw, { velocity: vx });
              this.y.set(a.y, MOTION.throw, { velocity: vy });
            }
            return true;
          },
        });
        for (const side of ["n", "s", "w", "e", "nw", "ne", "sw", "se"]) node.append(this.grip(side));
        node.addEventListener("keydown", e => {
          const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
          if (!d || !e.altKey || compact() || e.target.closest("input, select, textarea")) return;
          e.preventDefault();
          if (e.shiftKey) return this.resize("se", this.goal(), d[0] * 40, d[1] * 40, MOTION.settle);
          const b = this.bounds();
          this.x.set(clamp(this.x.to + d[0] * 40, b.x0, b.x1));
          this.y.set(clamp(this.y.to + d[1] * 40, b.y0, b.y1));
        });
      }

      goal() { return { x: this.x.to, y: this.y.to, w: this.w.to, h: this.h.to }; }

      // Rand oder Ecke zum Ändern der Größe
      grip(side) {
        const g = document.createElement("div");
        g.className = "cm-grip";
        g.dataset.side = side;
        let from = null;
        g.addEventListener("pointerdown", e => {
          if (e.button || compact() || this.p.value !== 1) return;
          g.setPointerCapture(e.pointerId);
          for (const key of ["x", "y", "w", "h"]) this[key].jump(this[key].value);
          from = { ...this.goal(), px: e.clientX, py: e.clientY };
        });
        // Sonst markiert das Ziehen Text, und der nächste Griff zieht die Markierung statt des Fensters
        g.addEventListener("mousedown", e => e.preventDefault());
        g.addEventListener("pointermove", e => from && this.resize(side, from, e.clientX - from.px, e.clientY - from.py));
        for (const type of ["pointerup", "pointercancel"]) g.addEventListener(type, () => { from = null; });
        return g;
      }

      // Die gegenüberliegende Kante bleibt stehen
      resize(side, from, dx, dy, motion) {
        const a = area();
        let { x, y, w, h } = from;
        if (side.includes("e")) w = clamp(w + dx, MIN.w, a.x + a.w - x);
        if (side.includes("s")) h = clamp(h + dy, MIN.h, a.y + a.h - y);
        if (side.includes("w")) { x = clamp(x + dx, a.x, x + w - MIN.w); w += from.x - x; }
        if (side.includes("n")) { y = clamp(y + dy, a.y, y + h - MIN.h); h += from.y - y; }
        if (!motion && !dx && !dy) return;
        this.isZoomed = false;
        this.size = { w, h };
        this.place({ x, y, w, h }, motion);
      }

      bounds() {
        const a = area();
        if (compact()) return { x0: -a.w, y0: a.y, x1: a.w, y1: a.y + a.h, w: a.w, h: a.h };
        return { x0: a.x, y0: a.y, x1: Math.max(a.x, a.x + a.w - this.w.to), y1: Math.max(a.y, a.y + a.h - this.h.to), w: a.w, h: a.h };
      }

      // Zielrahmen: voll bei Zoom und auf kleinen Schirmen, sonst der eigene, in die Fläche geklemmt
      target(keep) {
        const a = area();
        this.full = compact() ? a : null;
        if (this.isZoomed || compact()) return a;
        const f = { ...this.frame(el), ...this.size }, w = Math.min(f.w, a.w), h = Math.min(f.h, a.h);
        const at = keep || f;
        return { w, h, x: clamp(at.x, a.x, a.x + a.w - w), y: clamp(at.y, a.y, a.y + a.h - h) };
      }

      // Wie weit das Fenster auf kleinem Schirm heruntergezogen ist, 0 bis 1
      pulled() { return this.full ? clamp((this.y.value - this.full.y) / this.full.h * 1.5, 0, 1) : 0; }

      place(f, motion) {
        for (const key of ["x", "y", "w", "h"]) motion ? this[key].set(f[key], motion) : this[key].jump(f[key]);
      }

      render() {
        const p = this.p.value, q = this.pulled(), w = this.w.value, h = this.h.value;
        const k = 1 - .35 * q, o = p !== 1 && this.origin;
        // Sichtbarer Rahmen: Lage, Größe und Radius laufen einzeln, der Inhalt wird nur skaliert
        let f = { x: this.x.value + w * this.hold * (1 - k), y: this.y.value, w: w * k, h: h * k, r: lerp(LOOK.radius, 26, q) };
        if (o) for (const key in f) f[key] = lerp(o[key], f[key], p);
        const s = f.w / w, st = this.el.style;
        st.transform = `translate(${f.x}px, ${f.y}px)${s === 1 ? "" : ` scale(${s})`}`;
        st.width = w + "px";
        st.height = f.h / s + "px";
        st.borderRadius = o || q ? f.r / s + "px" : "";
        st.zIndex = this.z + (o || q ? 1e5 : 0); // im Flug über dem Dock
        this.body.style.cssText = o ? `flex: none; height: ${h - this.chrome}px` : "";
        const fade = (from, to) => clamp((p - from) / (to - from), 0, 1);
        st.opacity = p >= .4 ? "" : this.ghost ? fade(0, .25) : fade(0, .4);
        if (p === 1) this.drop();
        if (!this.ghost) return;
        const g = this.ghost.style, size = Math.min(f.w, f.h);
        g.transform = `translate(${f.x + (f.w - size) / 2}px, ${f.y + (f.h - size) / 2}px) scale(${size / o.w})`;
        g.opacity = 1 - fade(.12, .42);
        g.zIndex = st.zIndex;
        this.source.style.opacity = fade(.5, 1);
      }

      // Woher das Fenster kommt und wohin es geht. Hat der Auslöser ein Symbol, wird das Symbol zum Fenster.
      aim(trigger) {
        this.drop();
        const from = [trigger, home(this.id)].find(t => visibleRect(t));
        const icon = from?.querySelector(".cm-icon"), r = visibleRect(icon || from), d = el.getBoundingClientRect();
        this.chrome = this.body.offsetTop;
        if (!r) {
          const w = this.w.value, h = this.h.value;
          this.origin = { x: this.x.value + w * .05, y: this.y.value + h * .05, w: w * .9, h: h * .9, r: 10 };
          return;
        }
        this.origin = { x: r.left - d.left, y: r.top - d.top, w: r.width, h: r.height, r: icon ? r.width * .24 : 6 };
        if (!icon) return;
        this.source = icon;
        this.ghost = icon.cloneNode(true);
        this.ghost.classList.add("cm-ghost");
        this.ghost.setAttribute("aria-hidden", "true");
        this.ghost.style.width = this.ghost.style.height = r.width + "px";
        el.append(this.ghost);
      }
      drop() {
        this.ghost?.remove();
        if (this.source) this.source.style.opacity = "";
        this.ghost = this.source = null;
      }

      open(trigger, { animate = true, focus = true } = {}) {
        if (trigger) this.trigger = trigger;
        if (!this.isOpen) {
          const fresh = !this.isMinimized && this.p.value === 0;
          this.isOpen = true;
          this.isMinimized = false;
          this.el.hidden = false;
          this.el.inert = false;
          const moving = this.p.value > 0;
          this.place(this.target(fresh ? null : { x: this.x.to, y: this.y.to }), moving && MOTION.open);
          if (!moving) this.aim(trigger);
          // Kleiner Schirm: Das vorige Fenster bleibt stehen, bis dieses es verdeckt
          const under = compact() ? [...windows.values()].filter(w => w !== this && w.isOpen) : [];
          for (const w of under) { w.isOpen = false; w.el.inert = true; }
          this.cover = () => { this.cover = null; for (const w of under) if (!w.isOpen) w.gone(); };
          if (animate) this.p.set(1, MOTION.open, { done: () => this.cover?.() });
          else { this.p.jump(1); this.cover(); }
        }
        this.raise();
        if (focus) this.el.focus({ preventScroll: true });
      }

      hide(animate = true, trigger = this.trigger) {
        const hadFocus = this.el.contains(document.activeElement);
        this.isOpen = false;
        this.el.inert = true;
        this.cover?.();
        if (animate) {
          // Mitten im Öffnen bleibt das Ziel, sonst spränge das Fenster
          if (this.p.value === 1) this.aim(trigger);
          this.p.set(0, MOTION.close, { done: () => this.gone() });
        } else this.gone();
        changed();
        if (animate && hadFocus) {
          const back = [trigger, home(this.id)].find(t => visibleRect(t) && !t.closest("[inert]"));
          (back || front()?.el)?.focus({ preventScroll: true });
        }
      }

      gone() {
        this.cover?.();
        this.p.jump(0);
        this.drop();
        this.body.style.cssText = "";
        this.el.hidden = true;
      }

      close() {
        if (!this.isOpen) return;
        this.isZoomed = false;
        this.hide();
      }

      minimize() {
        if (!this.isOpen) return;
        this.isMinimized = true;
        this.hide(true, home(this.id));
      }

      zoom() {
        if (compact() || !this.isOpen) return;
        if (!this.isZoomed) this.before = { x: this.x.to, y: this.y.to };
        this.isZoomed = !this.isZoomed;
        this.place(this.target(this.before), MOTION.settle);
      }

      focus() { if (this.isOpen && front() !== this) this.raise(); }
      raise() { this.z = ++z; this.render(); changed(); }
    }

    let wasCompact = compact();
    addEventListener("resize", () => {
      const now = compact(), f = front();
      for (const w of windows.values()) {
        if (!w.isOpen) continue;
        if (now && w !== f) w.hide(false);
        else w.place(w.target(wasCompact ? null : { x: w.x.to, y: w.y.to }));
      }
      wasCompact = now;
    });

    return {
      windows, front,
      add(node, frame) {
        const w = new Win(node, frame);
        windows.set(w.id, w);
        node.hidden = true;
        return w;
      },
      // Passt neben other noch ein Fenster?
      fits: other => !compact() && area().w - other.w.to - 16 >= MIN.w,
      // Stellt w neben other. Reicht der Platz nicht, wird w schmaler und beide rücken zusammen in die Mitte.
      beside(w, other) {
        const a = area(), gap = 16, O = other.w.to, W = Math.min(w.w.to, a.w - O - gap), end = a.x + a.w;
        const y = clamp(other.y.to, a.y, a.y + a.h - w.h.to);
        let x = other.x.to + O + gap;
        if (x + W > end) x = other.x.to - gap - W;
        if (x < a.x) {
          const left = a.x + Math.max(0, (a.w - O - gap - W) / 2);
          other.x.set(left, MOTION.settle);
          x = Math.min(left + O + gap, end - W);
        }
        for (const [key, to] of [["x", x], ["y", y], ["w", W]]) w.p.value < .05 ? w[key].jump(to) : w[key].set(to, MOTION.settle);
      },
      // Zurück auf Ausgangsplatz und Ausgangsgröße
      tidy() {
        for (const w of windows.values()) if (w.isOpen) { w.isZoomed = false; w.size = null; w.place(w.target(), MOTION.settle); }
      },
    };
  }

  /* ---------- Sheet: wächst aus dem Auslöser und kehrt dorthin zurück ---------- */

  function sheet(dialog) {
    let origin, trigger, box;
    const p = new Spring(0, () => {
      const v = p.value, s0 = origin ? origin.width / box.w : .9, s = lerp(s0, 1, v);
      const x = lerp(origin ? origin.left : box.x + box.w * .05, box.x, v);
      const y = lerp(origin ? origin.top : box.y, box.y, v);
      dialog.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
      dialog.style.opacity = clamp(v / .4, 0, 1);
      dialog.style.setProperty("--dim", clamp(v, 0, 1));
    }, .002);

    function measure() {
      const w = dialog.offsetWidth, h = dialog.offsetHeight;
      const host = trigger?.closest(".cm-window")?.getBoundingClientRect();
      box = {
        w,
        x: clamp(host ? host.left + (host.width - w) / 2 : (innerWidth - w) / 2, 12, innerWidth - w - 12),
        y: clamp(host ? host.top + 74 : (innerHeight - h) / 2.5, 12, innerHeight - h - 12),
      };
    }
    function close(animate = true) {
      if (!dialog.open) return;
      if (!animate) { p.jump(0); return dialog.close(); }
      if (p.value === 1) origin = visibleRect(trigger);
      p.set(0, MOTION.close, { done: () => dialog.close() });
    }
    dialog.style.left = dialog.style.top = 0;
    dialog.addEventListener("cancel", e => { e.preventDefault(); close(); });
    dialog.addEventListener("click", e => {
      if (e.target.closest("[data-close]")) return close();
      const r = dialog.getBoundingClientRect();
      if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
    });
    addEventListener("resize", () => { if (dialog.open) { measure(); p.render(); } });

    return {
      close,
      open(from) {
        trigger = from;
        if (p.value === 0) origin = visibleRect(from);
        if (!dialog.open) dialog.showModal();
        measure();
        p.set(1, MOTION.open);
      },
    };
  }

  /* ---------- Disclosure: <details> mit genau einem Element nach <summary> ---------- */

  function disclosure(details) {
    const content = details.querySelector("summary").nextElementSibling;
    let open = details.open;
    const p = new Spring(+open, () => {
      details.style.setProperty("--open", p.value);
      content.style.height = p.value === 1 ? "" : content.scrollHeight * Math.max(0, p.value) + "px";
    }, .002);
    p.render();
    details.querySelector("summary").addEventListener("click", e => {
      e.preventDefault();
      open = !open;
      if (open) details.open = true;
      p.set(+open, MOTION.settle, { done: () => { details.open = open; } });
    });
  }

  /* ---------- SegmentedControl: Die Fläche gleitet zur Auswahl ----------
     Rückgabe: nachziehen, wenn die Auswahl ohne Klick gesetzt wurde */

  function segment(seg) {
    const thumb = document.createElement("i");
    const draw = () => { thumb.style.transform = `translateX(${x.value}px)`; thumb.style.width = w.value + "px"; };
    const x = new Spring(0, draw), w = new Spring(0, draw);
    function sync(animate = true) {
      const label = seg.querySelector(":checked")?.closest("label");
      thumb.hidden = !label;
      if (!label || !label.offsetWidth) return;
      const go = animate && seg.classList.contains("has-thumb");
      for (const [spring, to] of [[x, label.offsetLeft], [w, label.offsetWidth]]) go ? spring.set(to) : spring.jump(to);
      seg.classList.add("has-thumb");
    }
    seg.append(thumb);
    seg.addEventListener("change", () => sync());
    // Meldet sich auch, wenn das Fenster drumherum erstmals sichtbar wird
    new ResizeObserver(() => sync(false)).observe(seg);
    return sync;
  }

  /* ---------- Menüs ----------
     Titel mit aria-haspopup, Liste direkt danach. fill(liste) baut den Inhalt beim Öffnen. */

  function menubar(bar, fill = () => {}) {
    const titles = [...bar.querySelectorAll("[aria-haspopup]")];
    let open = null;
    const list = t => t.nextElementSibling;
    const items = () => [...list(open).querySelectorAll("a, button")];
    const p = new Spring(1, () => {
      if (!open) return;
      const v = p.value, st = list(open).style;
      st.transform = v === 1 ? "" : `scale(${lerp(.7, 1, v)})`;
      st.opacity = clamp(v / .5, 0, 1);
    }, .002);

    function show(t, focus) {
      if (open === t) return;
      const first = !open;
      hide();
      fill(list(t));
      open = t;
      t.setAttribute("aria-expanded", "true");
      list(t).hidden = false;
      // Rechts nicht über den Rand hinaus
      list(t).style.left = list(t).style.transform = "";
      const over = list(t).getBoundingClientRect().right - innerWidth + 6;
      if (over > 0) list(t).style.left = -over + "px";
      // Das erste Menü wächst aus seinem Titel, beim Wechsel zum Nachbarn steht es sofort
      list(t).style.transformOrigin = `${Math.max(0, over)}px 0`;
      p.jump(first ? 0 : 1);
      if (first) p.set(1, MOTION.open);
      if (focus) items()[0]?.focus();
    }
    function hide(refocus) {
      if (!open) return;
      const t = open;
      open = null;
      t.setAttribute("aria-expanded", "false");
      list(t).hidden = true;
      if (refocus) t.focus();
    }
    for (const t of titles) {
      t.setAttribute("aria-expanded", "false");
      t.addEventListener("click", e => open === t ? hide() : show(t, e.detail === 0));
      t.addEventListener("pointerenter", () => open && show(t));
      // Fokus vor der Aktion zurück auf den Titel, damit ein geöffnetes Fenster ihn danach übernimmt
      list(t).addEventListener("click", e => { if (e.target.closest("a, button")) hide(true); }, true);
    }
    addEventListener("pointerdown", e => { if (open && !open.parentElement.contains(e.target)) hide(); }, true);
    bar.addEventListener("keydown", e => {
      const t = open || e.target.closest("[aria-haspopup]");
      if (!t) return;
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (e.key === "Escape") hide(true);
      else if (e.key === "Tab") return hide();
      else if (step) {
        const shown = titles.filter(visibleRect), next = shown.at((shown.indexOf(t) + step) % shown.length);
        open ? show(next, true) : next.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!open) show(t, true);
        else {
          const all = items(), at = all.indexOf(document.activeElement);
          all.at((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1)) % all.length).focus();
        }
      } else return;
      e.preventDefault();
    });
  }

  /* ---------- Hell, Dunkel, Wie Gerät ---------- */

  const theme = {
    get: () => document.documentElement.dataset.theme || "auto",
    set(value) {
      if (value === "auto") delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = value;
      try { localStorage.setItem("cm-theme", value); } catch {}
      dispatchEvent(new Event("cm-theme"));
    },
    // Menüeinträge, von beiden Seiten genutzt
    fill(list) {
      list.replaceChildren(...[["light", "Hell"], ["dark", "Dunkel"], ["auto", "Wie Gerät"]].map(([value, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-checked", theme.get() === value);
        b.textContent = label;
        b.onclick = () => theme.set(value);
        return b;
      }));
    },
  };

  return { reduced, lerp, LOOK, MOTION, Spring, draggable, desk, sheet, disclosure, segment, menubar, theme, clamp };
})();
