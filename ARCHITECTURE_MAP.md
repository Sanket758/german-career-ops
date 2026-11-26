# Architecture Map — german-career-ops (Tier 1)

Generated 2026-11-26. Purpose: one root-level, agent-friendly entry point to the
**folder/file structure, AST index and symbols** of this repository. Read this
before exploring code; then go to `ARCHITECTURE_REVIEW.md` for the Tier 2
(design-level) and Tier 3 (code-level) analysis.

> Source of truth for symbols/edges: the local CodeGraph index at `.codegraph/`
> (`codegraph status`, `codegraph files`, `codegraph query`, `codegraph explore`,
> `codegraph node <symbol>`, `codegraph callers|callees|impact <symbol>`).
> Index is currently **up to date** but was built by CodeGraph v1.0.1; a
> `codegraph index` rebuild picks up engine improvements. It covers source files
> only (JS/TS/TSX/Python/YAML/Nix) — modes, markdown data and generated outputs
> are not indexed as code.

---

## 1. Snapshot

| Property | Value |
|---|---|
| Repo | `german-career-ops` — fork/customization of `santifer/career-ops` (MIT) for the German job market |
| Runtime | Node 20+, Python 3 (`.career-ops-env` UV venv), Playwright/Brave CDP, Nix devshell |
| Purpose | Deterministic job scan → triage → JD scoring → CV/cover-letter generation → application tracking → LinkedIn Easy Apply, driven by agent "modes" |
| Active branch | `dashboard-redesign` (React 19 + Vite + Tailwind 4 dashboard replacing legacy Go TUI) |
| Operational mode | CODE RED — full-time only, Germany-wide, junior/mid, €50–65K, §20 permit (no sponsorship) |
| Source files indexed | 201 files / 3,609 nodes / 8,793 edges (1,227 functions, 849 constants, 782 imports, 73 methods, 33 classes, 26 interfaces, 22 routes) |
| Total non-generated files | ~749 (excluding `node_modules`, `.git`, `.career-ops-env`, browser profiles, PDFs/images) |
| Largest subsystems by file count | `batch/` 177, `data/` 170, `scripts/` 94, `dashboard/` 54, `modes/` 32 |

---

## 2. Directory responsibilities

| Path | Responsibility | Ownership |
|---|---|---|
| `scripts/` | Deterministic automation: scan, ATS providers, scoring, tracker integrity, PDF/CV generation, LinkedIn apply drivers, workflow orchestrator, diagnostics, tests | System |
| `scripts/lib/` | Shared pure libraries: `ats-providers.mjs`, `jd-scoring.mjs`, `role-filter.mjs`, `scan-plan.mjs`, `digest.mjs`, `html-jobs.mjs`, `workflow-core.mjs`, `liveness-core.mjs` | System |
| `dashboard/` | React/Vite/TS UI + Express API (`server/api.mjs`) + Playwright E2E (`e2e/`) | System |
| `gmail_agent/` | Event-driven Python Gmail sync engine (auth, IMAP transport, parser, classifier, matcher, state machine, store, history, sync) | System |
| `gmail_compose/` | Python draft composer using CV sections + role analysis | System |
| `integrations/` | `linkedin-scan/` (CDP scraper, parser, selectors, fixtures) + legacy `gmail_bridge.py`, `rejection_parser.py` | System |
| `resume/` | `src/build_resume.py`, `verify_resume.py`, `cv_rules/check_cv.py`, YAML data, HTML/PDF output | System + user data |
| `extension/` | Chrome extension: popup, options, content-script, service-worker — scrapes job pages, evaluates, updates tracker | System |
| `modes/` | Agent prompt modes (workflow definitions). `_core/_shared/_reference` = system, `_profile.md` = user customization, `de/` = German variants | Mixed |
| `config/` | `profile.yml` (identity/goals/visa/location), `resume-source.yml` | **User** |
| `templates/` | `portals.example.yml`, `states.yml` | System |
| `portals.yml` | Scanner config — queries, title filters, tracked companies (**2,917 lines**, 290 `careers_url` entries, 13 `enabled: false`, 83 search queries), location gates. **128 KB**. AGENTS.md's "132 active / 14 disabled" is stale. | **User** |
| `data/` | `applications.md` (canonical tracker), `pipeline.md` (URL inbox), `session-state.json`, `daily-scans/`, `job-descriptions/` (111), `workflow-runs/`, `recruiters.md` | **User** |
| `reports/` | Per-role evaluation reports (gitignored; only current-day after 2026-11-26 archive flush) | **User** |
| `output/` | Generated CV/cover-letter PDFs and HTML (gitignored) | Generated |
| `batch/` | `tracker-additions/` (TSV inputs), `tracker-additions/merged/` (172 processed), `logs/` | Workflow |
| `docs/` | `DATA_CONTRACT.md`, `agent-workflows/`, `workflow-plan.md`, `scoring-analysis.md`, `brain/` symlink → Obsidian vault | System/knowledge |
| `docs/brain/` | Second-brain: `hot.md`, `decisions/`, `findings/`, `runbooks/`, `checkpoints/` | Agent memory |
| `research/` | Long-form company/role research (`berlin-ai-retail/`, `french-robotics/`) — read-only corpus | Reference |
| `tests/` | Python pytest suite for `gmail_agent/` (13 test modules) | System |
| `jds/`, `interview-prep/`, `examples/`, `fonts/`, `specs/` | Job descriptions, interview material, examples, embedded fonts, specs | User/System |
| `*.md` root | `AGENTS.md`/`CLAUDE.md`/`GEMINI.md`/`HERMES.md` (per-harness instructions), `README.md`, `DIR_INDEX.md`, CV research reports | Docs |
| `.claude/`, `.opencode/`, `.superpowers/` | Per-agent skills/commands/agents/plugins (~30 always-on ECC skills; ~290 on-demand in `skills-library/`) | Agent config |

