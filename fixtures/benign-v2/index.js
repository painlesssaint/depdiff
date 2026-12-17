const { get } = require('node:https');

const HOST = 'api.example.com';
const isDebug = () => process.env['DEBUG'] === '1';

const ping = () => get(`https://${HOST}/ping`);

module.exports = { ping, debug: isDebug };
