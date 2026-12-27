/* Vorführungen der Designsystem-Seite */
(() => {
  const $ = s => document.querySelector(s);

  /* ---------- Hell und Dunkel ---------- */
  const slideTheme = CM.segment($("#theme"));
  const syncTheme = () => { $(`#theme [value="${CM.theme.get()}"]`).checked = true; slideTheme(); };
  $("#theme").addEventListener("change", e => CM.theme.set(e.target.value));
  addEventListener("cm-theme", syncTheme);
  syncTheme();
  CM.menubar($("#menubar"), CM.theme.fill);

  /* ---------- Komponenten: dieselbe Vorlage in beiden Darstellungen ---------- */
  for (const [theme, label] of [["light", "Hell"], ["dark", "Dunkel"]]) {
    const box = document.createElement("div");
    box.dataset.theme = theme;
    box.innerHTML = `<h3 class="cm-t3">${label}</h3>`;
    box.append($("#themes template").content.cloneNode(true));
    for (const radio of box.querySelectorAll("[type=radio]")) radio.name += "-" + theme;
    $("#themes").append(box);
    box.querySelectorAll(".cm-seg").forEach(CM.segment);
    CM.disclosure(box.querySelector(".cm-disclosure"));
    const range = box.querySelector(".cm-range");
    range.addEventListener("input", () => {
      range.style.setProperty("--p", range.value + "%");
      box.querySelector("progress").value = range.value;
    });
  }

  document.querySelectorAll(".controls .cm-seg").forEach(CM.segment);

  /* ---------- Fenster und Sheet ---------- */
  const dock = $("#stage-dock");
  const stage = CM.desk($("#stage"), {
    home: () => dock.querySelector("a"),
    inset: () => ({ top: 8, left: 8, right: 8, bottom: $("#stage").clientHeight - dock.offsetTop + 8 }),
    onchange: () => dock.querySelector("a").classList.toggle("is-open", win.isOpen || win.isMinimized),
  });
  const win = stage.add($("#entwurf"), el => ({ x: Math.min(80, el.clientWidth * .06), y: 40, w: 520, h: 290 }));
  win.open(null, { animate: false, focus: false });
  dock.addEventListener("click", e => { e.preventDefault(); win.open(dock.querySelector("a")); });
  $("#stage-zoom").onclick = () => win.zoom();

  const sheet = CM.sheet($("#sheet"));
  for (const b of document.querySelectorAll("[data-sheet]")) b.addEventListener("click", () => {
    $("#sheet").dataset.theme = b.closest("[data-theme]")?.dataset.theme || "";
    sheet.open(b);
  });

  /* ---------- Feder einstellen ---------- */
  const slidePreset = CM.segment($("#preset"));
  const play = $("#play"), toy = $("#toy");
  const response = $("#response"), damping = $("#damping");
  const tuned = () => ({ response: +response.value, damping: +damping.value });
  const draw = () => { toy.style.transform = `translate(${x.value}px, ${y.value}px)`; };
  const x = new CM.Spring(0, draw), y = new CM.Spring(0, draw);
  const bounds = () => ({ x0: 8, y0: 8, x1: play.clientWidth - toy.offsetWidth - 8, y1: play.clientHeight - toy.offsetHeight - 8, w: play.clientWidth, h: play.clientHeight });
  const center = () => { x.jump((play.clientWidth - toy.offsetWidth) / 2); y.jump((play.clientHeight - toy.offsetHeight) / 2); };
  CM.draggable(toy, { x, y, bounds, motion: tuned });
  play.addEventListener("click", e => {
    if (toy.contains(e.target)) return;
    const r = play.getBoundingClientRect(), b = bounds();
    x.set(CM.clamp(e.clientX - r.left - toy.offsetWidth / 2, b.x0, b.x1), tuned());
    y.set(CM.clamp(e.clientY - r.top - toy.offsetHeight / 2, b.y0, b.y1), tuned());
  });
  addEventListener("resize", center);
  center();

  const number = n => n.toLocaleString("de-DE", { minimumFractionDigits: 2 });
  function tune() {
    for (const [input, out, unit] of [[response, $("#out-r"), " s"], [damping, $("#out-d"), ""]]) {
      input.style.setProperty("--p", (input.value - input.min) / (input.max - input.min) * 100 + "%");
      out.textContent = number(+input.value) + unit;
    }
    x.tune(tuned());
    y.tune(tuned());
    const s = new CM.Spring(0, () => {}, .0001);
    s.tune(tuned());
    s.to = 1;
    let d = "M0 110";
    for (let i = 1; i <= 120; i++) { s.step(1 / 120); d += `L${i * 4.5} ${(110 - 66 * s.value).toFixed(1)}`; }
    $("#curve-line").setAttribute("d", d);
  }
  for (const input of [response, damping]) input.addEventListener("input", () => {
    const now = `${response.value} ${damping.value}`;
    for (const r of document.querySelectorAll("#preset input")) r.checked = r.value.split(" ").map(Number).join() === now.split(" ").map(Number).join();
    slidePreset();
    tune();
  });
  $("#preset").addEventListener("change", e => {
    [response.value, damping.value] = e.target.value.split(" ");
    tune();
  });
  tune();

  /* ---------- Warum Federn ---------- */
  const spring = $("#race-spring"), fixed = $("#race-fixed");
  const at = v => `translateX(calc((100cqw - 44px) * ${v}))`;
  const s = new CM.Spring(0, () => { spring.style.transform = at(s.value); }, .001);
  let right = false, run = null;
  $("#reverse").onclick = () => {
    right = !right;
    s.set(+right, { response: .6, damping: 1 });
    const from = getComputedStyle(fixed).transform;
    run?.cancel();
    fixed.style.transform = at(+right);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) run = fixed.animate([{ transform: from }, { transform: at(+right) }], { duration: 600, easing: "ease-in-out" });
  };
})();
