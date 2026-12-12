import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalFooter } from '@/components/legal-footer'

export const metadata: Metadata = {
  title: 'Datenschutzerklärung – Eduskript',
  description:
    'Welche Daten Eduskript bearbeitet, wo sie liegen, welche Anbieter beteiligt sind und wie die KI-Funktionen mit Schülerdaten umgehen.',
}

/**
 * Privacy policy (German only; /privacy redirects here).
 *
 * The sub-processor table below is the canonical, dated list that the AVV
 * template and the manual page "Für Schulleitung und ICT" link to
 * (#unterauftragsbearbeiter). When a provider changes: update SUBPROCESSORS,
 * add a CHANGELOG entry, bump TERMS_DATE in legal-footer.tsx. The AVV promises
 * schools 30 days' notice before a new sub-processor goes live.
 *
 * The "KI-Funktionen" claims are backed by: src/lib/ai/scoring.ts (prompt =
 * exercise + rubric + submission text, no ids), src/lib/scoring/submissions.ts
 * (studentId never leaves the server), src/app/api/ai/feedback/route.ts (image
 * redrawn from strokes / re-encoded photo, no EXIF), src/lib/ai/provider.ts
 * (student-data purposes forced to Infomaniak; OpenRouter routes zdr-only).
 * Re-check them before changing this section.
 */

// Sources (checked 2026-12-12): config/deploy.yml (app + Postgres on one
// Infomaniak VPS, Geneva; videos encoded by the `encoder` role on the same
// VPS into bucket eduskript-teacher-files, subtitles via Infomaniak AI Whisper; files in Infomaniak Ceph object storage
// gva2 = Geneva DC4, the VPS's building per Infomaniak support 2026-12-08
// (S3_ENDPOINT in config/deploy.yml); backups via pgBackRest to Infomaniak object storage
// gva1 = Geneva DC3, a different building (PGBACKREST_REPO2_* in config/deploy.yml, retention in
// config/db/pgbackrest.conf; repo1 on the VPS itself, unencrypted, ~14 days);
// file backups via rclone crypt to gva1, deleted files kept 30 days
// (scripts/ops/files-backup.sh)), src/lib/s3.ts, OpenRouter provider list
// (retention/training flags), Infomaniak LLM API terms art. 6 (no storage, no
// training; copy in pr-audit/vertraege). AI providers must match DEFAULTS /
// STUDENT_DATA in src/lib/ai/provider.ts.
const SUBPROCESSORS: { name: string; purpose: string; location: string; studentData: string }[] = [
  { name: 'Infomaniak Network SA (Schweiz)', purpose: 'Server für Anwendung und PostgreSQL-Datenbank, E-Mail-Versand (SMTP) an Lehrpersonen sowie Login-Codes und Klasseneinladungen an Schülerinnen und Schüler, Dateispeicher (hochgeladene Dateien, Bilder, Videos), verschlüsselte Sicherungen von Datenbank und Dateien (getrennter Standort), KI-Feedback auf Handschrift und Zeichnungen, KI-Bewertung von Prüfungsantworten (offene Modelle, z. B. Qwen), automatische Untertitel für Videos von Lehrpersonen (Whisper)', location: 'Schweiz', studentData: 'ja' },
  { name: 'CloudMailin (Dynamic Edge Software Ltd, Grossbritannien)', purpose: 'Empfang weitergeleiteter E-Mails von Lehrpersonen (Mail-Hooks, z. B. Login-Codes) und von Entwürfen für Produkt-Updates', location: 'USA/EU', studentData: 'nein' },
  { name: 'Payrexx AG (Schweiz)', purpose: 'Zahlungsabwicklung', location: 'Schweiz', studentData: 'nein' },
  { name: 'OpenRouter, Inc. (USA)', purpose: 'Vermittlung der KI-Anfragen, mit denen Lehrpersonen ihre eigenen Inhalte bearbeiten', location: 'USA', studentData: 'nein' },
  { name: 'Modellanbieter über OpenRouter (u. a. Google Vertex AI)', purpose: 'KI-Unterstützung der Lehrperson beim Schreiben (Chat, KI-Bearbeitung, Diagramme, Plugins)', location: 'USA u. a.', studentData: 'nein' },
]

