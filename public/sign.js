// The neon sign, shared live between a screen and the phones paired with it.
// Messages travel through ntfy.sh, a free public relay, on a random channel per screen.
// Anyone who has the channel code can read and post, so don't send anything private.

const RELAY = 'https://ntfy.sh';
const topic = (room) => `lowbeam-${room}`;
export const MAX = 80;
export const cleanRoom = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);

export function newRoom() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes such as 0/o or 1/l
  return [...crypto.getRandomValues(new Uint8Array(10))].map((n) => abc[n % abc.length]).join('');
}

export async function send(room, text) {
  const r = await fetch(RELAY, {
    method: 'POST',
    body: JSON.stringify({ topic: topic(room), message: JSON.stringify({ t: text.trim().slice(0, MAX) }) }),
  });
  if (!r.ok) throw new Error(r.status === 429 ? 'busy' : 'failed');
}

// Calls back with the latest text straight away, then again on every change.
export function listen(room, onText) {
  let es, retry;
  const open = () => {
    clearTimeout(retry); es?.close();
    es = new EventSource(`${RELAY}/${topic(room)}/sse?since=latest`);
    es.onmessage = (e) => {
      try {
        const { t } = JSON.parse(JSON.parse(e.data).message);
        if (typeof t === 'string') onText(t.slice(0, MAX));
      } catch {}
    };
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(open, 5000); } };
  };
  open();
  // Phones drop connections in the background and in dead zones, so reconnect on return
  addEventListener('online', open);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) open(); });
}
