# Resume artifacts

Resume generation is managed via the user-owned resume configuration.

## Source of truth

Read `config/resume-source.yml`. It points to the user's local or external resume data:

- Master CV / Resume PDF: authoritative CV artifact built from `resume/data/resume.yaml`.
- Extracted text: used for automated text extraction, metric tracing, and ATS verification.

## Workflow

1. Evaluate the job using the user's master CV configured in `resume-source.yml`.
2. Select or generate the resume PDF that matches the role requirements.
3. If the role needs tailored highlights or metrics, edit the user's resume YAML data and run `bash build_resume.sh`.
4. Never use another user's CV or inventory as a source.
5. Keep cover letters separate; this repository can render one-page tailored cover letters.

## Required verification

Run the configured external verifier before attaching a resume:

```bash
bash build_resume.sh
```

The bundled verifier is authoritative for page count, ATS extraction, metric evidence,
fonts, layout, and project coverage.
