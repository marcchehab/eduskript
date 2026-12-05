# Gamification: Ranglisten

Eine Rangliste (`<leaderboard>`) ordnet die Schülerinnen und Schüler einer Klasse nach den Punkten, die sie auf einer Seite oder über mehrere Seiten sammeln. Sie aktualisiert sich live, während die Klasse arbeitet, und zeigt Spitznamen, nie echte Namen.

Für Klassenspiele, die du Runde für Runde steuerst, siehe [Gamification: Live-Plugins](https://eduskript.org/c/komponenten/gamification-live-plugins).

---

## Die schnellste Rangliste

Setze ein Tag auf eine Seite mit bewerteten Komponenten:

```markdown
<question id="scheitel" type="single" points="2">
Wo liegt der Scheitelpunkt von $f(x) = (x-2)^2 + 1$?
<answer correct>$(2 \mid 1)$</answer>
<answer>$(-2 \mid 1)$</answer>
</question>

<plugin src="informatikgarten/graph-zeichnen">
f(x) = (x-1)^2 - 2 | key=(1,-2)
</plugin>

<leaderboard />
```

Im Editor: **Insert → Interactive → Leaderboard**.

Jede Rangliste **sammelt ihre ganze Seite**: Sie zählt die Punkte aller Komponenten auf der Seite zusammen, die Punkte angeben:

- `<question points="2">` (Quizfragen)
- Python-Checks mit `points="10"`
- SQL-Editoren mit `solution="…" points="5"` (alles oder nichts)
- `<ai-feedback points="5">` (die Schätzung des Modells)
- Plugins, die mit `plugin.publish({ score })` eine Punktzahl melden

Pro Komponente zählt das beste Ergebnis. Ein Ergebnis von vor dem Einfügen der Rangliste zählt, sobald der Schüler die Aufgabe nochmals löst.

![Die Rangliste aus Sicht eines Schülers: eigene Zeile hervorgehoben, Spitzname unten](leaderboard-student.png)

> [!info] Ältere Seiten mit `collect="page"`
> Frühe Versionen brauchten `collect="page"` auf dem Tag. Dieses Attribut gibt es nicht mehr; jede Rangliste sammelt ihre Seite. Das alte Attribut wird ignoriert.

---

## Attribute

| Attribut | Standard | Bedeutung |
|----------|----------|-----------|
| `source` | `class` | Welche Liste angezeigt wird. `class` = eine Liste pro Klasse. Jeder andere Name (z. B. `kapitel-3`) = eine benannte Liste. |
| `value` | `score` | Nach welcher veröffentlichten Zahl sortiert wird. |
| `limit` | `10` | Anzahl Zeilen. Wer nicht in den obersten Zeilen steht, sieht seine eigene Zeile darunter. |

### Eine Liste für ein ganzes Kapitel

Verwende dieselbe `source` auf mehreren Seiten. Jede Seite trägt ihre Komponenten in dieselbe Liste ein, so umfasst die Rangliste das ganze Kapitel:

```markdown
<!-- auf Seite 1, Seite 2, Seite 3 … -->
<leaderboard source="kapitel-3" />
```

`source="class"` rangiert innerhalb jeder Klasse; ein Schüler in zwei Klassen erscheint in beiden Listen, und eine Auswahl im Kopf der Rangliste wechselt zwischen ihnen. Eine benannte Liste wie `kapitel-3` ist eine einzige Liste über alle Klassen deiner Site, alle Schülerinnen und Schüler gemischt, ohne Klassenauswahl.

Prüfungsseiten werden nie gesammelt.

---

## Die Punkte eines Plugins auf eine andere Seite schicken: `share`

Ein Plugin auf derselben Seite wie eine Rangliste wird automatisch gesammelt. Um die Punkte eines Plugins in eine Liste zu schicken, **ohne** dass auf dieser Seite eine Rangliste steht (zum Beispiel, weil die Rangliste auf einer Übersichtsseite ist), setze `share` auf das Plugin:

```markdown
<plugin src="informatikgarten/graph-zeichnen" share="kapitel-3" keep="best" />
```

- `share="class"` oder `share="<listenname>"`: die Liste, in welche die Punkte gehen. Entspricht `source` auf der Rangliste.
- `keep="best"` (Standard) behält die höchste Punktzahl des Schülers; `keep="last"` die letzte.
- Mehrere Plugins mit derselben `share` werden zusammengezählt.

In der Editor-Vorschau setzt eine Pokal-Auswahl auf dem Plugin und auf der Rangliste die Liste (Class, Custom name oder No list).

`share` bewirkt nur etwas, wenn das Plugin eine Punktzahl veröffentlicht. Ob es das tut, entscheidet sein Autor; meist steht es in der Beschreibung des Plugins (z. B. *«publish({score}) = gelöste Aufgaben»*).

---

## Was du als Lehrperson siehst

Als Besitzerin oder Besitzer der Site siehst du alle Schülerinnen und Schüler der Klasse. Mit dem Stift kannst du einen unpassenden Spitznamen ändern. Hat ein Schüler zugestimmt, dir seine Identität zu zeigen, steht seine E-Mail-Adresse neben dem Spitznamen.

![Die Rangliste aus Sicht der Lehrperson: Umbenennen-Knöpfe und E-Mail-Adressen von Schülern, die zugestimmt haben](leaderboard-teacher.png)

Schülerinnen und Schüler sehen die Liste nur, wenn sie angemeldet und Mitglied einer deiner Klassen sind. Den eigenen Spitznamen ändern sie mit **Change** unter der Liste. Wer nicht angemeldet ist, sieht *«Log in to see this leaderboard.»*

---

## Für Plugin-Autoren: `plugin.publish`

Damit dein Plugin in Ranglisten zählt, veröffentliche eine Zahl:

```javascript
plugin.publish({ score: 120 }).then(function (result) {
  // result.stored ist false, wenn keine Liste gilt oder der Betrachter kein Klassenmitglied ist
})
```

- Werte müssen Zahlen von 0 bis 1 000 000 sein. Schlüssel, die mit `_` beginnen, sind reserviert und werden verworfen.
- `setData` bleibt privat beim Schüler; geteilt wird nur, was du an `publish` übergibst.
- Ein optionales zweites Argument trägt einen kleinen JSON-Payload (höchstens 8000 Zeichen), den die Klasse lesen kann, zum Beispiel eine Zeichnung, die nach einer Runde gezeigt wird. Darauf bauen Live-Spiele auf, siehe [Gamification: Live-Plugins](https://eduskript.org/c/komponenten/gamification-live-plugins).
- `plugin.getResults({ value: 'score', limit: 10 })` liest die Liste im Plugin, nur mit Spitznamen.

> [!warning] Nicht für Noten
> Punkte kommen aus dem Browser des Schülers, und wer die Entwicklerwerkzeuge kennt, kann sie fälschen. Ranglisten sind für die Motivation. Für Noten gibt es die Prüfungs- und Bewertungsfunktionen.

---

## Spickzettel

| Ziel | Syntax |
|------|--------|
| Klasse nach den Punkten dieser Seite rangieren | `<leaderboard />` |
| Nur die besten 5 | `<leaderboard limit="5" />` |
| Eine Liste über mehrere Seiten | `<leaderboard source="kapitel-3" />` auf jeder Seite |
| Punkte eines Plugins in eine Liste schicken | `<plugin src="…" share="kapitel-3" />` |
| Letzte statt beste Punktzahl behalten | `<plugin src="…" share="…" keep="last" />` |
| Punktzahl veröffentlichen (Plugin-Code) | `plugin.publish({ score: 120 })` |
