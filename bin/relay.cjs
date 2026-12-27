// Optional loopback-only update signals. No flight data or credentials pass through this relay.
'use strict';
const { WebSocketServer, WebSocket } = require('./vendor/ws');
const server = new WebSocketServer({
  host: '127.0.0.1',
  port: 8097,
  maxPayload: 32,
  perMessageDeflate: false,
  verifyClient: ({ origin }) => {
    try {
      const url = new URL(origin);
      return url.protocol === 'http:' && ['localhost', '127.0.0.1', 'aerosync.test'].includes(url.hostname);
    } catch {
      return false;
    }
  },
});
server.on('listening', () => console.log('AeroSync update relay is listening on ws://127.0.0.1:8097'));
server.on('connection', (client) => {
  let last = 0;
  client.on('error', () => client.terminate());
  client.on('message', (message, binary) => {
    if (binary || String(message) !== 'refresh' || Date.now() - last < 250) return;
    last = Date.now();
    for (const peer of server.clients)
      if (peer !== client && peer.readyState === WebSocket.OPEN) peer.send('refresh');
  });
});
