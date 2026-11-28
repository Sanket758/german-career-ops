import { Fragment, type ReactNode } from 'react';

/**
 * Minimal, safe markdown renderer for evaluation reports and JD archives.
 * Supported: h2/h3, paragraphs, bold, inline code, links, lists, tables and
 * fenced code. Everything is rendered as React text nodes — no HTML injection.
 */

function inline(text: string, keyPrefix = ''): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}i${index++}`;
    if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (link && /^https?:\/\//.test(link[2])) {
        nodes.push(
          <a key={key} href={link[2]} target="_blank" rel="noreferrer">
            {link[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

const isSeparator = (cells: string[]) => cells.every((cell) => /^:?-{3,}:?$/.test(cell));

export default function Markdown({ source }: { source: string }) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={`b${key++}`}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (/^#\s/.test(line)) {
      blocks.push(<h2 key={`b${key++}`}>{inline(line.replace(/^#\s+/, ''))}</h2>);
      i += 1;
      continue;
    }
    if (/^###\s/.test(line)) {
      blocks.push(<h3 key={`b${key++}`}>{inline(line.replace(/^###\s+/, ''))}</h3>);
      i += 1;
      continue;
    }
    if (/^##\s/.test(line)) {
      blocks.push(<h2 key={`b${key++}`}>{inline(line.replace(/^##\s+/, ''))}</h2>);
      i += 1;
      continue;
    }

    if (line.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const body = rows.filter((cells) => !isSeparator(cells));
      if (body.length) {
        const [head, ...rest] = body;
        blocks.push(
          <table key={`b${key++}`}>
            <thead>
              <tr>
                {head.map((cell, index) => (
                  <th key={index}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rest.map((cells, rowIndex) => (
                <tr key={rowIndex}>
                  {cells.map((cell, cellIndex) => (
                    <td key={cellIndex}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>,
        );
      }
      continue;
    }

    if (/^\s*(-|\*)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*(-|\*)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*(-|\*)\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`b${key++}`}>
          {items.map((item, index) => (
            <li key={index}>{inline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`b${key++}`}>
          {items.map((item, index) => (
            <li key={index}>{inline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{2,3}\s|\||\s*(-|\*|\d+\.)\s|```)/.test(lines[i])
    ) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    if (paragraph.length) {
      blocks.push(
        <p key={`b${key++}`}>
          {paragraph.map((part, index) => (
            <Fragment key={index}>
              {index > 0 ? ' ' : null}
              {inline(part)}
            </Fragment>
          ))}
        </p>,
      );
    } else {
      i += 1;
    }
  }

  return <div className="md">{blocks}</div>;
}
