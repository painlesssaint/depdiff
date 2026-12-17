import { rm, stat } from 'node:fs/promises';
import { extractCapabilities, extractPackageCapabilities } from './capabilities/index.ts';
import { diffCapabilities } from './diff/index.ts';
import { extractTarball } from './extract/index.ts';
import { fetchTarball, isRegistrySpec } from './fetch/index.ts';
import { parseFile, readCodeFiles, readDirectory } from './parse/index.ts';
import type { Capability } from './types.ts';

export interface PackageAnalysis {
  spec: string;
  files: number;
  failed: { file: string; error: string }[];
  capabilities: Capability[];
}

async function analyzeDirectory(spec: string, dir: string): Promise<PackageAnalysis> {
  const files = await readDirectory(dir);
  const capabilities = extractPackageCapabilities(files);
  const result: PackageAnalysis = { spec, files: 0, failed: [], capabilities };
  for (const { file, code } of readCodeFiles(files)) {
    result.files++;
    const parsed = parseFile(file, code);
    if (parsed.error !== null) result.failed.push({ file, error: parsed.error });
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
