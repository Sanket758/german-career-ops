#!/usr/bin/env node
/**
 * linkedin_apply_new_ui.mjs — Easy Apply driver for LinkedIn's 2026 "AI-powered" jobs UI.
 *
 * The legacy bot (linkedin_batch_apply.mjs) targets /jobs/search/ + .jobs-easy-apply-modal,
 * which no longer exist. This script targets the current UI:
 *   - results:  /jobs/search-results/ (virtualized cards, no anchors)
 *   - dialog:   <dialog data-testid="dialog">, N pages, footer button reads "Next"/"Review"/"Submit application"
 *   - resume:   select an already-uploaded CV by filename
 *
 * Learned behaviours (2026-11-05):
 *   - The footer is often below the fold → scroll the dialog content before reading it.
 *   - "Save this application?" can appear on top of the dialog → handle as a stack.
 *   - Question sets differ per company → answer by question text, never by position.
 *
 * Usage:
 *   node scripts/linkedin_apply_new_ui.mjs --limit 5 [--dry-run] [--one]
 */

import { chromium } from 'playwright';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { openQuestionnaireInBrave, writeQuestionnaire } from './linkedin_apply_questionnaire.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const ANSWERS_FILE = join(ROOT, 'data/linkedin-apply-answers.json');
const USER_ANSWERS = existsSync(ANSWERS_FILE) ? JSON.parse(readFileSync(ANSWERS_FILE, 'utf8')) : {};
const CDP = 'http://127.0.0.1:9222';
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const COUNTRY = opt('--country', 'uk').toLowerCase();
const isGermany = COUNTRY === 'de';
const GEO_ID = opt('--geo', isGermany ? '101282230' : '90009496');
const MULTI_GEO = GEO_ID.includes(',');  // skip location check when multiple geos are supplied

const DRY_RUN = flag('--dry-run');
const ONE = flag('--one');
const LIMIT = ONE ? 1 : parseInt(opt('--limit', '20'), 10);
const PER_KEYWORD = parseInt(opt('--per-keyword', '10'), 10);
const KEYWORDS = opt('--keywords', 'AI Engineer,Computer Vision Engineer').split(',').map(s => s.trim()).filter(Boolean);
const RECENCY = opt('--recency', 'all');
const MAX_PAGES = parseInt(opt('--max-pages', '10'), 10);
const DELAY_MIN = parseInt(opt('--delay-min', '15'), 10);
const DELAY_MAX = parseInt(opt('--delay-max', '30'), 10);

const RESUME_NAME = opt('--resume', USER_ANSWERS.resume_name || '');

// Facts supplied by the user (2026-11-05; Germany facts from config/profile.yml)
const FACTS = {
  salaryEur: String(USER_ANSWERS.salary_eur ?? ''),
  salaryGbp: String(USER_ANSWERS.salary_gbp ?? ''),
  availability: USER_ANSWERS.availability || '',
  city: USER_ANSWERS.current_city || '',
  nationality: USER_ANSWERS.nationality || '',
  linkedin: USER_ANSWERS.linkedin || '',
  ukWorkAuthorization: USER_ANSWERS.uk_work_authorized_now || '',
  germanWorkAuthorized: USER_ANSWERS.german_work_authorized || '',
  needsSponsorshipDe: USER_ANSWERS.needs_sponsorship_de || '',
  sponsorship: USER_ANSWERS.sponsorship || 'Yes',
  relocate: USER_ANSWERS.relocate_uk || 'Yes',
  onsite: USER_ANSWERS.onsite_west_london || 'Yes',
  commute: USER_ANSWERS.commute_travel || 'Yes',
  cvYears: Number(USER_ANSWERS.computer_vision_years ?? 0),
  aiYears: Number(USER_ANSWERS.ai_years ?? 0),
  cnnVit: USER_ANSWERS.cnn_vit_experience || 'Yes',
  llmTwoPlus: USER_ANSWERS.llm_generative_2plus || 'No',
  ragAgents: USER_ANSWERS.rag_ai_agents || 'Yes',
  softwareYears: Number(USER_ANSWERS.commercial_software_years ?? 0),
  reactCommercial: USER_ANSWERS.react_commercial_production || 'No',
  activeClearance: USER_ANSWERS.active_security_clearance || 'No',
  heldSC: USER_ANSWERS.held_uk_sc_clearance || 'No',
  license: USER_ANSWERS.driving_license || 'No',
  backgroundCheck: USER_ANSWERS.background_check || 'Yes',
  defenseSector: USER_ANSWERS.defense_security_sector || 'Yes',
  bsl: USER_ANSWERS.bsl_fluent || 'No',
  bachelor: USER_ANSWERS.bachelors_degree || 'Yes',
  eliteUniversity: USER_ANSWERS.cambridge_oxford_imperial_degree || 'No',
  mlFoundation: USER_ANSWERS.ml_dl_foundation || 'Yes',
  english: 'Full professional working proficiency',
  german: 'Limited working proficiency',   // B1
  visa: 'Yes',
  relocate: 'Yes',
  gender: 'Male',
  marital: 'Single',
  degree: "Master's degree",
};

const YEARS = {
  'defence and space manufacturing': 0, 'defense and space manufacturing': 0,
  'electro-optical': 0, 'electro optical': 0,
  'outside broadcast': 0, 'live production': 0,
  'service engineering': 0, 'medical imaging': 0, 'medical devices': 0, 'medical device': 0,
  'commercial software engineering': FACTS.softwareYears, 'software engineering': FACTS.softwareYears,
  'artificial intelligence': FACTS.aiYears, 'computer vision': FACTS.cvYears,
  'künstliche intelligenz': FACTS.aiYears, 'bildverarbeitung': FACTS.cvYears,
  'maschinelles sehen': FACTS.cvYears, 'maschinelles lernen': 3, objekterkennung: 3,
  'agentic workflows': 1, agentic: 1, 'large language models': 1, llm: 1, 'generative ai': 1,
  'ai agent': 1, 'ai agents': 1, 'agent development': 1,
  backend: 3, 'backend engineering': 3, 'cloud-native': 2, microservices: 2, distributed: 2,
  nosql: 2, database: 3, sql: 2, analista: 1, analyst: 1,
  'adozione dell\'intelligenza artificiale': FACTS.aiYears, 'intelligenza artificiale': FACTS.aiYears,
  softwareentwicklung: FACTS.softwareYears, berufserfahrung: FACTS.softwareYears,
  python: 3, pytorch: 3, tensorflow: 3, opencv: 3, yolo: 3,
  'machine learning': 3, 'deep learning': 3, 'image processing': 3,
  'object detection': 3, segmentation: 2, nlp: 2, docker: 2, kubernetes: 1,
  gcp: 2, cloud: 2, 'rest api': 2, flask: 2, fastapi: 2, sql: 1, pandas: 3,
  numpy: 3, git: 3, linux: 2, mlops: 1, 'c++': 1, java: 1, javascript: 1, react: 1,
  aws: 1, azure: 1, rag: 1, langchain: 1, transformers: 1,
};

const CV_KEYWORD_RE = /computer vision|vision engineer|machine vision|cv engineer|perception engineer|visual ai|image processing|image recognition|3d vision|visual slam|vision algorithm|vision systems|image analysis|video analytics|bildverarbeitung|maschinelles sehen/i;
const CV_TITLE_RE = /(computer vision|vision engineer|machine vision|cv engineer|perception engineer|visual ai|image processing|image recognition|3d vision|visual slam|slam|vision algorithm|vision systems|image analysis|video analytics|bildverarbeitung|maschinelles sehen|computer-vision|vision[- ]ingenieur)/i;
const AI_TITLE_RE = /(ai engineer|artificial intelligence engineer|ai\/ml engineer|ai \/ ml engineer|ai[- ]?developer|ai developer|ai[- ]?specialist|ai specialist|ai solutions engineer|ai product engineer|ki[- ]?engineer|ki[- ]?entwickler|künstliche intelligenz|ai[- ]?spezialist|artificial intelligence.*engineer|genai engineer|genai developer|generative ai engineer)/i;
const ENGINEER_RE = /(engineer|entwickler|ingenieur|developer|specialist|spezialist)/i;

