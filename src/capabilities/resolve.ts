import { analyze, type Scope, type Variable } from 'eslint-scope';
import { visitorKeys } from 'oxc-parser';
import type { Program } from '../parse/index.ts';

// Minimal ESTree shape: the code under analysis is arbitrary, so every field is checked when used.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Node = { type: string; start: number; end: number; [key: string]: any };

/** Stands for the part of a string that cannot be known statically. */
export const UNKNOWN = '\0';

// Guards against cyclic or absurdly long chains of constants.
const MAX_DEPTH = 50;
// Guards against strings that double on every constant.
const MAX_STRING = 1_000_000;

const GLOBAL_OBJECTS = /^(?:globalThis|global|window|self)\./;
/** Every way to load a module by name. */
export const REQUIRE =
  /^(?:require|module\.require|process\.mainModule\.require|process\.getBuiltinModule)$/;
/** Stands for the user's home directory in a folded path. */
export const HOME = '~';
// Wrappers that TypeScript, Babel and esbuild put around `require()`.
const INTEROP = /(?:^|\.)(?:__toESM|__importStar|__importDefault|_?_?interopRequire\w*)$/;

export interface Resolver {
  /** Folds an expression to a string, with UNKNOWN in place of dynamic parts. `null`: not a string. */
  string(node: Node | null | undefined): string | null;
  /** What an expression refers to: `fetch`, or `node:https.request` for anything from a module. */
  path(node: Node | null | undefined): string | null;
}

export function walk(root: Node, visit: (node: Node, parent: Node | null) => void) {
  // Iterative: deeply nested hostile code must not overflow the stack.
  const stack: [Node, Node | null][] = [[root, null]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [current, parent] = top;
    visit(current, parent);
    const keys = visitorKeys[current.type] ?? [];
    for (let i = keys.length - 1; i >= 0; i--) {
      const child = current[keys[i]!];
      if (Array.isArray(child)) {
        for (let j = child.length - 1; j >= 0; j--) if (child[j]) stack.push([child[j], current]);
      } else if (child) stack.push([child, current]);
    }
  }
}

