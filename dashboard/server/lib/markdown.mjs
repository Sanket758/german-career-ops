/**
 * markdown.mjs — the few markdown operations the report reader needs.
 * No dependency, no HTML output: the dashboard renders markdown itself.
 */

/** @param {string} text @param {string} heading */
export function section(text, heading) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return '';
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n').trim();
}

/**
 * Parse the first markdown table in a block into objects keyed by its header.
 * @param {string} block
 * @returns {Array<Record<string,string>>}
 */
export function tableObjects(block) {
  const rows = tableRows(block);
  if (rows.length < 2) return [];
  const header = rows[0].map((cell) => cell.trim());
  return rows
    .slice(1)
    .filter((cells) => !isSeparator(cells))
    .map((cells) => {
      const obj = {};
      header.forEach((key, i) => {
        obj[key] = (cells[i] ?? '').trim();
      });
      return obj;
    });
}

/**
 * Parse every markdown table row in a block, preserving empty cells.
 * @param {string} block
 * @returns {string[][]}
 */
export function tableRows(block) {
  return String(block ?? '')
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|'));
}

function isSeparator(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

/**
 * Read a `**Key:** value` line from a document.
 * @param {string} text
 * @param {string} key
 * @returns {string}
 */
export function boldField(text, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(text ?? '').match(new RegExp(`^\\*\\*${escaped}:\\*\\*\\s*(.+)$`, 'm'));
  return match ? match[1].trim() : '';
}

/**
 * Numbered list items following a label such as `**Gaps, ranked:**`,
 * stopped by a blank line or the next heading.
 * @param {string} text
 * @param {string} label
 * @returns {string[]}
 */
export function numberedListAfter(text, label) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex((line) => line.trim().startsWith(label));
  if (start === -1) return [];
  const items = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) {
      if (items.length) break;
      continue;
    }
    if (/^#{2,4}\s/.test(line) || line.trim().startsWith('**')) break;
    const numbered = line.match(/^\s*\d+\.\s+(.+)$/);
    if (numbered) {
      items.push(stripInline(numbered[1]));
      continue;
    }
    if (items.length) break;
  }
  return items;
}

/**
 * Join a free-text section (keywords, verdict) into one line.
 * @param {string} block
 * @returns {string}
 */
export function flatten(block) {
  return String(block ?? '')
    .split('\n')
    .map((line) => line.replace(/^[-*]\s+/, '').trim())
    .filter(Boolean)
    .join(' ');
}

/** Strip the inline markdown the UI does not render (bold, code, links). */
export function stripInline(value) {
  return String(value ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/\[(.+?)\]\((.*?)\)/g, '$1')
    .trim();
}

/** Parse the simple YAML block inside a report's Machine Summary. */
export function simpleYaml(block) {
  const out = {};
  for (const line of String(block ?? '').split('\n')) {
    const match = line.match(/^([a-zA-Z0-9_]+):\s*(.+)$/);
    if (!match) continue;
    const [, key, raw] = match;
    const value = raw.trim();
    if (value.startsWith('[')) {
      try {
        out[key] = JSON.parse(value);
        continue;
      } catch {
        out[key] = value.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
        continue;
      }
    }
    if (value === 'true') out[key] = true;
    else if (value === 'false') out[key] = false;
    else if (/^-?\d+(\.\d+)?$/.test(value)) out[key] = Number(value);
    else out[key] = value.replace(/^["']|["']$/g, '');
  }
  return out;
}

/** The first markdown link target in a value, else the raw text. */
export function firstPath(value) {
  const match = String(value ?? '').match(/\]\(([^)]+)\)/);
  return match ? match[1] : '';
}
