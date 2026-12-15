// The chat page. Plain browser JavaScript, no build step, no libraries. The conversation is kept on
// this device (localStorage); the server keeps only recent messages for catch-up, until "Clear chat". Approval requests from the agent become a card
// with Approve (your passkey) and Decline, run here against /approve/<id> (passed to the broker).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const log = $('log'), composer = $('composer'), text = $('text');
  const KEY = 'opa-chat-v1';
  const APPROVE = /\n*Approve: https?:\/\/[^\s/]+(\/(?:approve\/[0-9A-HJKMNP-TV-Z]{26}|a\/[0-9A-HJKMNP-TV-Z]{10}))\s*$/;

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { msgs: [], cards: {} }; } catch { return { msgs: [], cards: {} }; } };
  const CLIENT = Math.random().toString(36).slice(2);   // this page, so its own messages coming back aren't shown twice
  const state = load();
  let stopped = false;   // signed out (here or in another tab): nothing more is saved
  const save = () => { if (stopped) return; try { state.msgs = state.msgs.slice(-300); localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };

  const b64u = { enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)) };

  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) throw Object.assign(new Error(json.message || json.error || `HTTP ${res.status}`), { status: res.status, code: json.error });
    return json;
  }

  /** Runs the passkey for options as @simplewebauthn/server makes them; returns the JSON it expects back. */
  // hints: ['hybrid'] asks the browser to offer a phone (QR code) first, rather than a passkey on this device.
  async function passkey(o, hints) {
    const cred = await navigator.credentials.get({ publicKey: {
      challenge: b64u.dec(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification || 'required', ...(hints ? { hints } : {}),
      // For "Approve with my phone", say the passkey is reached through a phone (hybrid), so the browser offers the QR code.
      allowCredentials: (o.allowCredentials || []).map((c) => ({ type: 'public-key', id: b64u.dec(c.id), transports: hints?.includes('hybrid') ? ['hybrid'] : c.transports })),
    } });
    const r = cred.response;
    return { id: cred.id, rawId: b64u.enc(cred.rawId), type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
      response: { clientDataJSON: b64u.enc(r.clientDataJSON), authenticatorData: b64u.enc(r.authenticatorData), signature: b64u.enc(r.signature),
        userHandle: r.userHandle ? b64u.enc(r.userHandle) : undefined } };
  }

  // ---- rendering ----

  let typing = null;
  function setTyping(on) {
    if (on && !typing) { typing = document.createElement('div'); typing.className = 'typing'; typing.textContent = 'Your agent is thinking…'; log.append(typing); }
    if (!on && typing) { typing.remove(); typing = null; }
    log.scrollTop = log.scrollHeight;
  }

  function card(grant, summary) {
    const el = document.createElement('div');
    el.className = 'card';
    const done = state.cards[grant];
    // What to approve comes from the broker's record of the request, not from the message: that's what the passkey signs.
    const p = document.createElement('p'); p.textContent = done ? summary : 'Loading the request…'; el.append(p);
    if (done) { const d = document.createElement('p'); d.className = 'done'; d.textContent = done; el.append(d); return el; }
    const dl = document.createElement('dl'); dl.className = 'facts'; el.append(dl);
    const row = document.createElement('div'); row.className = 'row';
    const yes = Object.assign(document.createElement('button'), { type: 'button', className: 'approve', textContent: 'Approve' });
    const no = Object.assign(document.createElement('button'), { type: 'button', className: 'decline', textContent: 'Decline' });
    const phone = Object.assign(document.createElement('button'), { type: 'button', className: 'link phone', textContent: 'Approve with my phone' });
    const status = document.createElement('p'); status.className = 'done'; status.setAttribute('role', 'status');
    phone.hidden = matchMedia('(pointer: coarse)').matches;   // on the phone itself, Approve already uses it
    row.append(yes, no, phone); el.append(row, status);
    yes.disabled = no.disabled = phone.disabled = true;
    api(`${grant}/details`).then((d) => {
      p.textContent = d.summary;
      for (const [k, v] of d.facts) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); }
      if (d.state !== 'pending') finish(d.state === 'approved' || d.state === 'consumed' ? 'Already approved' : 'No longer waiting');
      else yes.disabled = no.disabled = phone.disabled = false;
    }).catch(() => { p.textContent = 'Couldn\'t load this request.'; });
    const finish = (said) => { state.cards[grant] = said; save(); row.remove(); status.textContent = said; };
    const fail = (e) => {
      if (e.status === 410) return finish(/approved|consumed/.test(e.message) ? 'Already approved' : 'No longer waiting');
      status.textContent = e.name === 'NotAllowedError' ? 'Cancelled. Tap Approve to try again.' : `Not done: ${e.message}`;
      yes.disabled = no.disabled = phone.disabled = false;
    };
    const approve = async (hints) => {
      yes.disabled = no.disabled = phone.disabled = true; status.textContent = hints ? 'Scan the code with your phone…' : 'Waiting for your passkey…';
      try { await api(grant, await passkey(await api(`${grant}/options`), hints)); finish('Approved ✓'); setTyping(true); } catch (e) { fail(e); }
    };
    yes.addEventListener('click', () => approve());
    phone.addEventListener('click', () => approve(['hybrid']));
    no.addEventListener('click', async () => {
      yes.disabled = no.disabled = phone.disabled = true;
      try { await api(`${grant}/decline`, {}); finish('Declined'); setTyping(true); } catch (e) { fail(e); }
    });
    return el;
  }

  function render(m) {
    const ask = m.who === 'them' && APPROVE.exec(m.text);
    const words = ask ? m.text.slice(0, ask.index) : m.text;
    const [said, summary] = ask ? splitAsk(words) : [words, null];
    if (said.trim()) { const el = document.createElement('div'); el.className = `msg ${m.who}`; el.textContent = said.trim(); log.append(el); }
    if (ask) log.append(card(ask[1], summary));
    log.scrollTop = log.scrollHeight;
  }
  // The agent's words, then a blank line, then the one-line summary of what to approve.
  function splitAsk(t) { const i = t.lastIndexOf('\n\n'); return i < 0 ? ['', t.trim()] : [t.slice(0, i), t.slice(i + 2).trim()]; }

  function add(who, text) { const m = { who, text, at: Date.now() }; state.msgs.push(m); save(); render(m); }

  // A message being sent is only on screen until the server says what it took. Then the server's text is saved (for a
  // one-time code, a placeholder: the code is never saved here). If sending fails, nothing of it is saved.
  const pending = new Map();   // client id -> { el, notice } on screen, until the server confirms what it took
  let sent = 0;
  function settle(id, display) {
    const p = pending.get(id);
    if (!p || typeof display !== 'string') return;
    pending.delete(id);
    p.el.textContent = display;
    p.el.classList.remove('failed');
    p.notice?.remove();   // it did get through after all
    state.msgs.push({ who: 'me', text: display, at: Date.now() });
    save();
  }

  // ---- signing in, sending, receiving ----

  // Notifications: offered once signed in, where the browser can do them. On iPhone, only once the chat is on the Home Screen.
  async function offerPush(already) {
    const bar = $('notify-bar');
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.register('/sw.js').catch(() => null);
    if (!reg) return;
    if (!('PushManager' in window)) {
      if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) { $('notify-text').textContent = 'For notifications, add this to your Home Screen (Share, then Add to Home Screen).'; $('notify').hidden = true; bar.hidden = false; }
      return;
    }
    if (already && Notification.permission === 'granted') return;
    if (Notification.permission === 'denied') return;
    bar.hidden = false;
    $('notify').onclick = async () => {
      try {
        if (await Notification.requestPermission() !== 'granted') { bar.hidden = true; return; }
        const { publicKey } = await api('/api/push/key');
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.dec(publicKey) });
        await api('/api/push/subscribe', sub.toJSON());
        bar.hidden = true;
      } catch (e) { $('notify-text').textContent = `Couldn't turn them on: ${e.message}`; }
    };
  }

  // Telling the server this page is in view, and what it has shown, so a notification goes only when it's needed.
  let here = null;
  const tellHere = (away = false) => fetch('/api/here', { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: away,
    body: JSON.stringify({ page: CLIENT, cursor: state.cursor || '', ...(away ? { away: true } : {}) }) }).catch(() => {});
  const shown = () => { clearTimeout(here); here = setTimeout(() => { if (document.visibilityState === 'visible') tellHere(); }, 300); };

  let es = null;
  function start(me = {}) {
    offerPush(me.push).catch(() => {});
    $('signin').hidden = true; composer.hidden = false; $('signout').hidden = false; $('clear').hidden = false;
    $('password').hidden = !state.passwordSignin || me.how !== 'passkey';   // only the passkey can set or change it
    log.replaceChildren(); state.msgs.forEach(render);
    es = new EventSource(`/api/events?after=${encodeURIComponent(state.cursor || '')}`);
    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      state.cursor = ev.id;   // where to pick up next time; after a server restart it sends everything, and this skips what's shown
      // The chat was cleared (here or on another device): drop this device's copy, except approval requests not
      // answered here, so a waiting booking can still be approved. What comes after shows as usual.
      if (ev.kind === 'clear') {
        state.msgs = state.msgs.filter((m) => { const a = m.who === 'them' && APPROVE.exec(m.text); return a && !state.cards[a[1]]; });
        state.cards = {}; save(); log.replaceChildren(); typing = null; state.msgs.forEach(render);
        return shown();
      }
      const key = ev.message_id || `${ev.client}|${ev.at}`;
      state.seen = (state.seen || []).slice(-300);
      if (state.seen.includes(key)) { save(); return shown(); }
      state.seen.push(key);
      if (ev.who === 'me' && pending.has(ev.client)) { settle(ev.client, ev.text); return shown(); }
      if (ev.who === 'me' && ev.client?.startsWith(`${CLIENT}:`)) { save(); return shown(); }
      if (ev.who === 'them') setTyping(false);
      add(ev.who, ev.text);
      shown();
    };
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setTimeout(() => location.reload(), 3000); };
    if (document.visibilityState === 'visible') tellHere();
    setInterval(() => { if (document.visibilityState === 'visible') tellHere(); }, 20_000);
    document.addEventListener('visibilitychange', () => tellHere(document.visibilityState !== 'visible'));
    text.focus();
  }
  // Signed out in another tab: forget everything here too.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || e.newValue !== null) return;
    stopped = true; es?.close(); state.msgs = []; log.replaceChildren(); location.reload();
  });

  composer.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = text.value.trim();
    if (!t) return;
    text.value = ''; text.style.height = '';
    const id = `${CLIENT}:${++sent}`;
    const el = document.createElement('div'); el.className = 'msg me'; el.textContent = t; log.append(el); log.scrollTop = log.scrollHeight;
    pending.set(id, { el });
    setTyping(true);
    try {
      const r = await api('/api/send', { text: t, client: id });
      if (typeof r.display !== 'string') throw new Error('no answer');   // an unreadable answer: nothing is saved
      settle(id, r.display);
      if (r.code && r.code !== 'delivered') setTyping(false);
      if (r.agent === 'unavailable') { setTyping(false); add('them', "(Your agent couldn't be told just now. Tell it when it's back.)"); }
    } catch (err) {
      setTyping(false);
      if (err.status === 401) return location.reload();
      const p = pending.get(id);
      if (!p) return;   // its echo already confirmed it got through
      // Kept pending: if the server did take it, its echo still settles it. The notice is only on screen.
      el.classList.add('failed');
      p.notice = Object.assign(document.createElement('div'), { className: 'msg them', textContent: `(Couldn't reach your agent: ${err.message}. Try again in a moment.)` });
      log.append(p.notice); log.scrollTop = log.scrollHeight;
    }
  });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); composer.requestSubmit(); } });
  text.addEventListener('input', () => { text.style.height = ''; text.style.height = `${text.scrollHeight}px`; });

  $('signin-go').addEventListener('click', async () => {
    const s = $('signin-status'); $('signin-go').disabled = true; s.textContent = 'Waiting for your passkey…';
    try { await api('/api/signin', await passkey(await api('/api/signin/options', {}))); start(await api('/api/me')); }
    catch (e) { s.textContent = e.name === 'NotAllowedError' ? 'Cancelled. On a computer, choose "use a phone" to sign in with your phone, or use your password.' : `Couldn't sign in: ${e.message}`; $('signin-go').disabled = false; }
  });
  // Password fields: the eye shows or hides the password, keeping focus in the field.
  document.querySelectorAll('.eye').forEach((b) => {
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      const f = $(b.dataset.for), show = f.type === 'password';
      f.type = show ? 'text' : 'password';
      b.classList.toggle('on', show);
      b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      f.focus();
    });
  });
  $('pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = $('signin-status'); s.textContent = 'Signing in…';
    try { await api('/api/signin/password', { password: $('pw').value }); $('pw').value = ''; s.textContent = ''; start(await api('/api/me')); }
    catch (err) { s.textContent = err.message; }
  });
  $('password').addEventListener('click', () => { $('set-pw-status').textContent = ''; $('pw-dialog').showModal(); });
  $('set-pw-cancel').addEventListener('click', () => $('pw-dialog').close());
  $('set-pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/api/password', { password: $('new-pw').value }); $('new-pw').value = ''; $('pw-dialog').close(); add('them', '(Password saved. You can sign in with it on your computer.)'); }
    catch (err) { $('set-pw-status').textContent = err.message; }
  });
  // Clear chat, for every device: tap once, then again within 4 seconds to confirm. The screen is cleared by the
  // server's "clear" event, sent only once the agent has logged it; if it couldn't, the chat stays and says so.
  let armed = null;
  $('clear').addEventListener('click', async () => {
    const b = $('clear');
    if (!armed) { b.textContent = 'Tap again to clear'; armed = setTimeout(() => { armed = null; b.textContent = 'Clear'; }, 4000); return; }
    clearTimeout(armed); armed = null; b.textContent = 'Clear';
    try { await api('/api/clear', {}); } catch (e) { if (e.status === 401) location.reload(); else add('them', `(Couldn't clear the chat: ${e.message})`); }
  });
  $('signout').addEventListener('click', async () => {
    await api('/api/signout', {}).catch(() => {});
    stopped = true; es?.close();
    try { localStorage.removeItem(KEY); } catch {}   // this device's copy of the conversation goes too (a shared computer)
    location.reload();
  });

  api('/api/me').then((r) => {
    state.passwordSignin = Boolean(r.password_signin);
    if (r.signed_in) return start(r);
    $('signin').hidden = false; $('pw-form').hidden = !r.has_password;
  }).catch(() => { $('signin').hidden = false; });
})();
