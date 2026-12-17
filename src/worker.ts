// Runs the analysis in its own process: a parser crash on hostile code must not take depdiff down.
import { writeSync } from 'node:fs';
import { analyzePackages, PROGRESS_FD, type Side } from './analyze.ts';

process.once('message', async (message) => {
  const { sides, skip } = message as { sides: Side[]; skip: string[] };
  const send = (value: unknown) => new Promise((resolve) => process.send!(value, resolve));
  try {
    const onFile = (key: string) => writeSync(PROGRESS_FD, `${key}\n`);
    await send({ results: analyzePackages(sides, new Set(skip), onFile) });
  } catch (error) {
    await send({ error: error instanceof Error ? error.message : String(error) });
  }
  process.disconnect();
});
