# Resume Directory Index

This directory contains the bundled single resume builder package for generating ATS-first CVs.

| File / Directory | Description |
|------------------|-------------|
| `build_resume.sh` | Shell script invoking `build_resume.py` and `verify_resume.py`. |
| `README.md` | Overview and build prerequisites for the resume builder. |
| `src/build_resume.py` | ATS-first CV generator: builds PDF from `data/resume.yaml` with automatic font-ladder budget. |
| `src/verify_resume.py` | Validates generated PDFs: page count, margin bounds, ATS extractability, and inventory coverage. |
| `cv_rules/` | Emmanuel recruiter rule set (`emmanuel_rules.yml`, `check_cv.py`, `emmanuel_rules.md`). |
| `data/manifest.yaml` | Document manifest specifying output filename (`resume.pdf`), colors, and budget limits. |
| `data/resume.example.yaml` | Clean YAML starter template for user CV facts. |
| `data/metrics_evidence.yaml` | Registered quantifiable metrics evidence registry. |
| `data/README.md` | Guidance on user-owned resume data and metric registration. |
| `pdfs/` | Output directory for built PDFs (gitignored). |
| `previews/` | Output directory for page previews and overview image (gitignored). |
| `tests/extracted/` | Raw text extractions of built PDFs for audit (gitignored). |

