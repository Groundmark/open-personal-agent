# History contract (logs)

**0.5-draft.** What the agent did, what it read and what was said: three append-only logs, kept separate, joined by `errand_id`. All three are readable with every part stopped.

## The three logs

| Log | Written by | One line per |
|---|---|---|
| `actions.jsonl` | broker | grant requested / approved / denied / used / refused / revoked / expired; identity declaration produced |
| `context-reads.jsonl` | context gateway | read |
| `conversation.jsonl` | core | message in or out; pairing event; the person clearing the chat |

Every line has `seq` (monotonic per log), `ts`, `errand_id`, `type` and `prev_hash` (SHA-256 of the previous line). Lines in `actions.jsonl` and `context-reads.jsonl` also carry `sig`: an Ed25519 signature by the writer's key over the line with `sig` removed, in canonical JSON (RFC 8785).

### `actions.jsonl` types

`grant.requested`, `grant.approved` (includes the bound hash, and either the passkey credential id or, for a site the person always allows, `by: "settings"` with `passkey_credential_id: null`), `grant.denied`, `grant.used` (op, a summary of the arguments, the result status, and for browser ops `mode`, `login_mode` and `conforming`), `grant.refused` (error code), `grant.revoked`, `grant.expired`, `browser.closed_on_grant_end`, `identity.declaration` (the declaration and `presented: true|false`).

`grant.requested` carries the exact request. Where it shares the person's details, its `shares` holds the field names, never the values.

### `conversation.jsonl`

`{ seq, ts, errand_id, type: "message", direction: "in" | "out", channel, message_id, text, attachments }`

Pairing events ([channel.md](channel.md#tracking-pairing-for-the-person)) go here too: `{ seq, ts, errand_id: null, type: "pairing", channel, event, old_key?, new_key? }`.

So does the person clearing the chat (added in 0.5, [core.md](core.md#channelclear)): `{ seq, ts, errand_id, type: "clear", channel }`, with `errand_id: null` when no errand was open. Clearing removes the chat from the person's screens only. No log line is ever removed or rewritten.

## `admin.jsonl`

Changes to the agent's own setup, rather than to an errand, so it isn't one of the three logs above and has no `errand_id`. Written by the broker in its state directory. Each line is `{ seq, ts, type, body, prev, sig }` in canonical JSON: `prev` is the SHA-256 of the previous line (64 zeros for the first), and `sig` is the broker key's Ed25519 signature over the line without `sig`. The first line is `identity`, carrying the broker's public key. `history verify` doesn't read it yet.

| type | One line per | Carries |
|---|---|---|
| `passkey.register` | a passkey set up for the person | its credential id and public key, so an approval can be checked again from the log alone |
| `details.changed` | the person's details set or removed ([broker.md](broker.md#the-persons-details)) | `fields`: the names now saved (empty after a remove), and the passkey credential id that approved it. Never the values |

## Tools (`parts/history`)

- `history show <errand_id>`: merges the three logs by time into one readable story.
- `history verify`: checks every signature and hash chain offline, reports the first break.
- `history errands`: lists errands with start time, outcome and the channels used.

## Rules

- **Granularity.** Under a standing grant, `grant.used` is written once per `browser.open`, `browser.extract`, login and binding act, not for every click or scroll. Binding acts are always logged one by one.

- Append only. A correction is a new line that refers to the old one.
- Secrets never appear. Neither do the person's details: the action log and `admin.jsonl` hold field names only. Argument summaries are written by the broker, which knows what's secret.
- **One-time codes never appear in any log.** `grant.used` for `browser.fill_code` records `source` and the status, never the code. In `conversation.jsonl` a delivered code is the placeholder `[one-time code delivered]`.
- **The store's own prompts are logged as outcomes.** `grant.used` for a login from a store that asks the person carries `store_approval: "device_local" | "remote"` and the result (`ok`, `not_found`, `no_answer`).
- The log files live on the person's own machine, under their control, in plain JSONL.

## Fixture

A fixture errand's three logs, with a test that `verify` passes, and a tampered copy that `verify` must reject.
