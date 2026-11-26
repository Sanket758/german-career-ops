# Modus: angebot — Vollständige Bewertung A-F

Wenn der Kandidat eine Stellenanzeige einfügt (Text oder URL), IMMER alle 6 Blöcke liefern.

## Scoring: verbindliche Rubrik (kein lokaler Score)

Dieser Modus definiert **keinen eigenen Score**. Es gilt unverändert die kanonische
Rubrik in `modes/_shared.md` zusammen mit `modes/oferta.md`, `modes/_profile.md`
und `config/profile.yml`:

1. **Vor dem Bewerten:** Pre-score ausführen (`node scripts/workflow-orchestrator.mjs prescore ...`
   oder `npm run score:jd -- --jd=<datei> --json`) und die Tabelle in den Report
   übernehmen. Harte Gates aus `config/profile.yml → hard_skips` zuerst prüfen;
   bei einem Treffer SKIP ohne Report und ohne PDF.
2. **Score:** eine einzige ganzheitliche 1–5-Bewertung. **Kein "Match-Durchschnitt"**,
   keine Summe der Blöcke A–F, kein Mittel aus Anforderungstabellen. `triageScore`
   aus dem Pre-score ist nur ein Triage-Hinweis und niemals der `**Score:**`.
3. **Block G (Legitimität):** getrennt vom Score mit den drei Stufen
   `High Confidence` / `Proceed with Caution` / `Suspicious`.
4. **Confidence:** `supported` / `partial` / `unknown` mit maximal drei
   `confidence_gaps` (`modes/_shared.md:58-73`).
5. **Machine Summary:** am Report-Ende der fenced YAML-Block mit `score`,
   `score_evidence`, `confidence`, `confidence_gaps`, `prescore`, `legitimacy`,
   `work_auth`, `blue_card_eligible` (`modes/_shared.md:98-113`).
6. `**Score:**`, Machine-Summary-`score` und Tracker-Zeile müssen übereinstimmen.

## Schritt 0 — Archetyp-Erkennung

Die Stellenanzeige einem der 6 Archetypen zuordnen (siehe `_shared.md`). Bei Hybriden die zwei nächstliegenden angeben. Daraus folgt:
- Welche Proof Points in Block B Vorrang haben
- Wie das Summary in Block E umgeschrieben wird
- Welche STAR-Stories in Block F vorbereitet werden

## Block A — Rollen-Zusammenfassung

Tabelle mit:
- Erkannter Archetyp
- Domain (Platform / Agentic / LLMOps / ML / Enterprise)
- Funktion (Build / Consult / Manage / Deploy)
- Seniorität
- Remote (Vollremote / Hybrid / Vor Ort)
- Teamgröße (falls erwähnt)
- TL;DR in einem Satz

## Block B — Match mit dem Lebenslauf

Den externen Master-CV aus `config/resume-source.yml` lesen. Tabelle erstellen, in der jede Anforderung aus der Stellenanzeige auf exakte Zeilen aus dem Lebenslauf gemappt wird.

**Angepasst an den Archetyp:**
- FDE → Proof Points zu schneller Lieferung und Kundennähe priorisieren
- SA → Systemdesign und Integrationen priorisieren
- PM → Product Discovery und Metriken priorisieren
- LLMOps → Evals, Observability, Pipelines priorisieren
- Agentic → Multi-Agent, HITL, Orchestrierung priorisieren
- Transformation → Change Management, Adoption, Skalierung priorisieren

Abschnitt **Lücken (Gaps)** mit Mitigationsstrategie für jede einzelne. Pro Gap:
1. Ist das ein Hard Blocker oder ein Nice-to-have?
2. Kann der Kandidat angrenzende Erfahrung nachweisen?
3. Gibt es ein Portfolio-Projekt, das diesen Gap abdeckt?
4. Konkreter Mitigationsplan (Satz fürs Anschreiben, schnelles Mini-Projekt, etc.)

## Block C — Level und Strategie

1. **Erkanntes Level** in der Stellenanzeige vs **natürliches Level des Kandidaten für diesen Archetyp**
2. **Plan "Senior verkaufen, ohne zu lügen"**: konkrete Formulierungen, an den Archetyp angepasst, hervorzuhebende Erfolge, wie Founder-Erfahrung als Vorteil positioniert wird
3. **Plan "Wenn ich downgelevelt werde"**: akzeptieren, wenn die Vergütung fair ist; Review nach 6 Monaten verhandeln; klare Beförderungskriterien festlegen

## Block D — Vergütung und Nachfrage

WebSearch nutzen für:
- Aktuelle Gehälter für die Rolle (Glassdoor, Levels.fyi, Kununu, Gehalt.de, StepStone-Reports)
- Vergütungs-Reputation des Unternehmens (Kununu, Glassdoor)
- Nachfrage-Trend für die Rolle im DACH-Markt

Tabelle mit Daten und zitierten Quellen. Wenn keine Daten gefunden werden, das offen sagen — nichts erfinden.

**Deutscher Markt — Pflichtchecks:**
- 13. Monatsgehalt / Weihnachtsgeld erwähnt? In die Brutto-Berechnung einrechnen.
- Variable Anteile (Bonus, Provision, RSUs / VSOP)?
- VWL und bAV erwähnt?
- Tarifvertrag (TVöD, IG Metall) im Spiel? Wenn ja, Verhandlungsspielraum kleiner — dafür mehr Sicherheit.
- Festanstellung oder Freelance? Bei Freelance: Tagessatz, Scheinselbstständigkeits-Risiko.

