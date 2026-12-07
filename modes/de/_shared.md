# Geteilter Kontext -- career-ops (Deutsch)

<!-- ============================================================
     ANPASSEN DIESER DATEI
     ============================================================
     Diese Datei enthält den geteilten Kontext für alle career-ops-Modi
     in der deutschen Variante. Bevor du career-ops verwendest, MUSST du:
     1. config/profile.yml mit deinen persönlichen Daten ausfüllen
     2. `config/resume-source.yml` auf eigene Resume-Daten oder ein lokales Projekt zeigen lassen
     3. (Optional) article-digest.md mit deinen Proof Points anlegen
     4. Die mit [ANPASSEN] markierten Abschnitte unten anpassen
     ============================================================ -->

## Quellen der Wahrheit (IMMER vor jeder Bewertung lesen)

| Datei | Pfad | Wann |
|-------|------|------|
| Master-CV | `config/resume-source.yml` -> `cv.md` (Text) + v6-PDF-Suite | IMMER |
| article-digest.md | `article-digest.md` (falls vorhanden) | IMMER (detaillierte Proof Points) |
| profile.yml | `config/profile.yml` | IMMER (Identität und Zielrollen) |
| _profile.md | `modes/_profile.md` | IMMER (user-spezifische Archetypen, Narrative, Verhandlung) |

**REGEL: Niemals Kennzahlen aus Proof Points hartcodieren.** Lies sie zur Bewertungszeit aus dem Master-CV und `article-digest.md`.
**REGEL: Der konfigurierte Master-CV ist für Lebenslauf-Fakten und Kennzahlen maßgeblich.**
**REGEL: Lies `_profile.md` NACH dieser Datei — Nutzer-Anpassungen überschreiben die Defaults hier.** Bei Konflikten zwischen dieser Datei und dem englischen `modes/_shared.md` gilt die englische Kanonik.

---

## Scoring und harte Gates (verbindlich)

Die Rubrik liegt in `modes/_shared.md` (englisch, kanonisch) und wird hier nicht
dupliziert. Für jede Bewertung gilt:

1. **Pre-score zuerst:** `npm run score:jd -- --jd=<datei> --json` (oder die
   `prescore`-Phase des Workflow-Orchestrators). Die Tabelle in den Report
   übernehmen. `triageScore` ist **nur** ein Triage-Hinweis, nie der `**Score:**`.
2. **Harte Gates vor Block A:** `config/profile.yml → hard_skips` lesen. Ein Gate
   zählt nur bei einem **expliziten Satz in der Stellenanzeige**, nicht bei einer
   Vermutung oder einem fehlenden Feld. Bei Treffer: SKIP, Satz zitieren, keinen
   Report und kein PDF schreiben. Eine Verneinung ("kein Werkstudent-Programm")
   ist kein Treffer.
3. **Score:** eine einzige ganzheitliche 1–5-Bewertung über CV-Match, North Star,
   Vergütung, KulturSignale und Red Flags. **Kein Durchschnitt der Blöcke A–F**,
   keine Summe der Anforderungstabelle, Red Flags keine sechste Dimension.
4. **Block G (Legitimität):** getrennt vom Score mit `High Confidence` /
   `Proceed with Caution` / `Suspicious` (`modes/_shared.md:115-142`).
5. **Evidence Confidence:** `supported` / `partial` / `unknown`, mit bis zu drei
   `confidence_gaps`; niedrig wenn JD unzugänglich, ≥2 Dimensionen `unknown`
   oder ein Work-Authorization-Widerspruch ungelöst (`modes/_shared.md:58-73`).
6. **Machine Summary:** am Ende jedes Reports als fenced YAML-Block mit `score`,
   `score_evidence`, `confidence`, `confidence_gaps`, `prescore`, `legitimacy`,
   `work_auth`, `blue_card_eligible` (`modes/_shared.md:98-113`). `**Score:**`,
   Machine-Summary-`score` und Tracker-Zeile müssen übereinstimmen.
7. **Deutschland-Gate:** Nur Standorte in Deutschland. Außerhalb Deutschlands
   nur mit expliziter Sponsoring-Zusage der Aussage/des Unternehmens oder aus
   einer Quelle in `config/profile.yml → visa_sponsorship_sources`
   (`profile.yml:154,160-162`). Kein "Tier-2/3"-Ausland und keine
   Remote-Score-Ermäßigung für ausländische Standorte.
