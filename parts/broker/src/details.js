// The person's contact details (name, phone): kept by the broker in its own state directory (mode 0600), never
// given to the core or the model. A booking at a site that asks for them (web_services tool "share_contact": true)
// carries them in the request the person approves with their passkey, and the approval card shows them.
// The person sets or removes them from the chat with their passkey (approval/server.js, /approve/details).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './fsutil.js';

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
  get() { return existsSync(this.#path) ? JSON.parse(readFileSync(this.#path, 'utf8')) : null; }
  set(d) { writeAtomic(this.#path, JSON.stringify(cleanDetails(d)) + '\n'); }
  remove() { writeAtomic(this.#path, 'null\n'); }
}
