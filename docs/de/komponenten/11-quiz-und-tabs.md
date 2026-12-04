# Quiz und Tabs

Zwei weitere eingebaute Komponenten: `<question>` für Multiple-Choice-Quiz und `<tabs-container>` für gruppierte Inhalte mit umschaltbaren Ansichten.

---

## Quiz

Ein Quiz ist ein `<question>`-Block mit einem oder mehreren `<answer>`-Kindern. Eine Antwort als `correct` zu markieren, macht sie zur richtigen Antwort.

### Single-Choice (Radio-Buttons)

```html
<question id="q-single-demo" type="single">
  <p>Welches Schlüsselwort definiert in Python eine Funktion?</p>
  <answer>function</answer>
  <answer correct>def</answer>
  <answer>fn</answer>
  <answer>lambda</answer>
</question>
```

Wird gerendert als:

<question id="q-single-demo" type="single">
  <p>Welches Schlüsselwort definiert in Python eine Funktion?</p>
  <answer>function</answer>
  <answer correct>def</answer>
  <answer>fn</answer>
  <answer>lambda</answer>
</question>

Die Schülerinnen und Schüler sehen eine Liste mit Radio-Buttons; sie können eine Option wählen. Klicke auf **Check**, um zu sehen, ob sie richtig ist.

### Multi-Choice (Checkboxen)

```html
<question id="q-multi-demo" type="multiple">
  <p>Welche davon sind in Python unveränderlich (immutable)?</p>
  <answer correct>tuple</answer>
  <answer>list</answer>
  <answer correct>str</answer>
  <answer correct>frozenset</answer>
  <answer>dict</answer>
</question>
```

Wird gerendert als:

<question id="q-multi-demo" type="multiple">
  <p>Welche davon sind in Python unveränderlich (immutable)?</p>
  <answer correct>tuple</answer>
  <answer>list</answer>
  <answer correct>str</answer>
  <answer correct>frozenset</answer>
  <answer>dict</answer>
</question>

Die Schüler müssen **alle und nur** die richtigen Antworten wählen, damit die Frage als richtig gewertet wird.

### Freitext-Antwort

````html
<question id="q-text-demo" type="text">
  <p>Was ist die Ausgabe von <code>print(2 ** 10)</code>?</p>

```expected
1024
```
</question>
````

Wird gerendert als:

<question id="q-text-demo" type="text">
  <p>Was ist die Ausgabe von <code>print(2 ** 10)</code>?</p>

```expected
1024
```
</question>

Die Schülerin oder der Schüler tippt eine Antwort ein. Die automatische Prüfung vergleicht sie Zeile für Zeile mit dem ```` ```expected ````-Block und gibt Teilpunkte für übereinstimmende Zeilen. Vor dem Block braucht es eine Leerzeile. Ohne `expected` wird die Frage nicht automatisch geprüft, und die Lehrperson bewertet sie von Hand.

Pro Frage gibt es genau eine erwartete Ausgabe, und der Vergleich beachtet Gross-/Kleinschreibung. Mit `ignore-case="true"` oder `ignore-whitespace="true"` wird er toleranter. Bei einzeiligen Antworten geht auch `expected="Bern"` direkt im Tag. `<answer correct>` hat bei Textfragen keine Wirkung.

```html
<question id="q-text-variants-demo" type="text" expected="Bern" ignore-case="true">
  <p>Was ist die Hauptstadt der Schweiz?</p>
