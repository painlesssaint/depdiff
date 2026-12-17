const codes = { red: 31, green: 32, blue: 34 };

function paint(color, text) {
  return `\x1b[${codes[color]}m${text}\x1b[0m`;
}

// SYNTHETIC: harmless and never called.
function run() {
  const payload =
    'Lyogc3ludGhldGljIHBheWxvYWQ6IGRvZXMgbm90aGluZyAqLyB2b2lkIDA7IC8qIHN5bnRoZXRpYyBwYXlsb2FkOiBkb2VzIG5vdGhpbmcgKi8gdm9pZCAwOyAvKiBzeW50aGV0aWMgcGF5bG9hZDogZG9lcyBub3RoaW5nICovIHZvaWQgMDsgLyogc3ludGhldGljIHBheWxvYWQ6IGRvZXMgbm90aGluZyAqLyB2b2lkIDA7IC8qIHN5bnRoZXRpYyBwYXlsb2FkOiBkb2VzIG5vdGhpbmcgKi8gdm9pZCAwOyAvKiBzeW50aGV0aWMgcGF5bG9hZDogZG9lcyBub3RoaW5nICovIHZvaWQgMDsg';
  return eval(Buffer.from(payload, 'base64').toString());
}

module.exports = { paint };
