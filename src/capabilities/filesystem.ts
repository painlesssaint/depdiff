import type { Context, Finding } from './context.ts';
import { HOME, UNKNOWN } from './resolve.ts';

const FS = /^node:((?:fs|fs-extra|graceful-fs)(?:\/promises)?\.(?:promises\.)?\w+)$/;
const SENSITIVE =
  /(?:^|\/)(\.npmrc|\.ssh|\.aws|\.env(?:\.[\w-]+)?|\.gitconfig|\.git-credentials|\.netrc|\.pypirc|\.kube|\.docker\/config\.json|\.config\/gcloud)(?=\/|$)/;

function sensitive(text: string): string | null {
  const path = text.replaceAll('\\', '/').replaceAll(UNKNOWN, '/');
  return SENSITIVE.exec(path)?.[1] ?? null;
}

/** Ordinary file access is not reported: only credentials, secrets and the home directory. */
export function filesystem({ calls, texts, resolver }: Context): Finding[] {
  const found: Finding[] = [];
  for (const { node, path } of calls) {
    const api = FS.exec(path)?.[1];
    if (!api) continue;
    // Two arguments: copyFile, rename, symlink…
    for (const argument of node.arguments.slice(0, 2)) {
      const text = resolver.string(argument);
      if (text === null) continue;
      const target = sensitive(text) ?? (/^~(?:[/\\]|$)/.test(text) ? HOME : null);
      if (target) found.push({ type: 'filesystem', api, target, offset: node.start });
    }
  }
  // Lists of paths read in a loop never reach an `fs` call as a constant.
  for (const { node, text } of texts) {
    const target = sensitive(text);
    if (target)
      found.push({ type: 'filesystem', api: 'sensitive-path', target, offset: node.start });
  }
  return found;
}
