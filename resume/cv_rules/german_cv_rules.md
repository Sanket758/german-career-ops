# German CV Review Rules

The checker applies portable defaults for German CV structure, readable text, section headings, and bullet clarity. Candidate-specific requirements belong in the ignored local file `resume/data/cv_rules.local.yaml`; do not commit identity, contact details, role targets, competency lists, authorization wording, or personal metrics.

Run the checker against extracted CV text:

```bash
python3 resume/cv_rules/check_cv.py --text <extracted.txt>
```

Choose a profile configured in the local override with `--profile <profile-id>`. The default profile is `default`, which has no candidate-specific competency requirements. To use another override file, pass `--config <path>`.

The local YAML may override any default setting, including the candidate name and contact tokens, summary requirements and terms, competencies and role profiles, bullet vocabulary, and German-market wording. Example:

```yaml
ats:
  name: Example Candidate
  contact_tokens: [example@example.test]
profiles:
  data_engineering:
    required: [pipelines]
competencies:
  pipelines:
    label: Data pipeline delivery
    keywords: [Airflow, dbt]
    min_keywords: 2
```

Rules are grouped by stable identifiers: ATS and section structure (`E-02`, `E-03`, `E-05`, `E-07`), summary (`E-10` to `E-18`), competencies (`E-20`, `E-22`), bullets (`E-30` to `E-34`), evidence (`E-40`), and configurable German-market checks (`E-51` to `E-54`). The checker cannot determine visual layout, factual accuracy, or whether a metric is defensible; review the rendered PDF and evidence separately.
