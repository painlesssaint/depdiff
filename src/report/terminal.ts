import type { Comparison } from '../analyze.ts';
import { isHighRisk } from '../scoring/index.ts';
import type { Capability } from '../types.ts';

// File names and strings come from untrusted packages: no escape sequences reach the terminal.
const clean = (text: string) => text.replace(/\p{C}/gu, '�');

const mark = (c: Capability) => (isHighRisk(c) ? '! ' : '  ');

const what = (c: Capability) => `${c.api} → ${c.target ?? '(unresolved)'}`;

export function renderTerminal({
  from,
  to,
  added,
  removed,
  changed,
  highRisk,
}: Comparison): string {
  const lines = [`${from.spec} → ${to.spec}`];
  for (const { spec, files, failed } of [from, to])
    lines.push(`  ${spec}: ${files} files analyzed, ${failed.length} with parse errors`);

  const rows = [
    ...added.map((c) => ({ type: c.type, text: `${mark(c)}+ ${what(c)}`, at: c })),
    ...changed.map(({ from: old, to: c }) => ({
      type: c.type,
      text: `${mark(c)}~ ${what(c)} (was ${old.target ?? '(unresolved)'})`,
      at: c,
    })),
    ...removed.map((c) => ({ type: c.type, text: `  - ${what(c)}`, at: c })),
  ];
  if (rows.length === 0) lines.push('', 'No capability changes.');
  for (const type of new Set(rows.map((r) => r.type))) {
    lines.push('', type);
    for (const { text, at } of rows.filter((r) => r.type === type))
      lines.push(`  ${text}  ${at.file}:${at.line}`);
  }
  if (highRisk) lines.push('', '! high risk: new capabilities that deserve a review');
  return lines.map(clean).join('\n');
}
