# Emmanuel Resume Rule Set

**Source:** `resume_review_by_emmanuel.md` (reviewer with 13 years of recruitment experience).
**Scope:** CV generation for candidates targeting engineering roles in Germany/EU.
**Machine policy:** `emmanuel_rules.yml`.
**Checker:** `python3 resume/cv_rules/check_cv.py --text <extracted.txt> --profile <id>`.

Rules are marked **BLOCKER** (do not send), **MAJOR** (fix before sending), or
**MINOR** (polish). The reviewer scored the old CV as ATS 10/10, Profile Summary 7/10,
Role Profile 5/10, Bullets 5/10. The rules below protect the 10 and fix the 5s.

---

## 1. ATS substrate (protect the 10/10)

| ID | Severity | Rule | Why |
|---|---|---|---|
| E-01 | BLOCKER | The document is real text, not an image. No information lives only in an icon, logo, chart, or graphic. | Text-based content is the only thing that matters for ATS compliance. |
| E-02 | BLOCKER | The first extracted line is the candidate's name in normal case with real spaces (matching `cv.name`). Nothing sits above it. | Extractors assign the first line to the name field. A label or badge above it becomes the name. |
| E-03 | BLOCKER | Use standard section names: `PROFILE SUMMARY`, `CORE COMPETENCIES`, `PROFESSIONAL EXPERIENCE`, `PROJECTS`, `TECHNICAL SKILLS`, `EDUCATION`, `LANGUAGES`. Styling may change; words may not become synonyms like "My Journey". | ATS parsers map sections by recognized headings. |
| E-04 | BLOCKER | Single-column reading order. No side rails, no two-column skill tables, no text boxes, no content in headers or footers. | Columns and floating boxes reorder text in single-column parsers. |
| E-05 | BLOCKER | Contact block is plain text and complete: city + country, phone, email, LinkedIn, GitHub. Links print as readable text, not only as `href`. | Recruiters and parsers both need to reach the candidate. |
| E-06 | MAJOR | Dates are consistent `Mon YYYY - Mon YYYY` and every role has a start and end. No unexplained gap longer than the study transition. | German recruiters read chronology as a filter. |
| E-07 | BLOCKER | Zero em dashes and zero en dashes in source and PDF. Use hyphen-minus `-`. | House rule and parsing safety. |
| E-08 | MAJOR | File name is human and stable: `resume.pdf` or `<Candidate>_<Role>.pdf`. No `final_final`, no version clutter in the visible document. | Recruiter hygiene. |
| E-09 | MAJOR | Fonts are embedded CID TrueType/Type 0 with a ToUnicode map. Do not ship Type 3 fonts. In the Chrome pipeline this means system families such as Liberation Sans and Liberation Mono, not `@font-face` web fonts. | Type 3 glyph procedures break some strict ATS parsers even when text extracts locally. |

## 2. Profile Summary (fix the 7/10)

The reviewer's two-step screen: 10-20 seconds on the pile, then a detailed read. The
summary is the only block that can pass step 1. It must work without reading anything
else on the page.

| ID | Severity | Rule | Why |
|---|---|---|---|
| E-10 | BLOCKER | Length 55-110 words, 3-5 rendered lines. | Long enough to carry proof, short enough to scan. |
| E-11 | BLOCKER | First sentence states role identity and years: `AI/ML Engineer with 4 years...` or `Python Engineer with 4 years...`. | The recruiter must classify the candidate immediately. |
| E-12 | BLOCKER | Name at least two key projects or systems explicitly (for example SKU Vision Pipeline, retail shelf-monitoring platform, pan-aadhar-ocr, FastAPI fintech backend, German Career-Ops). | The reviewer specifically flagged missing key projects. |
| E-13 | BLOCKER | Name at least three domain areas (for example computer vision, LLM integration, NLP for fintech, embeddings and retrieval, MLOps, automation, agentic AI). | The reviewer specifically flagged thin domain expertise. |
| E-14 | BLOCKER | Include cross-functional collaboration or leadership. One clause is enough, but it must be present. | The reviewer specifically flagged this as missing. |
| E-15 | BLOCKER | Include at least one quantified outcome with a label. `95%+ precision on 500+ SKUs`, not `95%`. | Numbers without context are noise. |
| E-16 | MAJOR | No generic self-praise: passionate, hardworking, results-driven, team player, detail-oriented, fast learner. | These words consume the scan window and prove nothing. |
| E-17 | MAJOR | Do not repeat the work authorization, relocation, and language facts in the summary. They have dedicated places. | One fact, one place; the summary is for proof. |
| E-18 | MINOR | Write in third-person implied form. No `I`, `me`, or `my`. | Standard CV register. |

## 3. Role profile coverage (fix the 5/10)

The reviewer uses a fixed checklist of core competencies for the target role. A topic
that is only implied or only named once in a skills list does not tick the box. Each
topic needs a real bullet or a competency line with specific tools.

Required AI/ML Engineer coverage (all twelve for the AI CV and the Master CV). The
Python/software track additionally requires **Testing, Code Quality and Delivery**
(code review, tests in CI, CI/CD, Git):

1. Model Deployment and Serving (APIs, inference)
2. Data Pipelines and ETL
3. Computer Vision and Image Processing
4. LLM Integration and Prompt Engineering
5. Vector Search and Embeddings
6. Performance Optimization and Scalability
7. MLOps and Infrastructure (Docker, Terraform, Cloud) - detailed
8. Automation and Workflow Orchestration - detailed
9. Model Training, Fine-tuning and Experimentation
10. Model Evaluation, Monitoring and Validation
11. Data Labeling, Annotation and Dataset Curation
12. Collaboration, Documentation and Research

