// The person's contact details (name, phone): kept by the broker in its own state directory (mode 0600), never
// given to the core or the model. A booking at a site that asks for them (web_services tool "share_contact": true)
// carries them in the request the person approves with their passkey, and the approval card shows them while it waits.
// The person sets or removes them from the chat with their passkey (approval/server.js, /approve/details); removing
// takes them out of every grant too (broker.forgetDetails). A plain JSON file, not encrypted.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './fsutil.js';
import { BrokerError } from './grants.js';

/** Checks and tidies details from the person. Returns { name, phone? } or throws with a plain message. */
export function cleanDetails(d) {
  const name = typeof d?.name === 'string' ? d.name.trim().replace(/\s+/g, ' ') : '';
  const phone = typeof d?.phone === 'string' ? d.phone.trim() : '';
  if (!name || name.length > 80) throw new Error('Enter your name (up to 80 characters).');
  if (phone && (!/^[+0-9 ().-]{5,30}$/.test(phone) || (phone.match(/\d/g) ?? []).length < 5)) throw new Error('That doesn\'t look like a phone number.');
  return { name, ...(phone ? { phone } : {}) };
}

export class DetailsStore {
  #path;
  constructor(stateDir) { this.#path = join(stateDir, 'details.json'); }
  /** { name, phone? } or null. A damaged file is a plain error (details_missing), not a parse error. */
  get() {
    if (!existsSync(this.#path)) return null;
    try { const d = JSON.parse(readFileSync(this.#path, 'utf8')); return d === null ? null : cleanDetails(d); } catch {
      throw new BrokerError('details_missing', 'Your saved details can\'t be read. Save your name and phone again under My details.');
    }
  }
  set(d) { writeAtomic(this.#path, JSON.stringify(cleanDetails(d)) + '\n'); }
  remove() { writeAtomic(this.#path, 'null\n'); }
}

/**
 * Replaces each value in `sets` ({ name, phone } objects; anything else is skipped), exactly as saved, with
 * [your name] or [your phone] in every string of x, so a site that echoes them doesn't put them in front of the core.
 */
export function scrub(x, sets) {
  const pairs = [];
  for (const d of sets) if (d && typeof d === 'object' && !Array.isArray(d)) {
    if (d.name) pairs.push([d.name, '[your name]']);
    if (d.phone) pairs.push([d.phone, '[your phone]']);
  }
  if (!pairs.length) return x;
  const s = (v) => (typeof v === 'string' ? pairs.reduce((t, [a, b]) => t.split(a).join(b), v)
    : Array.isArray(v) ? v.map(s) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, s(w)])) : v);
  return s(x);
}