export function createResolver(program: Program): Resolver {
  // ponytail: eslint-scope recurses, so nesting thousands of levels deep overflows the stack and the
  // file is reported as unparseable. Flatten the AST first if legitimate bundles hit this.
  const variables = new Map<unknown, Variable>();
  const manager = analyze(
    program as never,
    {
      ecmaVersion: 2022,
      sourceType: program.sourceType === 'module' ? 'module' : 'commonjs',
      childVisitorKeys: visitorKeys,
      fallback: 'none',
    } as never,
  );
  for (const scope of manager.scopes as Scope[])
    for (const ref of scope.references)
      if (ref.resolved && ref.resolved.defs.length > 0) variables.set(ref.identifier, ref.resolved);

  /** The declaration of a variable that is written once, where it is declared. */
  const constants = new Map<Variable, Node | null>();
  const constant = (variable: Variable) => {
    let node = constants.get(variable);
    if (node === undefined) constants.set(variable, (node = findConstant(variable)));
    return node;
  };
  const findConstant = (variable: Variable) => {
    const def = variable.defs[0];
    const writes = variable.references.filter((r) => r.isWrite()).length;
    return variable.defs.length === 1 && def?.type === 'Variable' && writes === 1
      ? (def.node as unknown as Node)
      : null;
  };

  const string = (node: Node | null | undefined, depth = 0): string | null => {
    if (!node || depth > MAX_DEPTH) return null;
    const part = (n: Node) => string(n, depth + 1) ?? UNKNOWN;
    let result: string | null = null;
    if (node.type === 'Literal') {
      if (typeof node.value === 'string' || typeof node.value === 'number')
        result = String(node.value);
    } else if (node.type === 'TemplateLiteral') {
      result = node.quasis
        .map((q: Node, i: number) => {
          const expression = node.expressions[i];
          return (q.value.cooked ?? UNKNOWN) + (expression ? part(expression) : '');
        })
        .join('');
    } else if (node.type === 'BinaryExpression' && node.operator === '+') {
      // Left-deep chains are unrolled: bundles concatenate thousands of pieces.
      const parts: string[] = [];
      let left = node;
      while (left.type === 'BinaryExpression' && left.operator === '+') {
        parts.push(part(left.right));
        left = left.left;
      }
      parts.push(part(left));
      result = parts.reverse().join('');
      if (/^\0*$/.test(result)) result = null;
    } else if (node.type === 'Identifier') {
      const variable = variables.get(node);
      const declarator = variable && constant(variable);
      if (declarator?.id.type === 'Identifier') result = string(declarator.init, depth + 1);
    } else if (node.type === 'MemberExpression') {
      if (/^process\.env\.(?:HOME|USERPROFILE)$/.test(path(node, depth + 1) ?? '')) result = HOME;
    } else if (node.type === 'CallExpression') {
      const callee = path(node.callee, depth + 1) ?? '';
      if (callee === 'node:os.homedir') result = HOME;
      else if (/^node:path\.(?:(?:posix|win32)\.)?(?:join|resolve|normalize)$/.test(callee))
        result = node.arguments.map(part).join('/');
    } else if (node.type.startsWith('TS') && node.expression) {
      result = string(node.expression, depth + 1);
    }
    return result !== null && result.length > MAX_STRING ? null : result;
  };

  const member = (object: string | null, key: string | null) => {
    if (object === null || key === null || key.includes(UNKNOWN)) return null;
    return key === 'default' ? object : `${object}.${key}`.replace(GLOBAL_OBJECTS, '');
  };

  const moduleName = (source: string | null) => {
    if (source === null || source.includes(UNKNOWN)) return null;
    const name = source.replace(/^node:/, '');
    return name === 'process' ? name : `node:${name}`; // `process` is also a global
  };

  const key = (node: Node, computed: boolean, depth: number) =>
    !computed && node.type === 'Identifier' ? (node.name as string) : string(node, depth + 1);

  const path = (node: Node | null | undefined, depth = 0): string | null => {
    if (!node || depth > MAX_DEPTH) return null;
    const next = (n: Node | null | undefined) => path(n, depth + 1);
    if (node.type.startsWith('TS') && node.expression) return next(node.expression);
    switch (node.type) {
      case 'ChainExpression':
        return next(node.expression);
      case 'AwaitExpression':
        return next(node.argument);
      case 'SequenceExpression': // (0, http.get)(...)
        return next(node.expressions.at(-1));
      case 'MemberExpression':
        return member(next(node.object), key(node.property, node.computed, depth));
      case 'ImportExpression':
        return moduleName(string(node.source, depth + 1));
      case 'CallExpression': {
        const callee = next(node.callee);
        if (callee !== null && REQUIRE.test(callee))
          return moduleName(string(node.arguments[0], depth + 1));
        if (callee === 'node:module.createRequire') return 'require';
        if (callee === 'node:util.promisify') return next(node.arguments[0]);
        const name = callee ?? (node.callee.type === 'Identifier' ? node.callee.name : '');
        return INTEROP.test(name) ? next(node.arguments[0]) : null;
      }
      case 'Identifier': {
        const variable = variables.get(node);
        if (!variable) return node.name; // a global
        const def = variable.defs[0];
        if (def?.type === 'ImportBinding') {
          const source = moduleName(string((def.parent as unknown as Node).source));
          const specifier = def.node as unknown as Node;
          if (specifier.type !== 'ImportSpecifier') return source;
          return member(source, specifier.imported.name ?? specifier.imported.value);
        }
        const declarator = constant(variable);
        if (!declarator) return null;
        if (declarator.id.type === 'Identifier') return next(declarator.init);
        if (declarator.id.type !== 'ObjectPattern') return null;
        // const { get: g } = require('https')
        const property = declarator.id.properties.find((p: Node) => {
          const value = p.value?.type === 'AssignmentPattern' ? p.value.left : p.value;
          return value?.type === 'Identifier' && value.name === variable.name;
        });
        return property
          ? member(next(declarator.init), key(property.key, property.computed, depth))
          : null;
      }
      default:
        return null;
    }
  };

  return { string: (n) => string(n), path: (n) => path(n) };
}