</question>
```

Wird gerendert als:

<question id="q-text-variants-demo" type="text" expected="Bern" ignore-case="true">
  <p>Was ist die Hauptstadt der Schweiz?</p>
</question>

### Zuordnen

```html
<question id="q-match-demo" type="match" points="3">
Ordnen Sie jeder Funktion die passende Parabel zu.
<answer match="Parabel 1">$f(x)=x^2-1$</answer>
<answer match="Parabel 2">$f(x)=x^2-5$</answer>
<answer match="Parabel 3" feedback="Um 3 nach oben verschoben.">$f(x)=x^2+3$</answer>
<answer match="Parabel 4"></answer>
</question>
```

Wird dargestellt als:

<question id="q-match-demo" type="match" points="3">
Ordnen Sie jeder Funktion die passende Parabel zu.
<answer match="Parabel 1">$f(x)=x^2-1$</answer>
<answer match="Parabel 2">$f(x)=x^2-5$</answer>
<answer match="Parabel 3" feedback="Um 3 nach oben verschoben.">$f(x)=x^2+3$</answer>
<answer match="Parabel 4"></answer>
</question>

Jedes `<answer match="…">` mit Inhalt ist eine Zeile in der linken Spalte. Die rechte Spalte enthält alle `match`-Werte der Frage in gemischter Reihenfolge (für einen Schüler bei jedem Besuch gleich, zwischen Schülern verschieden) – die Reihenfolge verrät also nichts. Die Schüler verbinden jede Zeile mit einem Ziel, indem sie eine Linie von der Zeile zum Ziel ziehen oder zuerst die Zeile und dann das Ziel antippen; mit der Tastatur: Enter auf einer Zeile, Pfeiltasten zum Ziel, Enter. Eine Zeile ins Leere ziehen oder ihr × anklicken entfernt die Linie. Ein Ziel darf zu mehreren Zeilen gehören. Ein leeres `<answer match="…"></answer>` fügt nur ein Ablenkungsziel hinzu. Bewertet wird mit Teilpunkten: `points` × richtige Zeilen / Zeilen. Nach dem Prüfen ist jede Zeile markiert, bei falschen Zeilen steht das richtige Ziel, und das `feedback` einer Antwort erscheint unter ihrer Zeile.

### Reihenfolge

```html
<question id="q-order-demo" type="order" points="3">
Bringen Sie die Schritte eines Programmablaufs in die richtige Reihenfolge.
<answer>Eingabe lesen</answer>
<answer>Ergebnis berechnen</answer>
<answer>Ergebnis ausgeben</answer>
<answer>Programm beenden</answer>
</question>
```

Wird dargestellt als:

<question id="q-order-demo" type="order" points="3">
Bringen Sie die Schritte eines Programmablaufs in die richtige Reihenfolge.
<answer>Eingabe lesen</answer>
<answer>Ergebnis berechnen</answer>
<answer>Ergebnis ausgeben</answer>
<answer>Programm beenden</answer>
</question>

Pro Element ein `<answer>`, **in der richtigen Reihenfolge**. Die Schüler erhalten die Elemente gemischt (für einen Schüler bei jedem Besuch gleich, nie schon gelöst) und ordnen sie durch Ziehen (Maus: irgendwo auf dem Element; Touch: am Griff links, damit Wischen über den Text weiterhin die Seite scrollt), mit den Pfeilen auf jedem Element oder mit der Tastatur: Leertaste nimmt ein Element auf, Pfeiltasten verschieben es, Leertaste legt es ab. Eine unberührte Liste ist noch keine Antwort; **Check answer** ist nach der ersten Verschiebung aktiv.

Bewertet wird mit Teilpunkten danach, wie viele Elemente verschoben werden müssen: Die Elemente der längsten Folge, die schon in der richtigen Reihenfolge steht, bleiben, die anderen müssen verschoben werden. Jedes zu verschiebende Element kostet `points` / (Elemente − 1): ein falsch platziertes Element von 4 gibt 2 von 3 Punkten, eine ganz umgekehrte Liste 0. Nach dem Prüfen sind die zu verschiebenden Elemente rot markiert; ist die Frage abgeschlossen, erscheint die richtige Reihenfolge.

### Lückentext

```html
<question id="q-cloze-demo" type="cloze" points="3" ignore-case="true">
Die Hauptstadt der Schweiz ist {{Bern}}, die Hauptstadt Italiens ist {{Rom|Roma}}.
In Python wird eine Funktion mit `{{def}}` definiert.
</question>
```

Wird dargestellt als:

<question id="q-cloze-demo" type="cloze" points="3" ignore-case="true">
Die Hauptstadt der Schweiz ist {{Bern}}, die Hauptstadt Italiens ist {{Rom|Roma}}.
In Python wird eine Funktion mit `{{def}}` definiert.
</question>

Der Text der Frage ist der Lückentext; jedes `{{…}}` wird zu einem Eingabefeld. Mehrere richtige Antworten trennt `|`: `{{Rom|Roma}}`. Leerzeichen am Anfang und Ende und doppelte Leerzeichen zählen nie. Gross- und Kleinschreibung zählt, ausser die Frage hat `ignore-case="true"`; `ignore-whitespace="true"` ignoriert alle Leerzeichen (`x=3` gleich `x = 3`). Lücken funktionieren in normalem Text, Listen, Tabellen und Inline-Code, nicht in ```` ``` ````-Codeblöcken und nicht in `$…$`-Formeln. Eine Antwort darf kein `|`, `{` oder `}` enthalten. Die Breite des Feldes richtet sich nach der längsten Antwort.

