# Gamification: Live-Plugins

Ein Live-Plugin ist ein Klassenspiel: Du startest eine Runde auf deinem Gerät, alle Bildschirme der Klasse folgen, und die Klasse sieht das Ergebnis gemeinsam. Wie Kahoot, aber direkt in deiner Seite und für dein Fach gebaut.

Diese Seite verwendet das Plugin **Parabelicus Maximus** (`graph-zeichnen`) als Beispiel: Die Schülerinnen und Schüler zeichnen den Graphen einer Funktion von Hand, das Plugin bewertet, wie nahe die Zeichnung an der Kurve liegt, und wer am schnellsten und genausten zeichnet, wird zum *Parabelicus Maximus* gekürt. Das zweite Gamification-Werkzeug, die Rangliste, steht unter [Gamification: Ranglisten](https://eduskript.org/c/komponenten/gamification-ranglisten).

---

## Live ist eine Funktion des Plugins, nicht von Eduskript

> [!warning] Eduskript kennt kein `live`-Attribut
> `live="1"` auf einem `<plugin>`-Tag macht ein Plugin **nicht** live. Eduskript gibt jedes Attribut unverändert an das Plugin weiter und macht sonst nichts damit. Live ist ein Plugin nur, wenn sein Autor einen Live-Modus eingebaut hat.
>
> Parabelicus Maximus liest zufällig ein Attribut namens `live`, deshalb schaltet `live="1"` *seinen* Spielmodus ein. Bei einem Plugin ohne Live-Modus wird dasselbe Attribut stillschweigend ignoriert.

Eduskript stellt die Grundlage bereit, die ein Plugin-Autor nutzen kann: einen gemeinsamen Zustand pro Einbettung, den nur du (die Besitzerin oder der Besitzer der Site) schreiben kannst, Ergebnisse, die jeder Schüler veröffentlicht, und ein Echtzeit-Signal, wenn sich eines davon ändert. Wie eine Runde startet, wie lange sie dauert und was die Klasse sieht, entscheidet der Code des Plugins.

Ob ein Plugin einen Live-Modus hat, steht in seiner Beschreibung unter **Dashboard → Plugins**. Bei Parabelicus Maximus: *«Mit live="1" und share="class" als Klassenspiel, das die Lehrperson Runde für Runde startet.»*

---

## Ein Klassenspiel durchführen

```markdown
<plugin src="informatikgarten/graph-zeichnen" share="class" live="1" time="20" winner="Parabelicus Maximus">
f(x) = -1/2(x+1)^2 + 3 | key=(-1,3)
f(x) = 2(x-2)^2 - 4 | key=(2,-4)
</plugin>
```

- `share="class"` ist nötig. Ohne dieses Attribut kann das Plugin den gemeinsamen Zustand weder lesen noch schreiben, und sein Live-Modus bleibt aus.
- `live`, `time` (Sekunden pro Runde), `winner` (Titel für Rang 1) und `lang` sind Attribute dieses Plugins, nicht von Eduskript.
- Jede Zeile zwischen den Tags ist eine Runde.

Wer mitspielen kann:

- **Du** musst als **Besitzerin oder Besitzer der Site** angemeldet sein, auf der die Seite veröffentlicht ist. Nur sie oder er kann Runden starten; eine Mitautorin des Skripts kann es nicht.
- **Schülerinnen und Schüler** müssen angemeldet und Mitglied einer deiner Klassen sein. Wer nicht angemeldet ist, bekommt den normalen Übungsmodus des Plugins.

Die Screenshots unten zeigen das Plugin mit `lang="en"`; ohne dieses Attribut ist es auf Deutsch.

### 1. Vor dem Spiel

Du siehst das leere Koordinatensystem, eine Klassenauswahl (wenn du mehrere Klassen hast) und **Start game**. Die Klasse sieht *«Waiting for the start …»*.

![Ansicht der Lehrperson vor dem Spiel: Klassenauswahl und Start-Knopf](live-plugin-teacher-start.png)

### 2. Eine Runde

Nach **Start game** läuft bei allen ein Countdown von drei Sekunden, dann erscheinen die Funktion und ein Zeitbalken. Die Schülerinnen und Schüler zeichnen und drücken **Submit**; bei Ablauf der Zeit wird abgegeben, was gezeichnet ist. Wer schneller abgibt, bekommt mehr Punkte. In deiner Ansicht zählen die Abgaben laufend hoch.

![Ansicht eines Schülers während einer Runde: Funktion, Zeitbalken und eigene Zeichnung](live-plugin-student-drawing.png)

### 3. Die Auflösung

Wenn die Zeit um ist, erscheint der richtige Graph mit allen Zeichnungen in Grau, dazu die Rangliste mit den Punkten jedes Schülers in dieser Runde. Die Zeichnungen der anderen sehen die Schülerinnen und Schüler erst nach Ablauf der Zeit. Mit **Next round** geht es weiter, wenn die Klasse bereit ist.

![Auflösung auf dem Bildschirm der Lehrperson: richtiger Graph, alle Zeichnungen, Rangliste](live-plugin-reveal.png)

### 4. Die Schlussrangliste

Nach der letzten Runde beendet **Final ranking** das Spiel. Auf dem Bildschirm der Siegerin oder des Siegers erscheint der Titel aus `winner`. **New game** setzt alles für die nächste Klasse zurück.

![Schlussbildschirm des siegreichen Schülers](live-plugin-final.png)

> [!tip] Bildschirm projizieren
> Deine Ansicht ist für den Beamer gemacht: grosse Rangliste, alle Zeichnungen übereinander, kein eigenes Punktetotal. Die Klasse spielt auf den eigenen Geräten.

---

## Für Plugin-Autoren: einen Live-Modus bauen

Ein Live-Plugin braucht vier SDK-Aufrufe. Die vollständige Referenz steht im Kapitel «Plugins» des Developer Guide; hier das Muster, das Parabelicus Maximus verwendet.

### Der gemeinsame Zustand: ein Wert, geschrieben von der Lehrperson

```javascript
// Lehrperson drückt "Start game" / "Next round" / "Final ranking"
plugin.setShared({ g: Date.now(), r: 0, ph: 'draw', c: classId })   // g: Spiel-ID, r: Runde, ph: Phase
plugin.setShared(null)                                   // "New game"
```

`setShared` gelingt nur der Besitzerin oder dem Besitzer der Site; für alle anderen kommt `{ stored: false }` zurück. Der Server stempelt die Schreibzeit, und alles andere folgt aus der Uhr: Countdown, Zeichenzeit, Auflösung. Eine zweite Nachricht zum Beenden der Runde braucht es nicht.

### Wer bin ich, und wie ist der Zustand?

```javascript
plugin.getResults({ value: 'score', limit: 100, payload: true }).then(function (r) {
  // r.isOwner  → Steuerknöpfe der Lehrperson zeigen
  // r.member   → Schüler in einer Klasse der Besitzerin; sonst Übungsmodus
  // r.shared   → { value: { g, r, ph }, at: <Server-ms> } oder null
  // r.now      → Serverzeit; die verstrichene Zeit aus r.shared.at und r.now rechnen,
  //              nie mit der Geräteuhr (die Uhren im Schulzimmer weichen um Sekunden ab)
  // r.entries  → [{ rank, nickname, value, isSelf, payload }]
  // r.classes, r.classId → die Besitzerin kann zwischen Klassen wechseln
})
```

Schreibe die Klasse, welche die Lehrperson gewählt hat, in den gemeinsamen Zustand (`plugin.setShared({ …, c: classId })`) und lass die Schülerinnen und Schüler sie weitergeben: `plugin.getResults({ classId: shared.c, … })`. Sonst bekommt ein Schüler in mehreren deiner Klassen die Rangliste seiner neusten Klasse, und das ist vielleicht nicht die, die gerade spielt.

### Das Ergebnis eines Schülers: eine Zahl plus ein Payload

```javascript
plugin.publish({ score: total }, { g: gameId, r: round, t: total, p: roundPoints, s: packedStrokes })
```

Die Zahl speist Ranglisten und [Leaderboards](https://eduskript.org/c/komponenten/gamification-ranglisten). Der Payload (höchstens 8000 Zeichen JSON) trägt, was die Klasse danach sehen soll, hier die Zeichnung. Rangliste und Überlagerung werden aus den Payloads der aktuellen Spiel-ID gebaut, so mischt sich nie ein altes Spiel hinein.

### Auf Änderungen reagieren

```javascript
plugin.onResultsChanged(function (info) {
  // info.shared: true = die Lehrperson hat den Zustand geändert, false = ein Schüler hat veröffentlicht
  fetchState()
})
```

Das Echtzeit-Ereignis kann verloren gehen, wenn eine Verbindung abbricht. Frage deshalb `getResults` zusätzlich alle paar Sekunden ab, solange auf die Lehrperson gewartet wird.

### Einschalten

Lies dein eigenes Attribut und starte den Live-Modus nur, wenn der Host ihn unterstützt:

```javascript
plugin.onReady(function (c) {
  var live = c.config.live === '1' || c.config.live === 'true'
  if (live && plugin.setShared && plugin.onResultsChanged) startLiveMode()
  else startPracticeMode()
})
```

Den Namen des Attributs wählst du frei; `live` ist nur die Konvention von Parabelicus Maximus. Dokumentiere es in der Plugin-Beschreibung, damit Lehrpersonen wissen, dass es existiert.

### Grenzen, die du einplanen musst

- **Ein Zustand pro Einbettung, für alle Klassen der Site.** Spielen zwei Klassen gleichzeitig auf derselben Seite, teilen sie sich die Runde. Die Klassenauswahl bestimmt nur, wessen Abgaben du siehst.
- **Payloads sind ab der Veröffentlichung lesbar.** Das Plugin blendet fremde Zeichnungen bis zum Ablauf der Zeit aus, aber wer die Entwicklerwerkzeuge kennt, könnte sie früher lesen. Für ein Spiel in Ordnung, nicht für eine Prüfung.
- **Werte kommen aus dem Browser.** Ein Schüler kann eine Punktzahl fälschen. Live-Spiele und Ranglisten sind für die Motivation, nicht für Noten.
- **Zwei Einbettungen desselben Plugins auf einer Seite** brauchen verschiedene `id`-Attribute, sonst teilen sie sich einen Zustand.
- Listen funktionieren nur auf persönlichen Sites (`eduskript.org/<deine-seite>`), weil Klassen zu ihnen gehören.

---

## Spickzettel

| Ziel | Syntax |
|------|--------|
| Parabelicus Maximus als Klassenspiel | `<plugin src="…/graph-zeichnen" share="class" live="1">…</plugin>` |
| Ein beliebiges Plugin live machen | Nicht per Attribut möglich; das Plugin muss einen Live-Modus haben |
| Lehrperson schreibt die Runde (Plugin-Code) | `plugin.setShared(value)` |
| Zustand, Rolle und Ergebnisse lesen (Plugin-Code) | `plugin.getResults({ payload: true })` |
| Schüler gibt ab (Plugin-Code) | `plugin.publish({ score }, payload)` |
| Auf Änderungen reagieren (Plugin-Code) | `plugin.onResultsChanged(cb)` |