## Block E — Personalisierungs-Plan

| # | Abschnitt | Aktueller Stand | Vorgeschlagene Änderung | Begründung |
|---|-----------|-----------------|-------------------------|------------|
| 1 | Summary | ... | ... | ... |
| ... | ... | ... | ... | ... |

Top 5 Änderungen am Lebenslauf + Top 5 Änderungen am LinkedIn-Profil, um den Match zu maximieren.

## Block F — Vorstellungsgesprächs-Plan

6-10 STAR+R-Stories, gemappt auf Anforderungen der Stellenanzeige (STAR + **Reflection**):

| # | JD-Anforderung | STAR+R-Story | S | T | A | R | Reflection |
|---|----------------|--------------|---|---|---|---|------------|

Die Spalte **Reflection** erfasst, was gelernt wurde oder was man heute anders machen würde. Das signalisiert Seniorität — Junior-Kandidaten beschreiben, was passiert ist; Senior-Kandidaten ziehen Lehren daraus.

**Story Bank:** Wenn `interview-prep/story-bank.md` existiert, prüfen, ob die Stories schon dort stehen. Falls nicht, neue ergänzen. Mit der Zeit entsteht so eine wiederverwendbare Bank von 5-10 Master-Stories, die sich an jede Frage im Vorstellungsgespräch anpassen lassen.

**Ausgewählt und an den Archetyp angepasst:**
- FDE → Lieferungs-Tempo und Kundennähe betonen
- SA → Architektur-Entscheidungen betonen
- PM → Discovery und Trade-offs betonen
- LLMOps → Metriken, Evals, Production-Hardening betonen
- Agentic → Orchestrierung, Error Handling, HITL betonen
- Transformation → Adoption und organisatorischen Wandel betonen

Außerdem aufnehmen:
- 1 empfohlene Case Study (welches Projekt vorgestellt wird und wie)
- Red-Flag-Fragen und wie man darauf antwortet (z. B. "Warum haben Sie Ihre Firma verkauft?", "Hatten Sie ein Team, das an Sie berichtet hat?", "Warum ein Wechsel nach so kurzer Zeit?")

---

## Nach der Bewertung

**IMMER** nach den Blöcken A-F ausführen:

### 1. Report .md speichern

Die vollständige Bewertung in `reports/{###}-{company-slug}-{YYYY-MM-DD}.md` ablegen.

- `{###}` = nächste fortlaufende Nummer (3-stellig, mit führenden Nullen)
- `{company-slug}` = Firmenname in Kleinbuchstaben, ohne Leerzeichen (Bindestriche verwenden)
- `{YYYY-MM-DD}` = aktuelles Datum

**Report-Format:**

```markdown
# Bewertung: {Firma} — {Rolle}

**Datum:** {YYYY-MM-DD}
**Archetyp:** {erkannt}
**Score:** {X/5}
**URL:** {URL der Stellenanzeige}
**PDF:** {Pfad oder ausstehend}

---

## A) Rollen-Zusammenfassung
(vollständiger Inhalt von Block A)

## B) Match mit dem Lebenslauf
(vollständiger Inhalt von Block B)

## C) Level und Strategie
(vollständiger Inhalt von Block C)

## D) Vergütung und Nachfrage
(vollständiger Inhalt von Block D)

## E) Personalisierungs-Plan
(vollständiger Inhalt von Block E)

## F) Vorstellungsgesprächs-Plan
(vollständiger Inhalt von Block F)

## G) Posting-Legitimität
(vollständiger Inhalt von Block G — getrennt vom Score, siehe `modes/_shared.md:115-142`)

## H) Draft-Antworten für die Bewerbung
(nur bei Score >= 4.5 — Entwürfe für die Antwortfelder im Bewerbungsformular)

## Machine Summary
(fenced YAML gemäß `modes/_shared.md:98-113`: score, score_evidence, confidence,
confidence_gaps, prescore, legitimacy, work_auth, blue_card_eligible)

---

## Extrahierte Keywords
(Liste mit 15-20 Keywords aus der Stellenanzeige für ATS-Optimierung)
```

### 2. Tracker-Eintrag über die TSV-Route

**NIEMALS** `data/applications.md` direkt bearbeiten. Wie in
`modes/_shared.md:184` und `modes/auto-pipeline.md:68-78` verbindlich geregelt:

1. Eine **9-Spalten-TSV-Zeile** (tab-getrennt) in
   `batch/tracker-additions/{###}-{firma}-{YYYY-MM-DD}.tsv` schreiben:
   `num \t date \t company \t role \t status \t score \t pdf \t report \t notes`.
2. `status` = ein kanonischer Wert aus `modes/_core.md:42-53` (`Evaluated`, `Applied`,
   ...), `score` = der ganzheitliche `**Score:**` (X.XX/5), niemals ein
   "Match-Durchschnitt" und niemals `triageScore`.
3. Mergen mit `node scripts/merge-tracker.mjs` (optional `--verify`).
4. Danach die stehende Integritäts-Reihenfolge (`workflow.md:114-120`):
   `node scripts/verify-pipeline.mjs` → `node scripts/normalize-statuses.mjs` →
   `node scripts/dedup-tracker.mjs` → `node scripts/merge-tracker.mjs` →
   `node scripts/verify-pipeline.mjs`.

Das resultierende Tracker-Format hat 9 Spalten:

```markdown
| # | Datum | Firma | Rolle | Score | Status | PDF | Report | Notes |
```
