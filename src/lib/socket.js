import { io } from 'socket.io-client';

function stableClientId() {
  try {
    let id = localStorage.getItem('wt:clientId');
    if (!id) {
      id = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem('wt:clientId', id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

// A per-tab id lets two tabs of the same browser act as two different people
// (handy for testing) while a refresh of one tab still rejoins as the same person.
function tabClientId() {
  try {
    let id = sessionStorage.getItem('wt:tabId');
    if (!id) {
      id = stableClientId() + '-' + Math.random().toString(36).slice(2, 7);
      sessionStorage.setItem('wt:tabId', id);
    }
    return id;
  } catch {
    return stableClientId();
  }
}

export const clientId = tabClientId();
export const socket = io({ autoConnect: true, reconnection: true });
if (typeof window !== 'undefined') window.__socket = socket;

/** emit with an ack, as a promise that rejects on timeout */
export function request(event, payload, timeout = 6000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Request timed out')), timeout);
    socket.emit(event, payload, (res) => {
      clearTimeout(t);
      resolve(res);
    });
  });
}
