# Aufträge und Prüfungen

Schülerinnen und Schüler geben eine Arbeit ab und du bewertest sie: Hausaufgaben, ein Arbeitsblatt im Unterricht, eine schriftliche Prüfung. Eduskript hat dafür zwei Seitentypen:

- **Assignment** (Auftrag) — die Schüler arbeiten im normalen Browser und geben ab, wenn sie fertig sind.
- **Exam** (Prüfung) — dasselbe, aber die Seite öffnet sich nur im [Safe Exam Browser](https://safeexambrowser.org) (SEB). Jede Prüfung verlangt SEB, ein Auftrag nie.

Alles andere ist bei beiden gleich: Der Inhalt ist normales Markdown, die Schüler geben mit einem Button ab, du bewertest jede Antwort direkt auf der Seite und gibst das Resultat zurück. «Score» heisst hier Punkte; die Note 1–6 wird mit einem Notenschlüssel, den du festlegst, aus den Punkten berechnet.

---

## Auftrag oder Prüfung erstellen

Öffne die Seitenliste des Skripts (**Pages** im Skript-Kopf). Unter den Seiten stehen drei Buttons: **New page**, **New assignment** und **New exam**.

![Die Seitenliste mit den Buttons New page, New assignment und New exam](assignments-new-buttons.png)

Aufträge und Prüfungen sind in der Liste mit «(assignment)» bzw. «(exam)» markiert. Um den Typ einer bestehenden Seite zu ändern, öffnest du die **Page settings** (das Seiten-Symbol neben dem Veröffentlichungsstatus) und wählst unter **Page type** **Page**, **Assignment** oder **Exam**.

![Page settings mit der Auswahl des Seitentyps](assignments-page-type.png)

Im Page Editor zeigt ein Auftrag oder eine Prüfung über dem Editor eine Leiste mit:

- dem Typ («Assignment» oder «Exam · Requires Safe Exam Browser»)
- **Unlock for all** — öffnet die Seite für alle angemeldeten Schüler, ohne sie einer Klasse zuzuweisen
- **Assign to classes** — siehe unten
- **Grading** — Klassenübersicht und Notenschlüssel
- einem Link-Button, der den Link für die Schüler kopiert

---

## Was bewertet werden kann

Jede Komponente mit einem `points`-Attribut zählt. Die Punkte werden pro Seite zusammengezählt und beim Bewerten pro h2-Überschrift angezeigt; eine h2 pro Aufgabe ist deshalb eine gute Struktur.

| Komponente | Wie bewertet wird |
|---|---|
| `<question id="q1" points="2">` (single, multiple, text) | automatisch |
| `python-check for="editor-id" points="3"` | die Checks laufen beim Bewerten auf deinem Gerät erneut |
| ```` ```sql editor id="s1" solution="SELECT …" points="3" ```` | das Resultat des Schülers wird mit dem der Lösung verglichen (alles oder nichts) |
| `<plugin id="p1" points="4" />` | die Punkte, die das Plugin mit `plugin.publish({ score })` meldet, markiert als «reported by plugin» |
| `<assess points="4" />` | von dir: die Stiftstriche des Schülers im Abschnitt oder ein Foto/Screenshot |
| `<assess points="4" ai />` | wie oben, zusätzlich schlägt die KI Punkte vor und gibt dem Schüler Feedback |

Du kannst jede Punktzahl überschreiben, automatisch oder nicht.

### Handschriftliche Antworten: assess

`<assess>` steht für die Antwort auf den Abschnitt darüber: was der Schüler mit dem Stift auf die Seite schreibt oder zeichnet, oder ein Foto oder Screenshot, das er anhängt. Der Antwortbereich reicht zurück bis zur vorherigen h1-, h2- oder h3-Überschrift, so überlappen Teilaufgaben mit eigenen Überschriften `### a)` und `### b)` nicht. Gib den Schülern mit einem `<spacer>` vor dem Tag Platz:

```markdown
## Aufgabe 3: Rechenweg

### a)

Berechne $\frac{1}{2} + \frac{1}{3}$.

<spacer pattern="checkered" height="200" />

<assess points="2" ai />

### b)

Berechne $\frac{3}{4} \cdot \frac{2}{5}$.

<spacer pattern="checkered" height="200" />

<assess points="2" ai />

<solution hidden>
a) 5/6, b) 6/20 = 3/10
</solution>
```

`<solution hidden>` sieht kein Schüler; nur die KI und du (beim Bewerten) bekommen sie. Alle Attribute (`prompt`, `label`, Foto-Upload) sind unter **Komponenten → Code-Editoren und Bewertung → Offene Antworten bewerten: assess** beschrieben.

---

## Einer Klasse zuweisen

Klicke im Page Editor auf **Assign to classes**. Jede Klasse erhält einen von vier Status:

![Der Dialog Assign to classes mit einem Status pro Klasse](assignments-assign-to-classes.png)

> [!abstract] Hidden
> Nicht zugewiesen. Die Schüler dieser Klasse sehen nichts. Standard.

> [!abstract] Closed
> Für die Klasse sichtbar, aber niemand kann hinein.

> [!abstract] Lobby
> Die Schüler können die Seite öffnen und sehen einen Warteraum. Bei Prüfungen: Alle starten SEB und warten, bis du öffnest.

> [!abstract] Open
> Die Schüler können arbeiten und abgeben.

Der Status gilt pro Klasse: Dieselbe Prüfung kann für eine Klasse offen und für die nächste geschlossen sein. Auf der Seite selbst (deine Ansicht, mit gewählter Klasse) hat die Klassen-Leiste oben dieselben Status und erlaubt einen eigenen Status für einen einzelnen Schüler, zum Beispiel für einen Nachteilsausgleich.

Zwei Bedingungen müssen erfüllt sein, bevor die Schüler die Seite öffnen können:

1. Das Skript ist auf deiner Site platziert (**Site Builder**). Der Dialog sagt dir, wenn nicht.
2. Skript und Seite sind veröffentlicht. Sonst erhalten die Schüler einen 404-Fehler; der Dialog warnt dich.

---

## Was die Schüler sehen

Die Schüler finden ihre Arbeiten in ihrem Dashboard unter **Assignments & Exams**. **Open** listet alles, was ihren Klassen zugewiesen und noch nicht abgegeben ist; **Handed in** listet den Rest, nach der Rückgabe mit Note und Punkten.

![Die Liste der Schüler mit den Abschnitten Open und Handed in](assignments-student-list.png)

Bei einem Auftrag steht **Hand in** oben rechts bei den Seitensteuerungen. Daneben lädt **Save backup** eine verschlüsselte Datei mit allen Antworten herunter; scheitert die Abgabe (zum Beispiel ohne Verbindung), gibt der Schüler dir diese Datei und du stellst die Antworten daraus wieder her.

![Ein Auftrag mit dem Button Hand in oben rechts](assignments-hand-in.png)

Während die Schüler arbeiten, werden ihre Antworten laufend gespeichert: Quizantworten zeigen «Saving…» und dann «Saved», Stiftstriche werden wie alle Annotationen gespeichert. **Hand in** fragt «Hand in now?» und weist darauf hin, dass die Antworten danach nicht mehr geändert werden können. Nach der Abgabe landet der Schüler wieder bei Assignments & Exams, wo der Eintrag «Awaiting correction» zeigt, bis du ihn zurückgibst. Bei einer Prüfung sieht der Schüler danach eine Seite, die sagt, dass er den Safe Exam Browser schliessen kann.

---

## Bewerten

Klicke im Page Editor auf **Grading** und wähle eine Klasse. Die Übersicht zeigt:

- Klassendurchschnitt, Anteil genügender Noten und Notenverteilung
- den **Notenschlüssel**: Formel (two-segment oder linear), Maximalpunktzahl (aus der Seite berechnet, änderbar), Prozentsatz für die 4 und Rundung
- alle Schüler mit Punkten, Note und Status; **Copy** legt die Tabelle für eine Tabellenkalkulation in die Zwischenablage

![Die Bewertungsübersicht mit Notenschlüssel und Klassenliste](assignments-grading-overview.png)

Ein Klick auf den Namen eines Schülers öffnet die Seite im Bewertungsmodus. Du siehst die Seite so, wie der Schüler sie abgegeben hat, mit einem Punkte- und einem Feedbackfeld unter jeder bewerteten Komponente. Mit den Pfeilen am linken und rechten Rand wechselst du zum vorherigen und nächsten Schüler.

Die Bewertungsleiste oben zeigt Punkte und Note des Schülers. Der Listen-Button daneben zeigt die Punkte pro h2-Überschrift:

![Die Bewertungsleiste mit den Punkten pro Aufgabe](assignments-grading-section-totals.png)

Unter jedem Punktefeld siehst du, woher die Punkte kommen:

- **check** — automatisch bewertet (Quiz, Python-Check, SQL)
- **AI** — von der KI vorgeschlagen (`<assess points ai>`); das Feld ist mit dem Vorschlag vorausgefüllt
- **reported by plugin** — von einem Plugin mit `points`
- eine Zahl, die du eingibst, überschreibt all das; der Pfeil neben dem Feld stellt die automatische Punktzahl wieder her

![Eine assess-Antwort mit den von der KI vorgeschlagenen Punkten](assignments-grading-ai-points.png)

Bei `<assess>` siehst du die Striche des Schülers auf der Seite, ein Bild des Antwortbereichs, die versteckte Lösung, das Punktefeld und ein Feedbackfeld für den Schüler:

![Überschriebene Punkte, Feedback und der Hinweis, dass die Striche nach der Abgabe geändert wurden](assignments-grading-override-handed-in.png)

Die Striche werden **wie abgegeben** angezeigt. Die Schüler können nach der Abgabe weiter auf die Seite schreiben. Haben sie das getan, steht unten auf der Seite «changed after hand-in»; **Show current** zeigt die aktuellen Striche, **Show as handed in** wieder die abgegebenen. Die Punkte beziehen sich immer auf die abgegebene Version.

Zwei weitere Buttons in der Bewertungsleiste:

- **Run all checks** führt die Python-Checks aller Schüler, die abgegeben haben, auf deinem Gerät erneut aus.
- **AI scoring** erzeugt Bewertungsraster für die Seite und lässt die KI die ganze Klasse bewerten. Gesperrt, solange ein Resultat zurückgegeben ist.

---

## Zurückgeben

**Return** (ein Schüler) oder **Return all** (ganze Klasse) macht das Resultat für die Schüler sichtbar. **Take back** verbirgt es wieder; die Punkte bleiben erhalten. Änderst du danach Punkte eines zurückgegebenen Schülers, aktualisiert **Re-return** in der Übersicht, was der Schüler sieht.

Nach der Rückgabe öffnet der Schüler die Seite und sieht oben Note und Punkte («Your work has been returned»), seine Antworten wie abgegeben und unter jeder bewerteten Komponente die Punkte und dein Feedback:

![Die zurückgegebene Seite aus Sicht des Schülers](assignments-returned.png)

In Assignments & Exams zeigt der Eintrag Note und Punkte. Ein zweites Mal abgeben können die Schüler nicht; soll jemand nachbessern, öffnest du seine Abgabe in der Klassen-Leiste wieder.

---

## Safe Exam Browser (SEB)

Der [Safe Exam Browser](https://safeexambrowser.org) ist ein abgeschotteter Browser: keine anderen Programme, keine anderen Websites, kein Copy-Paste von aussen.

- **Konfigurationsprüfung** — die Prüfungsseite öffnet sich nur im SEB mit der Konfiguration, die Eduskript erzeugt. Die URL in Chrome einzufügen funktioniert nicht.
- **Kein Programmwechsel** — SEB übernimmt den Bildschirm.
- **Vollbild** — das Fenster kann weder verkleinert noch minimiert werden.

Die Schüler installieren SEB einmal. Der Link-Button in der Leiste der Prüfung kopiert den SEB-Link; teile ihn vor der Prüfung mit den Schülern.

> [!info] Ohne SEB: Assignment wählen
> Für Quiz im Unterricht, Übungstests und Hausaufgaben wählst du **Assignment**: gleiche Abgabe und Bewertung, ohne SEB. `max-checks` bei `python-check` begrenzt das Durchprobieren auch ohne SEB.

---

## Code-Übungen in Prüfungen

Alles aus dem normalen Code-Editor funktioniert: Python, JavaScript, SQL, Editoren mit mehreren Dateien. Zwei Optionen sind für Prüfungen wichtig:

- `exam` am Editor: Die Schüler führen ihren Code aus, sehen aber nicht, ob die Checks bestehen.
- `max-checks` bei `python-check`: begrenzt, wie oft ein Schüler die Checks ausführen kann.

````markdown
```python editor id="exam-q1" exam
def solution(n):
    # Deine Implementierung hier
    pass
```

```python-check for="exam-q1" max-checks="3" points="15"
assert solution(5) == 25, "solution(5) sollte 25 zurückgeben."
assert solution(0) == 0, "solution(0) sollte 0 zurückgeben."
assert solution(-3) == 9, "solution(-3) sollte 9 zurückgeben."
```
````

---

## Typischer Prüfungsablauf

1. **New exam** in der Seitenliste des Skripts; die Aufgaben mit `points` schreiben.
2. Den SEB-Link vorab mit den Schülern teilen; sie installieren SEB.
3. Die Prüfung im eigenen SEB öffnen und testen.
4. 5 Minuten vorher: **Assign to classes** → **Lobby** für die Klasse.
5. Zur Startzeit: **Open**.
6. Zur Endzeit: **Closed**. Wer nicht abgegeben hat, kann es nicht mehr.
7. **Grading**: Punkte prüfen, Notenschlüssel anpassen, **Return all**.

Bei einem Auftrag fallen die Schritte 2–4 weg: Klasse auf **Open** stellen, die Schüler finden ihn unter Assignments & Exams → Open.

---

## Zeit

Es gibt kein eingebautes Zeitlimit, keinen Countdown und keine Abgabefrist. Du steuerst die Dauer über den Status: **Open** zu Beginn, **Closed** am Ende. Für einen Nachteilsausgleich stellst du in der Klassen-Leiste einen eigenen Status für einen einzelnen Schüler ein.

---

## Grenzen

- Keine Abgabefristen, keine Erinnerungen, keine zweite Abgabe durch den Schüler. Nur du kannst eine Abgabe wieder öffnen.
- Die Liste **Open** aktualisiert sich nicht von selbst; die Schüler laden die Seite neu.
- Die Klassenübersicht kann für Schüler, die du noch nicht geöffnet hast, zu wenige Punkte zeigen. **Run all checks** (oder das Öffnen des Schülers) ergänzt die automatischen Punkte.
- `<assess>` zählt nur Striche **oberhalb** des Tags, bis zur vorherigen Überschrift. Setze den Platz für die Antwort (einen `<spacer>`) vor den Tag.
- Bei `<assess points ai>` ersetzt jede neue KI-Anfrage des Schülers die vorgeschlagenen Punkte, bis er abgibt. Deine Überschreibung gilt immer.
- SQL-Punkte werden in deinem Browser berechnet; lädt die Datenbank dort nicht, steht 0. **Run all checks** bewertet SQL und Plugins nicht neu.
- Bei Plugins wird nur die gemeldete Punktzahl gespeichert, nicht der Zustand des Plugins; beim Bewerten zeigt das Plugin deinen eigenen Zustand.
- SEB und `max-checks` erschweren Schummeln, verhindern es aber nicht. Für Prüfungen mit hohem Gewicht kombinierst du sie mit Aufsicht im Raum.

---

## Spickzettel

| Ziel | Wo |
|------|-------|
| Neuer Auftrag oder neue Prüfung | Skript → Pages → **New assignment** / **New exam** |
| Seitentyp ändern | Page settings → Page type |
| Safe Exam Browser verlangen | **Exam** wählen (verlangt immer SEB) |
| Für eine Klasse freigeben | Page Editor → **Assign to classes** → Open |
| Eigener Status für einen Schüler | Klassen-Leiste auf der Seite → Schüler auswählen |
| Handschrift bewerten | `<assess points="4" />` nach dem Antwortplatz |
| KI-Feedback und Punktevorschlag | `<assess points="4" ai />` |
| Versuche bei Code-Checks begrenzen | `max-checks="3"` am `python-check` |
| Notenschlüssel, Klassenübersicht | Page Editor → **Grading** |
| Einen Schüler bewerten | Grading → Namen des Schülers anklicken |
| Resultate zurückgeben | **Return** / **Return all** |
| Wo die Schüler ihre Arbeiten finden | Dashboard → **Assignments & Exams** |
