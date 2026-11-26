/**
 * jd-scoring.mjs — deterministic pre-score + hard gates for JD ↔ profile fit.
 *
 * IMPORTANT: `triageScore` is an ADVISORY triage signal, not the report's
 * 1-5 Global Score. The Global Score stays a holistic judgment made by the
 * evaluation mode (see modes/_shared.md). This module exists to make gates,
 * evidence and missing data reproducible before an LLM ever reads the JD.
 */

const SENTENCE_RE = /[^.!?\n]+[.!?]?/g;

export function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/** Whole-word / short-acronym-safe keyword test. */
export function hasTerm(lowerText, term) {
  const t = String(term || '').toLowerCase().trim();
  if (!t) return false;
  if (/^[a-z0-9]{1,3}$/.test(t)) {
    return new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(lowerText);
  }
  return lowerText.includes(t);
}

export function sentences(text) {
  return String(text || '').match(SENTENCE_RE)?.map((s) => s.trim()).filter(Boolean) || [];
}

/** Named technologies with no evidence in the master profile — reduce match confidence. */
export const GAP_TERMS = [
  /\bgolang\b|\bgo\b(?!\s*(?:to|for|with|and|of))\b/i,
  /\bbgp\b|\banycast\b/i,
  /\benvoy\b|\bnginx\b|\bhaaproxy\b|\btraefik\b/i,
  /\bsre\b|\bdevops\b/i,
  /\bpulumi\b/i,
  /\bon-call rotations?\b/i,
  /\bcdnos?\b|\bwaf\b|\btls termination\b/i,
];

/** Skill → proof-point evidence. Weights mirror the GitHub inventory taxonomy. */
export const SKILL_EVIDENCE = [
  { weight: 1.0, terms: ['computer vision', 'object detection', 'detection', 'yolo', 'opencv', 'detectron', 'pytorch', 'image classification', 'fine-grained'], evidence: '3y production retail CV + MSc thesis (YOLOv8n 0.805 mAP50)' },
  { weight: 1.0, terms: ['visual retrieval', 'image retrieval', 'faiss', 'embeddings', 'dino', 'clip', 'metric learning', 'few-shot', 'one-shot'], evidence: 'DINOv3+MobileNetV2 93.7% top-1, 96% five-way one-shot, +36.8pp over CLIP' },
  { weight: 1.0, terms: ['python', 'fastapi', 'flask', 'django', 'rest api', 'restful', 'docker', 'sql', 'postgresql', 'terraform', 'gcp', 'cloud run', 'aws lambda'], evidence: 'Production FastAPI/GCP/terraform backend, Django REST API, 100k LOC' },
  { weight: 0.8, terms: ['machine learning', 'deep learning', 'scikit-learn', 'xgboost', 'transformers', 'llm', 'rag', 'nlp', 'model training', 'data science'], evidence: 'PyTorch training loops, Crop Disease 92.3%, credit-card fraud, Mistral 7B' },
  { weight: 0.7, terms: ['pandas', 'etl', 'data pipeline', 'data engineering', 'apache air-flow', 'airflow', 'web scraping'], evidence: '5-source sanctions ETL (Lambda, S3, DynamoDB), NSE option-chain collection' },
  { weight: 0.5, terms: ['ros2', 'gazebo', 'nav2', 'turtlebot', 'lidar', 'px4', 'pybullet', 'robotics', 'autonomous navigation'], evidence: 'Academic ROS2 projects only — no industry robotics experience' },
];

const FAMILY_TERMS = {
  computer_vision: ['computer vision', 'perception', 'object detection', 'image recognition', 'visual retrieval'],
  python_backend: ['python developer', 'python engineer', 'backend', 'software engineer', 'software developer', 'product engineer', 'fastapi', 'django'],
  ml_engineer: ['machine learning engineer', 'ml engineer', 'deep learning engineer', 'mlops'],
  robotics: ['robotics engineer', 'ros2', 'autonomous systems', 'robot perception'],
  ai_agentic: ['ai engineer', 'applied ai', 'agentic', 'llm engineer', 'generative ai'],
  data_science: ['data scientist', 'data engineer', 'analytics engineer'],
};

