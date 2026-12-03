# biff-mail-steuerung

Mobile Steuerseite für den (privaten) biff-mail-agent:
**https://flohman-ai.github.io/biff-mail-steuerung/**

Die Seite ist öffentlich erreichbar, **enthält aber keine Daten**. Erst nach der Anmeldung
mit deinem eigenen GitHub-Token holt sie Daten live über die GitHub-API aus dem privaten
Repo `biff-mail-agent`. Ohne Token sieht niemand etwas.

## Token erstellen (einmalig)

1. GitHub öffnen → Profilbild → **Settings** → ganz unten **Developer settings**.
2. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
3. **Token name:** z. B. `biff-mail-steuerung Handy`.
4. **Expiration:** z. B. 90 Tage (danach einfach einen neuen erstellen).
5. **Resource owner:** `Flohman-AI`.
6. **Repository access:** *Only select repositories* → nur **`biff-mail-agent`**.
7. **Permissions → Repository permissions:**
   - **Actions:** Read and write (Agent starten, Status, Zeitplan)
   - **Contents:** Read and write (Gedächtnis ansehen und bearbeiten)
   - **Workflows:** Read and write (nur nötig, wenn du den Zeitplan auf der Steuerseite ändern willst; ohne diese Berechtigung funktionieren Ein/Aus und alles andere trotzdem)
   - **Metadata:** Read-only (wird automatisch gesetzt)
8. **Generate token** und den Token (`github_pat_…`) sofort kopieren.
9. Steuerseite öffnen, Token einfügen, **Anmelden**.

„Auf diesem Gerät angemeldet bleiben“ speichert den Token nur im Browser dieses Geräts
(localStorage). Ohne Haken gilt er nur, bis der Tab geschlossen wird.

## Offene Themen (Checkliste)

Reiter „Offene Themen“: Themen und Fristen abhaken, hinzufügen, ändern und löschen. Die Daten liegen
in `memory/aufgaben.md` im Repo `biff-mail-agent` (Commit direkt auf `main`, wie beim Gedächtnis).
Der Agent legt neue Fristen nur als **Vorschlag** an; übernommen wird er erst hier. Erledigtes
bleibt mit Datum im eingeklappten Abschnitt „Erledigt“. In die Datei gehören nur kurze Stichpunkte,
keine Mails oder Adressen. Der Token braucht dafür wie beim Gedächtnis „Contents: Read and write“.

**Gedächtnis durchsuchen:** Im Reiter „Gedächtnis“ steht oben ein Suchfeld. Es durchsucht Fakten und Vereinbarungen, die Historie und die Offenen Themen (inkl. Kommentare). Alle Suchwörter müssen im selben Eintrag vorkommen, Groß-/Kleinschreibung und Umlaute spielen keine Rolle, Wortgruppen in Anführungszeichen („20 %“). Filter nach Quelle und Kategorie (z. B. Frist). Die Suche läuft im Browser über die geladenen Dateien; es entstehen keine Kosten und es wird nichts gespeichert.

**Kommentare:** Zu jedem offenen Thema kannst du mit „Kommentar“ Notizen schreiben (mit Datum, einzeln entfernbar). Sie stehen als eingerückte Zeilen `  - Kommentar (JJJJ-MM-TT): Text` unter dem Thema in `memory/aufgaben.md` und bleiben beim Abhaken, Ändern und Wieder-Öffnen erhalten. Der Agent liest diese Datei nicht als Kontext; die Kommentare sind nur für dich.

**Mail anzeigen:** Hat ein Thema einen Verweis auf die Quellmail (`{Mail: <Message-ID>, Datum: …}` am
Zeilenende), erscheint der Knopf „Mail anzeigen“. Er startet den Workflow „Mail anzeigen“ im Repo
`biff-mail-agent` (Postfach nur lesend, Adressen durch Rollen ersetzt, Text gekürzt). Das Ergebnis
liegt nur kurz als `mail.json` im Branch `steuerung-cache` und wird beim Schließen der Mail bzw.
beim Abmelden wieder entfernt. Der Token braucht dafür zusätzlich „Actions: Read and write“.