const CHANGELOG: { date: string; change: string }[] = [
  { date: 'September 2026', change: 'Erste veröffentlichte Liste.' },
  { date: 'Oktober 2026', change: 'Umzug in die Schweiz: Server, Datenbank, Dateien, Sicherungen und die KI für Schülerdaten laufen bei Infomaniak. Koyeb, Neon/AWS, Scaleway und Google für Schülerdaten entfernt; OpenRouter nur noch für Inhalte der Lehrpersonen. CloudMailin ergänzt (war bereits im Einsatz, fehlte in der Liste).' },
  { date: 'Oktober 2026', change: 'Formeln, Schriften und Python werden nicht mehr von einem CDN (jsDelivr) geladen, sondern von unseren Servern in der Schweiz. Abschnitt «Eingebettete Inhalte» ergänzt.' },
  { date: 'Oktober 2026', change: 'Videos werden auf unseren Servern in der Schweiz aufbereitet und gespeichert, Untertitel von der KI bei Infomaniak erstellt. Mux (USA) entfernt.' },
  { date: 'Oktober 2026', change: 'Abschnitt «Technische Daten»: IP-Hash beim Import von Dokumenten ohne Konto ergänzt.' },
  { date: 'Oktober 2026', change: 'Sicherungen genauer beschrieben: Dateien werden neu jede Nacht verschlüsselt in Winterthur gesichert, gelöschte Dateien bleiben dort höchstens 30 Tage. Aufbewahrung der Datenbank-Sicherungen präzisiert (auf dem Server rund 14 Tage, verschlüsselt in Winterthur höchstens 6 Monate).' },
  { date: 'November 2026', change: 'Anmeldung per E-Mail-Code und Klasseneinladungen per E-Mail ergänzt. Dafür gehen E-Mails auch an Schülerinnen und Schüler (SMTP über Infomaniak); ihre Adresse wird weiterhin nicht gespeichert, nur das Pseudonym.' },
  { date: 'November 2026', change: 'Klassen mit Nickname-Anmeldung ergänzt: Schülerinnen und Schüler treten mit selbst gewähltem Spitznamen und Passwort bei, ohne E-Mail-Adresse. Das Konto wird mit der Klasse gelöscht.' },
  { date: 'Oktober 2026', change: 'Brevo entfernt. E-Mails an Lehrpersonen gehen per SMTP über Infomaniak in der Schweiz, ohne Öffnungs- oder Klick-Tracking. Produkt-Updates für neue Lehrpersonen nur mit Einwilligung; bestehende können sich jederzeit abmelden. Besucherinnen und Besucher ohne Konto können Produkt-Updates mit ihrer E-Mail-Adresse abonnieren (mit Bestätigung per Mail).' },
  { date: 'Dezember 2026', change: 'Dateispeicher und Sicherungen auf den neuen Object Storage von Infomaniak umgezogen. Die verschlüsselten Sicherungen liegen neu in einem zweiten Rechenzentrum in Genf statt in Winterthur, weiterhin in einem anderen Gebäude als der Server.' },
]

const h2 = 'text-xl font-semibold mt-6 mb-2'
const h3 = 'text-lg font-medium mt-4 mb-1'