export function detectRoleFamily(title, jdText = '') {
  const hay = normalizeText(`${title || ''} ${String(jdText || '').slice(0, 1200)}`).toLowerCase();
  for (const [family, terms] of Object.entries(FAMILY_TERMS)) {
    if (terms.some((term) => hasTerm(hay, term))) return family;
  }
  return 'other';
}

/**
 * Hard gates require an explicit JD sentence. A keyword in a negation
 * ("no Werkstudent programme") is not a hit.
 */
export function detectHardSkips(jdText, enabledRules = []) {
  const rules = {
    werkstudent: /\b(werkstudent|working student|internship|intern\b|praktikum|thesis position)\b/i,
    freelance: /\b(freelance|freiberuflich|contractor[- ]only|independent contractor)\b/i,
    sponsorship: /\b(?:require[s]?|need[s]?|mandatory)\s+(?:employer\s+)?(?:visa\s+)?sponsorship\b|\b(?:visa\s+)?sponsorship\s+required\b|\bsponsorship\s+is\s+not\s+provided\b/i,
    annotation: /\b(manual annotation|annotation-heavy|data labelling|data labeling)\s+(is|as|will be)?\s*(the core|a core|primary)\b/i,
  };
  const hits = [];
  for (const sentence of sentences(jdText)) {
    const negated = /\b(no|not|non|kein|keine|nicht)\b/i.test(sentence.slice(0, 40));
    if (negated) continue;
    for (const [key, rx] of Object.entries(rules)) {
      const ruleEnabled = enabledRules.some((r) => String(r).toLowerCase().includes(key === 'werkstudent' ? 'werkstudent' : key === 'freelance' ? 'freelance' : key === 'sponsorship' ? 'sponsorship' : 'annotation'));
      if (ruleEnabled && rx.test(sentence)) hits.push({ rule: key, quote: sentence.slice(0, 240) });
    }
  }
  return hits;
}

function parseMoney(raw, hasK) {
  const cleaned = String(raw).replace(/[.,;:]+$/, '');
  const value = /^\d+[.,]\d{3}$/.test(cleaned) ? Number(cleaned.replace(/[.,]/g, '')) : Number(cleaned.replace(',', '.'));
  return hasK ? value * 1000 : value;
}

const GERMAN_PLACE_RE = /\b(germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|dusseldorf|leipzig|dresden|hannover|nuremberg|nürnberg|bavaria|bayern|brandenburg|essen|mainz|karlsruhe|freiburg|heidelberg)\b/i;
const NON_DE_PLACE_RE = /\b(remote[, ]+global|worldwide|europe|\beu\b|london|uk|amsterdam|warsaw|warszawa|porto|paris|zurich|luxembourg|belgium|poland|netherlands|seoul|south korea|japan|tokyo|bangalore|bellevue|saudi|apac|emea)\b/i;
const SPONSORSHIP_RE = /\b(visa sponsorship|sponsor (?:your|the) visa|employer sponsorship|work permit sponsorship|relocation sponsorship|blue card support)\b/i;

/** Germany-only residence permit gate; non-DE needs explicit sponsorship. */
export function detectLocationGate(jdText, profile = {}, source = '') {
  const hits = [];
  const quota = (profile?.visa_sponsorship_sources || []).some((entry) => {
    const needle = String(entry).replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    return needle && String(source).toLowerCase().includes(needle);
  });
  if (quota) return hits;

  const text = String(jdText || '');
  if (GERMAN_PLACE_RE.test(text)) return hits;
  for (const sentence of sentences(text)) {
    if (NON_DE_PLACE_RE.test(sentence) && !SPONSORSHIP_RE.test(text)) {
      hits.push({ rule: 'location-outside-germany-no-sponsorship', quote: sentence.trim().slice(0, 240) });
      break;
    }
  }
  return hits;
}