### File-tree highlights (depth ≤ 3, generated dirs omitted)

```
├── scripts/
│   ├── lib/                 # ats-providers, jd-scoring, role-filter, scan-plan,
│   │                        # digest, html-jobs, workflow-core, liveness-core
│   ├── scan.mjs, scan-loop.mjs, check-liveness.mjs, liveness-core.mjs
│   ├── doctor.mjs, verify-pipeline.mjs, normalize-statuses.mjs,
│   │   dedup-tracker.mjs, merge-tracker.mjs         # integrity chain
│   ├── workflow-orchestrator.mjs, score-jd.mjs
│   ├── generate-cv-html.mjs, german-cv-renderer.mjs, generate-pdf.mjs,
│   │   generate-german-cv.mjs, generate-anschreiben.mjs,
│   │   generate-cover-letter-pdf.mjs, generate-application-package.mjs
│   ├── linkedin_apply_new_ui.mjs, linkedin_apply_questionnaire.mjs,
│   │   linkedin_batch_apply.mjs (legacy), linkedin_attach.mjs
│   ├── gmail_sync.py (legacy production), gmail_export.py, gmail_tracker.py
│   ├── career_ops_cli.py, weekly-workflow.py, init-session.mjs, update-system.mjs
│   ├── cv-sync-check.mjs, lint-style-guide.mjs, followup-cadence.mjs,
│   │   analyze-patterns.mjs, check-application-health.mjs
│   ├── learn_*.mjs, check_*.mjs, explore*.mjs         # one-off diagnostics
│   └── test-*.mjs                                     # node:test suites
├── dashboard/
│   ├── src/App.tsx, src/main.tsx, src/types/index.ts, src/utils/cn.ts
│   ├── src/components/*.tsx                          # 14 top-level components
│   ├── src/components/panels/*.tsx                   # 7 generation/settings panels
│   ├── server/api.mjs                                # Express API + markdown parsers
│   └── e2e/{helpers,scripts,specs}                   # 10 Playwright specs + sandbox
├── gmail_agent/            # auth, config, models, db, store, history, imap_transport,
│                           # messages, parser, classifier, matcher, state_machine, sync
├── gmail_compose/          # auth, config, cli, composer, message_builder, subagent
├── integrations/
│   ├── linkedin-scan/{lib,tools,test}
│   ├── gmail_bridge.py, rejection_parser.py
├── resume/                 # src/, cv_rules/, data/, pdfs/, previews/, tests/
├── extension/              # background/, content/, options/, popup/
├── modes/                  # *.md + de/*.md (20+ modes)
├── config/                 # profile.yml, resume-source.yml
├── data/                   # applications.md, pipeline.md, session-state.json, ...
├── batch/                  # tracker-additions/{,merged/}, logs/
├── docs/                   # agent-workflows/, brain/ (symlink), *.md
└── research/               # berlin-ai-retail/, french-robotics/
```

---

## 3. CodeGraph AST index