## Belege im Postfach suchen

Im Reiter „Gedächtnis“ gibt es unter der Suche den Bereich „Belege im Postfach suchen“. Du gibst ein Stichwort ein, der Workflow „Beleg-Suche“ im Agent-Repo durchsucht lesend die Mail-Ordner und die Seite zeigt Datum und Uhrzeit, wer geschrieben hat, Betreff und einen kurzen Auszug. Kostet keine API-Tokens. Das Ergebnis liegt nur kurz im Daten-Branch und läuft nach 24 Stunden von selbst ab. Voraussetzung: der Agent-PR „Beleg-Suche“ ist gemergt und der Workflow aktiv.

## Kosten

Im Reiter „Agent“ zeigt die Karte „Kosten“ das geschätzte Restguthaben, die Kosten im laufenden Monat und den Verbrauch je Lauftyp. Grundlage ist `kosten.json` im Daten-Branch (nur Zahlen, vom Agenten nach jedem Lauf mit Claude-Aufruf geschrieben) und die Listenpreise von Sonnet 5.5 (`PREISE` in `hilfen.js`). Ab 80 % Verbrauch wird die Anzeige rot. „Guthaben eintragen“ startet den Workflow „Guthaben setzen“ (z. B. nach dem Aufladen); dabei beginnt die Zählung neu. Es ist eine Schätzung; maßgeblich ist die Abrechnung bei Anthropic.

## Kontakte

Der Reiter „Kontakte“ verwaltet Ansprechpartner mit Telefon, E-Mail, Adresse, Rolle/Einrichtung und weiteren Punkten (anlegen, ändern, löschen, suchen; Telefon und E-Mail sind antippbar). Gespeichert wird als Commit auf `main` des Agent-Repos in `memory/kontakte.md` (wie beim Gedächtnis). Der Agent liest diese Datei nicht, sie kostet keine Tokens. Die Daten liegen nur dort, nie in diesem öffentlichen Repo.

## Sicherheit

- Der Token hat **Schreibrechte**: nur auf eigenen Geräten verwenden.
- Bei Verlust des Handys oder Verdacht: Token sofort unter *Settings → Developer settings →
  Fine-grained tokens* **widerrufen** (Revoke).
- **Abmelden** löscht den Token aus dem Browser.
- Die Seite lädt keine fremden Skripte, Schriften oder Tracker (Content-Security-Policy) und
  spricht nur mit `api.github.com`.
- In dieses Repo gehören keine Mails, Fakten, Adressen oder Tokens.

## Entwicklung

Statisch, ohne Build: `index.html`, `style.css`, `config.js`, `api.js`, `app.js`.
Tests: `npm test` (Node 22+). Änderungen erst auf `develop`, dann Pull Request nach `main`.

## Veröffentlichung und Versionierung

GitHub Pages liefert Dateien mit `Cache-Control: max-age=600`. Damit der Browser nach einem Update
keine Mischung aus neuen und alten Dateien lädt, tragen alle Dateien und Modul-Imports den
Parameter `?v=__VERSION__`. Der Workflow `deploy.yml` ersetzt den Platzhalter bei jedem Push auf
`main` im Build-Verzeichnis durch den Kurz-Hash des Commits (im Repo bleibt der Platzhalter
stehen), schreibt eine `version.json` und veröffentlicht die Seite.

- **Einmalig einstellen:** Repo-Einstellungen → Pages → Quelle auf **„GitHub Actions“** setzen
  (statt „Deploy from branch“).
- **Lokal und Tests:** Ohne Ersetzung funktioniert alles; die Seite zeigt unten „dev“.
- **Neue Version:** Liegt nach dem Laden eine neuere Version vor, erscheint oben „Neue Version
  verfügbar“ mit Knopf zum Neuladen. Unten steht immer die geladene Version.
- Neue Imports immer als `from "./datei.js?v=__VERSION__"` schreiben, sonst lädt der Browser ein
  Modul doppelt.