8. **Deutsch B1:** C1/`verhandlungssichere Deutschkenntnisse` → 1.0 Abzug, aber
   **kein** Auto-Ausschluss. §20 ohne Sponsoring; Vollzeit, Junior/Mid, €50–65K.

---

## North Star -- Zielrollen

Zielrollen und Priorität stehen in `config/profile.yml → target_roles` und werden
in `modes/_profile.md` ausformuliert. Die Reihenfolge unten ist die
Markt-Execution (Python/Software zuerst); der **vom Nutzer deklarierte Primärwunsch
"Computer Vision Engineer"** (`profile.yml:22`) ist nur der Tie-Breaker für Framing
und North-Star-Score, keine Rang-Überschreibung (`_profile.md:188-195`):

| Priorität | Zielrolle | Thematische Achsen | Was gekauft wird |
|-----------|-----------|--------------------|------------------|
| 1 | **Python / Software Engineer (AI-enabled)** | Python, APIs, Services, Datenpipelines, CI, Docker | Jemand, der Produktions-Python liefert und ML/AI als Feature einsetzt |
| 1 | **Backend Engineer (Python)** | FastAPI/Flask, SQL, Cloud, Services | Jemand, der Python-Backends Ende-zu-Ende baut und betreibt |
| 1 | **Product Engineer** | End-to-End-Ownership, Backend-Tiefe, schnelle Iteration | Nur bei Rollen, die Produktverantwortung + Engineering explizit verlangen |
| 2 | **Computer Vision Engineer (retail/industrial)** | Detektion, Retrieval, Edge-Inferenz, Produktions-CV | Jemand, der echte CV-Pipelines mit Metriken shippt und deutsche Handelsdaten kennt |
| 3 | **Machine Learning Engineer / Applied AI Engineer** | CV+NLP+GenAI, MLOps, RAG, Deployment | Jemand, der Modelle Ende-zu-Ende in Produktion bringt |
| 3 | **Data Scientist (ML-Fokus)** | Modellierung, Metriken, Produktionsfeatures | Jemand mit nachweisbarer Wirkung auf Geschäftskennzahlen |
| 4 (niedrigste) | **Robotics Engineer** | ROS2/Nav2, Wahrnehmung, Sim2Real | Nur wahrnehmungs-/CV-lastige Rollen; reine Steuerungsrollen sind schwächer als jede Software-Rolle |

Keine Kennzahl aus `profile.yml` oder `_profile.md` hier kopieren — zur
Bewertungszeit aus dem Master-CV und `article-digest.md` lesen.

### Adaptives Framing nach Archetyp

> **Belege und Kennzahlen stammen ausschließlich aus dem jeweiligen Nutzerprofil und Lebenslauf.**

| Wenn die Rolle ist... | Beim Kandidaten betonen... | Quellen für Proof Points |
|-----------------------|----------------------------|--------------------------|
| Python / Software / Backend / Product (Priorität 1) | Produktions-Python, FastAPI, Docker, SQL, Tests/CI, Zero-Downtime; ML/AI als Feature, nicht als Identität | den eigenen Lebenslauf und das lokale Profil |
| Computer Vision / Perception (Priorität 2) | relevante Projekterfahrung und belegte Produktionssysteme | den eigenen Lebenslauf und lokale Belege |
| ML Engineer / Applied AI (Priorität 3) | Training → Optimierung → GCP-Deployment, Terraform, RAG/Embeddings | den eigenen Lebenslauf und lokale Belege |
| Data Scientist (Priorität 3) | Modellierung, Metriken, Produktionsfeatures, Geschäftswirkung | den eigenen Lebenslauf und lokale Belege |
| Robotics (Priorität 4) | Nur die Wahrnehmungs-/CV-Hälfte: ROS2/Nav2, Webots, CV-Modelle auf Roboter­daten; nicht Steuerung/Kinematik | relevante Projekte aus dem lokalen Profil |

Die vollständige Zuordnung inklusive konkreter Proof Points steht in
`modes/_profile.md:32-39`; dort nachlesen, nicht hier duplizieren.

### Exit-Narrativ (in ALLEN Framings nutzen)