```
Files: 201   Nodes: 3,609   Edges: 8,793   DB: 28.74 MB
Nodes: function 1,227 | constant 849 | import 782 | variable 368 | file 193
       method 73 | class 33 | interface 26 | property 23 | route 22 | type_alias 13
Languages: javascript 92 | python 61 | tsx 22 | typescript 17 | yaml 8 | nix 1
Edge kinds: calls 3,446 | contains 3,394 | references 939 | imports 837 | instantiates 177
```

The AST is queryable per symbol:
```bash
codegraph explore "workflow-orchestrator workflow-core scan"   # source + call path
codegraph node cmdInit                                          # symbol + callers/callees
codegraph node -f scripts/scan.mjs --symbols-only               # file symbol map
codegraph callers scoreJobAgainstProfile
codegraph impact parseTracker
```

---

## 4. Symbol index (top-level declarations per file)

Legend: `f` function · `m` method · `c` class · `i` interface · `t` type alias · `r` route. `@N` = start line. Files without indexed symbols (modes/data/templates) are omitted.

<details>
<summary><strong>Full generated symbol map (click to expand)</strong></summary>

- `agentscope_delegate.py` — c:LocalSimpleAgent@20, m:__init__@21, m:reply@28, f:run_delegation@47, f:main@88
- `dashboard/e2e/helpers/dashboard.ts` — c:Dashboard@9, m:title@19, m:sidebar@24, m:livePill@34, m:demoPill@38, m:offlineBanner@43, m:open@48, m:openTab@61, m:openSidebarTab@66, m:metricCard@77, m:metricValue@85, m:table@91, m:tableRows@95, m:dataRows@103, m:shownCounter@108, m:filterChip@113 … (+8)
- `dashboard/e2e/helpers/sandbox.ts` — f:resetSandboxTracker@18, f:appendTrackerRow@35, i:RawApplication@42, f:fetchApplications@56, f:findApplicationByCompany@64
- `dashboard/e2e/scripts/sandbox.mjs` — f:isoDaysFromNow@58, f:burnListTsv@71, f:ensureDir@81, f:prepareSandbox@89, f:resetSandbox@137, f:status@147
- `dashboard/e2e/specs/02-applications-table.spec.ts` — f:visibleByDefault@16, f:matchesQuery@21, f:firstCompany@98
- `dashboard/e2e/specs/06-burn-list.spec.ts` — f:expectedDaysLeft@14, i:BurnListEntry@26, f:fetchBurnList@34, f:tileValue@57
- `dashboard/server/api.mjs` — r:USE /output@55, r:USE /reports@56, f:parseApplications@65, f:extractFirstUrl@98, f:parseBurnList@107, f:parsePipeline@130, f:parseYaml@161, f:listReports@204, r:GET /api/applications@234, r:GET /api/burn-list@238, r:GET /api/pipeline@242, r:GET /api/session@246, r:GET /api/knowledge-base@254, r:GET /api/profile@262, r:GET /api/scan-history@270, r:GET /api/reports@288, r:GET /api/stats@293, r:POST /api/applications@316 … (+10)
- `dashboard/src/App.tsx` — f:extractUrl@48, f:normalizeStatus@86, f:toApplication@118, f:toMockApplication@158, f:App@169, f:apply@199, f:loadData@206, f:handleNewApplication@295, f:handleCreated@299, f:handleStatusChange@304
- `dashboard/src/components/ActionBar.tsx` — i:ActionBarProps@14, t:ActionStatus@21, f:ActionBar@23, f:ActionButton@171
- `dashboard/src/components/ActivityFeed.tsx` — t:FilterKey@15, i:ActivityFeedProps@30, f:ActivityFeed@36, f:FilterChip@143
- `dashboard/src/components/ApplicationDetail.tsx` — i:ApplicationDetailProps@25, f:matchTone@107, f:ApplicationDetail@114, f:onKey@137, f:handleStatusChange@149, f:handleApplyNow@169, f:handleMarkApplied@173, f:handleGenerateCV@190, f:handleGenerateCoverLetter@206, f:ArtifactRow@537, f:DetailItem@567
- `dashboard/src/components/ApplicationTable.tsx` — i:ApplicationTableProps@7, t:SortKey@14, t:SortDir@15, f:matchTone@105, f:dateRank@113, f:ApplicationTable@118, f:toggleSort@134, f:SortableHeader@419, f:FilterPill@465
- `dashboard/src/components/BurnListView.tsx` — i:BurnListViewProps@13, t:CooldownStatus@17, i:EnrichedEntry@19, f:startOfToday@29, f:parseDate@34, f:enrich@56, f:BurnListView@100, f:StatTile@207, f:CooldownCard@244, f:EmptyState@353
- `dashboard/src/components/Charts.tsx` — f:ChartCard@26, f:ChartLegend@56, f:MissionTooltip@69, i:WeeklyChartProps@94, f:WeeklyTrendChart@98, i:StatusBarChartProps@177, f:toLabel@193, f:StatusBarChart@197, i:ResponseDonutProps@242, f:ResponseDonut@246
- `dashboard/src/components/Header.tsx` — i:HeaderMetrics@19, i:HeaderProps@25, f:Header@45, f:MetricChip@184
- `dashboard/src/components/MetricCard.tsx` — i:MetricCardProps@5, t:AccentKey@16, f:MetricCard@28, f:MiniSparkline@115
- `dashboard/src/components/NewApplicationModal.tsx` — i:NewApplicationModalProps@27, f:NewApplicationModal@32
- `dashboard/src/components/PipelineView.tsx` — i:PipelineViewProps@7, f:matchTone@97, f:PipelineView@104
- `dashboard/src/components/ProfileCard.tsx` — i:ProfileCardProps@12, f:ProfileCard@16, f:InfoRow@121
- `dashboard/src/components/Sidebar.tsx` — i:SidebarProps@32, f:Sidebar@58, f:SidebarSection@320, f:ToggleOption@371
- `dashboard/src/components/StatusBadge.tsx` — f:StatusBadge@67, f:PriorityBadge@92, f:ScoreBadge@108
- `dashboard/src/components/panels/CoverLetterPanel.tsx` — t:LetterLang@25, f:CoverLetterPanel@31
- `dashboard/src/components/panels/GenerateCVPanel.tsx` — t:LangOption@26, f:GenerateCVPanel@38
- `dashboard/src/components/panels/GenerateTab.tsx` — f:GenerateTab@10
- `dashboard/src/components/panels/OutputFileList.tsx` — f:formatSize@17, f:formatDate@26, f:OutputFilesPanel@45
- `dashboard/src/components/panels/ScanPanel.tsx` — t:ScanState@19, f:ScanPanel@29
- `dashboard/src/components/panels/SettingsPanel.tsx` — i:SettingsPanelProps@50, f:SettingsPanel@61
- `dashboard/src/components/panels/ui.tsx` — t:Tone@59, f:Panel@63, f:PanelHeader@81, f:PanelBody@121, f:SectionLabel@132, f:inputClass@153, f:TextInput@166, f:TextArea@181, f:Select@203, f:Field@236, f:Toggle@261, f:Segmented@331, f:Spinner@371, f:ErrorBar@380, f:SuccessBar@392, f:ActionButton@402, f:GhostButton@446
- `dashboard/src/types/index.ts` — t:ApplicationStatus@2, t:Priority@12, i:Application@14, i:WeeklyData@31, i:StatusCount@39, i:ActivityItem@44, i:SidebarConfig@53, t:TabId@65, i:BurnListEntry@67, i:ProfileSummary@75
- `dashboard/src/utils/cn.ts` — f:cn@4
- `extension/background/service-worker.js` — f:handleMessage@68, f:getProfile@93, f:getSettings@101, f:saveJob@109, f:updateTracker@119, f:openCareerOpsData@149, f:triggerEvaluation@157, f:updateBadge@166
- `extension/content/content.js` — f:extractCurrentJob@68, f:extractField@157, f:extractLinkedInJob@169, f:extractStepstoneJob@210, f:extractXingJob@230, f:extractJobsDeJob@266, f:extractVolkswagenGroupJob@302, f:getProfile@379, f:evaluateJob@387, f:injectFloatingButton@508, f:updateFloatingScore@629, f:maybeInjectButton@661
- `extension/options/options.js` — f:attachEventListeners@53, f:loadSettings@60, f:loadProfile@76, f:renderTargetRoles@95, f:handleNewRole@111, f:removeRole@126, f:saveSettings@131, f:resetSettings@158, f:openMain@168, f:showNotification@172
- `extension/popup/popup.js` — f:attachEventListeners@71, f:loadSettings@80, f:loadProfile@84, f:loadTracker@88, f:getStorage@92, f:setStorage@100, f:detectCurrentJob@106, f:extractFromLinkedIn@135, f:extractFromStepstone@153, f:extractFromXing@171, f:extractFromJobsDe@189, f:renderJobPreview@207, f:enableButtons@228, f:updateTrackerStats@234, f:handleEvaluate@240, f:evaluateJob@252, f:renderEvaluation@368, f:handleGenerateCV@407 … (+15)
- `gmail_agent/auth.py` — c:GmailAuthError@27, f:_load_credentials@31, f:_authorize_first_time@38, f:_persist_token@56, f:get_gmail_service@63
- `gmail_agent/classifier.py` — f:_count_signal_hits@157, f:rule_score@172, f:sender_evidence@214, f:fuse_confidence@252, f:llm_fusion@269, f:confidence_tier@281, f:classify_email@298
- `gmail_agent/config.py` — c:Settings@20, m:_thresholds_ordered@60, m:operational_log_path@67, m:events_log_path@71, m:dead_letter_log_path@75, f:get_settings@80
- `gmail_agent/db.py` — f:get_connection@74, f:init_db@90
- `gmail_agent/history.py` — c:HistoryError@62, f:get_changes@112, f:extract_message_ids@170, f:extract_history_id@196, f:load_checkpoint@224, f:load_sync_state@240, f:save_checkpoint@258, f:load_imap_state@313, f:save_imap_state@345
- `gmail_agent/imap_transport.py` — c:ImapError@56, c:ImapConfig@61, c:FetchedEmail@76, f:load_password@83, f:extract_body@130, f:normalize_imap_message@148, c:ImapClient@176, m:connect@185, m:select@228, m:search_since@244, m:fetch@256
- `gmail_agent/logging_config.py` — f:_utcnow_iso@28, f:setup_logging@32, f:_append_jsonl@70, f:log_event@80, f:log_dead_letter@88
- `gmail_agent/matcher.py` — f:_norm@47, f:_company_tokens@54, f:_token_similarity@59, f:_seq_similarity@70, f:_role_similarity@90, f:_ambiguous_match@100, f:_best_by_company@126, f:_best_by_body_entities@206, f:_best_by_semantic@281, f:match_email@317
- `gmail_agent/messages.py` — f:fetch_message@57, f:list_message_ids@76, f:extract_headers@120, f:_decode_body_data@143, f:_strip_html@157, f:extract_body@164, f:parse_date@204, f:detect_language@224, f:normalize_message@242
- `gmail_agent/models.py` — f:_sha256@24, c:MatchLevel@34, c:NormalizedEmail@50, c:ClassificationResult@79, c:MatchResult@94, c:ApplicationEvent@111, c:SyncState@123, c:ImapState@137
- `gmail_agent/parser.py` — f:detect_language@76, f:clean_text@113, f:_clean_company@144, f:_strip_sender_suffixes@166, f:_is_generic_sender@191, f:_domain_fallback@235, f:extract_company@266, f:extract_sender_company@302, f:extract_subject_company@318, f:extract_role@367, f:extract_application_id@392, f:extract_location@436, f:extract_metadata@454
- `gmail_agent/state_machine.py` — f:is_terminal@96, f:can_transition@105, f:apply_transition@114
- `gmail_agent/store.py` — c:StoreError@71, f:save_normalized_email@159, f:get_message_by_id@229, f:get_processing_status@246, f:get_unprocessed_messages@267, f:update_processing_status@290, f:count_messages_by_status@318, f:count_events_by_type@338, f:get_latest_event_time@355, f:get_recent_failed_messages@374 … (+7)
- `gmail_agent/sync.py` — c:ProcessOutcome@94, c:SyncResult@112, f:_process_message@150, f:process_email@176, f:_process_normalized@203, f:_current_status@331, f:_write_domain_event@350, f:_write_review_event@376, f:run_sync@407, f:replay_message@489, f:replay_since@513, f:get_status@549, f:_merge_outcome@583, f:_profile_history_id@598
- `gmail_compose/` — auth.py (get_gmail_service), cli.py (build_parser@42, main@80), composer.py (create_draft@40), config.py (Settings), message_builder.py (build_message@53), subagent.py (RoleProfile, fetch_job_description@83, analyze_role@105, create_application_draft@411)
- `integrations/gmail_bridge.py` — f:normalize_company@51, f:load_burn_list@69, f:save_burn_list@87, f:sync_rejections_to_burn_list@233, f:sync_upstream_to_de_tracker@263, f:run_upstream_sync@326
- `integrations/rejection_parser.py` — f:normalize_company@32, f:parse_rejections_from_tracker@97, f:main@133
- `integrations/linkedin-scan/lib/` — atomic.mjs (renameAtomicClasses@29), inject.mjs (buildSource@41, scannerSource@75), parse.mjs (cleanText@218, parsePostedAge@239, parseLocation@295, parseJobId@394, canonicalJobUrl@408, parseCardText@448), sanitize.mjs (findPersonalData@22), selectors.mjs (findCards@103, extractCard@130, extractDetail@175)
- `resume/src/build_resume.py` — f:sanitize@408, f:esc@412, f:render_header@447, f:render_summary@467, f:render_experience@490, f:render_projects@518, f:render_skills@591, f:render_html@646 … (+7)
- `resume/src/verify_resume.py` — f:run@64, f:page_text_boxes@68, f:check_pdf@119, f:visual_gaps@247, f:main@294
- `resume/cv_rules/check_cv.py` — f:check_ats@126, f:check_sections@141, f:check_bullets@215, f:check_metrics@287, f:check_german@299, f:check_text@315
- `scripts/lib/ats-providers.mjs` — f:detectProvider@60, f:parseGreenhouse@183, parseLever@196, parseAshby@209, parseRecruitee@222, parseWorkable@253, parseWelcomeKit@289, parseDigitalRecruiters@331, parseSmartRecruiters@345, parseBambooHR@358, parseWorkday@372 … (+8)
- `scripts/lib/jd-scoring.mjs` — f:normalizeText@12, f:detectRoleFamily@60, f:detectHardSkips@72, f:detectLocationGate@102, f:extractSignals@121, f:scoreTechnicalEvidence@162, f:scoreNorthStar@190, f:scoreFreshness@219, f:scoreComp@229, f:scoreCulture@244, f:redFlagAdjustments@260, f:scoreJobAgainstProfile@276
- `scripts/lib/role-filter.mjs` — f:buildTitleFilter@12, f:buildDateWindow@58, f:buildLocationFilter@77, f:filter@89, f:buildTitleLocationFilter@120
- `scripts/lib/scan-plan.mjs` — f:isValidJobUrl@15, f:titleKey@24, f:planScan@39
- `scripts/lib/workflow-core.mjs` — f:slugify@15, f:parseInbox@29, f:parseTrackerRows@81, f:allocateIds@104, f:makeFitGates@119, f:classifySeniority@132, f:classifyFit@145, f:parseLivenessOutput@158, f:hasProseApproval@168, f:selectCvVariant@176, f:parseVerifySummary@209, f:diffVerify@215, f:buildTsvRow@237 … (+2)
- `scripts/lib/digest.mjs` — f:buildDigest@36, f:buildDigestTsv@103
- `scripts/lib/html-jobs.mjs` — f:extractJobsFromHtml@81, f:createBrowserSession@131, f:extractJobsWithBrowser@164
- `scripts/liveness-core.mjs` — f:firstMatch@38, f:hasApplyControl@42, f:classifyLiveness@46
- `scripts/scan.mjs` — f:loadSeenUrls@74, f:loadSeenCompanyRoles@102, f:appendToPipeline@118, f:appendToScanHistory@143, f:providerFor@155, f:collectCompanyJobs@171, f:tryHtml@209, f:tryBrowser@219, f:main@229, f:processCompany@282
- `scripts/doctor.mjs` — f:checkNodeVersion@22, f:checkDependencies@34, f:checkPlaywright@45, f:checkResumeSource@66, f:checkProfile@89, f:checkPortals@103, f:main@134
- `scripts/verify-pipeline.mjs` — f:error@52, f:warn@53, f:ok@54
- `scripts/normalize-statuses.mjs` — f:normalizeStatus@26
- `scripts/dedup-tracker.mjs` — f:normalizeCompany@49, f:linkedinJobId@77, f:samePosting@81, f:parseAppLine@94
- `scripts/merge-tracker.mjs` — f:validateStatus@35, f:extractReportNum@82, f:extractLinkedInJobId@87, f:parseTsvContent@112
- `scripts/workflow-orchestrator.mjs` — f:fail@73, f:writeJsonAtomic@98, f:loadRun@113, f:saveRun@121, f:setPhase@126, f:child@130, f:nodeScript@143, f:pdfFacts@151, f:cmdInit@169, f:cmdPreflight@209, f:cmdReadiness@(≈330), f:cmdRecord@(≈390), f:cmdPdf@(≈430) … (+16)
- `scripts/generate-cv-html.mjs` — f:parseArgs@64, f:loadProfile@104, f:loadCV@117, f:parseCVSections@130, f:buildExperienceHTML@234, f:buildPhotoHTML@462, f:buildVisaStatus@504, f:buildSummary@523, f:main@584
- `scripts/german-cv-renderer.mjs` — f:escapeHtml@125, f:parseSections@151, f:parseExperience@230, f:parseEducation@244, f:parseProjects@272, f:generateGermanCvHtml, f:localizeGermanLocation@218
- `scripts/generate-pdf.mjs` — f:resolvePhotoPath@79, f:injectPhoto@94, f:countPages@137, f:runStyleGate@195, f:renderPDF@253, f:main@290
- `scripts/generate-cover-letter-pdf.mjs` — f:loadProfile@41, f:parseMetaHeader@95, f:markdownToHtml@148, f:runStyleGate@304, f:renderCoverLetterPdf@476, f:main@553
- `scripts/generate-anschreiben.mjs` — f:parseCV@66, f:fetchJD@124, f:analyzeJD@167, f:renderTemplate@310, f:generatePDF@339, f:main@356
- `scripts/generate-application-package.mjs` — f:parseCV@69, f:mergePDFs@470, f:main@489 (legacy merged-package path — do not use per current rules)
- `scripts/linkedin_apply_new_ui.mjs` — f:answerFor@138, f:pick@143, f:yesNo@152, f:applyDialog@310, f:fillPage@431, f:applyToJob, f:main (126 symbols — largest single file ≈60 KB)
- `scripts/linkedin_batch_apply.mjs` — f:scoreRole@96, f:fillContactStep@173, f:fillQuestionsStep@241, f:findSubmitButton@375, f:saveApplicationDraft@444 (legacy DOM)
- `scripts/career_ops_cli.py` — f:call_ollama@208, f:fetch_jd@266, f:build_eval_system_prompt@346, f:cmd_scan@417, f:cmd_evaluate@436, f:cmd_pipeline@549 … (+13)
- `scripts/gmail_sync.py` — f:parse_tracker@57, f:analyze_message_for_status@249, f:extract_company_and_role@265, f:check_emails@321 (legacy production path)
- `scripts/followup-cadence.mjs`, `analyze-patterns.mjs`, `check-application-health.mjs`, `update-system.mjs`, `init-session.mjs`, `cv-sync-check.mjs`, `lint-style-guide.mjs` — see `codegraph node -f <file> --symbols-only`
- `scripts/test-*.mjs` and `tests/test_*.py` — test modules (node:test / pytest)

