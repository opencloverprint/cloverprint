// Stand-ins for the network, so tests never touch the public servers.
import { randomBytes } from 'node:crypto';
import { Timestamp, serializeTimestamp } from '../../lib/ots.js';
import { toHex } from '../../lib/sha256.js';

// A calendar that answers like the real one: append, sha256, pending.
export const fakeCalendar = async (url, init) => {
  const t = new Timestamp(new Uint8Array(init.body));
  t.add({ tag: 0xf0, arg: new Uint8Array(randomBytes(8)) }).add({ tag: 0x08 })
    .addAttestation({ kind: 'pending', uri: url.replace('/digest', '') });
  return new Response(serializeTimestamp(t));
};

// Calendars that know nothing yet: every stamp stays pending.
export const stillWaiting = async () => new Response('', { status: 404 });

// The world a few hours later: calendars hand out a Bitcoin attestation and
// the block explorers know the block it points at. With honest: false the
// block's Merkle root doesn't match, as it wouldn't for a forged proof.
export function bitcoinWorld({ honest = true } = {}) {
  const blocks = new Map();
  let height = 900000;
  return async (url, init) => {
    let m;
    if (url.endsWith('/digest')) return fakeCalendar(url, init);
    if ((m = /\/timestamp\/([0-9a-f]+)$/.exec(url))) {
      const msg = Uint8Array.from(m[1].match(/../g).map((b) => parseInt(b, 16)));
      const t = new Timestamp(msg);
      const tip = t.add({ tag: 0x08 });
      const h = ++height;
      blocks.set(h, toHex(honest ? tip.msg.slice().reverse() : new Uint8Array(32)));
      tip.addAttestation({ kind: 'bitcoin', height: h });
      return new Response(serializeTimestamp(t));
    }
    if ((m = /\/block-height\/(\d+)$/.exec(url))) return new Response(m[1].padStart(64, '0'));
    if ((m = /\/block\/0*(\d+)$/.exec(url))) return new Response(JSON.stringify({ merkle_root: blocks.get(Number(m[1])), timestamp: 1781000000 }));
    return new Response('', { status: 404 });
  };
}
