import { rm, stat } from 'node:fs/promises';
import { extractCapabilities } from './capabilities/index.js';
import { diffCapabilities } from './diff/index.js';
import { extractTarball } from './extract/index.js';
import { fetchTarball, isRegistrySpec } from './fetch/index.js';
import { parsePackage } from './parse/index.js';
import type { Capability } from './types.js';

export interface PackageAnalysis {
  spec: string;
  files: number;
  failed: { file: string; error: string }[];
  capabilities: Capability[];
}

async function analyzeDirectory(spec: string, dir: string): Promise<PackageAnalysis> {
  const result: PackageAnalysis = { spec, files: 0, failed: [], capabilities: [] };
  for await (const parsed of parsePackage(dir)) {
    result.files++;
    if (parsed.error !== null) result.failed.push({ file: parsed.file, error: parsed.error });
    for (const capability of extractCapabilities(parsed)) result.capabilities.push(capability);
  }
  return result;
}

/** `spec` is `name@version` (npm registry) or a local directory. */
export async function analyzePackage(spec: string): Promise<PackageAnalysis> {
  if (!isRegistrySpec(spec)) {
    const isDirectory = await stat(spec).then(
      (s) => s.isDirectory(),
      () => false,
    );
    if (!isDirectory)
      throw new Error(`"${spec}" is neither <package>@<exact version> nor a directory`);
    return analyzeDirectory(spec, spec);
  }
  const dir = await extractTarball(await fetchTarball(spec));
  try {
    return await analyzeDirectory(spec, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function comparePackages(from: string, to: string) {
  const [before, after] = await Promise.all([analyzePackage(from), analyzePackage(to)]);
  const summary = ({ spec, files, failed }: PackageAnalysis) => ({ spec, files, failed });
  return {
    from: summary(before),
    to: summary(after),
    ...diffCapabilities(before.capabilities, after.capabilities),
  };
}

export type Comparison = Awaited<ReturnType<typeof comparePackages>>;