</details>

---

## 5. AST graph (derived from 8,793 edges)

### Subsystem coupling (source → target, semantic edge count)

| Source ↓ / Target → | dashboard | extension | gmail_agent | gmail_compose | integrations | resume | scripts | tests |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **dashboard** | 495 | 19 | 2 | 0 | 0 | 0 | 1 | 0 |
| **extension** | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 0 |
| **gmail_agent** | 4 | 0 | 196 | 0 | 0 | 0 | 1 | 9 |
| **gmail_compose** | 12 | 0 | 0 | 28 | 0 | 0 | 0 | 3 |
| **integrations** | 0 | 0 | 0 | 0 | 127 | 0 | 0 | 0 |
| **resume** | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 0 |
| **scripts** | 0 | 0 | 62 | 0 | 0 | 0 | 316 | 7 |
| **tests** | 0 | 0 | 506 | 0 | 0 | 0 | 3 | 20 |

Read: `scripts`→`gmail_agent` = 62 (legacy Gmail helpers); `tests`→`gmail_agent` = 506
(the Python test suite); `dashboard` is largely self-contained; `resume` is an
isolated island (4 internal edges, zero cross-subsystem calls) — a notable
boundary to watch (see Tier 2/3 review).

### Top cross-file dependency pairs

| # | Pair | Edges |
|---:|---|---:|
| 1 | `integrations/linkedin-scan/test/parse.test.mjs` → `lib/parse.mjs` | 65 |
| 2 | `tests/test_store.py` → `gmail_agent/store.py` | 64 |
| 3 | `scripts/test-workflow.mjs` → `scripts/lib/workflow-core.mjs` | 55 |
| 4 | `tests/test_parser.py` → `gmail_agent/parser.py` | 53 |
| 5 | `tests/test_state_machine.py` → `gmail_agent/state_machine.py` | 49 |
| 6 | `scripts/workflow-orchestrator.mjs` → `scripts/lib/workflow-core.mjs` | 45 |
| 7 | `gmail_agent/sync.py` → `gmail_agent/store.py` | 34 |
| 8 | `scripts/test-jd-scoring.mjs` → `scripts/lib/jd-scoring.mjs` | 33 |
| 9 | `scripts/linkedin_apply_new_ui.mjs` → `linkedin_apply_questionnaire.mjs` | 11 |
| 10 | `dashboard/src/components/panels/SettingsPanel.tsx` → `panels/ui.tsx` | 18 |

