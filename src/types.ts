export type CapabilityType =
  | 'network'
  | 'filesystem'
  | 'process'
  | 'env'
  | 'dynamic-exec'
  | 'obfuscation'
  | 'lifecycle'
  | 'binaries'
  | 'unparseable';

export interface Capability {
  type: CapabilityType;
  /** What is used, e.g. `fetch`, `https.request`, `url-literal`. */
  api: string;
  /** Resolved argument (a host, a command, a variable…). `null` = not resolvable (opaque). */
  target: string | null;
  file: string;
  line: number;
}

export interface CapabilityDiff {
  added: Capability[];
  removed: Capability[];
  /** Same type and API, different target. */
  changed: { from: Capability; to: Capability }[];
}

/** The files of a package, by path relative to its root with `/` separators. */
export type PackageFiles = Map<string, Uint8Array>;

export type FileKind = 'source' | 'dist' | 'test';
