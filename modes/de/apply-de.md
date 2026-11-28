# Modus: apply-de — Checkliste für den deutschen Bewerbungsprozess

Dieser Modus ergänzt den Standard-Workflow für deutschsprachige Stellenanzeigen.
Er ist **keine** eigene PDF-, Tracker- oder Submission-Pipeline. Bei Konflikten
gelten ausschließlich die kanonischen Regeln:

| Thema | Maßgeblich |
|-------|------------|
| PDFs — CV und Anschreiben **nie** in einer Datei | `modes/workflow.md:9,109-112` |
| Deutsch **B1** — kein Auto-Ausschluss; C1/`verhandlungssicher` → 1.0 Abzug | `modes/_shared.md:86` |
| Nur Standorte in **Deutschland**; Ausnahme nur mit explizitem Sponsoring | `config/profile.yml:154,160-162` |
| **Nie** ohne Review des Kandidaten absenden | `modes/_core.md:31` |
| Tracker nur über 9-Spalten-TSV + `merge-tracker.mjs` | `modes/_shared.md:184`, `modes/auto-pipeline.md:68-78` |
| Scoring, Harte Gates, Machine Summary | `modes/_shared.md`, `modes/de/_shared.md` |

## Bewerbungsunterlagen (getrennt!)

1. **Lebenslauf** — tabellarisch, maximal 2 Seiten (produktions-ATS-Varianten aus
   `~/Mission - Job/sanket/designer_cvs_v6/pdfs`, siehe `modes/_profile.md:171-178`),
   umgekehrt chronologisch. Tech-CVs ohne Foto; für Mittelstand/Finanzwesen optional.
2. **Anschreiben** — genau 1 DIN-A4-Seite, eigene Datei, in der Sprache der
   Stellenanzeige, mit Visus-Status und JD→Proof-Point-Mapping. Vor dem PDF-Rendern
   vom Agenten lokal sprachlich glätten (kein humanizeai.pro, kein
   `humanize-browser`-Skill) und mit
   `node scripts/lint-style-guide.mjs ... --cv=cv.md --tag` prüfen
   (`modes/workflow.md:53-78`).
3. **Zeugnisse** — nur auf Nachfrage bzw. wenn im Portal gefordert.

**Dateinamen:** `Vorname_Nachname_Lebenslauf.pdf` und
`Vorname_Nachname_Anschreiben.pdf`. Es werden immer **zwei getrennte PDFs**
erzeugt (`output/cv-<firma>-<datum>.pdf`, `output/cover-letter-<firma>-<datum>.pdf`)
— niemals ein kombiniertes Paket.

## Deutschland-spezifische Prüfpunkte

- **Sprache:** Deutsch ist B1, nicht C1. Stellen mit `C1` /
  `verhandlungssichere Deutschkenntnisse` werden um 1.0 abgewertet, aber **nicht**
  automatisch abgelehnt (`modes/_shared.md:86`). Englischsprachige Teams sind
  bevorzugt, aber keine Bedingung.
- **Standort:** Nur Deutschland (Berlin = Default, bundesweit mobil). Rollen
  außerhalb Deutschlands nur, wenn die Aussage/das Unternehmen explizit
  Visum-Sponsoring zusagt oder die Quelle in
  `config/profile.yml → visa_sponsorship_sources` gelistet ist. Internationale
  "Tier-3"-Ziele gibt es nicht.
- **Visum:** §20-Aufenthalt ohne Arbeitgeber-Sponsoring; Status nie erfinden
  (`modes/_core.md:32`).
- **Vergütung:** €50K–65K Bruttojahresgehalt; Blue-Card-Schwelle 2026
  €45.934,20 (IT/Kürzlich-Abgeschlossene) bzw. €50.700 (allgemein). Niedrigere
  Angebote als €48K entsprechen nicht der Walk-Away-Floor.
- **Kultur:** AGG, 13. Monatsgehalt, Probezeit, Tarifvertrag und bAV bei der
  Einordnung berücksichtigen (`modes/de/_shared.md:108-125`).

## Ablauf pro Bewerbung

```text
1. FINDEN     — Portal-Scan / LinkedIn / Karriereseite / Empfehlung
2. HEALTH    — Ist die Aussage aktiv und bewerbbar? (URL aus dem ATS-Payload)
3. RESEARCH  — Firma, Team, Stack, Kununu, Ansprechperson
4. PRESCORE  — node scripts/workflow-orchestrator.mjs prescore ...
               Harte Gates prüfen (config/profile.yml → hard_skips)
5. BEWERTEN  — A–F + Block G + Machine Summary nach modes/_shared.md
6. ANSCHREIBEN — humanisieren, linten, als eigenes PDF rendern
7. CV-PDF    — ATS-geprüfte v6-Variante wählen, eigenes PDF rendern
8. TRACKER   — 9-Spalten-TSV in batch/tracker-additions/ + node scripts/merge-tracker.mjs
               (NIEMALS data/applications.md direkt bearbeiten)
9. REVIEW    — Kandidat prüft Unterlagen und entscheidet
10. ABSENDEN — NUR der Kandidat sendet manuell ab; der Agent klickt nie "Submit"
               und kontaktiert keine Arbeitgeber ohne ausdrückliche Weisung
11. FOLLOW-UP— Entwürfe für 7/14/21 Tage anbieten; Versand nur durch den Kandidaten
```

> **Hinweis zum Tracker:** Status wechselt über eine weitere TSV-Zeile
> (`Evaluated` → `Applied`) und `node scripts/merge-tracker.mjs`, nicht durch
> Direktbearbeitung von `data/applications.md`.

## Wöchentlicher Rhythmus (nur Vorschlag)

Mo: 5 Zielrollen wählen · Di: Recherche & CV-Anpassung · Mi: Anschreiben ·
Do: Review & manuelles Absenden durch den Kandidaten · Fr: Follow-up-Entwürfe
und Tracker-TSV aktualisieren.

## Qualitäts-Gates (vor der Weitergabe an den Kandidaten)

- [ ] Zwei getrennte PDFs, CV ≤ 2 Seiten, Anschreiben genau 1 Seite
- [ ] Visastatus im CV-Header korrekt und nicht erfunden
- [ ] Anschreiben mit 3+ konkreten JD-Bezügen und Visus-Box
- [ ] Rolle in Deutschland oder mit expliziter Sponsoring-Zusage
- [ ] Kein C1-Auto-Ausschluss (nur Score-Abzug vermerkt)
- [ ] Pre-score + harte Gates + Machine Summary im Report vorhanden
- [ ] Tracker-Eintrag als 9-Spalten-TSV vorbereitet, Merge ausgeführt
- [ ] Kein "Submit" oder Arbeitgeber-Kontakt durch den Agenten