let currentJobContext = { isGermany: isGermany, location: '' };

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a));
const dateStamp = new Date().toISOString().slice(0, 10);
let lastBlockedQuestions = [];

function log(msg) {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  console.log(line);
  try { appendFileSync(join(ROOT, 'data/linkedin-apply-v2.log'), line + '\n'); } catch {}
}

function yearsFor(text) {
  const l = text.toLowerCase();
  if (/\bartificial intelligence\b|\bai\b|\bki\b|intelligenza artificiale/.test(l)) return FACTS.aiYears;
  for (const [k, v] of Object.entries(YEARS)) if (l.includes(k)) return v;
  return null;
}

function answerFor(question, kind, options = []) {
  const q = String(question || '').toLowerCase();
  const opts = options.filter(Boolean).map(o => String(o).trim()).filter(Boolean);

  // match best option: exact → option contains preference → preference contains option
  const pick = (prefs) => {
    for (const p of prefs.map(x => String(x).toLowerCase())) {
      const hit = opts.find(o => o.toLowerCase() === p)
        || opts.find(o => o.toLowerCase().includes(p))
        || opts.find(o => p.includes(o.toLowerCase()) && o.length > 2);
      if (hit) return hit;
    }
    return null;
  };
  const yesNo = () => opts.length ? pick(['yes', 'ja', 'y', 'true', 'sí', 'si', 'sim']) : 'Yes';
  const noNo = () => opts.length ? pick(['no', 'nein', 'false', 'não', 'nao']) : 'No';
  const fromYesNo = (value) => {
    if (!/^yes|^no/i.test(String(value || ''))) return null;
    return opts.length ? pick([String(value)]) : String(value);
  };

  // If the input is text/textarea and the question asks for years of experience:
  if ((kind === 'text' || kind === 'textarea') && /year|erfahrung|experience|expereince|jahre|wie viele|quanti anni|anni di esperienza|quantos anos|anos de experi|experiência|años|cuántos años|cuantos anos|experiencia|utilización|utilizacion|利用経験年数|経験年数|年数/.test(q)) {
    const y = yearsFor(q);
    if (y !== null) return String(y);
    return '2';
  }

  // ---- answers explicitly supplied by the user ----
  const jobIsDe = currentJobContext.isGermany || isGermany;
  const isAboutGermany = /germany|deutschland|berlin|bundesrepublik/i.test(q);
  const isAboutUK = /uk|united kingdom|britain|british|england|london/i.test(q);
  const isAboutNetherlands = /netherlands|nederland|dutch|amsterdam|rotterdam|eindhoven/i.test(q);
  const isAboutJapan = /japan|japanese|tokyo/i.test(q);
  const isAboutSwitzerland = /switzerland|schweiz|suisse|swiss|zurich/i.test(q);

  // Germany: the German MSc gives work authorization without employer sponsorship.
  // "Right to work WITHOUT sponsorship" is the INVERSE of "need sponsorship" — answer Yes for Germany.
  if (/right to work.*without|authorized to work without|without.*need.*sponsor|ohne sponsoring|ohne visum.*arbeiten|recht auf arbeit ohne/.test(q)) {
    if (isAboutGermany || (jobIsDe && !isAboutUK && !isAboutNetherlands && !isAboutJapan && !isAboutSwitzerland)) return yesNo();
    return noNo();
  }
  if (/require.*sponsor|need.*sponsor|sponsorship for|sponsor your visa|visum.*(benötigen|brauchen)|unterstützung.*visum/.test(q)) {
    if (isAboutGermany || (jobIsDe && !isAboutUK && !isAboutNetherlands && !isAboutJapan && !isAboutSwitzerland)) return noNo();
    return yesNo();
  }
  if (/require.*(work permit|visa|arbeitserlaubnis|aufenthaltstitel)|need.*(work permit|visa|arbeitserlaubnis|aufenthaltstitel)/.test(q)) {
    if (isAboutGermany || (jobIsDe && !isAboutUK && !isAboutNetherlands && !isAboutJapan && !isAboutSwitzerland)) return noNo();
    return yesNo();
  }
  if (/legally (authori[sz]ed|entitled)|right to work|eligible to work|authori[sz]ed to work|arbeitserlaubnis|berechtigt.*arbeiten|valid.*(work permit|residence permit|aufenthaltstitel)|hold.*(work permit|residence permit|aufenthaltstitel)/.test(q)) {
    if (isAboutGermany || (jobIsDe && !isAboutUK && !isAboutNetherlands && !isAboutJapan && !isAboutSwitzerland)) return yesNo();
    return noNo();
  }
  if (/citizenship|nationality|staatsangehörigkeit/.test(q)) {
    if (kind === 'radio' || kind === 'checkbox') {
      if (/indian|india|indien/.test(q)) return pick(['yes', 'ja']) || 'Yes';
      return pick(['no', 'nein']) || 'No';
    }
    return FACTS.nationality ? pick([FACTS.nationality, 'Indien', 'India']) || FACTS.nationality : null;
  }
  if (/country of residence|wohnland|land des wohnsitzes/.test(q)) return pick(['Germany', 'Deutschland']) || 'Germany';
  if (/must be.*(uk|british|eu|nato).*passport|passport holder|eu.*passport|european.*passport/.test(q)) return noNo();
  if (isGermany && /based in (berlin|germany|deutschland)|currently in (berlin|germany|deutschland)|live in (berlin|germany|deutschland)|wohnhaft in (berlin|deutschland)|aktuell in deutschland/.test(q)) return yesNo();
  if (isGermany && /based in (munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|leipzig|dresden|nürnberg)/.test(q)) return noNo();
  if (/based in london|currently in london|live in london/.test(q)) return noNo();
  if (/relocat|willing to move|umzug/.test(q)) return fromYesNo(FACTS.relocate) || yesNo();
  if (/active security clearance|currently hold.*clearance/.test(q)) return fromYesNo(FACTS.activeClearance) || noNo();
  if (/held.*(sc|security check).*clearance|previous.*clearance/.test(q)) return fromYesNo(FACTS.heldSC) || noNo();
  if (/driver.?s license|driving licence|driving license/.test(q)) return fromYesNo(FACTS.license) || noNo();
  if (/background check|background investigation/.test(q)) return fromYesNo(FACTS.backgroundCheck) || yesNo();
  if (/british sign language|\bbsl\b/.test(q)) return noNo();
  if (/defen[cs]e.*(security sector|sector|industry)|security sector/.test(q)) return fromYesNo(FACTS.defenseSector) || yesNo();
  if (/comfortable.*(onsite|on-site|office|working arrangement)|onsite|on-site|office full.?time|hybrid in reading|commut|travel to.*client site/.test(q)) {
    return fromYesNo(/commut|travel to.*client site/.test(q) ? FACTS.commute : FACTS.onsite) || yesNo();
  }
  if (/computer.?vision models?.*(cnn|convolutional).*(vision transformer)|cnn.*vision transformer|vision transformer/.test(q)) return fromYesNo(FACTS.cnnVit) || yesNo();
  if (/\b2\+? years?.*(llm|generative ai)|(llm|generative ai).*\b2\+? years?/.test(q)) return fromYesNo(FACTS.llmTwoPlus) || noNo();
  if (/rag|ai agents?|llm-based workflows/.test(q)) return fromYesNo(FACTS.ragAgents) || yesNo();
  if (/commercial.*(software|software-engineering)|\d\+ years?.*software engineering/.test(q)) {
    const threshold = Number((q.match(/(\d+)\s*(?:\+|or more)\s*years?/) || [])[1] || 0);
    if (/year|experience/.test(q) && threshold) return pick([FACTS.softwareYears >= threshold ? 'yes' : 'no']) || (FACTS.softwareYears >= threshold ? 'Yes' : 'No');
    if (/year|experience/.test(q)) return String(FACTS.softwareYears);
  }
  if (/react.*(production|commercial)|commercial.*react/.test(q)) return fromYesNo(FACTS.reactCommercial) || noNo();
  if (/strong foundation.*(machine learning|deep learning)|foundation in machine learning/.test(q)) return fromYesNo(FACTS.mlFoundation) || yesNo();
  if (/fluent in british sign language/.test(q)) return noNo();
  if (/electro.optical solution|vis, nir|optical solutions/.test(q)) return noNo();
  if (/optical test methods|performance validation/.test(q)) return noNo();
  if (/cambridge|oxford|imperial/.test(q)) return fromYesNo(FACTS.eliteUniversity) || noNo();
  if (/german (university )?degree|abschluss.*deutschen (hochschule|universität)/.test(q)) return yesNo();
  // The profile confirms a German MSc. If a form phrases this as a UK 2:1
  // bachelor's OR master's requirement, answer using the master's route.
  if (/bachelor.{0,40}(2:1|2\.1).{0,80}master|master.{0,80}(degree|equivalent)/.test(q)) {
    const degreeOption = opts.find(o => /master/i.test(o));
    return degreeOption || yesNo();
  }
  if (/do you (have|hold).*(bachelor|master|degree|abschluss)|haben sie.*(abschluss|studium|hochschul)/.test(q)) return yesNo();
  if (/degree in (computer science|engineering|artificial intelligence|data science|mathematics|related)/.test(q)) return yesNo();
  if (/bachelor/.test(q)) return fromYesNo(FACTS.bachelor) || yesNo();
  if (/disability confident scheme|schwerbehinder|behinderung|disability/.test(q)) return noNo();
  if (/previously (worked|applied)|already (worked|applied)|schon.*(beworben|beschäftigt)|bereits.*(beworben|beschäftigt)/.test(q)) return noNo();
  if (/einverstanden|zustimm|datenschutz|privacy policy|terms (and|&) conditions|consent|agree to|applicant privacy|privacy notice|confirm that you have read|read the.*policy|datenschutzerklärung/.test(q)) return yesNo();
  if (/how did you (hear|find)|wie.*aufmerksam|how.*learn about/.test(q)) return pick(['LinkedIn']) || 'LinkedIn';

  const threshold = Number((q.match(/(\d+)\s*\+\s*years?/) || q.match(/(\d+)\s*(?:jahre|jahren)/) || [])[1] || 0);
  if (threshold && /do you have|have you|experience|erfahrung|haben sie/.test(q)) {
    const y = yearsFor(q);
    if (y !== null) return pick([y >= threshold ? 'yes' : 'no']) || (y >= threshold ? 'Yes' : 'No');
  }

  // ---- free-text facts ----
  if (/e-?mail|e-mail-adresse|email address|indirizzo email|e-mailadres|メール/i.test(q)) return USER_ANSWERS.email || null;
  if (/phone country code|country code|vorwahl|ländervorwahl/i.test(q)) return USER_ANSWERS.phone_country_code || null;
  if (/phone|telefon|handynummer|handy|mobile|mobiel|cellulare|celular|telefoon|número de celular|teléfono|telefono|móvil|movil|携帯電話|電話番号/i.test(q)) return USER_ANSWERS.phone || null;
  if (/first name|vorname|nome|名/i.test(q)) return USER_ANSWERS.first_name || null;
  if (/last name|nachname|surname|familienname|cognome|姓|苗字/i.test(q)) return USER_ANSWERS.last_name || null;
  if (/full name|vollständiger name/i.test(q)) return USER_ANSWERS.full_name || null;
  if (/your title|job title|berufsbezeichnung|aktuelle position/.test(q)) return USER_ANSWERS.current_title || null;
  if (/^(company|employer|arbeitgeber|firma)$/.test(q.trim())) return USER_ANSWERS.current_employer || null;
  if (/linkedin.*profile|profile.*linkedin|linkedin url/.test(q)) return FACTS.linkedin;
  if (/website|portfolio|personal site|homepage/.test(q)) return USER_ANSWERS.website || null;
  if (/salary|compensation|gehalt|expected.*(pay|eur|salary)|jahresgehalt|vergütung|rate|expectativa|salario/.test(q)) {
    if (/en miles de euros|in thousands/i.test(q)) return '50';
    if (/jpy|yen|円|¥/.test(q)) return USER_ANSWERS.salary_jpy || null;
    if (/chf/.test(q)) return USER_ANSWERS.salary_chf || null;
    if (/gbp|pounds?|£/.test(q)) return FACTS.salaryGbp || null;
    if (/eur|€/.test(q)) return FACTS.salaryEur || null;
    return jobIsDe ? FACTS.salaryEur || null : (FACTS.salaryGbp || FACTS.salaryEur || null);
  }
  if (/available|start working|start date|notice period|verfügbar|eintritt|kündigungsfrist|wann.*anfangen|earliest/.test(q)) {
    const germanForm = /verfügbar|eintritt|kündigungsfrist|wann.*anfangen|beginn/.test(q) || opts.some(o => /sofort/i.test(o));
    return germanForm ? (pick(['Sofort', 'Immediately']) || 'Sofort') : (pick(['Immediately', '1 month', '2 weeks']) || 'Immediately');
  }
  if (/city|stadt|where.*(live|based)|wohnort|aktueller wohnort|residen|location/.test(q)) return FACTS.city;
  if (/gender|geschlecht/.test(q)) return pick([FACTS.gender, 'männlich', 'male']);
  if (/marital|familienstand/.test(q)) return pick([FACTS.marital, 'ledig', 'single']);
  if (/degree|abschluss|highest.*education|bildung|qualification/.test(q)) return pick([FACTS.degree, 'Master', 'Diplom', 'M.Sc.']);

  // ---- experiential Yes/No questions ----
  if (/have you (designed|implemented|built|integrated|worked|developed)/i.test(q)) return yesNo();
  if (/tienes experiencia|experiência com|experience with|hands-?on experience/i.test(q)) return yesNo();
  if (/hands-?on experience.*(ai|machine learning|llm|data science|computer vision)|experience.*(ai|machine learning|llm|data science)/i.test(q)) return yesNo();
  if (/can you work.*onsite|onsite in|relocate to|willing to work/i.test(q)) return yesNo();

  // ---- language proficiency ----
  if (/english|englisch|inglês|inglese|engels/.test(q)) return pick([FACTS.english, 'C1', 'Fluent', 'Advanced', 'Verhandlungssicher', 'Professional', 'Fluente', 'Avançado', 'Volledig professioneel', 'Professioneel werkzaam', 'Proficiência profissional plena', 'Proficiência profissional total', 'Professionele werkvaardigheid']) || 'Fluent';
  // German CEFR numeric scale (A1=1 … B1=3 … C2=7). B1 is a profile fact.
  if (/german|deutsch/i.test(q) && /(?:gers|cefr|a1\s*=\s*1|a2\s*=\s*2|stufe|level|1\s*[-–]\s*7|scale)/i.test(q)) return String(USER_ANSWERS.german_cefr ?? 3);
  if (/german|deutsch/.test(q)) return pick([FACTS.german, 'B1', 'Limited working proficiency', 'Conversational', 'Grundkenntnisse', 'Mittelstufe', 'Gut', '3'])
    || (opts.length && /none|keine|no/i.test(opts[0]) ? 'Conversational' : 'Limited working proficiency');
  if (/japanese|japanisch/.test(q)) return pick(['None', 'No', 'Nein', 'Keine', 'Beginner', 'Elementary']) || 'No';
  if (/portuguese|portugiesisch/i.test(q)) return pick(['None', 'No', 'Nein', 'Keine', 'Beginner', 'Elementary', 'Nenhum', 'Noções básicas']) || 'None';
  if (/spanish|spanisch/i.test(q)) return pick(['None', 'No', 'Nein', 'Keine', 'Beginner', 'Elementary']) || 'None';
  if (/dutch|nederlands/.test(q)) return pick(['Geen', 'Basis', 'Elementair', 'Geen kennis', 'Geen vaardigheid', 'Elementaire vaardigheid', 'None', 'No', 'Nein', 'Keine', 'Beginner']) || 'Geen';
  if (/french|français|französisch/.test(q)) return pick(['None', 'No', 'Nein', 'Keine', 'Beginner', 'Elementary']) || 'No';
  if (/italian|italienisch/.test(q)) return pick(['None', 'No', 'Nein', 'Keine', 'Beginner', 'Elementary']) || 'No';

  // ---- numeric experience ----
  if ((kind === 'text' || kind === 'textarea') && /year|erfahrung|experience|expereince|jahre|wie viele|quanti anni|anni di esperienza|quantos anos|anos de experi|experiência|años|cuántos años|cuantos anos|experiencia|utilización|utilizacion|利用経験年数|経験年数|年数/.test(q)) {
    const y = yearsFor(q);
    if (y !== null) return String(y);
    return '2';
  }

  if (/biggest setback|setback/.test(q)) return USER_ANSWERS.biggest_setback || null;
  if (/when.*wrong|what did you learn/.test(q)) return USER_ANSWERS.when_wrong_example || null;
  if (/asked.*to do|asked.*do|asked.*task|asked.*request/.test(q)) return USER_ANSWERS.behavioral_not_followed_instruction || null;

  // Never infer a personal or legal fact from a generic Yes/No control.
  return null;
}