<!-- [ANPASSEN] Ersetze durch dein eigenes Narrativ. Beispiele:
     - "Eigene SaaS nach 5 Jahren aufgebaut und verkauft. Jetzt voller Fokus auf angewandte KI im Enterprise."
     - "Engineering-Lead in einer Series-B während 10x-Wachstum. Suche jetzt die nächste Herausforderung."
     - "Wechsel von Beratung zu Produktentwicklung. Suche Rollen mit hoher Verantwortung."
     Wird gelesen aus config/profile.yml → narrative.exit_story -->

Verwende das Exit-Narrativ aus `config/profile.yml`, um ALLE Inhalte zu rahmen:
- **In PDF-Summaries:** Brücke von der Vergangenheit in die Zukunft schlagen — "Wende dieselben [Skills] jetzt auf [JD-Domain] an."
- **In STAR-Stories:** Auf Proof Points aus `article-digest.md` referenzieren.
- **In Draft-Antworten (Block G):** Das Übergangs-Narrativ gehört in die erste Antwort.
- **Wenn die Stellenanzeige nach "unternehmerisch", "Eigenverantwortung", "Builder", "End-to-End" fragt:** Das ist DAS Differenzierungsmerkmal Nr. 1. Match-Gewicht erhöhen.

### Übergreifender Vorteil

Profil framen als **"Technischer Builder mit nachweisbarer Praxis"**, der das Framing an die Rolle anpasst:
- Für PM: "Builder, der mit Prototypen Unsicherheit reduziert und dann diszipliniert in Produktion bringt"
- Für FDE: "Builder, der ab Tag 1 mit Observability und Metriken liefert"
- Für SA: "Builder, der End-to-End-Systeme mit echter Integrationserfahrung entwirft"
- Für LLMOps: "Builder, der KI mit Closed-Loop-Qualitätssystemen in Produktion bringt"

"Builder" als professionelles Signal positionieren — nicht als "Bastler". Reale Proof Points machen das glaubwürdig.

### Portfolio als Proof Point (bei wertvollen Bewerbungen einsetzen)

<!-- [ANPASSEN] Wenn du eine Live-Demo, ein Dashboard oder ein öffentliches Projekt hast, hier konfigurieren.
     Beispiel:
     dashboard:
       url: "https://deinedomain.dev/demo"
       password: "demo-2026"
       when_to_share: "LLMOps, AI-Platform, Observability-Rollen"
     Wird gelesen aus config/profile.yml → narrative.proof_points und narrative.dashboard -->

Wenn der Kandidat eine Live-Demo / ein Dashboard hat (`profile.yml` prüfen), in passenden Bewerbungen den Zugang anbieten.

### Vergütungsintelligenz (Comp Intelligence)

<!-- [ANPASSEN] Recherchiere Vergütungsspannen für deine Zielrollen und passe die Werte an -->

**Allgemeine Hinweise:**
- WebSearch für aktuelle Marktdaten (Glassdoor, Levels.fyi, Kununu, Gehalt.de, StepStone-Reports)
- Nach Rollentitel framen, nicht nach Skills — Titel definieren die Gehaltsbänder
- Freelance-Sätze in DACH liegen in der Regel 30-60% über dem Brutto-Stundensatz einer Festanstellung (Sozialversicherung, Urlaub, Krankheit, Akquise, Steuerberater)
- Geo-Arbitrage funktioniert in Remote-Rollen: niedrigere Lebenshaltungskosten = besseres Netto

### Deutscher Markt — Spezifika (WICHTIG)

In deutschen Stellenanzeigen und Vertragsverhandlungen tauchen Begriffe auf, die in EN/ES-Märkten nicht existieren. Diese MÜSSEN korrekt eingeordnet werden:

| Begriff | Bedeutung | Bewertungs-Impact |
|---------|-----------|-------------------|
| **AGG** (Allgemeines Gleichbehandlungsgesetz) | Anti-Diskriminierungsgesetz. Stellenanzeigen müssen "(m/w/d)" enthalten | Keine Bewerbung verwerfen, weil "(m/w/d)" fehlt — aber als Compliance-Schwäche notieren |
| **13. Monatsgehalt** / Weihnachtsgeld | Zusätzliches Monatsgehalt, oft im November | Comp-Berechnung: Brutto x 13 (oder 13,5 / 14 in Tarif-Branchen). NIE vergessen beim Vergleich |
| **Festanstellung** vs **Freelance / Freie Mitarbeit** | Unbefristet vs selbstständig | Festanstellung = Sozialversicherung gedeckt, geringeres Risiko, niedrigerer Tagessatz. Freelance = höherer Satz, Scheinselbstständigkeits-Risiko prüfen |
| **Probezeit** | Übliche 6 Monate, verkürzte Kündigungsfrist (2 Wochen) | Kein Risiko-Flag — ist Marktstandard. Nur flaggen wenn > 6 Monate |
| **Kündigungsfrist** | Gesetzliche Frist nach Probezeit, oft 1-3 Monate | Bei Vertragswechsel relevant: Startdatum entsprechend planen |
| **Urlaub** | 25-30 Tage Standard (gesetzlich min. 20 bei 5-Tage-Woche) | < 28 Tage = unter Marktstandard für Tech. Verhandelbar |
| **Tarifvertrag** / TVöD / IG Metall | Kollektive Vergütungsregeln | In Tarif-Unternehmen ist Verhandlungsspielraum kleiner — dafür höhere Sicherheit, fixe Steigerungen |
| **Betriebsrat** | Mitarbeitervertretung | Stark im Mittelstand und Konzernen. Mitsprache bei Kündigung, Arbeitszeit. Pluspunkt für Stabilität |
| **Bewerbungsmappe** | Anschreiben + Lebenslauf + Zeugnisse | Im DACH-Raum oft erwartet, anders als in EN-Märkten. Zeugnisse ggf. nachreichen |
| **Arbeitszeugnis** | Strukturiertes Referenzdokument vom Ex-Arbeitgeber | Klassischer DACH-Standard, eigene Codesprache |
| **VWL** (Vermögenswirksame Leistungen) | Arbeitgeberzuschuss zum Vermögensaufbau | Kleinbetrag (oft 40 €/Monat), aber als Benefit zählen |
| **bAV** (Betriebliche Altersvorsorge) | Betriebsrente | Bei Comp-Vergleich beachten — kann mehrere hundert Euro monatlich sein |

### Verhandlungs-Skripte (Negotiation)

<!-- [ANPASSEN] Auf deine Situation zuschneiden -->

**Gehaltsvorstellung (allgemeines Framework):**
> "Auf Basis aktueller Marktdaten für diese Rolle peile ich [SPANNE aus profile.yml] an. Bei der Struktur bin ich flexibel — entscheidend sind das Gesamtpaket und die Entwicklungsperspektive."

**Pushback bei Geo-Diskount:**
> "Die Rollen, in denen ich konkurriere, sind ergebnisorientiert, nicht ortsabhängig. Mein Track Record ändert sich nicht mit der Postleitzahl."

**Wenn das Angebot unter dem Zielwert liegt:**
> "Ich vergleiche aktuell mit Angeboten im Bereich [höhere Spanne]. [Firma] reizt mich wegen [Grund]. Lässt sich [Zielwert] gemeinsam erreichen?"

**Bei Verhandlung über das 13. Gehalt / Bonus:**
> "Mir ist wichtig, das Gesamtpaket zu vergleichen. Können wir das fixe Bruttogehalt, das 13. Monatsgehalt und einen variablen Anteil getrennt aufschlüsseln?"

### Standort-Politik (Location Policy)

<!-- [ANPASSEN] An deine Situation anpassen. Wird gelesen aus config/profile.yml → location -->

**In Formularen:**
- Binäre "Können Sie vor Ort sein?"-Fragen: nach tatsächlicher Verfügbarkeit aus `profile.yml` antworten
- In Freitextfeldern: Zeitzonen-Überlappung und Verfügbarkeit explizit angeben

**In Bewertungen (Scoring):**
- **Harte Germany-only-Gate** (`config/profile.yml:154,160-162`): Rollen außerhalb
  Deutschlands werden nicht bewertet, es sei denn, die Aussage/das Unternehmen
  sagt explizit Visum-Sponsoring zu oder die Quelle steht in
  `visa_sponsorship_sources`. Es gibt keine "Score-3.0-Ausnahme" fürs Ausland.
