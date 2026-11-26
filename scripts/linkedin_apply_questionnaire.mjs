import { spawn } from 'child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUTPUT = join(ROOT, 'data/linkedin-apply-questions.html');
const ANSWERS_FILE = join(ROOT, 'data/linkedin-apply-answers.json');

const QUESTIONS = [
  ['work_auth_uk', 'Are you legally authorized to work in the UK now?', 'UK eligibility'],
  ['sponsorship', 'Will you now or in the future require visa sponsorship?', 'UK eligibility'],
  ['uk_nationality', 'What is your nationality?', 'UK eligibility'],
  ['current_location', 'Are you currently based in London or elsewhere in the UK?', 'UK eligibility'],
  ['relocate_uk', 'Are you willing to relocate to London or elsewhere in the UK?', 'UK eligibility'],
  ['onsite_london', 'Are you comfortable with a predominantly onsite role in West London?', 'Work arrangement'],
  ['hybrid_reading', 'Can you work in office or hybrid in Reading?', 'Work arrangement'],
  ['commute', 'Are you comfortable commuting to the job location or traveling to a client site?', 'Work arrangement'],
  ['cnn_vit', 'Do you have practical experience developing computer-vision models using both CNNs and Vision Transformers?', 'Computer vision experience'],
  ['computer_vision_years', 'How many years of computer-vision experience do you have?', 'Computer vision experience'],
  ['ai_years', 'How many years of professional AI experience do you have?', 'AI experience'],
  ['llm_years', 'Do you have at least 2 years of hands-on LLM or Generative AI application experience?', 'AI experience'],
  ['rag_agents', 'Do you have hands-on experience with RAG, AI agents, or LLM-based workflows?', 'AI experience'],
  ['commercial_software', 'Do you have 3 or more years of commercial software-engineering experience?', 'AI experience'],
  ['react_production', 'Do you have commercial experience building production web applications with React and JavaScript or TypeScript?', 'AI experience'],
  ['ml_foundation', 'Do you have a strong foundation in machine learning and deep learning through study, projects, or work?', 'AI experience'],
  ['clearance_current', 'Do you currently hold an active security clearance?', 'Eligibility and other facts'],
  ['clearance_previous', 'Have you ever held UK Security Check (SC) clearance?', 'Eligibility and other facts'],
  ['driving_license', 'Do you have a valid driving license?', 'Eligibility and other facts'],
  ['background_check', 'Are you willing to undergo a background check?', 'Eligibility and other facts'],
  ['defense_sector', 'Are you willing to work across the defence and security sector?', 'Eligibility and other facts'],
  ['bsl', 'Are you fluent in British Sign Language (BSL)?', 'Eligibility and other facts'],
  ['electro_optical_years', 'How many years of electro-optical experience do you have?', 'Optics-specific experience'],
  ['defense_manufacturing_years', 'How many years of defence and space manufacturing experience do you have?', 'Optics-specific experience'],
  ['optical_solutions', 'Do you have experience developing VIS, NIR, or FIR optical solutions for monitoring, tracking, and computer-vision applications?', 'Optics-specific experience'],
  ['optical_testing', 'Do you have experience with optical test methods and performance validation?', 'Optics-specific experience'],
  ['bachelors', 'Have you completed a Bachelor’s degree?', 'Education'],
  ['university', 'Did you complete a degree at Cambridge, Oxford, or Imperial College London?', 'Education'],
  ['salary_gbp', 'What salary expectation should I use when a UK form asks for GBP? Your stated target is €40,000.', 'Compensation'],
  ['interview_example_1', 'When have you chosen not to do something you were asked to do, and why?', 'Free-text screening questions'],
  ['interview_example_2', 'What is the biggest setback you have encountered?', 'Free-text screening questions'],
  ['interview_example_3', 'When were you wrong about something, and what did you learn?', 'Free-text screening questions'],
  ['disability_confident', 'Would you like your application to be considered under the Disability Confident Scheme?', 'Optional personal information'],
];