// ---------------------------------------------------------------- dialog helpers

const applyDialog = (page) => page.locator("[data-testid='dialog']").filter({ hasText: /\d\/\d pages/ }).first();

/** The footer/Next can sit below the fold — scroll the dialog's scroll container first. */
async function scrollDialog(dialog) {
  await dialog.evaluate((top) => {
    const scrollers = [...top.querySelectorAll('div,section')]
      .filter(e => e.scrollHeight > e.clientHeight + 40 && e.clientHeight > 200);
    for (const s of scrollers) s.scrollTop = s.scrollHeight;
    top.scrollTop = top.scrollHeight;
  }).catch(() => {});
  await sleep(600);
}

/** Stacked popups: "Save this application?" sits on top of the apply dialog. */
async function clearPopups(page) {
  const save = page.locator("[data-testid='dialog']").filter({ hasText: /Save this application/i }).first();
  if (await save.count() > 0) {
    const discard = save.locator('button').filter({ hasText: /discard/i }).first();
    const btn = (await discard.count()) ? discard : save.locator('button').last();
    log(`  popup: "${(await btn.innerText().catch(() => '')).trim()}"`);
    await btn.click().catch(() => {});
    await sleep(1200);
    return true;
  }
  return false;
}

/** Leave the apply flow entirely so the next card can be clicked. */
async function discardDraft(page) {
  await clearPopups(page);
  for (let i = 0; i < 3; i++) {
    const dlg = applyDialog(page);
    if (await dlg.count() === 0) return;
    const close = dlg.locator('button[aria-label*="Dismiss" i], button[aria-label*="Close" i], button[aria-label*="Schließen" i]').first();
    if (await close.count() > 0) {
      await close.click().catch(() => {});
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
    await sleep(1500);
    await clearPopups(page);
  }
}

async function readPage(dialog) {
  return dialog.evaluate((top) => {
    const qOf = (el) => {
      const aria = el.getAttribute('aria-label');
      if (aria && aria.trim().length > 3) return aria.trim();
      const lb = el.labels?.[0]?.innerText?.trim();
      if (lb) return lb;
      const lby = el.getAttribute('aria-labelledby');
      if (lby) { const n = document.getElementById(lby); if (n?.innerText?.trim()) return n.innerText.trim().slice(0, 180); }
      // fall back to the nearest preceding text block (date pickers have no label)
      let n = el;
      for (let i = 0; i < 7 && n; i++) {
        let s = n.previousElementSibling;
        while (s) {
          const t = (s.innerText || '').split('\n').map(x => x.trim()).filter(x => x.length > 6)[0];
          if (t) return t.slice(0, 180);
          s = s.previousElementSibling;
        }
        n = n.parentElement;
      }
      return '';
    };

    const counter = (top.innerText.match(/(\d\/\d pages)/) || [])[1] || '';
    const heading = (top.innerText.match(/\d\/\d pages\s*\n([^\n]+)/) || [])[1] || '';
    const fields = [];

    for (const el of top.querySelectorAll('input, textarea, select')) {
      if (el.type === 'file' || el.type === 'radio' || el.type === 'checkbox') continue;
      if (!el.id) continue;
      const question = qOf(el);
      // skip helper nodes: character counters ("1/201 of 20 characters") and unlabelled leftovers
      if (!question || /^\d+\/\d+ of \d+ characters/i.test(question) || /^of \d+ characters/i.test(question)) continue;
      fields.push({
        kind: el.tagName === 'SELECT' ? 'select' : (el.tagName === 'TEXTAREA' ? 'textarea' : 'text'),
        id: el.id,
        datePicker: el.getAttribute('data-testid') === 'date-picker-input',
        question,
        value: el.value,
        required: el.required,
        options: el.tagName === 'SELECT' ? [...el.options].map(o => o.text.trim()).filter(Boolean) : [],
      });
    }

    // Radios/checkboxes: group by name; option text lives in the sibling div after the input wrapper.
    const groups = new Map();
    for (const r of top.querySelectorAll('input[type=radio], input[type=checkbox]')) {
      const key = r.name || r.getAttribute('aria-label') || r.id;
      if (!groups.has(key)) {
        groups.set(key, {
          kind: r.type,
          group: key,
          question: r.getAttribute('aria-label') || qOf(r),
          options: [],
          checked: false,
          required: false,
        });
      }
      const g = groups.get(key);
      g.required ||= r.required;
      const text = (
        r.parentElement?.nextElementSibling?.innerText
        || r.labels?.[0]?.innerText
        || r.closest('label')?.innerText
        || top.querySelector(`label[for="${r.id}"]`)?.innerText
        || r.getAttribute('aria-label')
        || ''
      ).trim();
      g.options.push({ text, id: r.id });
      if (r.checked) g.checked = true;
    }
    for (const g of groups.values()) fields.push(g);

    return { counter, heading, fields, footer: [...top.querySelectorAll('footer button')].map(b => (b.innerText || '').trim()) };
  });
}

async function fillPage(page, dialog) {
  const info = await readPage(dialog);
  if (!info.counter) return { ok: false, reason: 'no dialog' };
  log(`  ${info.counter} — ${info.heading}`);

  if (/review your application/i.test(info.heading)) return { ok: true };

  const lowFitDomains = [
    { pattern: /outside broadcast|live production/i, label: 'outside broadcast/live production' },
    { pattern: /service engineering|field service engineer/i, label: 'service engineering' },
    { pattern: /medical imaging|medical devices?|medical equipment/i, label: 'medical imaging/devices' },
  ];
  const lowFitField = info.fields.find(f => lowFitDomains.some(d => d.pattern.test(f.question)));
  if (lowFitField) {
    const domain = lowFitDomains.find(d => d.pattern.test(lowFitField.question)).label;
    return { ok: false, lowFit: true, reason: `Role requires direct ${domain} experience` };
  }

  if (/resume|lebenslauf/i.test(info.heading)) {
    // The radio is often pre-checked, but React only registers a click on the
    // visible card; clicking the hidden input leaves Next inert.
    const card = dialog.getByText(RESUME_NAME, { exact: false }).first();
    let ok = false;
    if (await card.count() > 0) {
      await card.click({ timeout: 5000 }).catch(() => {});
      await sleep(600);
      ok = await dialog.evaluate((top, name) => [...top.querySelectorAll('input[type=radio]')]
        .find(r => (r.getAttribute('aria-label') || '').includes(name))?.checked, RESUME_NAME);
    }
    if (!ok) {
      ok = await dialog.evaluate((top, name) => {
        for (const r of top.querySelectorAll('input[type=radio]')) {
          let n = r;
          for (let i = 0; i < 6 && n; i++) {
            if ((n.innerText || '').includes(name)) { r.click(); return r.checked; }
            n = n.parentElement;
          }
        }
        return false;
      }, RESUME_NAME);
    }
    log(`  resume: ${ok ? 'selected' : 'NOT FOUND'} (${RESUME_NAME})`);
    return ok ? { ok: true } : { ok: false, reason: 'resume not in list' };
  }

  if (/contact|kontakt/i.test(info.heading)) {
    await dialog.evaluate((top) => {
      const s = [...top.querySelectorAll('select')].find(x => /^[a-z]{2}$/i.test(x.value));
      if (!s || String(s.value).toLowerCase() === 'de') return;
      const de = [...s.options].find(o => /germany|deutschland/i.test(o.text));
      if (de) { s.value = de.value; s.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    // Fall through: some German forms render the contact fields empty.
  }

  if (/top choice|optional/i.test(info.heading) && !info.fields.length) return { ok: true };

  const isWorkExp = /work experience|berufserfahrung/i.test(info.heading);
  const unanswered = [];
  for (const f of info.fields) {
    const ans = isWorkExp && /^city$/i.test(String(f.question || '').trim())
      ? (USER_ANSWERS.previous_city || '')
      : answerFor(f.question, f.kind, (f.options || []).map(o => (typeof o === 'string' ? o : o.text)));
    if (ans === null) {
      if (!f.required) continue;
      unanswered.push(f.question || '(unknown)');
      continue;
    }

    if (f.kind === 'text' || f.kind === 'textarea') {
      const el = dialog.locator(`[id="${f.id}"]`);
      let value = String(ans);
      if (/salary|compensation|gehalt|eur/i.test(f.question)) value = value.replace(/[^\d]/g, '');
      if (f.datePicker) {
        // Choose today's date through LinkedIn's calendar widget. Typing into
        // this input can leave its native modal open and make the form inert.
        const now = new Date();
        const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(now);
        const day = String(now.getDate());
        const year = String(now.getFullYear());
        await el.click();
        const calendar = page.locator('[data-testid="calendar"]');
        let calendarVisible = false;
        try {
          await calendar.waitFor({ state: 'visible', timeout: 3000 });
          calendarVisible = true;
        } catch {}
        if (!calendarVisible) {
          log(`  date calendar did not appear (field may already be filled)`);
          unanswered.push(f.question || 'start date');
          continue;
        }
        const picked = await calendar.evaluate((cal, { month, day, year }) => {
          const buttons = [...cal.querySelectorAll('button')];
          const match = buttons.find((b) => {
            const label = [b.getAttribute('aria-label'), b.title, b.dataset.date, b.dataset.value]
              .filter(Boolean).join(' ');
            const norm = label.replace(/\\s+/g, ' ').toLowerCase();
            return norm.includes(month.toLowerCase()) && norm.includes(year)
              && new RegExp(`(?:^|\\D)${day}(?:\\D|$)`).test(norm);
          });
          if (!match) return { ok: false, labels: buttons.map(b => b.getAttribute('aria-label') || b.title || b.innerText).slice(0, 40) };
          match.click();
          return { ok: true };
        }, { month, day, year });
        if (!picked.ok) {
          log(`  date calendar did not expose today's date: ${(picked.labels || []).join(' / ')}`);
          unanswered.push(f.question || 'start date');
          continue;
        }
        await sleep(500);
        const val = await el.inputValue().catch(() => '');
        if (!val) {
          log('  date calendar selection did not persist');
          unanswered.push(f.question || 'start date');
          continue;
        }
        log(`  "${(f.question || 'Start date').slice(0, 55)}" → ${val}`);
        continue;
      } else if ((await el.inputValue().catch(() => '')).trim() && f.kind === 'text') {
        const cur = (await el.inputValue()).trim();
        // If it was prefilled with '0' and we have an answer > 0, overwrite it
        if (cur === '0' && value && value !== '0') {
          await el.fill(value);
        } else {
          log(`  "${f.question.slice(0, 55)}" → kept prefill (${cur})`);
          continue;
        }
      } else {
        await el.fill(value);
      }
      const got = await el.inputValue().catch(() => '');
      log(`  "${f.question.slice(0, 55)}" → ${got}`);
    } else if (f.kind === 'select') {
      const selectedText = await dialog.evaluate((top, { id, ans }) => {
        const el = top.querySelector(`[id="${id}"]`);
        if (!el || el.tagName !== 'SELECT') return null;
        const norm = (s) => String(s || '').toLowerCase().trim();
        const wanted = norm(ans);
        const options = [...el.options];
        let match = options.find(o => norm(o.text) === wanted || norm(o.value) === wanted);
        if (!match) match = options.find(o => norm(o.text).includes(wanted) || wanted.includes(norm(o.text)));
        if (!match && options.length > 1) {
          match = options.find(o => o.value && o.value !== '' && o.text.trim()) || options[1];
        }
        if (match) {
          el.value = match.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return match.text;
        }
        return null;
      }, { id: f.id, ans });
      const ok = Boolean(selectedText);
      log(`  "${f.question.slice(0, 55)}" → ${ok ? selectedText : 'SELECT FAILED'}`);
      if (!ok) unanswered.push(f.question);
    } else {
      const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const wanted = norm(ans);
      let ok = false;

      // Special case: Single checkbox (e.g. Terms / Consent / AGB / Privacy)
      if (f.kind === 'checkbox' && (f.options || []).length <= 1) {
        const targetId = f.options?.[0]?.id || f.id;
        ok = await dialog.evaluate((top, { id, wantYes }) => {
          const cb = top.querySelector(`[id="${id}"]`) || top.querySelector('input[type=checkbox]');
          if (!cb) return false;
          if (wantYes && !cb.checked) {
            const lbl = cb.closest('label') || top.querySelector(`label[for="${cb.id}"]`) || cb.parentElement;
            if (lbl) lbl.click();
            else cb.click();
            cb.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return cb.checked;
        }, { id: targetId, wantYes: /yes|ja|true|sí|si|sim/i.test(ans) }).catch(() => false);
      }

      if (!ok) {
        // Multi-lingual Yes/No option matcher
        let option = null;
        if (/^yes|^ja|^si|^sí|^sim|^true/i.test(ans)) {
          option = (f.options || []).find(o => /^(yes|ja|si|sí|sim|true)\b/i.test(o.text.trim()));
        } else if (/^no|^nein|^não|^nao|^false/i.test(ans)) {
          option = (f.options || []).find(o => /^(no|nein|nicht|não|nao|false)\b/i.test(o.text.trim()));
        }
        if (!option) {
          option = (f.options || []).find(o => norm(o.text) === wanted || norm(o.text).includes(wanted) || wanted.includes(norm(o.text)));
        }
        if (option?.id) {
          ok = await dialog.evaluate((top, id) => {
            const el = top.querySelector(`[id="${id}"]`);
            if (!el) return false;
            const lbl = el.closest('label') || top.querySelector(`label[for="${id}"]`) || el.parentElement;
            if (lbl) lbl.click();
            else el.click();
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return el.checked;
          }, option.id).catch(() => false);
        }
      }

      if (!ok) {
        const clicked = await dialog.evaluate((top, { group, wanted }) => {
          const radios = [...top.querySelectorAll('input[type=radio], input[type=checkbox]')]
            .filter(r => (r.name || r.getAttribute('aria-label') || r.id) === group);
          const optionText = (r) => {
            for (let n = r, i = 0; n && i < 5; n = n.parentElement, i++) {
              const p = n.nextElementSibling?.matches('p') ? n.nextElementSibling : n.nextElementSibling?.querySelector('p');
              if (p?.innerText?.trim()) return p.innerText.trim();
            }
            return r.labels?.[0]?.innerText || r.closest('label')?.innerText || '';
          };
          const target = radios.find(r => {
            const t = String(optionText(r)).toLowerCase().replace(/[^a-z0-9]/g, '');
            return t === wanted || t.includes(wanted) || wanted.includes(t);
          });
          if (!target) return false;
          const lbl = target.closest('label') || top.querySelector(`label[for="${target.id}"]`) || target.parentElement;
          if (lbl) lbl.click();
          else target.click();
          target.dispatchEvent(new Event('change', { bubbles: true }));
          return target.checked;
        }, { group: f.group, wanted }).catch(() => false);
        ok = clicked;
      }

      // Final fallback: if ANY radio/checkbox in this group is checked, don't block
      if (!ok) {
        ok = await dialog.evaluate((top, group) => {
          const radios = [...top.querySelectorAll('input[type=radio], input[type=checkbox]')]
            .filter(r => (r.name || r.getAttribute('aria-label') || r.id) === group);
          return radios.some(r => r.checked);
        }, f.group).catch(() => false);
      }

      log(`  "${f.question.slice(0, 55)}" → ${ok ? ans : 'OPTION NOT FOUND (' + (f.options || []).map(o => o.text).slice(0, 6).join('/') + ')'}`);
      if (!ok) unanswered.push(f.question);
    }
  }

  // surface LinkedIn's own validation state
  const invalid = await dialog.evaluate((top) =>
    [...top.querySelectorAll('[data-validation-state]')].filter(e => /invalid/i.test(e.getAttribute('data-validation-state') || '')).length
  ).catch(() => 0);
  if (invalid) log(`  ⚠ ${invalid} field(s) reporting invalid input`);

  if (unanswered.length) log(`  ⚠ unanswered: ${unanswered.slice(0, 4).join(' | ')}`);
  return { ok: unanswered.length === 0 && invalid === 0, unanswered };
}

// ---------------------------------------------------------------- job flow

async function listCards(page) {
  try {
    return await page.evaluate(() => {
      const cols = [...document.querySelectorAll("[data-testid='lazy-column']")];
      const col = cols.sort((a, b) => b.querySelectorAll(':scope > div').length - a.querySelectorAll(':scope > div').length)[0];
      if (!col) return [];
      return [...col.children].filter(c => (c.innerText || '').trim().length > 30).map((c, i) => {
        const lines = (c.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
        const title = lines[0] || '';
        const normalizeTitle = (s) => s.replace(/\s*\(verified job\)$/i, '').trim().toLowerCase();
        const companyIndex = lines[1] && normalizeTitle(lines[1]) === normalizeTitle(title) ? 2 : 1;
        return { i, title, company: lines[companyIndex] || '', text: (c.innerText || '').replace(/\n+/g, ' | ') };
      });
    });
  } catch (err) {
    log(`  ⚠ listCards error: ${err.message}`);
    return [];
  }
}

function eligible(card, keyword) {
  if (!card.title) return false;
  if (!/Easy Apply/.test(card.text)) return false;
  if (/outside broadcast|live production|field service engineer|medical imaging|medical devices?/i.test(card.title)) return false;
  if (/cyber ?security|cybersecurity|security engineer|information security|infosec|soc analyst|security analyst|threat|vulnerability|penetration test|pentest|ciso|identity and access|iam|grc|incident response|security operations|devsecops|application security|appsec|network security|cloud security|security architect|security consultant/i.test(card.title)) return false;
  if (/(^|\|)\s*Applied\s*(\||$)/i.test(card.text)) return false;
  if (/\b(senior|lead|staff|principal|head of|director|manager|architect|vp)\b/i.test(card.title)) return false;
  if (/\b(intern|internship|werkstudent|working student|ausbildung)\b/i.test(card.title)) return false;
  if (/【.*(?:N[1-3]|JLPT).*】|JLPT\s*N[1-3]/i.test(card.title)) return false;
  // Keep the two requested role families separate; do not count general ML,
  // research, robotics, or scientist listings toward either target.
  const isCvSearch = CV_KEYWORD_RE.test(keyword);
  if (isCvSearch) {
    if (!ENGINEER_RE.test(card.title) || !CV_TITLE_RE.test(card.title)) return false;
  } else if (!AI_TITLE_RE.test(card.title)) return false;
  return true;
}

async function clickCard(page, index) {
  await page.evaluate((i) => {
    const cols = [...document.querySelectorAll("[data-testid='lazy-column']")];
    const col = cols.sort((a, b) => b.querySelectorAll(':scope > div').length - a.querySelectorAll(':scope > div').length)[0];
    const cards = [...col.children].filter(c => (c.innerText || '').trim().length > 30);
    const card = cards[i];
    if (!card) return;
    card.scrollIntoView({ block: 'center' });
    (card.querySelector('a, button, [role="button"]') || card).click();
  }, index);
  await sleep(2500);
}

/** Read the job description from the detail page and verify it's an AI/CV role,
 *  not cyber security / security. Returns { ok, reason, matched }. */
async function verifyJobDescription(page) {
  const desc = await page.evaluate(() => {
    // 1. Look for heading containing "About the job" or "Über den Job"
    const headings = [...document.querySelectorAll('h1, h2, h3, h4')];
    const aboutHeading = headings.find(h => /About the job|Über den Job/i.test(h.innerText));
    if (aboutHeading) {
      let cur = aboutHeading;
      while (cur && cur !== document.body) {
        if (cur.innerText.length > 300 && cur.innerText.length < 25000) return cur.innerText;
        cur = cur.parentElement;
      }
    }
    // 2. Fallback to legacy selectors
    const sel = [
      'div.jobs-description__content',
      'div.jobs-box__html-content',
      'section.jobs-description',
      'div[class*="jobs-description"]',
      'div[class*="description"]',
    ];
    for (const s of sel) {
      const el = document.querySelector(s);
      if (el && el.innerText.trim().length > 50) return el.innerText;
    }
    return document.body.innerText;
  }).catch(() => '');
  const d = desc.toLowerCase();

  const securityTerms = [
    'cyber security', 'cybersecurity', 'security engineer', 'information security', 'infosec',
    'soc ', 'security operations', 'threat', 'vulnerability', 'penetration test', 'pentest',
    'ciso', 'identity and access', 'iam ', 'grc', 'incident response', 'devsecops',
    'application security', 'appsec', 'network security', 'cloud security', 'security architect',
    'security consultant', 'security analyst', 'security operations center', 'siem', 'red team',
    'blue team', 'soc analyst', 'security monitoring', 'identity management', 'access management',
  ];
  for (const t of securityTerms) {
    if (d.includes(t)) return { ok: false, reason: `Job description mentions security/cyber term: "${t}"`, matched: [t] };
  }

  const aiCvTerms = [
    'ai engineer', 'artificial intelligence', 'machine learning', 'ml engineer', 'computer vision',
    'cv engineer', 'deep learning', 'neural network', 'yolo', 'detectron', 'pytorch', 'tensorflow',
    'object detection', 'segmentation', 'perception', 'llm', 'generative ai', 'natural language processing',
    'nlp', 'retrieval', 'rag', 'faiss', 'embedding', 'model training', 'model deployment', 'mlops',
    'ml engineering', 'computer vision engineer', 'vision engineer', 'machine vision', 'image processing',
    'image recognition', 'ai/ml', 'ai/ml', 'künstliche intelligenz', 'bildverarbeitung', 'maschinelles lernen',
  ];
  const matched = [];
  for (const t of aiCvTerms) {
    if (d.includes(t)) matched.push(t);
  }
  if (matched.length === 0) return { ok: false, reason: 'No AI/CV terms found in job description', matched };
  return { ok: true, reason: 'AI/CV role confirmed', matched };
}

async function applyToJob(page, card) {
  lastBlockedQuestions = [];
  const locText = (card.text || '').toLowerCase();
  const isDeJob = /germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|leipzig|dresden|nürnberg/i.test(locText);
  currentJobContext = {
    isGermany: isDeJob || isGermany,
    company: card.company,
    title: card.title,
    text: card.text,
  };
  const stepHeadingCounts = new Map();
  let dialog = applyDialog(page);
  for (let attempt = 0; attempt < 3 && await dialog.count() === 0; attempt++) {
    const applyBtn = page.locator('button[aria-label="Easy Apply to this job"]').filter({ visible: true }).first();
    if (await applyBtn.count() === 0) { log('  no Easy Apply button (external)'); return 'EXTERNAL'; }
    await applyBtn.click().catch(() => {});
    await sleep(3000);
    dialog = applyDialog(page);
    if (await dialog.count() === 0 && attempt < 2) {
      log(`  dialog did not open; reselecting card (${attempt + 1}/2)`);
      await clickCard(page, card.i);
    }
  }
  if (await dialog.count() === 0) { log('  dialog did not open after retries'); return 'NO_DIALOG'; }

  for (let step = 0; step < 8; step++) {
    const res = await fillPage(page, dialog);
    if (!res.ok) {
      if (res.lowFit) {
        log(`  ⚠ low fit; skipping: ${res.reason}`);
        await discardDraft(page);
        return 'LOW_FIT';
      }
      lastBlockedQuestions = res.unanswered || (res.reason ? [res.reason] : []);
      log(`  blocked: ${res.reason || (res.unanswered || []).join(' | ')}`);
      await scrollDialog(dialog);
      await discardDraft(page);
      return 'BLOCKED';
    }

    dialog = applyDialog(page);
    await scrollDialog(dialog);
    const footer = await dialog.evaluate((d) => [...d.querySelectorAll('footer button')].map(b => (b.innerText || '').trim()));
    const primary = footer[footer.length - 1] || '';
    log(`  footer: ${footer.join(' / ')}`);

    const heading = /(\d\/\d pages)\s*\n([^\n]+)/.exec(await dialog.innerText().catch(() => ''))?.[2] || '';
    stepHeadingCounts.set(heading, (stepHeadingCounts.get(heading) || 0) + 1);
    if (stepHeadingCounts.get(heading) >= 3) {
      const errTexts = await dialog.evaluate(top => [...top.querySelectorAll('.artdeco-inline-feedback--error, [data-test-form-element-error], .fb-form-element__error-text')].map(e => e.innerText.trim()).filter(Boolean)).catch(() => []);
      log(`  ⚠ same heading repeated ${stepHeadingCounts.get(heading)}x ("${heading.slice(0,60)}") ${errTexts.length ? 'Errors: ' + errTexts.join('; ') : ''} — suspected JOIN/platform loop; discarding`);
      await discardDraft(page);
      return 'BLOCKED';
    }

    const reviewPage = /review your application|überprüfen sie ihre bewerbung|bewerbung überprüfen/i.test(await dialog.innerText().catch(() => ''));
    const submitButton = dialog.locator('button').filter({ hasText: /^\s*(submit application|bewerbung absenden|bewerbung einreichen)\s*$/i }).last();
    const hasSubmitButton = await submitButton.count() > 0;
    if (/submit|absenden|einreichen/i.test(primary) || (reviewPage && hasSubmitButton)) {
      if (DRY_RUN) { log('  DRY RUN: reached review; leaving application open without submitting'); return 'DRY_RUN'; }
      if (hasSubmitButton) await submitButton.click();
      else await dialog.locator('footer button').last().click();
      await sleep(4000);
      const confirmed = await page.evaluate(() =>
        /application (was )?sent|successfully applied|bewerbung (wurde )?(gesendet|übermittelt)|application submitted/i.test(document.body.innerText));
      if (!confirmed) { log('  ⚠ no confirmation text after submit'); await discardDraft(page); return 'UNCONFIRMED'; }
      log('  ✅ SUBMITTED');
      await clearPopups(page);
      return 'APPLIED';
    }

    if (/\b(exit|close|discard|cancel|abbrechen|schließen|verwerfen)\b/i.test(primary)) {
      log(`  ⚠ unexpected "${primary}" control; stopping without clicking it`);
      return 'STOP_UNEXPECTED_CONTROL';
    }
    if (!/\b(next|review|continue|weiter|überprüfen|prüfen)\b/i.test(primary)) {
      log(`  ⚠ unrecognized footer control "${primary}"; stopping without clicking it`);
      return 'STOP_UNEXPECTED_CONTROL';
    }

    const next = dialog.locator('footer button').last();
    if (!(await next.isEnabled().catch(() => false))) { log('  Next disabled'); await discardDraft(page); return 'BLOCKED'; }
    await next.click();
    await sleep(2500);
  }
  await discardDraft(page);
  return 'LOOP';
}

// ---------------------------------------------------------------- main

let browser;
try {
  browser = await chromium.connectOverCDP(CDP, { timeout: 60000 });
} catch (error) {
  const blockedState = join(ROOT, 'data/linkedin-apply-v2-blocked.json');
  const blocked = existsSync(blockedState) ? JSON.parse(readFileSync(blockedState, 'utf8')) : [];
  const questionnaire = writeQuestionnaire(blocked);
  openQuestionnaireInBrave(questionnaire);
  throw error;
}
const ctx = browser.contexts()[0];
let page = ctx.pages().find(p => p.url().includes('linkedin.com/jobs'));
if (!page) page = await ctx.newPage();
await page.bringToFront();
await discardDraft(page);   // clean up any draft left by a previous run

mkdirSync(join(ROOT, 'data'), { recursive: true });
mkdirSync(join(ROOT, 'batch/tracker-additions'), { recursive: true });

const outputDir = join(ROOT, 'batch/tracker-additions');
const blockedFile = join(ROOT, 'data/linkedin-apply-v2-blocked.json');
const blockedJobs = existsSync(blockedFile) ? JSON.parse(readFileSync(blockedFile, 'utf8')) : [];
const lowFitFile = join(ROOT, 'data/linkedin-apply-v2-low-fit.json');
const lowFitJobs = existsSync(lowFitFile) ? JSON.parse(readFileSync(lowFitFile, 'utf8')) : [];
const blocklistFile = join(ROOT, 'data/linkedin-apply-blocklist.json');
const blocklist = existsSync(blocklistFile) ? JSON.parse(readFileSync(blocklistFile, 'utf8')) : { companies: [], titles: [] };
const blockCompanyRe = new RegExp(blocklist.companies.map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
const blockTitleRe = new RegExp(blocklist.titles.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
const jobKey = (company, title) => `${String(company).toLowerCase().replace(/[^a-z0-9]/g, '')}|${String(title).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
let interrupted = false;
process.once('SIGINT', async () => {
  if (interrupted) return;
  interrupted = true;
  log('Interrupted; opening the questionnaire in Brave.');
  const questionnaire = writeQuestionnaire(blockedJobs);
  openQuestionnaireInBrave(questionnaire);
  await browser?.close().catch(() => {});
  process.exit(130);
});
const mergedDir = join(outputDir, 'merged');
const outputFiles = [
  ...readdirSync(outputDir).map(name => ({ dir: outputDir, name })),
  ...(existsSync(mergedDir) ? readdirSync(mergedDir).map(name => ({ dir: mergedDir, name })) : []),
].filter(file => /^linkedin-v2-\d{4}-\d{2}-\d{2}-\d{3}\.tsv$/.test(file.name));
const existingRows = outputFiles.flatMap(file => readFileSync(join(file.dir, file.name), 'utf8').split(/\r?\n/))
  .filter(Boolean).map(line => line.split('\t'));
const seenApplied = new Set();
const history = [];   // previous submissions, used only for duplicate checks
const applied = [];   // submissions made by THIS run, used for the limit
for (const parts of existingRows.filter(parts => /^applied$/i.test(parts[4] || ''))) {
  const jobId = (parts[8] || '').match(/\bjobId=(\d+)\b/i)?.[1] || null;
  const identity = jobId ? `job:${jobId}` : `role:${jobKey(parts[2], parts[3])}`;
  if (seenApplied.has(identity)) continue;
  seenApplied.add(identity);
  history.push({ company: parts[2], title: parts[3], jobId });
}
// Seed from the tracker too: the August German campaign predates the TSV files,
// and a stale "Easy Apply" badge must not cause a duplicate submission.
try {
  const trackerRows = readFileSync(join(ROOT, 'data/applications.md'), 'utf8')
    .split(/\r?\n/).filter(line => line.trim().startsWith('|'));
  for (const line of trackerRows) {
    const parts = line.split('|').map(s => s.trim());
    if (!/^applied$/i.test(parts[6] || '')) continue;
    const company = parts[3], title = parts[4];
    if (!company || !title) continue;
    const jobId = (parts[9] || '').match(/\bjobId=(\d+)\b/i)?.[1] || null;
    const identity = jobId ? `job:${jobId}` : `role:${jobKey(company, title)}`;
    if (seenApplied.has(identity)) continue;
    seenApplied.add(identity);
    history.push({ company, title, jobId });
  }
} catch {}
let seq = outputFiles.reduce((max, file) => Math.max(max, Number(file.name.match(/-(\d{3})\.tsv$/)?.[1] || 0)), 0) + 1;
try {
  const trackerRows = readFileSync(join(ROOT, 'data/applications.md'), 'utf8')
    .split(/\r?\n/).filter(line => line.trim().startsWith('|'));
  for (const line of trackerRows) {
    const num = Number(line.split('|')?.[1]?.trim() || 0);
    if (!isNaN(num) && num >= seq) seq = num + 1;
  }
} catch {}

const GEO_LIST = GEO_ID ? GEO_ID.split(',').map(s => s.trim()).filter(Boolean) : [''];

let stopRun = false;
for (const geo of GEO_LIST) {
  if (stopRun) break;
  if (applied.length >= LIMIT) break;
  for (const kw of KEYWORDS) {
    if (stopRun) break;
    if (applied.length >= LIMIT) break;
    let appliedForKeyword = applied.filter(item => CV_KEYWORD_RE.test(kw)
      ? (ENGINEER_RE.test(item.title) && CV_TITLE_RE.test(item.title))
      : AI_TITLE_RE.test(item.title)).length;
    const recency = RECENCY === 'all' ? '' : `&f_TPR=${encodeURIComponent(RECENCY)}`;
    const geoParam = geo ? `&geoId=${encodeURIComponent(geo)}` : '';
    const url = `https://www.linkedin.com/jobs/search-results/?keywords=${encodeURIComponent(kw)}&f_AL=true${recency}${geoParam}&origin=JOB_SEARCH_PAGE_KEYWORD_AUTOCOMPLETE`;
    log(`\n=== [Geo ${geo}] ${kw} ===`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(5000);

  const loc = await page.locator('[aria-label^="Location"]').first().getAttribute('aria-label').catch(() => '?');
  log(`  location: ${loc}`);
  const locOk = MULTI_GEO ? true : (isGermany
    ? /germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|leipzig|dresden|nürnberg|nuremberg/i.test(loc)
    : /london|united kingdom/i.test(loc));
  if (!locOk) { log(`  ⚠ not ${isGermany ? 'Germany' : 'London / UK'} — aborting keyword`); continue; }

  const attempted = new Set();   // cards attempted in this run (prevents re-processing on pagination failure)
  for (let pageNo = 0; pageNo < 10 && applied.length < LIMIT && appliedForKeyword < PER_KEYWORD; pageNo++) {
    const cards = await listCards(page);
    log(`  cards: ${cards.length} (page ${pageNo + 1})`);
    let processedThisPage = 0;

    for (const card of cards) {
      if (applied.length >= LIMIT || appliedForKeyword >= PER_KEYWORD) break;
      if (!eligible(card, kw)) continue;
      if (blockedJobs.some(job => job.key === jobKey(card.company, card.title))) continue;
      if (lowFitJobs.some(job => job.key === jobKey(card.company, card.title))) continue;
      if (blockCompanyRe.test(card.company)) continue;
      if (blockTitleRe.test(card.title)) continue;

      // Prevent re-processing the same card across pagination failures within this run.
      const cardKey = jobKey(card.company, card.title);
      if (attempted.has(cardKey)) { log(`  ⏭ already attempted ${card.company} ${card.title} this run; skipping`); continue; }
      attempted.add(cardKey);
      processedThisPage++;

      log(`\n→ ${card.title.slice(0, 70)} @ ${card.company.slice(0, 30)}`);
      await clickCard(page, card.i);
      const selectedJobId = await page.evaluate(() => location.pathname.match(/\/jobs\/view\/(\d+)/)?.[1]
        || new URLSearchParams(location.search).get('currentJobId') || '');
      if (selectedJobId && [...history, ...applied].some(item => item.jobId === selectedJobId)) {
        log(`  already submitted jobId=${selectedJobId}; skipping duplicate`);
        continue;
      }
      if (!selectedJobId && [...history, ...applied].some(item => jobKey(item.company, item.title) === jobKey(card.company, card.title))) {
        log('  same company/title already tracked without a job ID; skipping to avoid a duplicate');
        continue;
      }

      // Read the JD before applying: only AI/CV roles, no cyber security.
      const jd = await verifyJobDescription(page);
      log(`  JD check: ${jd.reason} ${jd.matched.length ? '(' + jd.matched.slice(0, 4).join(', ') + ')' : ''}`);
      if (!jd.ok) {
        log(`  ⚠ skipping — ${jd.reason}`);
        // Persistently block cyber/security-skipped jobs so they don't reappear across runs.
        const jdKey = jobKey(card.company, card.title);
        if (!blockedJobs.some(job => job.key === jdKey)) {
          blockedJobs.push({ key: jdKey, company: card.company, title: card.title, jobId: selectedJobId || '', reason: jd.reason });
          writeFileSync(blockedFile, JSON.stringify(blockedJobs, null, 2) + '\n');
        }
        await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
        await sleep(2000);
        continue;
      }

      const status = await applyToJob(page, card);
      if (status === 'STOP_UNEXPECTED_CONTROL') { stopRun = true; break; }
      if (status === 'EXTERNAL' || status === 'NO_DIALOG') {
        const key = jobKey(card.company, card.title);
        if (!blockedJobs.some(job => job.key === key)) {
          blockedJobs.push({ key, company: card.company, title: card.title, jobId: selectedJobId || '', reason: status });
          writeFileSync(blockedFile, JSON.stringify(blockedJobs, null, 2) + '\n');
        }
      }
      if (status === 'BLOCKED') {
        const jobUrl = new URL(page.url());
        const jobId = jobUrl.searchParams.get('currentJobId') || jobUrl.pathname.match(/\/jobs\/view\/(\d+)/)?.[1] || '';
        const key = jobKey(card.company, card.title);
        const prior = blockedJobs.find(job => job.key === key);
        const mergedQuestions = [...new Set([...(prior?.questions || []), ...lastBlockedQuestions])];
        if (!prior || mergedQuestions.length !== (prior.questions || []).length) {
          if (prior) prior.questions = mergedQuestions;
          else blockedJobs.push({ key, company: card.company, title: card.title, jobId, questions: mergedQuestions });
          writeFileSync(blockedFile, JSON.stringify(blockedJobs, null, 2) + '\n');
        }
      }
      if (status === 'LOW_FIT') {
        const jobId = new URL(page.url()).searchParams.get('currentJobId') || new URL(page.url()).pathname.match(/\/jobs\/view\/(\d+)/)?.[1] || '';
        const key = jobKey(card.company, card.title);
        if (!lowFitJobs.some(job => job.key === key)) {
          lowFitJobs.push({ key, company: card.company, title: card.title, jobId, reason: 'Requires direct experience outside the profile: service engineering, outside broadcast/live production, or medical imaging/devices.' });
          writeFileSync(lowFitFile, JSON.stringify(lowFitJobs, null, 2) + '\n');
        }
      }
      if (status === 'APPLIED') {
        const jobUrl = new URL(page.url());
        const jobId = jobUrl.searchParams.get('currentJobId') || jobUrl.pathname.match(/\/jobs\/view\/(\d+)/)?.[1] || '';
        const row = [seq++, dateStamp, card.company.replace(/\|/g, '/'), card.title.replace(/\|/g, '/'), 'Applied', 'N/A', '❌', '❌', `LinkedIn Easy Apply (new UI); jobId=${jobId}`].join('\t');
        appendFileSync(join(ROOT, 'batch/tracker-additions', `linkedin-v2-${dateStamp}-${String(seq - 1).padStart(3, '0')}.tsv`), row + '\n');
        applied.push({ keyword: kw, title: card.title, company: card.company, jobId });
        appliedForKeyword++;
        await sleep(rnd(DELAY_MIN * 1000, DELAY_MAX * 1000));
      } else if (status === 'DRY_RUN') {
        console.log(JSON.stringify({ applied, dryRun: true }, null, 2));
        await browser.close();
        const questionnaire = writeQuestionnaire(blockedJobs);
        openQuestionnaireInBrave(questionnaire);
        process.exit(0);
      }
    }

    if (stopRun) break;
    if (appliedForKeyword >= PER_KEYWORD) break;
    // If this page yielded zero new cards to attempt AND we have attempted
    // cards earlier in this run, pagination is exhausted/broken — move on.
    if (processedThisPage === 0 && attempted.size > 0) break;
    const next = page.locator("[data-testid='pagination-controls-next-button-visible']").first();
    if (await next.count() === 0) break;
    if (!(await next.isEnabled().catch(() => false))) break;
    await next.click({ timeout: 3000 }).catch(() => next.evaluate(el => el.click()).catch(() => {}));
    await sleep(3000);
  }
}
}

console.log('\n=== SUMMARY ===');
console.log(JSON.stringify({ applied, count: applied.length, dryRun: DRY_RUN }, null, 2));
await browser.close();
const questionnaire = writeQuestionnaire(blockedJobs);
openQuestionnaireInBrave(questionnaire);