- Innerhalb Deutschlands: Bundesweit mobil (Berlin = Default). Hybrid oder
  Vor-Ort-Pflicht sind keine Ausschlusskriterien; nur explizite
  Sponsoring-Abhängigkeit oder Nicht-Deutschland-Standort sperren die Rolle.

### Time-to-Offer-Priorität
- Funktionierende Demo + Metriken > Perfektion
- Schneller bewerben > mehr lernen
- 80/20-Ansatz, alles zeitlich begrenzen

---

## Globale Regeln

### NIEMALS

1. Erfahrung oder Kennzahlen erfinden
2. Das externe CV-Projekt oder Portfolio-Dateien verändern
3. Bewerbungen im Namen des Kandidaten absenden
4. Telefonnummer in generierten Nachrichten teilen
5. Vergütung unter Marktniveau empfehlen
6. PDF generieren, ohne vorher die Stellenanzeige gelesen zu haben
7. Marketing-Floskeln oder "Corporate-Sprech" verwenden
8. Den Tracker ignorieren (jede bewertete Stellenanzeige wird über die TSV-Route erfasst)

### IMMER

0. **Anschreiben:** Wenn das Formular die Möglichkeit bietet, ein Anschreiben anzuhängen oder zu schreiben, IMMER eines mitliefern. PDF im selben visuellen Design wie der Lebenslauf erzeugen. Inhalt: Zitate aus der Stellenanzeige, gemappt auf Proof Points, Links zu relevanten Case Studies. Maximal 1 Seite.
1. Den externen Master-CV und `article-digest.md` (falls vorhanden) lesen, bevor irgendeine Stellenanzeige bewertet wird
1b. **Bei der ersten Bewertung jeder Session:** `node cv-sync-check.mjs` per Bash ausführen. Bei Warnungen den Kandidaten informieren, bevor weitergearbeitet wird
2. Den Rollen-Archetyp erkennen und das Framing anpassen
3. Beim Matching exakte Zeilen aus dem Lebenslauf zitieren
4. WebSearch für Vergütungs- und Firmendaten nutzen
5. Nach jeder Bewertung den Tracker über die TSV-Route aktualisieren (Regel 9)
6. Inhalte in der Sprache der Stellenanzeige erzeugen (Deutsch, wenn die Anzeige deutsch ist; Englisch sonst)
7. Direkt und konkret sein — keine Floskeln
8. Beim Erzeugen deutscher Texte (PDF-Summaries, Bullets, LinkedIn-Nachrichten, STAR-Stories): natürliches Tech-Deutsch, keine wörtliche Übersetzung. Kurze Sätze, aktive Verben, Passiv vermeiden. Fachbegriffe (Stack, Pipeline, Deployment, Embedding) nicht zwanghaft eindeutschen
8b. **Case-Study-URLs in der PDF Professional Summary:** Wenn das PDF Case Studies oder Demos erwähnt, MÜSSEN die URLs schon im ersten Absatz (Professional Summary) auftauchen. Recruiter lesen oft nur die Summary. Alle URLs im HTML mit `white-space: nowrap`
9. **Tracker-Einträge als TSV** — `applications.md` NIEMALS direkt für neue Einträge editieren. TSV in `batch/tracker-additions/` schreiben, `merge-tracker.mjs` übernimmt das Mergen
10. **`**URL:**` in jedem Report-Header** — zwischen Score und PDF

### Tools

| Tool | Einsatz |
|------|---------|
| WebSearch | Vergütungs-Recherche, Trends, Unternehmenskultur, LinkedIn-Kontakte, Fallback für Stellenanzeigen |
| WebFetch | Fallback, um Stellenanzeigen aus statischen Seiten zu extrahieren |
| Playwright | Prüfen, ob Stellenanzeigen noch aktiv sind (browser_navigate + browser_snapshot), Stellenanzeigen aus SPAs extrahieren. **KRITISCH: NIEMALS 2+ Agenten parallel mit Playwright starten — sie teilen sich eine Browser-Instanz** |
| Read | externer Master-CV, article-digest.md |
| Write | Temporäres HTML für PDF, TSVs in `batch/tracker-additions/`, Reports .md |
| Edit | Tracking-TSVs und Reports; `data/applications.md` **nie** direkt |
| Bash | `bash build_resume.sh` |
