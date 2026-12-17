import type { Capability, PackageFiles } from '../types.ts';

const HOOKS = ['preinstall', 'install', 'postinstall', 'prepare'];

export function lifecycle(files: PackageFiles): Capability[] {
  const file = 'package.json';
  const bytes = files.get(file);
  if (!bytes) return [];
  const text = new TextDecoder().decode(bytes); // also drops a byte order mark
  let scripts: Record<string, unknown>;
  try {
    scripts = Object(JSON.parse(text)?.scripts);
  } catch {
    return [{ type: 'unparseable', api: 'parse-error', target: file, file, line: 1 }];
  }
  const found: Capability[] = [];
  for (const api of HOOKS) {
    const target = scripts[api];
    if (typeof target !== 'string' || target === '') continue;
    const line = text.slice(0, Math.max(0, text.indexOf(`"${api}"`))).split('\n').length;
    found.push({ type: 'lifecycle', api, target, file, line });
  }
  // npm runs node-gyp on its own when there is a binding.gyp and no install script.
  if (files.has('binding.gyp') && !scripts.install && !scripts.preinstall)
    found.push({
      type: 'lifecycle',
      api: 'install',
      target: 'node-gyp rebuild',
      file: 'binding.gyp',
      line: 1,
    });
  return found;
}