| ID | Severity | Rule | Why |
|---|---|---|---|
| E-20 | BLOCKER | Every competency in the policy for the selected profile has at least one specific evidence line in the document. | The reviewer checks a pre-defined list; a missing box is a rejection. |
| E-21 | BLOCKER | For each competency, name the actual tools and the technique. `PyTorch`, `YOLOv5/v8/v10`, `Detectron2`, `augmentation`, `TensorBoard`; not `machine learning`. | Covered-with-detail is the difference between 5/10 and 10/10. |
| E-22 | MAJOR | A competency line is not counted if the only evidence is a comma-separated skills dump with no outcome or technique. At least half the competencies must also appear inside an experience bullet or project bullet. | Recruiters verify claims in the work history, not only in the skills block. |
| E-23 | MAJOR | Do not claim a competency the candidate cannot defend for two minutes in a German interview. | The reviewer's Airflow/Great Expectations example was fabricated; do not copy that pattern. |

## 4. Bullet points (fix the 5/10)

The reviewer's formula, reconstructed from the review and his example:

```
Action verb + system/outcome + two layers of tools + technique/methodology + metric
```

Example of the required depth (reviewer's structure, not his invented content):

> Built Python data pipelines from 5+ external sources, scheduling DAG-based
> orchestration in Apache Airflow, running vectorized transformations in Pandas, and
> validating schemas with Great Expectations, feeding analytics, ML, and reporting
> workflows at 99.5% completeness.

| ID | Severity | Rule | Why |
|---|---|---|---|
| E-30 | BLOCKER | Every experience bullet starts with a concrete action verb (Built, Trained, Deployed, Cut, Led, Designed, Automated, Curated, Evaluated, Integrated, Reduced). No noun phrases. | Recruiters scan verbs for ownership. |
| E-31 | BLOCKER | Every major bullet names at least two layers of technology: the primary framework plus at least one secondary library, service, or tool. | The reviewer asked to go "one or two layers deeper into secondary tools". |
| E-32 | BLOCKER | Every major bullet names an engineering technique or methodology (pseudo-labeling, active learning, transfer learning, hold-out validation, multiprocessing, asyncio, CI/CD, schema validation, post-processing). | Techniques are the performance signal that separates an engineer from a tool user. |
| E-33 | MAJOR | At least 40% of experience bullets carry a quantified result with a label (`30% higher throughput`, `0.805 mAP50`, `10,000+ images per month`). | Metrics are reasons to say yes; bare percentages are noise. |
| E-34 | MAJOR | Bullet length 90-320 characters, normally 1-3 rendered lines. Longer bullets get split; shorter bullets are usually too thin. | Scan speed and depth at the same time. |
| E-35 | MAJOR | No responsibility-only bullets (`Responsible for...`, `Worked on...`, `Helped with...`). State what was built and what changed. | Ownership signal. |
| E-36 | MINOR | Vary verbs. Do not start three consecutive bullets with the same verb. | Reads as a real person, not a template. |
| E-37 | MINOR | Keep one metric per bullet. Two metrics compete and neither lands. | Clarity. |

## 5. Evidence and honesty

| ID | Severity | Rule | Why |
|---|---|---|---|
| E-40 | BLOCKER | Every metric traces to an evidence entry in the user's `resume/data/metrics_evidence.yaml` with a source. | German interviews probe numbers. |
| E-41 | BLOCKER | Every tool named was actually used. No borrowed stack from a job description. | The reviewer's fabricated example is the anti-pattern. |
| E-42 | BLOCKER | Do not claim production, users, revenue, or business impact for a product that never launched. | EAZR fintech product never went live; describe engineering, not traction. |
| E-43 | MAJOR | Academic results are labeled as thesis/coursework and targets are labeled as targets, never as achieved results. | The drone project lists engineering targets, not measured outcomes. |
| E-44 | MAJOR | Job titles match the employment record. A promotion is stated as a promotion, not by inventing two dated roles. | Reference checks. |

## 6. German market rules

| ID | Severity | Rule |
|---|---|---|
| E-50 | MAJOR | Length is 1.5-2 A4 pages for this profile. Page 2 must be at least half full. One page is too thin for the claimed seniority; three pages is too long. |
| E-51 | BLOCKER | Work authorization appears exactly once: `§20 AufenthG - full-time work authorization, no employer sponsorship required`. |
| E-52 | BLOCKER | Relocation appears exactly once: `Open to relocation anywhere in Germany`. |
| E-53 | MAJOR | Languages use CEFR levels: `English C1 (IELTS)`, `German B1 (actively improving)`. Never claim a certificate that does not exist. |
| E-54 | MAJOR | The MSc grade carries UK and German context: `77.1% (UK Distinction), approximately German grade 1.3`. |
| E-55 | MINOR | No photo for software, ML, CV, or data roles. |
| E-56 | MINOR | Availability is explicit: `Available immediately`, full-time. |

## 7. How this maps to the reviewer's scoring

| Reviewer dimension | Rules | Checker |
|---|---|---|
| ATS 10/10 | E-01 to E-09 | `check_ats`, `pdffonts`, PDF text extraction |
| Profile Summary 7/10 | E-10 to E-18 | `check_summary` |
| Role profile 5/10 | E-20 to E-23 | `check_competencies` |
| Bullets 5/10 | E-30 to E-37 | `check_bullets` |
| Honesty | E-40 to E-44 | `check_metrics` + manual review |
| German market | E-50 to E-56 | `check_german` + PDF page/fill check |

**Target:** 9-10/10 on every dimension before a CV is sent. A CV that fails a BLOCKER
is not a draft; it is a rejection waiting to happen.