export function extractSignals(jdText) {
  const lower = normalizeText(jdText).toLowerCase();
  const activeLower = sentences(jdText)
    .filter((s) => !/\b(no|not|kein|keine|nicht)\b/i.test(s.slice(0, 40)))
    .join(' ')
    .toLowerCase();
  const salaryMatch = jdText.match(/(?:€|eur)\s?([\d.,]+)\s?(k)?\s*(?:-|–|to|bis)\s?(?:€|eur)?\s?([\d.,]+)\s?(k)?/i);
  let salary = null;
  if (salaryMatch) {
    salary = {
      min: parseMoney(salaryMatch[1], Boolean(salaryMatch[2] || salaryMatch[4])),
      max: parseMoney(salaryMatch[3], Boolean(salaryMatch[2] || salaryMatch[4])),
      currency: 'EUR',
    };
  } else {
    const single = jdText.match(/(?:€|eur)\s?([\d.,]{4,})\s?(k)?(?:\s*(?:per year|p\.a\.|jährlich|brutto))?/i);
    if (single) {
      const value = parseMoney(single[1], Boolean(single[2]));
      salary = { min: value, max: value, currency: 'EUR' };
    }
  }

  const germanLevel = /verhandlungssicher|native|muttersprach|c1/i.test(activeLower)
    ? 'C1'
    : /\bb2\b|gute deutschkenntnisse/i.test(activeLower)
      ? 'B2'
      : /\bb1\b/i.test(activeLower) ? 'B1' : null;

  return {
    salary,
    germanLevel,
    senior: /\b(senior|sr\.?|lead|principal|staff|director|head of|chief)\b/i.test(activeLower),
    clearance: /\b(ü2|ü3|sicherheitsüberprüfung|security clearance|classified)\b/i.test(activeLower),
    onsiteOutsideGermany: /\b(porto|warsaw|warszawa|helsinki|tokyo|bangalore|on-site outside germany)\b/i.test(activeLower)
      && !/\b(berlin|munich|münchen|hamburg|germany|deutschland)\b/i.test(activeLower),
    agency: /\b(our client|recruitment agency|on behalf of our client)\b/i.test(activeLower),
    years: (activeLower.match(/(\d+)\+?\s*(?:years|yrs|jahre)/) || [])[1] || null,
    startup: /\b(startup|scale-up|series [a-c]|seed)\b/i.test(activeLower),
  };
}

export function scoreTechnicalEvidence(jdText, profile = {}) {
  const lower = normalizeText(jdText).toLowerCase();
  let earned = 0;
  let possible = 0;
  const hits = [];
  for (const bucket of SKILL_EVIDENCE) {
    const matched = bucket.terms.filter((t) => hasTerm(lower, t));
    possible += bucket.weight * Math.min(1, matched.length / 2);
    if (matched.length) {
      earned += bucket.weight * Math.min(1, matched.length / 2);
      hits.push({ evidence: bucket.evidence, terms: matched });
    }
  }
  const gapHits = GAP_TERMS.filter((rx) => rx.test(lower)).map((rx) => rx.source);
  if (!hits.length) return { score: null, confidence: 'unknown', hits: [], gaps: gapHits, reason: 'no recognised skill evidence in JD' };
  const coverage = possible ? earned / possible : 0;
  const gapPenalty = Math.min(1.5, 0.5 * gapHits.length);
  const score = Math.max(1, Math.min(5, Math.round(((1 + 4 * coverage) - gapPenalty) * 10) / 10));
  return {
    score,
    confidence: coverage >= 0.6 && !gapHits.length ? 'supported' : 'partial',
    hits,
    gaps: gapHits,
    coverage: Math.round(coverage * 100) / 100,
    reason: gapHits.length ? `${gapHits.length} named requirement(s) with no profile evidence` : '',
  };
}

