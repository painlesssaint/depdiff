function debug() {
  return process.env.DEBUG === '1';
}

module.exports = { debug };
