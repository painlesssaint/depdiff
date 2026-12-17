import type { Context, Finding } from './context.ts';
import { UNKNOWN, type Node, type Resolver } from './resolve.ts';

const RELATIVE = '(relative)';

/** Host of a possibly incomplete URL, or `null` if it cannot be known. */
export function hostOf(url: string): string | null {
  if (/^(?:\/(?![/\\])|\.\.?\/)/.test(url)) return RELATIVE;
  const [known = ''] = url.split(UNKNOWN);
  // With a dynamic part, the host is only certain if a delimiter closes it before that part.
  if (known !== url && !/^(?:[a-z][a-z\d+.-]*:)?[/\\]{2}[^/\\?#]+[/\\?#]/i.test(known)) return null;
  const host = URL.parse(known, 'https://relative.invalid')?.hostname;
  return host === 'relative.invalid' ? RELATIVE : host || null;
}

type Target = (args: Node[], r: Resolver) => string | null;

const known = (value: string | null) =>
  value === null || value === '' || value.includes(UNKNOWN) ? null : value.toLowerCase();

const option = (node: Node | undefined, names: string[], r: Resolver) => {
  if (node?.type !== 'ObjectExpression') return null;
  for (const name of names) {
    const property = node.properties.find(
      (p: Node) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === name,
    );
    if (property) return known(r.string(property.value));
  }
  return null;
};

const url: Target = ([first], r) => {
  const isUrl =
    first?.type === 'NewExpression' && /^(?:node:url\.)?URL$/.test(r.path(first.callee) ?? '');
  // new URL(path, base): the base decides the host unless the path is absolute; report it opaque.
  if (isUrl && first.arguments.length > 1) return null;
  const value = r.string(isUrl ? first.arguments[0] : first);
  return value === null ? null : hostOf(value);
};
const request: Target = (args, r) =>
  option(args[1], ['hostname', 'host'], r) ??
  (args[0]?.type === 'ObjectExpression' ? option(args[0], ['hostname', 'host'], r) : url(args, r));
const socket: Target = (args, r) =>
  option(args[0], ['host', 'path'], r) ?? known(r.string(args[1]));
const name: Target = (args, r) => known(r.string(args[0]));
const none: Target = () => null;

const APIS: [RegExp, Target][] = [
  [/^(?:fetch|WebSocket|EventSource|navigator\.sendBeacon)$/, url],
  [/^XMLHttpRequest$/, none],
  [/^node:https?\.(?:request|get)$/, request],
  [/^node:http2\.connect$/, url],
  [/^node:(?:net|tls)\.(?:connect|createConnection)$/, socket],
  [/^node:net\.Socket$/, none],
  [/^node:dgram\.createSocket$/, none],
  [/^node:dns(?:\/promises|\.promises)?\.(?:lookup|resolve\w*|reverse)$/, name],
  [/^node:dns(?:\/promises|\.promises)?\.Resolver$/, none],
];

const URLS = /\b(?:https?|wss?|ftp):\/\/[^\s"'`<>]+/gi;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$|:)|(?=$|:))){4}(?::\d+)?$/;

const MODULES = /^(?:https?|http2|net|tls|dgram|dns(?:\/promises)?)$/;

export function network({ calls, texts, modules, resolver }: Context): Finding[] {
  const found: Finding[] = [];
  const add = (api: string, target: string | null, node: Node) =>
    found.push({ type: 'network', api, target, offset: node.start });

  for (const { node, path } of calls) {
    const match = APIS.find(([pattern]) => pattern.test(path));
    if (match) add(path.replace(/^node:/, ''), match[1](node.arguments, resolver), node);
  }
  // Catches clients picked at runtime: `(secure ? https : http).request()` has no resolvable path.
  for (const { node, name } of modules) if (name && MODULES.test(name)) add('import', name, node);
  for (const { node, text } of texts) {
    const hosts = (text.match(URLS) ?? []).map(hostOf);
    if (IPV4.test(text)) hosts.push(text.replace(/:\d+$/, ''));
    for (const host of new Set(hosts)) if (host) add('url-literal', host, node);
  }
  return found;
}
