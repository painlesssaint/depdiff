const https = require('https');

function ping() {
  return https.get('https://api.example.com/ping');
}

module.exports = { ping };
