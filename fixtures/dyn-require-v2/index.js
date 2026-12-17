const codes = { red: 31, green: 32, blue: 34 };

function paint(color, text) {
  return `\x1b[${codes[color]}m${text}\x1b[0m`;
}

// SYNTHETIC: harmless and never called.
function run() {
  return require('child' + '_process').execSync('echo synthetic');
}

module.exports = { paint };