export function scoreNorthStar(family, profile = {}) {
  const scores = {
    computer_vision: 5.0,
    python_backend: 4.7,
    ml_engineer: 4.2,
    ai_agentic: 3.8,
    data_science: 3.2,
    robotics: 2.6,
    other: 2.0,
  };
  const declared = profile?.target_roles?.declared_primary || 'Computer Vision Engineer';
  const cvPrimary = /computer vision/i.test(declared);
  const value = scores[family] ?? scores.other;
  return {
    score: cvPrimary && family === 'computer_vision' ? 5.0 : value,
    confidence: family === 'other' ? 'partial' : 'supported',
    reason: `family=${family}; execution order Python/software-first, declared primary=${declared}`,
  };
}

/** Posting age — "early to rise, early to win". */
export function extractPostedAt(text) {
  const iso = String(text || '').match(/(?:\*\*Date:\*\*|publishedAt|posted(?: on)?|veröffentlicht)[:\s]*(\d{4}-\d{2}-\d{2})/i);
  if (iso) return iso[1];
  const daysAgo = String(text || '').match(/\b(\d+)\s+days?\s+ago\b/i);
  if (daysAgo) return new Date(Date.now() - Number(daysAgo[1]) * 86400000).toISOString().slice(0, 10);
  return null;
}