### Hubs by degree

- Top callers (out-degree): `answerFor` (79), `test-ats-providers.mjs` (64),
  `parse.test.mjs` (57), `linkedin_batch_apply.mjs` (51), `generateGermanCvHtml` (36),
  `cmdReadiness` (27), `applyToJob` (30), `_process_normalized` (22), `App` (19).
- Most called (in-degree): `cn` (96), `escapeHtml` (german-cv-renderer, 41),
  `log` (LinkedIn driver, 38), `bold` (CLI, 37), `fail` (orchestrator, 31),
  `can_transition` (gmail state machine, 27), `parsePostedAge` (22),
  `init_db` (18), `save_normalized_email` (17).

---

## 6. Command map (`package.json`)

| Command | Script | Role |
|---|---|---|
| `npm run doctor` | `scripts/doctor.mjs` | Prerequisite validation |
| `npm run verify` / `normalize` / `dedup` / `merge` | integrity chain | Health check, canonical statuses, dedup, TSV → tracker merge |
| `npm run sync-check` | `cv-sync-check.mjs` | CV/profile consistency |
| `npm run scan` / `scan:loop` | `scan.mjs`, `scan-loop.mjs` | ATS/HTML/Browser job scan → `data/pipeline.md` |
| `npm run workflow` | `workflow-orchestrator.mjs` | Resumable one-go pipeline (init/preflight/…/record/pdf/finalize) |
| `npm run score:jd` | `score-jd.mjs` | Deterministic advisory JD pre-score |
| `npm run update*` / `rollback` | `update-system.mjs` | Upstream sync (status currently `dismissed`) |
| `npm run liveness` | `check-liveness.mjs` | ATS posting liveness |
| `npm run github:inventory` | `create-github-inventory.mjs` | GitHub project inventory onboarding |
| `npm run cover-letter(s)` | `generate-cover-letter-pdf.mjs` | Humanized-letter → PDF gate |
| `npm run linkedin:test/fixtures/golden` | `integrations/linkedin-scan` | Scraper parser tests + fixture tooling |

