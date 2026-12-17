const codes = { red: 31, green: 32, blue: 34 };

function paint(color, text) {
  if (process.env.NO_COLOR) return text;
  return `\x1b[${codes[color]}m${text}\x1b[0m`;
}

module.exports = { paint };