const USER_ANSWERS = (() => {
  try { return JSON.parse(readFileSync(ANSWERS_FILE, 'utf8')); } catch { return {}; }
})();
const PREFILL = {
  work_auth_uk: `${USER_ANSWERS.uk_work_authorized_now || ''}. German post-study status does not authorize work in the UK.`,
  sponsorship: USER_ANSWERS.sponsorship,
  uk_nationality: USER_ANSWERS.nationality,
  current_location: 'Berlin, Germany; open to relocate.',
  relocate_uk: USER_ANSWERS.relocate_uk,
  onsite_london: USER_ANSWERS.onsite_west_london,
  hybrid_reading: USER_ANSWERS.office_hybrid_reading,
  commute: USER_ANSWERS.commute_travel,
  cnn_vit: USER_ANSWERS.cnn_vit_experience,
  computer_vision_years: USER_ANSWERS.computer_vision_years,
  ai_years: USER_ANSWERS.ai_years,
  llm_years: `${USER_ANSWERS.llm_generative_2plus || ''}. ${USER_ANSWERS.llm_knowledge_note || ''}`,
  rag_agents: USER_ANSWERS.rag_ai_agents,
  commercial_software: `${USER_ANSWERS.commercial_software_years} years`,
  react_production: USER_ANSWERS.react_commercial_production,
  ml_foundation: USER_ANSWERS.ml_dl_foundation,
  clearance_current: USER_ANSWERS.active_security_clearance,
  clearance_previous: USER_ANSWERS.held_uk_sc_clearance,
  driving_license: `${USER_ANSWERS.driving_license}. ${USER_ANSWERS.driving_license_note || ''}`,
  background_check: USER_ANSWERS.background_check,
  defense_sector: USER_ANSWERS.defense_security_sector,
  bsl: USER_ANSWERS.bsl_fluent,
  electro_optical_years: '0',
  defense_manufacturing_years: '0',
  optical_solutions: USER_ANSWERS.optical_solutions,
  optical_testing: USER_ANSWERS.optical_test_methods,
  bachelors: USER_ANSWERS.bachelors_degree,
  university: USER_ANSWERS.cambridge_oxford_imperial_degree,
  salary_gbp: String(USER_ANSWERS.salary_gbp ?? ''),
  interview_example_1: USER_ANSWERS.behavioral_not_followed_instruction,
  interview_example_2: USER_ANSWERS.biggest_setback,
  interview_example_3: USER_ANSWERS.when_wrong_example,
  disability_confident: USER_ANSWERS.disability_confident_scheme,
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export function writeQuestionnaire(blockedJobs = []) {
  const rows = new Map(QUESTIONS.map(([id, question, group]) => [id, { id, question, group }]));
  for (const job of blockedJobs) {
    for (const question of job.questions || []) {
      const text = String(question).trim();
      if (!text) continue;
      if ([...rows.values()].some(item => item.question.toLowerCase() === text.toLowerCase())) continue;
      const id = `job_${String(job.jobId || job.company || 'unknown').replace(/[^a-z0-9_-]/gi, '_')}_${rows.size}`;
      rows.set(id, { id, question: text, group: `${job.company || 'Job'} — ${job.title || ''}` });
    }
  }

  const grouped = new Map();
  for (const item of rows.values()) {
    if (!grouped.has(item.group)) grouped.set(item.group, []);
    grouped.get(item.group).push(item);
  }
  const sections = [...grouped].map(([group, items]) => `
    <section><h2>${escapeHtml(group)}</h2>
      ${items.map(item => `<label class="question" for="${escapeHtml(item.id)}"><span>${escapeHtml(item.question)}</span><textarea id="${escapeHtml(item.id)}" data-question="${escapeHtml(item.question)}" rows="2" placeholder="Type your answer, e.g. Yes, No, Not sure, or details">${escapeHtml(PREFILL[item.id] ?? '')}</textarea></label>`).join('\n')}
    </section>`).join('\n');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LinkedIn application questions</title>
<style>
:root{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif;--bg:#111827;--panel:#1f2937;--text:#f3f4f6;--muted:#aab4c2;--accent:#79c0ff;--line:#374151}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text)}main{max-width:900px;margin:0 auto;padding:32px 20px 80px}h1{font-size:clamp(1.7rem,4vw,2.4rem);line-height:1.15;margin:0 0 8px}h2{font-size:1.15rem;margin:0 0 14px}p{color:var(--muted)}.intro,.actions,section{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:20px;margin:18px 0}.question{display:block;padding:15px 0;border-top:1px solid var(--line)}.question:first-of-type{border-top:0}.question span{display:block;margin-bottom:8px}.question textarea{display:block;width:100%;resize:vertical;min-height:52px;padding:10px 12px;border:1px solid #667085;border-radius:8px;background:#0b1220;color:var(--text);font:inherit}.actions{position:sticky;bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 6px 30px #0006}button{border:0;border-radius:8px;background:var(--accent);color:#07111d;padding:11px 16px;font:600 15px system-ui;cursor:pointer}button.secondary{background:#475569;color:#fff}#status{color:var(--muted)}#copyFallback{display:block;width:100%;margin:0 0 18px;padding:12px;border-radius:8px;background:#0b1220;color:var(--text);font:14px/1.5 ui-monospace,monospace}
</style></head><body><main>
<header class="intro"><h1>LinkedIn application questions</h1><p>Answer the questions you know. Blank answers are fine. The application script will not use these until you send the summary back in this conversation.</p><p>When finished, choose <b>Copy answers for chat</b> and paste the copied text here. Your answers are also saved in this browser on this computer.</p></header>
<div class="actions"><button id="copy">Copy answers for chat</button><button id="download" class="secondary">Download answers.json</button><button id="clear" class="secondary">Clear answers</button><span id="status" role="status"></span></div>
<textarea id="copyFallback" rows="8" aria-label="Copyable answer summary" hidden readonly></textarea>
${sections}
<footer class="intro"><b>Important:</b> This page only collects answers. It does not submit applications or change your LinkedIn profile.</footer>
</main><script>
const fields=[...document.querySelectorAll('textarea[data-question]')];const key='linkedin-apply-questions-v1';
try{const saved=JSON.parse(localStorage.getItem(key)||'{}');for(const f of fields)if(Object.hasOwn(saved,f.id))f.value=saved[f.id]}catch{}
function answers(){return fields.map(f=>({question:f.dataset.question,answer:f.value.trim()})).filter(x=>x.answer)}
function persist(){const data=Object.fromEntries(fields.map(f=>[f.id,f.value]));localStorage.setItem(key,JSON.stringify(data));document.getElementById('status').textContent='Saved in this browser';}
fields.forEach(f=>f.addEventListener('input',persist));
document.getElementById('copy').addEventListener('click',async()=>{const text=answers().map(x=>x.question+'\nAnswer: '+x.answer).join('\n\n');const status=document.getElementById('status');const fallback=document.getElementById('copyFallback');if(!text){status.textContent='Fill in at least one answer first';return}fallback.value=text;try{await navigator.clipboard.writeText(text);fallback.hidden=true;status.textContent='Copied. Paste the answers into this conversation.'}catch{let copied=false;try{fallback.hidden=true;fallback.select();copied=document.execCommand('copy')}catch{}if(copied)status.textContent='Copied. Paste the answers into this conversation.';else{fallback.hidden=false;fallback.focus();fallback.select();status.textContent='Clipboard access is blocked. Copy the selected text below manually.'}}});
document.getElementById('download').addEventListener('click',()=>{const blob=new Blob([JSON.stringify(answers(),null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='linkedin-apply-answers.json';a.click();URL.revokeObjectURL(a.href)});
document.getElementById('clear').addEventListener('click',()=>{if(!confirm('Clear saved answers from this browser?'))return;localStorage.removeItem(key);fields.forEach(f=>f.value='');document.getElementById('status').textContent='Answers cleared'});
</script></body></html>`;

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, html);
  return OUTPUT;
}

export function openQuestionnaireInBrave(filePath = OUTPUT) {
  const child = spawn('brave-browser', [pathToFileURL(filePath).href], { detached: true, stdio: 'ignore' });
  child.on('error', error => process.stderr.write(`Could not open the question page in Brave: ${error.message}\n`));
  child.unref();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const file = writeQuestionnaire();
  openQuestionnaireInBrave(file);
}
