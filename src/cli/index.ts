#!/usr/bin/env node
import { program } from 'commander';
import { comparePackages } from '../analyze.ts';
import { renderTerminal } from '../report/terminal.ts';

program.name('depdiff').description('What can this version do that the previous one could not?');

program
  .command('compare')
  .description('compare the capabilities of two versions of a package')
  .argument('<from>', 'package@version or directory')
  .argument('<to>', 'package@version or directory')
  .option('--json', 'structured output')
  .addHelpText(
    'after',
    '\nExit code: 0 no high-risk change, 1 high-risk changes, 2 the comparison failed.',
  )
  .action(async (from: string, to: string, options: { json?: boolean }) => {
    const result = await comparePackages(from, to);
    console.log(options.json ? JSON.stringify(result, null, 2) : renderTerminal(result));
    if (result.highRisk) process.exitCode = 1;
  });

try {
  await program.parseAsync();
} catch (error) {
  console.error(`depdiff: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
