import type { Context, Finding } from './context.ts';
import { UNKNOWN } from './resolve.ts';

const SPAWN =
  /^node:(child_process\.(?:exec|execFile|spawn|execSync|execFileSync|spawnSync|fork))$/;

export function processes({ calls, modules, resolver }: Context): Finding[] {
  const found: Finding[] = [];
  for (const { node, path } of calls) {
    const api = SPAWN.exec(path)?.[1];
    if (!api) continue;
    const command = resolver.string(node.arguments[0]);
    // With dynamic arguments the program itself may still be known: `git clone ${url}`.
    const known = command?.includes(UNKNOWN) ? /^[^\s\0]+(?=\s)/.exec(command)?.[0] : command;
    found.push({ type: 'process', api, target: known || null, offset: node.start });
  }
  for (const { node, name } of modules)
    if (name === 'child_process')
      found.push({ type: 'process', api: 'import', target: name, offset: node.start });
  return found;
}
