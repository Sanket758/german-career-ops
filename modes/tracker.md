# Mode: tracker — Application Tracker

Reads and displays `data/applications.md`.

**Tracker format (9 columns):**
```markdown
| # | Date | Company | Role | Score | Status | PDF | Report | Notes |
```

Canonical statuses (`modes/_core.md:42-53`): `Evaluated` → `Applied` → `Responded` → `Interview` → `Offer` / `Rejected` / `Discarded` / `SKIP`

- `Applied` = the candidate sent their application
- `Responded` = A recruiter/company contacted and the candidate responded (inbound)
- Outbound contact (e.g. a LinkedIn power move) is recorded in `Notes`, not as a status.

**Read-only mode.** If the user asks to update or add a row, write a 9-column TSV
to `batch/tracker-additions/` and run `node scripts/merge-tracker.mjs`; never edit
`data/applications.md` directly (`modes/_shared.md:184`).

Also display statistics:
- Total applications
- By status
- Average score
- % with PDF generated
- % with report generated
