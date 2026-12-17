import type { Program } from '../parse/index.ts';
import type { Capability } from '../types.ts';
import { createResolver, REQUIRE, UNKNOWN, walk, type Node, type Resolver } from './resolve.ts';

export type Finding = Omit<Capability, 'file' | 'line'> & { offset: number };

/** What every extractor needs from a file, collected in a single pass. */
export interface Context {
  program: Node;
  resolver: Resolver;
  /** Calls and `new` expressions whose callee could be resolved. */
  calls: { node: Node; path: string }[];
  /** Folded strings. Pieces of a concatenation are not listed on their own. */
  texts: { node: Node; text: string }[];
  /** Loaded modules, without the `node:` prefix. `null`: the name is not a constant. */
  modules: { node: Node; name: string | null }[];
}

export function createContext(ast: Program): Context {
  const program = ast as unknown as Node;
  const resolver = createResolver(ast);
  const context: Context = { program, resolver, calls: [], texts: [], modules: [] };
  const nested = new Set<Node>();

  const load = (node: Node, source: Node) => {
    const text = resolver.string(source);
    let name = text?.replace(/^node:/, '') ?? null;
    // A dynamic path inside the package says more than "unknown": ./locale/*
    if (name?.includes(UNKNOWN))
      name = /^\.\.?\//.test(name) ? name.replaceAll(UNKNOWN, '*') : null;
    context.modules.push({ node, name });
  };

  walk(program, (node) => {
    switch (node.type) {
      case 'CallExpression':
      case 'NewExpression': {
        const path = resolver.path(node.callee);
        if (path === null) return;
        context.calls.push({ node, path });
        if (REQUIRE.test(path) && node.arguments.length > 0) load(node, node.arguments[0]);
        return;
      }
      case 'ImportExpression':
        return load(node, node.source);
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
        if (node.source && node.importKind !== 'type' && node.exportKind !== 'type')
          load(node, node.source);
        return;
      case 'BinaryExpression':
        if (node.operator !== '+') return;
        nested.add(node.left).add(node.right);
        break;
      case 'Literal':
      case 'TemplateLiteral':
        break;
      default:
        return;
    }
    if (nested.has(node) || typeof node.value === 'number') return;
    const text = resolver.string(node);
    if (text !== null) context.texts.push({ node, text });
  });
  return context;
}