export default function DatenschutzPage() {
  return (
    <div lang="de" className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-6 py-16">
        <Link
          href="/"
          className="text-sm text-muted-foreground hover:text-foreground mb-8 inline-block"
        >
          &larr; Zurück
        </Link>

        <h1 className="text-3xl font-bold mb-2">Datenschutzerklärung</h1>
        <p className="text-muted-foreground mb-8">Eduskript — Luz Media GmbH</p>

        <div className="prose prose-neutral dark:prose-invert space-y-6 [&_p]:mt-4">
          <section className="rounded-lg border bg-muted/40 p-4 not-prose text-sm space-y-2">
            <p className="font-semibold">Das Wichtigste in Kürze</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                Schülerinnen und Schüler sind <strong>pseudonym</strong>: Ihre
                E-Mail-Adresse wird nie gespeichert. Die Zuordnung zu echten
                E-Mail-Adressen liegt nur im Browser der Lehrperson.
              </li>
              <li>
                Datenbank, Dateien und verschlüsselte Sicherungen liegen in der{' '}
                <strong>Schweiz</strong>.
              </li>
              <li>
                Lösungen von Schülerinnen und Schülern wertet ein
                KI-Sprachmodell aus, das Infomaniak{' '}
                <strong>in der Schweiz</strong> betreibt. Es erhält keine Namen,
                Pseudonyme, E-Mail-Adressen oder Konto-IDs, speichert nichts und
                wird damit nicht trainiert.
              </li>
              <li>Kein Tracking, keine Analyse-Dienste, keine Werbung.</li>
              <li>
                Für Schulen gibt es eine{' '}
                <Link href="#schulen" className="underline">
                  Vorlage für einen Auftragsbearbeitungsvertrag
                </Link>
                .
              </li>
            </ul>
          </section>

          <section>
            <h2 className={h2}>1. Verantwortliche Stelle</h2>
            <p>
              Luz Media GmbH, Untere Vogelsangstrasse 11, 8400 Winterthur,
              Schweiz, UID CHE-261.508.926 (weitere Angaben im{' '}
              <Link href="/impressum" className="underline">
                Impressum
              </Link>
              ). Kontakt für Datenschutzfragen:{' '}
              <a href="mailto:kontakt@luzmedia.ch" className="underline">
                kontakt@luzmedia.ch
              </a>
              .
            </p>
            <p>
              Für Konten von Lehrpersonen ist die Luz Media GmbH
              Verantwortliche. Setzt eine Schule oder eine Lehrperson Eduskript
              mit Schülerinnen und Schülern ein (Klassen, Prüfungen,
              KI-Feedback), bearbeitet die Luz Media GmbH deren Daten im
              Auftrag der Schule. Verantwortlich für diese Bearbeitung ist die
              Schule.
            </p>
            <p>
              Massgebend ist das Schweizer Datenschutzgesetz (DSG) bzw. für
              öffentliche Schulen das kantonale Datenschutzrecht.
            </p>
          </section>

          <section>
            <h2 className={h2}>2. Welche Daten wir bearbeiten</h2>

            <h3 className={h3}>Lehrpersonen</h3>
            <ul className="list-disc pl-6 space-y-1">
              <li>Name, E-Mail-Adresse, optionale Profilangaben (Titel, Bio)</li>
              <li>Passwort als bcrypt-Hash (nur bei Anmeldung mit E-Mail und Passwort)</li>
              <li>Erstellte Inhalte (Skripts, Seiten, Dateien) und Einstellungen</li>
              <li>Abo-Status. Kartendaten liegen nur bei Payrexx, nicht bei uns.</li>
              <li>
                Ob du Produkt-Updates per E-Mail erhältst, und wann du
                eingewilligt hast (für Registrierungen seit dem 30. Oktober
                2026 standardmässig aus)
              </li>
            </ul>

            <h3 className={h3}>Produkt-Updates ohne Konto</h3>
            <p>
              Auf manchen Seiten kann man Produkt-Updates auch ohne Konto
              abonnieren. Dafür speichern wir die E-Mail-Adresse, die Sprache
              der Seite, auf der du dich angemeldet hast, sowie den Zeitpunkt
              der Anmeldung und der Bestätigung. Updates erhältst du erst,
              nachdem du die Anmeldung über den Link in der Bestätigungsmail
              bestätigt hast. Gehört die Adresse zu einem Lehrpersonen-Konto,
              wird stattdessen dort die Einwilligung gespeichert.
            </p>

            <h3 className={h3}>Schülerinnen und Schüler</h3>
            <ul className="list-disc pl-6 space-y-1">
              <li>
                Ein Pseudonym: ein nicht umkehrbarer HMAC-Wert, berechnet aus
                der E-Mail-Adresse, die der Anmeldedienst der Schule übermittelt
                oder die du bei der Anmeldung per E-Mail-Code eingibst.
                Die E-Mail-Adresse selbst wird <strong>nicht gespeichert</strong>.
              </li>
              <li>Ein zufällig erzeugter oder selbst gewählter Spitzname</li>
              <li>Bei Anmeldung über einen Anmeldedienst (z.B. Microsoft): dessen Kennung, um wiederkehrende Anmeldungen zu erkennen</li>
              <li>Klassenzugehörigkeit</li>
              <li>
                Arbeitsdaten: Antworten, Code, Quiz-Ergebnisse, Fortschritt,
                Annotationen und Zeichnungen, Prüfungsantworten, Punkte und
                Rückmeldungen (auch solche der KI)
              </li>
            </ul>
            <p>
              Eine Lehrperson kann eine Schülerin oder einen Schüler einer
              Klassenliste zuordnen, indem sie die E-Mail-Adresse eingibt:
              Daraus entsteht dasselbe Pseudonym. Die Liste der eingegebenen
              E-Mail-Adressen speichert nur der Browser der Lehrperson, nicht
              der Server. Schülerinnen und
              Schüler können einer Klasse ausserdem freiwillig erlauben, dass
              die Lehrperson sie identifiziert.
            </p>
            <p className="mt-2">
              Für die Anmeldung per E-Mail-Code und für Klasseneinladungen
              senden wir eine E-Mail an die eingegebene Adresse. Die Adresse
              verwenden wir dafür nur während dieser Anfrage im
              Arbeitsspeicher; gespeichert werden nur das Pseudonym und der
              Code bzw. Einladungslink (als Hash), die nach Gebrauch oder
              spätestens nach 10 Minuten (Code) bzw. 14 Tagen (Einladung)
              gelöscht werden. Wer in einer Einladung «Keine Einladungen mehr»
              wählt, wird mit dem Pseudonym auf eine Sperrliste gesetzt.
            </p>
            <p className="mt-2">
              <strong>Nickname-Anmeldung:</strong> In Klassen, in denen die
              Lehrperson sie einschaltet, treten Schülerinnen und Schüler ohne
              E-Mail-Adresse bei: mit einem selbst gewählten Spitznamen und
              einem Passwort. Gespeichert werden der Spitzname, das Passwort
              als Hash (bcrypt) und die Arbeitsdaten; es gibt keine E-Mail-Adresse
              und keine Kennung eines Anmeldedienstes. Wir empfehlen, keinen
              echten Namen als Spitznamen zu wählen. Ein solches Konto gehört
              zu genau einer Klasse: Löscht die Lehrperson die Klasse oder
              entfernt sie die Schülerin oder den Schüler, wird das Konto mit
              allen Arbeitsdaten gelöscht. Ist die Klasse archiviert, ist keine
              Anmeldung mehr möglich.
            </p>

            <h3 className={h3}>Technische Daten</h3>
            <p>
              IP-Adressen verwenden wir kurzzeitig im Arbeitsspeicher, um
              Missbrauch zu begrenzen (Rate-Limiting). In Server-Protokollen
              speichern wir sie nicht: Der Server führt keine
              Zugriffsprotokolle und entfernt IP-Adressen aus Fehlermeldungen,
              bevor sie geschrieben werden. Einzige Ausnahme ist der Import von
              Dokumenten ohne Konto: Dafür speichern wir einen mit einem
              geheimen Schlüssel gebildeten Hash der IP-Adresse, um die Zahl
              der Importe pro Anschluss
              zu begrenzen. Er wird mit dem Import nach 7 Tagen gelöscht, oder
              sofort, wenn eine Lehrperson den Import übernimmt.
            </p>
            <p className="mt-2">
              Für Besuche auf eduskript.org zählen wir anonym, über welchen
              Link sie kamen: Kampagnen-Kürzel im Link (z.B.{' '}
              <code>?ref=…</code> oder <code>utm_…</code>) und die Domain der
              verweisenden Seite, nie deren vollständige Adresse. Gespeichert
              wird nur eine Summe pro Tag, ohne IP-Adresse, Cookie oder
              Kennung. Erstellst du ein Konto, merkt sich dein Browser diese
              Herkunft bis dahin lokal (höchstens 30 Tage), und sie wird einmal
              mit dem neuen Konto gespeichert.
            </p>
          </section>

          <section>
            <h2 className={h2}>3. Zweck</h2>
            <p>
              Wir bearbeiten Personendaten ausschliesslich, um die Plattform zu
              betreiben und Zahlungen abzuwickeln, sowie um dir Produkt-Updates
              per E-Mail zu senden: wenn du eingewilligt hast oder dich vor dem
              30. Oktober 2026 registriert hast. Jede dieser
              E-Mails enthält einen Link zum Abmelden; abmelden kannst du
              dich auch in den Kontoeinstellungen. Ohne Konto erhältst du
              Produkt-Updates nur, wenn du sie abonniert und bestätigt hast. Wir verkaufen keine Daten,
              bilden keine Profile, zeigen keine Werbung und verwenden keine
              Inhalte zum Training von KI-Modellen.
            </p>
          </section>

          <section>
            <h2 className={h2}>4. KI-Funktionen</h2>
            <p>
              Eduskript setzt KI für drei Dinge ein: Feedback an Schülerinnen
              und Schüler auf handschriftliche oder gezeichnete Lösungen,
              KI-gestützte Bewertung von Prüfungsantworten nach einem
              Bewertungsraster der Lehrperson und Unterstützung der Lehrperson
              beim Erstellen von Inhalten. KI-Feedback ist nur dort aktiv, wo
              die Lehrperson es in eine Aufgabe einbaut. Die KI schlägt nur
              Punkte und Rückmeldungen vor; über die Bewertung entscheidet die
              Lehrperson.
            </p>

            <h3 className={h3}>Was übermittelt wird</h3>
            <p>
              Die Anfragen gehen vom Server von Eduskript aus, nicht vom Gerät
              der Schülerin oder des Schülers. Übermittelt werden nur:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>der Aufgabentext der Lehrperson,</li>
              <li>die Lösung (Bild der Handschrift bzw. Antworttext oder Code),</li>
              <li>ggf. die Musterlösung und das Bewertungsraster der Lehrperson.</li>
            </ul>
            <p>
              <strong>Nicht</strong> übermittelt werden Namen, Spitznamen,
              Pseudonyme, E-Mail-Adressen, Konto-IDs, Klassenbezeichnungen oder
              IP-Adressen der Schülerinnen und Schüler. Bilder der Handschrift
              werden aus den Stiftstrichen neu gezeichnet; Fotos werden neu
              kodiert, dabei fallen Metadaten wie Standort oder Kameramodell
              weg. Für den KI-Dienst ist eine Anfrage damit keiner Person
              zuordenbar.
            </p>
            <p>
              Einschränkung: Schreibt eine Schülerin oder ein Schüler den
              eigenen Namen in die Lösung selbst (z. B. auf das fotografierte
              Blatt oder in einen Code-Kommentar), geht dieser mit. Wir weisen
              beim Beitritt zu einer Klasse darauf hin.
            </p>

            <h3 className={h3}>Kein Training, keine Speicherung</h3>
            <p>
              Anfragen mit Lösungen von Schülerinnen und Schülern
              (KI-Feedback, KI-Bewertung, Bewertungsraster) und Dokumente, die
              Lehrpersonen importieren, verarbeitet Infomaniak in seinen
              Rechenzentren in der Schweiz mit offenen Modellen. Infomaniak
              speichert die Inhalte nicht über die Verarbeitung hinaus und
              verwendet sie nicht zum Training. Der Code von Eduskript lässt
              für diese Anfragen keinen anderen Anbieter zu.
            </p>
            <p>
              Anfragen, mit denen Lehrpersonen ihre eigenen Inhalte bearbeiten
              (Chat, KI-Bearbeitung, Diagramme, Plugins), laufen über
              OpenRouter und gehen nur an Endpunkte ohne Datenspeicherung
              (Zero Data Retention), die Inhalte nicht zum Training verwenden.
            </p>
          </section>

          <section>
            <h2 id="unterauftragsbearbeiter" className={h2}>
              5. Unterauftragsbearbeiter und Standorte
            </h2>
            <p>
              Anwendung, Datenbank, Dateien und Sicherungen liegen in der
              Schweiz (Infomaniak). Neben einer kurzfristigen
              Datenbank-Sicherung auf dem Server selbst sichern wir Datenbank
              und Dateien verschlüsselt in einem anderen Rechenzentrum
              (einem zweiten Gebäude in Genf) als dem des Servers. Auch E-Mails an
              Lehrpersonen versenden wir über Infomaniak in der Schweiz, ohne
              Öffnungs- oder Klick-Tracking.
              Daten von Schülerinnen und Schülern verlassen die Schweiz nicht.
              Ausgenommen ist, was der Browser beim Öffnen eingebetteter
              Inhalte anderer Anbieter selbst abruft (siehe{' '}
              <a href="#eingebettete-inhalte">Eingebettete Inhalte</a>).
              In die USA gehen nur Inhalte der Lehrpersonen: KI-Anfragen zum
              Bearbeiten eigener Inhalte (siehe Abschnitt 4).
            </p>
            <div className="not-prose overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-2 pr-3 font-semibold">Anbieter</th>
                    <th className="py-2 pr-3 font-semibold">Zweck</th>
                    <th className="py-2 pr-3 font-semibold">Standort</th>
                    <th className="py-2 font-semibold">Schülerdaten</th>
                  </tr>
                </thead>
                <tbody>
                  {SUBPROCESSORS.map((s) => (
                    <tr key={s.name} className="border-b align-top">
                      <td className="py-2 pr-3">{s.name}</td>
                      <td className="py-2 pr-3">{s.purpose}</td>
                      <td className="py-2 pr-3">{s.location}</td>
                      <td className="py-2">{s.studentData}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Die Anmeldung über Microsoft findet bei Microsoft statt
              und nur, wenn man diesen Weg wählt.
            </p>

            <h3 id="eingebettete-inhalte" className={h3}>Eingebettete Inhalte</h3>
            <p>
              Lehrpersonen können Inhalte anderer Anbieter in ihre Seiten
              einbetten, etwa Videos (YouTube), Simulationen (PhET),
              GeoGebra-Applets, Plugins, die Bibliotheken von öffentlichen
              Servern laden, oder Python-Programme, die Daten aus dem Internet
              abrufen. Das funktioniert wie überall im Web: Öffnet jemand eine
              solche Seite, lädt der Browser diesen Inhalt direkt beim
              jeweiligen Anbieter. Dieser erhält dabei die IP-Adresse und
              technische Angaben zum Browser und kann eigene Cookies oder
              Statistikdienste einsetzen; es gelten seine
              Datenschutzbestimmungen.
            </p>
            <p>
              Namen, Klassen oder Antworten übermittelt Eduskript nicht.
              Arbeiten Schülerinnen und Schüler in einem eingebetteten Werkzeug
              wie GeoGebra, läuft dessen Programmcode im Browser; Eduskript
              speichert den Arbeitsstand auf seinen eigenen Servern, kann aber
              nicht ausschliessen, dass der Code des Anbieters selbst Daten
              sendet. Alle eigenen Bestandteile von Eduskript, wie Schriften,
              Formeln und Python, kommen von unseren Servern in der Schweiz.
              Wer keine externen Inhalte möchte, bettet keine ein.
            </p>
            <p className="text-sm text-muted-foreground">
              Änderungen dieser Liste:{' '}
              {CHANGELOG.map((c) => `${c.date}: ${c.change}`).join(' · ')}
            </p>
          </section>

          <section>
            <h2 className={h2}>6. Cookies und lokale Speicherung</h2>
            <p>
              Eduskript setzt ein Anmelde-Cookie (Sitzung) und kurzzeitig ein
              Cookie, das sich während der Anmeldung die gewählte Rolle merkt.
              Einstellungen wie Farbschema oder Fortschritt ohne Anmeldung
              speichert der Browser lokal, ebenso bis zur Registrierung die
              Herkunft deines ersten Besuchs (siehe oben). Es gibt keine
              Tracking- oder Werbe-Cookies.
            </p>
          </section>

          <section>
            <h2 className={h2}>7. Aufbewahrung und Löschung</h2>
            <ul className="list-disc pl-6 space-y-1">
              <li>
                Konten und ihre Daten bleiben gespeichert, bis sie gelöscht
                werden. Konten lassen sich in den Einstellungen selbst löschen
                oder auf Anfrage.
              </li>
              <li>
                Abonnements von Produkt-Updates ohne Konto werden beim
                Abmelden gelöscht, unbestätigte nach 7 Tagen.
              </li>
              <li>
                Löscht eine Schülerin oder ein Schüler das Konto, werden auch
                Antworten, Zeichnungen und abgegebene Prüfungen gelöscht; die
                Lehrperson sieht sie danach nicht mehr.
              </li>
              <li>
                Gelöschte Daten bleiben noch eine Zeit lang in den Sicherungen
                und verschwinden dann auch dort: in der Datenbank-Sicherung auf
                dem Server nach rund 14 Tagen, in den verschlüsselten
                Datenbank-Sicherungen im zweiten Rechenzentrum nach höchstens 6 Monaten.
                Dateien (hochgeladene Dateien, Bilder, Videos) sichern wir jede
                Nacht verschlüsselt im zweiten Rechenzentrum; gelöschte Dateien bleiben
                dort höchstens 30 Tage.
              </li>
              <li>
                Server-Protokolle enthalten keine Inhalte von Schülerinnen und
                Schülern. Für die Fehlersuche kann das Protokollieren von
                Inhalten gezielt und vorübergehend für einzelne Funktionen
                eingeschaltet werden; standardmässig ist es aus.
              </li>
            </ul>
          </section>

          <section>
            <h2 className={h2}>8. Deine Rechte</h2>
            <p>
              Du kannst Auskunft über deine Daten verlangen und sie berichtigen
              oder löschen lassen und eine Kopie deiner Daten in einem
              maschinenlesbaren Format (JSON) erhalten. Export und Löschung
              findest du in den Einstellungen deines Kontos. Anfragen an{' '}
              <a href="mailto:kontakt@luzmedia.ch" className="underline">
                kontakt@luzmedia.ch
              </a>
              . Betreffen sie Daten, die wir im Auftrag einer Schule
              bearbeiten, leiten wir sie an die Schule weiter.
            </p>
          </section>

          <section>
            <h2 id="schulen" className={h2}>
              9. Für Schulen
            </h2>
            <p>
              Schulen, die Eduskript mit Schülerinnen und Schülern einsetzen,
              schliessen mit uns einen Auftragsbearbeitungsvertrag ab. Wir
              unterzeichnen unsere Vorlage oder das Muster Ihres Kantons.
              Vorlage, Übersicht für Schulleitung und ICT sowie technische
              Details stehen im{' '}
              <Link href="/c/organisation/fuer-schulleitung-und-ict" className="underline">
                Benutzerhandbuch
              </Link>
              .
            </p>
          </section>

          <section>
            <h2 className={h2}>10. Änderungen</h2>
            <p>
              Wir passen diese Erklärung an, wenn sich die Plattform oder die
              Anbieter ändern. Das Datum der aktuellen Fassung steht unten und
              in der Fusszeile jeder Seite.
            </p>
          </section>
        </div>

        <LegalFooter />
      </div>
    </div>
  )
}
