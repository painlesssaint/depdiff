import { createHash } from 'node:crypto';
import type { Context, Finding } from './context.ts';
import { walk } from './resolve.ts';

// ponytail: fixed thresholds, checked by hand on a few packages. Tune them with the phase 3 dataset.
const MIN_BLOB = 200;
const MIN_ENTROPY = 5.2; // bits per character; prose and code stay below 5
const MIN_ARRAY = 100;

const HEX = /^[\da-f]+$/i;
const BASE64 = /^[\w+/-]+={0,2}$/;

/** Shannon entropy, in bits per character. */
export function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / total) * Math.log2(n / total);
  return bits;
}

function classify(text: string): string | null {
  const body = text.replace(/^data:[^,]{0,200},/, '').replace(/\s+/g, '');
  if (body.length < MIN_BLOB) return null;
  // Padding, long identifiers and paths also fit these alphabets, but repeat few characters.
  if (HEX.test(body)) return entropy(body) > 3 ? 'hex-blob' : null;
  if (BASE64.test(body) && entropy(body) > 4.5) return 'base64-blob';
  return entropy(text) > MIN_ENTROPY ? 'high-entropy-string' : null;
}

export function obfuscation({ program, texts }: Context): Finding[] {
  const found: Finding[] = [];
  for (const { node, text } of texts) {
    const api = classify(text);
    if (!api) continue;
    // The content is the identity: a different blob is a change, the same one moved is not.
    const target = createHash('sha256').update(text).digest('hex').slice(0, 12);
    found.push({ type: 'obfuscation', api, target, offset: node.start });
  }
  walk(program, (node) => {
    if (node.type !== 'ArrayExpression' || node.elements.length < MIN_ARRAY) return;
    const strings = node.elements.filter((e: unknown) => {
      const element = e as { type: string; value: unknown } | null;
      return element?.type === 'Literal' && typeof element.value === 'string';
    }).length;
    if (strings < MIN_ARRAY) return;
    // Order of magnitude, so adding one entry to a table is not a change.
    const target = `${10 ** Math.floor(Math.log10(strings))}+ strings`;
    found.push({ type: 'obfuscation', api: 'string-array', target, offset: node.start });
  });
  return found;
}
