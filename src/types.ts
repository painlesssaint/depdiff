export type CapabilityType = 'network' | 'unparseable';

export interface Capability {
  type: CapabilityType;
  /** What is used, e.g. `fetch`, `https.request`, `url-literal`. */
  api: string;
  /** Resolved argument (a host, for network). `null` = could not be resolved (opaque). */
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

export type FileKind = 'source' | 'dist' | 'test';