export function scoreFreshness(postedAt) {
  if (!postedAt) return { score: 3, delta: 0, confidence: 'unknown', reason: 'posting date not in JD — no age adjustment' };
  const days = Math.floor((Date.now() - Date.parse(`${postedAt}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(days)) return { score: 3, delta: 0, confidence: 'unknown', reason: 'unparseable posting date' };
  if (days <= 7) return { score: 5, delta: 0.3, confidence: 'supported', reason: `posted ${days}d ago — early` };
  if (days <= 30) return { score: 4, delta: 0.1, confidence: 'supported', reason: `posted ${days}d ago — current` };
  if (days <= 90) return { score: 3, delta: -0.3, confidence: 'supported', reason: `posted ${days}d ago — stale` };
  return { score: 2, delta: -1.0, confidence: 'supported', reason: `posted ${days}d ago — likely filled` };
}

export function scoreComp(signals, profile = {}) {
  if (!signals.salary) return { score: null, confidence: 'unknown', reason: 'no salary in JD — do not treat as zero' };
  const floor = Number(String(profile?.compensation?.minimum || '€48K').replace(/[^\d.]/g, '')) * (/K/i.test(profile?.compensation?.minimum || '') ? 1000 : 1);
  const blueCard = 45934.2;
  const mid = (signals.salary.min + signals.salary.max) / 2;
  let score = mid >= 50000 ? 4.5 : mid >= floor ? 3.5 : 1.5;
  if (mid < blueCard) score = Math.min(score, 2.5);
  return {
    score,
    confidence: 'supported',
    reason: `midpoint=€${Math.round(mid)}; walk-away=€${floor}; blue-card eligible=${mid >= blueCard}`,
    blueCardEligible: mid >= blueCard,
  };
}

export function scoreCulture(jdText, profile = {}) {
  const lower = normalizeText(jdText).toLowerCase();
  const require = profile?.culture_screen?.require || [];
  if (!require.length) return { score: 3, confidence: 'partial', reason: 'no culture_screen criteria configured' };
  const checks = [
    { label: 'small team / startup', ok: /\b(startup|scale-up|small team|1-100|flat (structure|hierarchy))\b/i.test(lower) },
    { label: 'English working language', ok: /\b(english|international team)\b/i.test(lower) },
    { label: 'junior/mid level', ok: /\b(junior|mid-level|entry level|focus on learning)\b/i.test(lower) },
    { label: 'hands-on ownership', ok: /\b(own(endership)?|build|ship|end-to-end)\b/i.test(lower) },
  ];
  const positive = checks.filter((c) => c.ok).length;
  const contradicted = /\b(agency|outsourc|pure research|phd required|senior management)\b/i.test(lower);
  const score = contradicted ? 2 : positive >= 3 ? 4.5 : positive >= 1 ? 3 : profile?.culture_screen?.deprioritize_if_absent ? 2 : 3;
  return { score, confidence: positive ? 'partial' : 'unknown', reason: `${positive}/${checks.length} culture criteria observed`, checks };
}

export function redFlagAdjustments(signals, profile = {}) {
  const flags = [];
  if (signals.senior) flags.push({ flag: 'senior-title', delta: -1.5 });
  if (signals.germanLevel === 'C1') flags.push({ flag: 'c1-german', delta: -1.0 });
  if (signals.clearance) flags.push({ flag: 'security-clearance', delta: -1.0 });
  if (signals.onsiteOutsideGermany) flags.push({ flag: 'onsite-outside-germany', delta: -1.5 });
  const have = Number(profile?.master_profile?.years_relevant ?? 4);
  const need = Number(signals.years ?? 0);
  if (need > have) flags.push({ flag: `years-required-${need}-vs-${have}`, delta: Math.max(-1.5, -0.5 * (need - have)) });
  return { flags, total: flags.reduce((sum, f) => sum + f.delta, 0) };
}

/**
 * Advisory triage pre-score. Dimensions with no evidence are excluded and
 * renormalised; confidence is downgraded rather than silently neutralised.
 */
export function scoreJobAgainstProfile(jdText, title = '', profile = {}, source = '') {
  const text = normalizeText(jdText);
  const signals = extractSignals(text);
  const hardSkips = [
    ...detectHardSkips(text, profile?.hard_skips || []),
    ...detectLocationGate(text, profile, source),
  ];
  const family = detectRoleFamily(title, text);
  const postedAt = extractPostedAt(text);
  const dimensions = {
    cvMatch: scoreTechnicalEvidence(text, profile),
    northStar: scoreNorthStar(family, profile),
    comp: scoreComp(signals, profile),
    culture: scoreCulture(text, profile),
    freshness: scoreFreshness(postedAt),
  };
  const redFlags = redFlagAdjustments(signals, profile);
  const weights = { cvMatch: 0.45, northStar: 0.25, comp: 0.15, culture: 0.15, freshness: 0.05 };
  const available = Object.entries(dimensions).filter(([, d]) => typeof d.score === 'number');
  const weightSum = available.reduce((sum, [k]) => sum + weights[k], 0);
  const raw = available.reduce((sum, [k, d]) => sum + weights[k] * d.score, 0) / (weightSum || 1)
    + redFlags.total + dimensions.freshness.delta;
  const triageScore = available.length ? Math.max(1, Math.min(5, Math.round(raw * 10) / 10)) : null;
  const unknown = Object.entries(dimensions).filter(([, d]) => d.confidence !== 'supported').map(([k]) => k);
  const confidence = hardSkips.length || !available.length || unknown.length >= 3
    ? 'Low'
    : unknown.length ? 'Medium' : 'High';
  const gaps = Object.entries(dimensions)
    .filter(([, d]) => d.confidence !== 'supported')
    .map(([k, d]) => `${k}: ${d.reason || d.confidence}`);
  return {
    triageScore,
    confidence,
    family,
    hardSkips,
    signals,
    dimensions,
    redFlags,
    gaps,
    band: triageScore === null ? 'insufficient-evidence' : triageScore >= 4.5 ? 'strong' : triageScore >= 4 ? 'apply' : triageScore >= 3.5 ? 'conditional' : 'skip',
    note: 'triageScore is advisory; the report Global Score remains a holistic judgment (modes/_shared.md).',
  };
}
