# Classic Desktop

Ein Schreibtisch fürs Web: ruhige Flächen, feine Linien, ein Blau. Fenster lassen sich werfen, greifen, zoomen und ins Dock legen, hell und dunkel, mit Maus, Finger und Tastatur.

Zwei Dateien, keine Abhängigkeiten, kein Build. `index.html` öffnen zeigt alle Farben, Schriften, Bauteile und Bewegungen.

## Verwenden

```html
<link rel="stylesheet" href="classic-desktop.css">

<main class="cm-desk" id="desk" style="height: 100vh">
  <section class="cm-window" id="notiz">
    <header class="cm-titlebar"><h2>Notiz</h2></header>
    <div class="cm-body" style="padding: 20px">Text</div>
  </section>
  <nav class="cm-dock" style="position: absolute; left: 50%; bottom: 10px; translate: -50%"><a href="#notiz">Notiz</a></nav>
</main>

<script src="classic-desktop.js"></script>
<script>
  const desk = CM.desk(document.querySelector("#desk"), {
    compact: () => innerWidth < 700,
    home: id => document.querySelector(`.cm-dock a[href="#${id}"]`),
    inset: () => ({ top: 8, left: 8, right: 8, bottom: 90 }),
    onchange() {},
  });
  desk.add(document.querySelector("#notiz"), () => ({ x: 60, y: 40, w: 420, h: 300 }));
  document.querySelector(".cm-dock a").onclick = e => {
    e.preventDefault();
    desk.windows.get("notiz").open(e.currentTarget);
  };
</script>
```

## Anpassen

| Was | Wo |
| --- | --- |
| Farben, Schrift, Fensterecken | `--cm-*` oben in `classic-desktop.css`, hell und dunkel je Zeile |
| Federn | `CM.MOTION`, Antwort in Sekunden und Dämpfung |
| Fensterecken im Flug | `CM.LOOK.radius`, gleicher Wert wie `--cm-radius` |

`data-theme="light"` oder `"dark"` legt die Darstellung fest, ohne Attribut gilt das Gerät.

## Browser

Chrome und Edge ab 123, Firefox ab 120, Safari ab 17.5. Mit „Bewegung reduzieren“ springt alles ohne Animation ans Ziel.

## Lizenz

MIT
