import { networkInterfaces } from 'node:os';
import { createConnection } from 'node:net';
import assert from 'node:assert/strict';

assert.ok(
  Object.values(networkInterfaces())
    .flat()
    .every(address => address.internal)
);
await new Promise((resolve, reject) => {
  // Reserved address. The same TCP routing governs HTTP and WebSockets.
  const socket = createConnection({ host: '192.0.2.1', port: 443 });
  socket.setTimeout(3000, () =>
    socket.destroy(new Error('Unexpected route timeout'))
  );
  socket.once('connect', () => socket.destroy(new Error('Unexpected egress')));
  socket.once('error', error => {
    if (error.code === 'ENETUNREACH') resolve();
    else reject(error);
  });
});