Additional scripts without npm aliases are run as `node scripts/<name>.mjs` or
`python ...` (see symbol index above and `AGENTS.md` for mandatory order).

---

## 7. Data-contract quick reference

- **User-owned, never auto-overwritten:** `cv.md`, `config/profile.yml`,
  `modes/_profile.md`, `portals.yml`, `data/*`, `reports/*`, `output/*`.
- **System-owned, updatable:** `modes/*` (except `_profile.md`), `scripts/*`,
  `templates/*`, `dashboard/*`, harness docs.
- **Canonical tracker:** `data/applications.md` — add rows only by writing TSV to
  `batch/tracker-additions/` and running the merge chain.
- **Hard gates:** Germany-only locations; no unsponsored non-DE roles; never
  reconstruct posting URLs by title; two separate PDFs (CV + letter), never one
  merged package; candidate prose via `humanize-browser` skill, not CLI/orchestrator.
- **Pipeline order (never reorder):** doctor → verify → normalize → dedup → merge.

---

## 8. Companion documents

- `ARCHITECTURE_REVIEW.md` — Tier 2 (theoretical/design scan) and Tier 3 (deep code findings + prioritized improvements).
- `docs/brain/hot.md` — live operational state; `docs/brain/decisions/` — rationale behind architecture choices.
- `docs/DATA_CONTRACT.md`, `docs/scoring-analysis.md` — deeper data/scoring contracts.

*Regenerate symbol/graph sections with: `codegraph files`, `codegraph status`, and
the SQL edge queries documented in `ARCHITECTURE_REVIEW.md` (Tier 3 appendix).*