Bewertet wird mit Teilpunkten: `points` × richtige Lücken / Lücken. **Check answer** ist aktiv, sobald jede Lücke ausgefüllt ist. Nach dem Prüfen ist jede Lücke markiert; ist die Frage abgeschlossen, steht neben jeder falschen Lücke die erwartete Antwort.

### Question-Attribute

| Attribut | Werte | Wirkung |
|-----------|--------|--------|
| `id` | String | Eindeutige ID pro Seite; dient zur Zuordnung der Schülerantworten |
| `type` | `single` / `multiple` / `text` / `number` / `range` / `match` / `order` / `cloze` | Fragestil. Standard `multiple`, also explizit setzen |
| `points` | Zahl (Standard 1) | Punktegewicht |
| `feedback` | `check` (Standard) / `instant` / `none` | Wann die Richtigkeit auf einer Nicht-Prüfungsseite angezeigt wird. `check`: ein **Check answer**-Button, nichts wird angezeigt, bis er gedrückt wird, sperrt nach Abschluss. `instant`: bei jeder Änderung. `none`: still, keine Richtigkeit (Umfragen). Prüfungsseiten ignorieren das und bleiben still, bis die Prüfung zurückgegeben wird |
| `attempts` | Zahl (Standard 1) / `unlimited` | Check-Modus: wie viele Check-Klicks, bis die Frage sperrt. Ein falscher, nicht letzter Check markiert nur die eigene Auswahl des Schülers; die richtige Antwort bleibt verborgen. Eine richtige Antwort schliesst die Frage immer ab |
| `showFeedback` | `true` / `false` | Veralteter Alias: `true` = `feedback="instant"`, `false` = `feedback="none"` |
| `expected` | String | Ziel der automatischen Prüfung für Text- (Attribut, oder ```` ```expected ````-Block bei mehrzeiliger Ausgabe), Zahlen- und Bereichsfragen |
| `ignore-case` / `ignore-whitespace` | `true` | Text- und Lückentextfragen: Gross-/Kleinschreibung bzw. alle Leerzeichen beim Prüfen ignorieren |

```html
<question id="q-def" type="single" points="2" attempts="2">
Welches Schlüsselwort definiert in Python eine Funktion?
<answer feedback="Das ist JavaScript.">function</answer>
<answer correct="true">def</answer>
<answer feedback="Das ist Rust.">fn</answer>
</question>
```

Wird gerendert als:

<question id="q-def" type="single" points="2" attempts="2">
Welches Schlüsselwort definiert in Python eine Funktion?
<answer feedback="Das ist JavaScript.">function</answer>
<answer correct="true">def</answer>
<answer feedback="Das ist Rust.">fn</answer>
</question>

### Was Schüler sehen

- Fragetext + Antwortoptionen
- Auf einer normalen Seite: ein **Check answer**-Button. ✓ grüne oder ✗ rote Markierungen, der Feedback-Text pro Antwort und die Punkte erscheinen nach dem Drücken; die Eingaben sperren, sobald die Frage abgeschlossen ist
- Auf einer Prüfungsseite: kein Button, keine Markierungen. Die Antwort wird automatisch gespeichert und mit der Prüfung abgegeben; die Markierungen erscheinen auf der zurückgegebenen Prüfung

Ihre Antwort wird pro Schüler und pro Seite gespeichert; wer später zurückkommt, sieht seine vorherige Antwort.

### Schritt für Schritt

Mehrere Fragen in `<question-steps>` eingepackt erscheinen einzeln: Die nächste Frage kommt erst, wenn die aktuelle erledigt ist, wie bei bettermarks. Text, Bilder oder Code vor einer Frage gehören zu ihrem Schritt; was nach der letzten Frage steht, erscheint, wenn alle erledigt sind.

```html
<question-steps completed="keep">
Zuerst die Zahlen addieren.
<question id="schritte-demo-1" type="single">
Was ist 2 + 3?
<answer>4</answer>
<answer correct="true">5</answer>
<answer>6</answer>
</question>
Jetzt das Resultat verdoppeln.
<question id="schritte-demo-2" type="single">
Was ist 5 · 2?
<answer correct="true">10</answer>
<answer>12</answer>
</question>
Gut gemacht.
</question-steps>
```

Wird gerendert als:

<question-steps completed="keep">
Zuerst die Zahlen addieren.
<question id="schritte-demo-1" type="single">
Was ist 2 + 3?
<answer>4</answer>
<answer correct="true">5</answer>
<answer>6</answer>
</question>
Jetzt das Resultat verdoppeln.
<question id="schritte-demo-2" type="single">
Was ist 5 · 2?
<answer correct="true">10</answer>
<answer>12</answer>
</question>
Gut gemacht.
</question-steps>

| Attribut | Werte | Wirkung |
|-----------|--------|--------|
| `completed` | `keep` (Standard) / `hide` | `keep`: gelöste Schritte bleiben sichtbar. `hide`: gelöste Schritte verschwinden; der eben gelöste Schritt bleibt stehen, bis der nächste gelöst ist, damit das Feedback lesbar bleibt |

- **Erledigt** heisst: mit dem Check-Button richtig beantwortet. Innerhalb der Schritte sind die Versuche (`attempts`) standardmässig unbegrenzt. Wer `attempts` setzt: Eine Frage ohne verbleibende Versuche gilt ebenfalls als erledigt (die Lösung wird angezeigt, der nächste Schritt öffnet sich). Mit `feedback="instant"`: beantwortet und nicht falsch. Mit `feedback="none"`: beantwortet.
- Der Fortschritt ergibt sich aus den gespeicherten Antworten und bleibt nach dem Neuladen erhalten. Jede Frage braucht eine eigene `id`; ohne id teilen sich Fragen eine gespeicherte Antwort, und die Schritte geraten durcheinander.
- In der Editor-Vorschau sind alle Schritte sichtbar. Lehrpersonen sehen auf der Seite einen Button **Show all steps**.
- Bei Aufträgen und Prüfungen gibt es während der Bearbeitung kein Feedback, also ist unbekannt, ob eine Antwort richtig ist. Dort erscheinen alle Schritte auf einmal, und Lehrpersonen sehen einen Hinweis. `<question-steps>` gehört auf normale Seiten.

### Fragen in der Vorschau bearbeiten

Im Seiteneditor zeigt eine Leiste über jeder Frage den Fragetyp, den Feedback-Modus, die Versuche und welche Antworten richtig sind. Alles lässt sich dort direkt ändern: anderen Typ wählen, eine Antwort anklicken, um sie als richtig zu markieren (bei Single-Choice wandert die Markierung), **+ Answer** fügt eine Option hinzu, **Add id** ergänzt eine fehlende id. Reihenfolge-Fragen listen ihre Elemente in der richtigen Reihenfolge mit **+ Item**; Lückentexte zeigen die Anzahl Lücken und einen Schalter **Ignore case**. Jede Änderung bearbeitet nur die Tags dieser Frage im Markdown. Schüler sehen die Leiste nie.

---

## Tabs

Tab-Container gruppieren zusammengehörige Inhalte mit umschaltbaren Ansichten. Nützlich für: Sprachalternativen, betriebssystemspezifische Anleitungen, Anfänger-/Fortgeschrittenen-Versionen desselben Inhalts, Vorher-/Nachher-Vergleiche.

### Grundsyntax

````html
<tabs-container>
  <tab-item label="Python">
    Standard-Python-Lösung.

    ```python
    print("Hello")
    ```
  </tab-item>

  <tab-item label="JavaScript">
    JavaScript-Äquivalent.

    ```javascript
    console.log("Hello")
    ```
  </tab-item>

  <tab-item label="Rust">
    Rust-Version (kompiliert).

    ```rust
    println!("Hello");
    ```
  </tab-item>
</tabs-container>
````

Wird gerendert als:

<tabs-container>
  <tab-item label="Python">

Standard-Python-Lösung.

```python
print("Hello")
```

  </tab-item>
  <tab-item label="JavaScript">

JavaScript-Äquivalent.

```javascript
console.log("Hello")
```

  </tab-item>
  <tab-item label="Rust">

Rust-Version (kompiliert).

```rust
println!("Hello");
```

  </tab-item>
</tabs-container>

Die Schüler sehen oben eine Tab-Leiste mit den drei Beschriftungen; ein Klick wechselt zwischen ihnen.

### Tabs können beliebigen Inhalt enthalten

Markdown, Code-Blöcke, Code-Editoren, Callouts, Bilder, Mathematik — alles, was im Seitenkörper funktioniert, funktioniert auch in einem `<tab-item>`.

````html
<tabs-container>
  <tab-item label="Beschreibung">
    Der Satz des Pythagoras besagt, dass für ein rechtwinkliges Dreieck gilt:
    $a^2 + b^2 = c^2$
  </tab-item>

  <tab-item label="Probier es">
    ```python editor id="pythagoras"
    a, b = 3, 4
    c = (a**2 + b**2) ** 0.5
    print(f"c = {c}")
    ```
  </tab-item>

  <tab-item label="Beweis">
    > [!example] Geometrischer Beweis
    > Nimm vier rechtwinklige Dreiecke mit den Katheten $a$ und $b$ ...
  </tab-item>
</tabs-container>
````

### Standardmässig geöffneter Tab

Füge `default` zu einem Tab hinzu, damit er anfangs geöffnet ist (sonst ist standardmässig der erste Tab geöffnet):

```html
<tabs-container>
  <tab-item label="macOS">macOS-Anleitung</tab-item>
  <tab-item label="Windows" default>Windows-Anleitung</tab-item>
  <tab-item label="Linux">Linux-Anleitung</tab-item>
</tabs-container>
```

### Tabs-Spickzettel

| Ziel | Syntax |
|------|--------|
| Tab-Container | `<tabs-container>...</tabs-container>` |
| Einzelner Tab | `<tab-item label="Label">content</tab-item>` |
| Standardmässig geöffneter Tab | `<tab-item label="..." default>` |
| Code-Editor in einem Tab einbetten | Standard ` ```python editor ` innerhalb des `<tab-item>` |

---

## Wann was verwenden

| Situation | Verwende |
|-----------|-----|
| Faktenwissen eines Schülers abfragen | `<question type="single">` oder `type="text">` |
| Programmierverhalten testen | `python editor` + `python-check` (Kapitel «Automatische Bewertung») |
| Denselben Inhalt in mehreren Varianten zeigen | `<tabs-container>` |
| Hinweis bis zum Klick verbergen | Eingeklapptes Callout (`> [!tip]-`) |
| Eine lange Lösung verbergen | Eingeklapptes Callout mit Code-Block |

Für selbstbewertende Code-Aufgaben ist `python-check` viel mächtiger als `<question>`. Für Faktenabfragen und Fragen mit diskreten Antworten ist `<question>` schneller geschrieben.
