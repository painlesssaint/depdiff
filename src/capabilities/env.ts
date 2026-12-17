import type { Context, Finding } from './context.ts';
import { UNKNOWN, walk, type Node } from './resolve.ts';

/** Target for code that reads the whole environment. */
export const ALL = '*';

/** Reads one variable (`NODE_ENV`), an unknown one (`null`) or the whole environment (`*`). */
export function env({ program, resolver }: Context): Finding[] {
  const found: Finding[] = [];
  const add = (target: string | null, node: Node) =>
    found.push({
      type: 'env',
      api: 'process.env',
      target: target?.includes(UNKNOWN) ? null : target,
      offset: node.start,
    });

  // Expressions only checked for existence: `process.env && process.env.X`.
  const guards = new Set<Node>();

  walk(program, (node, parent) => {
    if (node.type === 'LogicalExpression' && node.operator === '&&') {
      guards.add(node.left);
      if (guards.has(node)) guards.add(node.right);
    } else if (node.type === 'IfStatement' || node.type === 'ConditionalExpression') {
      guards.add(node.test);
    } else if (node.type === 'UnaryExpression') guards.add(node.argument);
    if (node.type !== 'MemberExpression' && node.type !== 'Identifier') return;
    if (guards.has(node) || resolver.path(node) !== 'process.env') return;
    switch (parent?.type) {
      case 'MemberExpression':
        if (parent.object !== node) return;
        return add(
          parent.computed ? resolver.string(parent.property) : parent.property.name,
          parent,
        );
      case 'VariableDeclarator':
        if (parent.id === node) return;
        if (parent.id.type === 'ObjectPattern') {
          for (const p of parent.id.properties)
            if (p.type !== 'Property') add(ALL, p);
            else add(p.computed ? resolver.string(p.key) : (p.key.name ?? p.key.value), p);
          return;
        }
        // const env = process.env: what matters is how `env` is used.
        if (resolver.path(parent.id) === 'process.env') return;
        break;
      case 'BinaryExpression':
        if (parent.operator === 'in' && parent.right === node)
          add(resolver.string(parent.left), parent);
        return; // any other operator only compares
    }
    add(ALL, node);
  });
  return found;
}
