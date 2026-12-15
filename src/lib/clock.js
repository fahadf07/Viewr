import { socket } from './socket.js';

// NTP-style estimate of (server clock − local clock). We keep the offset from the sample
// with the lowest round-trip time, since that one has the least asymmetric-latency error.
let offset = 0;
let bestRtt = Infinity;
let timer = null;

function sample() {
  const t0 = Date.now();
  socket.timeout(3000).emit('time:ping', null, (err, serverNow) => {
    if (err || typeof serverNow !== 'number') return;
    const t1 = Date.now();
    const rtt = t1 - t0;
    if (rtt <= bestRtt) {
      bestRtt = rtt;
      offset = serverNow + rtt / 2 - t1;
    } else {
      bestRtt = bestRtt * 1.05 + 1; // slowly forget, so we adapt if the network changes
    }
  });
}

function start() {
  bestRtt = Infinity;
  for (let i = 0; i < 6; i++) setTimeout(sample, i * 150);
  clearInterval(timer);
  timer = setInterval(sample, 10000);
}

socket.on('connect', start);
if (socket.connected) start();

/** Best estimate of the server's current time in ms. */
export const serverNow = () => Date.now() + offset;
