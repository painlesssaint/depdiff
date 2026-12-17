const https = require('https');

function ping() {
  return https.get('https://api.example.com/ping');
}

function debug() {
  return process.env.DEBUG === '1';
}

module.exports = { ping, debug };
