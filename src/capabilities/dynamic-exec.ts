import type { Context, Finding } from './context.ts';
import { UNKNOWN } from './resolve.ts';

const EVAL = /^(?:node:)?(eval|Function|vm\.(?:runIn\w+|compileFunction|Script|SourceTextModule))$/;

export function dynamicExec({ calls, modules, resolver }: Context): Finding[] {
  const found: Finding[] = [];
  for (const { node, path } of calls) {
    const api = EVAL.exec(path)?.[1];
    if (!api) continue;
    // `Function('return this')` is a common idiom: showing constant code tells it apart.
    const code = resolver.string(api === 'Function' ? node.arguments.at(-1) : node.arguments[0]);
    const target = code === null || code.includes(UNKNOWN) ? null : code.slice(0, 80);
    found.push({ type: 'dynamic-exec', api, target, offset: node.start });
  }
  for (const { node, name } of modules) {
    const api = node.type === 'ImportExpression' ? 'import()' : 'require';
    if (name === null || name.includes('*'))
      found.push({ type: 'dynamic-exec', api, target: name, offset: node.start });
    else if (name === 'vm')
      found.push({ type: 'dynamic-exec', api: 'import', target: name, offset: node.start });
  }
  return found;
}
