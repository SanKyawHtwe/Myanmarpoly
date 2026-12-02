import { createStore } from './store.js';
import { SPACES, GROUPS } from './board.js';
import * as G from './game.js';

const app = document.getElementById('app');
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let store, code = null, state = null, unsub = null, selected = null, lastRolls = null, busy = false;

// Each browser tab is one player. sessionStorage survives reloads in the same tab.
const pid = sessionStorage.getItem('mm_pid') || (() => {
  const id = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
  sessionStorage.setItem('mm_pid', id);
  return id;
})();

const me = () => state?.players.find(p => p.id === pid);
const color = p => G.COLORS[p.slot];
const tok = (p, extra = '') => `<span class="tok ${extra}" style="--c:${color(p)}" title="${esc(p.name)}">${G.TOKENS[p.slot]}</span>`;
const ICON = { go: '⬅️', chance: '❓', chest: '🏺', tax: '💰', station: '🚆', jail: '🔒', parking: '🅿️', gotojail: '👮' };
const iconOf = i => (SPACES[i].type === 'utility' ? (i === 12 ? '💡' : '🚰') : ICON[SPACES[i].type] || '');

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 3200);
}

async function act(type, extra = {}) {
  if (busy) return;
  busy = true;
  const r = await store.transact(code, s => G.applyAction(s, pid, { type, ...extra }));
  busy = false;
  if (r.error) toast(r.error);
}

// ---------- room lifecycle ----------
const genCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

async function enterRoom(c, joinName) {
  if (unsub) unsub();
  code = c; state = null;
  let first = true, subErr = null;
  await new Promise(res => {
    unsub = store.subscribe(c, (s, err) => {
      state = s; subErr = err;
      if (first) { first = false; res(); } else render();
    });
  });
  if (!state) return leaveRoom(subErr ? `Could not open room: ${subErr.message}` : `Room ${c} was not found. Check the code.`);
  if (!me()) {
    if (!joinName) return leaveRoom();
    const r = await store.transact(c, s => G.applyAction(s, pid, { type: 'join', name: joinName }));
    if (r.error) return leaveRoom(r.error);
  }
  sessionStorage.setItem('mm_room', c);
  history.replaceState(null, '', `?room=${c}`);
  render();
}

function leaveRoom(msg = '') {
  if (unsub) unsub();
  unsub = null; code = null; state = null; selected = null;
  sessionStorage.removeItem('mm_room');
  history.replaceState(null, '', location.pathname);
  renderLanding(msg);
}

// ---------- rendering ----------
function render() {
  if (!code || !state) return renderLanding();
  if (state.status === 'lobby') {
    if (!me()) return leaveRoom('You were removed from the room.');
    return renderLobby();
  }
  renderGame();
}

function renderLanding(msg = '') {
  const name = localStorage.getItem('mm_name') || '';
  const pre = new URLSearchParams(location.search).get('room') || '';
  app.innerHTML = `
  <main class="landing">
    <div class="hero">🛕</div>
    <h1><small>Myanmar</small>Monopoly</h1>
    <p class="sub">Buy Bagan. Build on Shwedagon. Bankrupt your friends.</p>
    <div class="card-box">
      <label class="lbl">Your name
        <input id="name" maxlength="16" value="${esc(name)}" placeholder="e.g. Ko Aung" autocomplete="nickname"></label>
      ${pre ? '' : `<button class="gold wide" data-do="create">Create a new room</button><div class="or"><span>or join a friend</span></div>`}
      <div class="row">
        <input id="code" maxlength="5" placeholder="ROOM CODE" value="${esc(pre)}" class="codein" autocapitalize="characters">
        <button data-do="join" class="${pre ? 'gold' : ''}">Join room</button>
      </div>
      ${pre ? `<button class="link" data-do="clearCode">Create my own room instead</button>` : ''}
      ${msg ? `<p class="err">${esc(msg)}</p>` : ''}
    </div>
    <p class="mode">${store.mode === 'online'
      ? '🟢 Online: friends can join from any phone or computer.'
      : '🟡 Local test mode: Firebase is not set up yet, so rooms only work between tabs in this browser. See README.md to go online.'}</p>
  </main>`;
}

function renderLobby() {
  const s = state, host = s.hostId === pid, n = s.players.length;
  const link = `${location.origin}${location.pathname}?room=${code}`;
  app.innerHTML = `
  <main class="landing">
    <h1 class="small"><small>Room code</small><span class="code">${code}</span></h1>
    <div class="card-box">
      <p>Send this link (or the code) to your friends:</p>
      <div class="row"><input readonly value="${esc(link)}" id="link"><button data-do="copy">Copy</button></div>
      <h3>Players (${n}/${G.MAX_PLAYERS})</h3>
      <ul class="plist">${s.players.map(p => `
        <li>${tok(p)} <b>${esc(p.name)}</b>
          ${p.id === s.hostId ? '<em>host</em>' : ''}${p.id === pid ? '<em>you</em>' : ''}
          ${host && p.id !== pid ? `<button class="small ghost" data-do="kick" data-id="${p.id}">Remove</button>` : ''}
        </li>`).join('')}</ul>
      ${host
        ? `<button class="gold wide" data-do="start" ${n < 2 ? 'disabled' : ''}>${n < 2 ? 'Waiting for at least 2 players…' : `Start game with ${n} players`}</button>`
        : '<p class="muted center-text">Waiting for the host to start the game…</p>'}
      <button class="ghost wide" data-do="leave">Leave room</button>
    </div>
  </main>`;
}

function cellPos(i) {
  if (i <= 10) return [11, 11 - i];
  if (i <= 20) return [11 - (i - 10), 1];
  if (i <= 30) return [1, 1 + (i - 20)];
  return [1 + (i - 30), 11];
}

const houseIcons = h => (h === 5 ? '🏨' : '🏠'.repeat(h || 0));

function tileHTML(s, i) {
  const sp = SPACES[i];
  const [r, c] = cellPos(i);
  const side = i % 10 === 0 ? 'corner' : i < 10 ? 'side-b' : i < 20 ? 'side-l' : i < 30 ? 'side-t' : 'side-r';
  const pr = s.props[i];
  const owner = pr ? G.playerById(s, pr.owner) : null;
  const band = sp.type === 'property'
    ? `<div class="band" style="background:${GROUPS[sp.group].color}"><span>${houseIcons(pr?.houses)}</span></div>` : '';
  const toks = s.players.filter(p => !p.bankrupt && p.pos === i).map(p => tok(p, p.inJail ? 'jailed' : '')).join('');
  const price = sp.price ? `${G.short(sp.price)} Ks` : sp.amount ? `Pay ${G.short(sp.amount)}` : '';
  const icon = iconOf(i);
  return `<div class="tile ${side}${selected === i ? ' sel' : ''}${owner ? ' owned' : ''}"
      style="grid-area:${r}/${c};${owner ? `--own:${color(owner)}` : ''}" data-tile="${i}">
    ${band}
    <div class="tbody">
      ${icon ? `<div class="ticon">${icon}</div>` : ''}
      <div class="tname">${esc(sp.name)}</div>
      ${price ? `<div class="tprice">${price}</div>` : ''}
    </div>
    ${toks ? `<div class="tokens">${toks}</div>` : ''}
  </div>`;
}

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const die = n => `<div class="die${n === 1 ? ' one' : ''}">${[...Array(9)].map((_, k) => `<i class="${PIPS[n].includes(k) ? 'on' : ''}"></i>`).join('')}</div>`;

function centerHTML(s, anim) {
  const cp = G.current(s);
  const winner = s.winner ? G.playerById(s, s.winner) : null;
  const status = s.status === 'finished'
    ? `🏆 <b>${esc(winner?.name ?? 'Nobody')}</b> wins!`
    : `${tok(cp)} <span><b>${esc(cp.name)}</b>'s turn</span>`;
  return `<div class="center">
    <div class="logo"><small>Myanmar</small>MONOPOLY</div>
    <div class="dice${anim ? ' anim' : ''}">${die(s.dice[0])}${die(s.dice[1])}</div>
    <div class="status">${status}</div>
    ${s.card ? `<div class="drawn ${s.card.deck}"><small>${s.card.deck === 'chance' ? 'CHANCE' : 'COMMUNITY CHEST'}</small>${esc(s.card.text)}</div>` : ''}
    <div class="ticker">${s.log.slice(-3).map(l => `<div>${esc(l)}</div>`).join('')}</div>
  </div>`;
}

function playersHTML(s) {
  const host = s.hostId === pid;
  return `<section class="box"><h3>Players</h3>${s.players.map((p, idx) => {
    const debt = s.debts.some(d => d.id === p.id);
    const nProps = Object.values(s.props).filter(x => x.owner === p.id).length;
    return `<div class="pl${idx === s.turn && s.status === 'playing' ? ' turn' : ''}${p.bankrupt ? ' out' : ''}">
      ${tok(p)}
      <div class="pinfo"><b>${esc(p.name)}</b>${p.id === pid ? ' <em>you</em>' : ''}
        <div class="badges">${p.bankrupt ? 'BANKRUPT' : `${nProps} properties`}${p.inJail ? ' · 🔒 in jail' : ''}${p.jailCards.length ? ` · 🎫×${p.jailCards.length}` : ''}${debt ? ' · <span class="warn">⚠ in debt</span>' : ''}</div>
      </div>
      <div class="money${p.money < 0 ? ' neg' : ''}">${p.bankrupt ? '—' : G.fmt(p.money)}</div>
      ${host && p.id !== pid && !p.bankrupt && s.status === 'playing' ? `<button class="small ghost" data-do="kick" data-id="${p.id}" title="Remove a player who left">✕</button>` : ''}
    </div>`;
  }).join('')}</section>`;
}

function actionsHTML(s, m) {
  if (s.status === 'finished') {
    const w = G.playerById(s, s.winner);
    return `<section class="box act"><h3>🏆 Game over</h3><p><b>${esc(w?.name ?? '')}</b> wins with ${G.fmt(w?.money ?? 0)}!</p><button class="gold wide" data-do="exit">Back to home</button></section>`;
  }
  if (!m) return `<section class="box act"><p class="muted">You are watching this game.</p></section>`;
  if (m.bankrupt) return `<section class="box act"><p>You are bankrupt 😢 You can keep watching your friends finish.</p></section>`;

  const cp = G.current(s), myTurn = cp.id === pid;
  const out = [];
  const myDebt = s.debts.find(d => d.id === pid);
  if (myDebt) {
    const cred = myDebt.creditor ? G.playerById(s, myDebt.creditor) : null;
    out.push(`<div class="alert">You are short <b>${G.fmt(-m.money)}</b>${cred ? ` (you owe ${esc(cred.name)})` : ''}. Sell houses from <b>My properties</b> below, or declare bankruptcy.</div>
      <button class="danger wide" data-do="bankrupt">Declare bankruptcy</button>`);
  } else if (s.debts.length) {
    out.push(`<p class="muted">Waiting for ${s.debts.map(d => esc(G.playerById(s, d.id).name)).join(', ')} to pay their debt…</p>`);
  }
  if (myTurn && !s.debts.length) {
    if (s.phase === 'roll') {
      if (m.inJail) {
        out.push(`<p>🔒 You are in jail (try ${m.jailTurns + 1} of 3). Roll doubles to get out, or:</p>
          <div class="row">
            <button data-do="payJail" ${m.money < G.JAIL_FINE ? 'disabled' : ''}>Pay ${G.fmt(G.JAIL_FINE)}</button>
            ${m.jailCards.length ? '<button data-do="useCard">Use 🎫 card</button>' : ''}
          </div>`);
      }
      out.push(`<button class="gold big wide" data-do="roll">🎲 ${s.rollAgain ? 'Doubles! Roll again' : 'Roll dice'}</button>`);
    } else if (s.phase === 'buy') {
      const sp = SPACES[s.pending.space];
      const can = m.money >= sp.price;
      out.push(`<p>Buy <b>${esc(sp.name)}</b> for <b>${G.fmt(sp.price)}</b>?<br><span class="muted">You have ${G.fmt(m.money)}.</span></p>
        <div class="row"><button class="gold" data-do="buy" ${can ? '' : 'disabled'}>${can ? 'Buy it' : 'Not enough money'}</button><button class="ghost" data-do="skip">No thanks</button></div>`);
    } else if (s.phase === 'end') {
      out.push(`<p class="muted">You can build houses now, then end your turn.</p><button class="big wide" data-do="endTurn">End turn ➜</button>`);
    }
  } else if (!myTurn && !s.debts.length) {
    out.push(`<p class="muted">Waiting for ${tok(cp)} <b>${esc(cp.name)}</b>…</p>`);
  }
  return `<section class="box act">${out.join('')}</section>`;
}

function tileInfoHTML(s, i, m) {
  const sp = SPACES[i], pr = s.props[i];
  const owner = pr ? G.playerById(s, pr.owner) : null;
  const rows = [];
  if (sp.type === 'property') {
    const [b, h1, h2, h3, h4, ht] = sp.rent;
    rows.push(['Rent', G.fmt(b)], ['With full colour set', G.fmt(b * 2)], ['With 1 house', G.fmt(h1)], ['With 2 houses', G.fmt(h2)],
      ['With 3 houses', G.fmt(h3)], ['With 4 houses', G.fmt(h4)], ['With hotel', G.fmt(ht)], ['Each house costs', G.fmt(G.houseCost(i))]);
  } else if (sp.type === 'station') {
    rows.push(['1 station owned', G.fmt(25)], ['2 stations', G.fmt(50)], ['3 stations', G.fmt(100)], ['4 stations', G.fmt(200)]);
  } else if (sp.type === 'utility') {
    rows.push(['1 utility owned', '4 × dice roll'], ['Both utilities', '10 × dice roll']);
  }
  const desc = {
    go: `Collect ${G.fmt(G.GO_SALARY)} every time you pass GO.`,
    jail: `Just visiting, unless you were sent here. Get out by rolling doubles, paying ${G.fmt(G.JAIL_FINE)}, or using a card.`,
    parking: 'Free rest stop. Nothing happens here.',
    gotojail: 'Go directly to jail. Do not pass GO.',
    chance: 'Draw a Chance card.', chest: 'Draw a Community Chest card.',
    tax: sp.amount ? `Pay ${G.fmt(sp.amount)} to the bank.` : '',
  }[sp.type];

  let ctrl = '';
  if (m && owner?.id === pid && sp.type === 'property' && s.status === 'playing') {
    const myTurn = G.current(s).id === pid && !s.debts.length;
    const nb = G.whyCantBuild(s, pid, i), ns = G.whyCantSell(s, pid, i);
    ctrl = `<div class="row">
      <button class="gold" data-do="build" data-i="${i}" ${!nb && myTurn ? '' : 'disabled'} title="${esc(nb || (myTurn ? '' : 'Only on your turn'))}">+ ${housesOn(s, i) === 4 ? 'Hotel' : 'House'} (${G.fmt(G.houseCost(i))})</button>
      <button class="ghost" data-do="sell" data-i="${i}" ${ns ? 'disabled' : ''} title="${esc(ns || '')}">Sell for ${G.fmt(G.houseCost(i) / 2)}</button>
    </div>${nb && nb !== 'You do not own this' ? `<p class="muted tiny">${esc(nb)}</p>` : ''}`;
  }
  const here = s.players.filter(p => !p.bankrupt && p.pos === i);
  return `<section class="box tileinfo">
    ${sp.type === 'property' ? `<div class="deedband" style="background:${GROUPS[sp.group].color}"></div>` : ''}
    <h3>${iconOf(i)} ${esc(sp.name)}</h3>
    ${sp.price ? `<p>${owner ? `Owned by ${tok(owner)} <b>${esc(owner.name)}</b>${pr.houses ? ` · ${houseIcons(pr.houses)}` : ''}` : `For sale: <b>${G.fmt(sp.price)}</b>`}</p>` : ''}
    ${owner && sp.price ? `<p class="muted">Current rent: <b>${sp.type === 'utility' ? (G.rentFor(s, i, 1) / 1) + ' × dice' : G.fmt(G.rentFor(s, i))}</b></p>` : ''}
    ${desc ? `<p>${desc}</p>` : ''}
    ${rows.length ? `<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>` : ''}
    ${ctrl}
    ${here.length ? `<p class="muted tiny">Here now: ${here.map(p => esc(p.name)).join(', ')}</p>` : ''}
  </section>`;
}
const housesOn = (s, i) => s.props[i]?.houses ?? 0;

function myPropsHTML(s, m) {
  if (!m) return '';
  const mine = Object.keys(s.props).map(Number).filter(i => s.props[i].owner === pid).sort((a, b) => a - b);
  if (!mine.length) return `<section class="box"><h3>My properties</h3><p class="muted">None yet. Land on a space that is for sale to buy it.</p></section>`;
  return `<section class="box"><h3>My properties</h3><div class="mylist">${mine.map(i => {
    const sp = SPACES[i];
    const sw = sp.type === 'property' ? GROUPS[sp.group].color : '#ccc';
    const full = sp.type === 'property' && G.ownsGroup(s, pid, sp.group);
    return `<div class="myp" data-tile="${i}">
      <span class="sw" style="background:${sw}">${sp.type === 'property' ? '' : iconOf(i)}</span>
      <span class="nm">${esc(sp.name)}${full ? ' ★' : ''}</span>
      <span class="hs">${houseIcons(housesOn(s, i))}</span>
      ${sp.type === 'property' && full ? `
        <button class="small ghost" data-do="sell" data-i="${i}" ${G.whyCantSell(s, pid, i) ? 'disabled' : ''} title="Sell a house">−</button>
        <button class="small gold" data-do="build" data-i="${i}" ${G.whyCantBuild(s, pid, i) || G.current(s).id !== pid || s.debts.length ? 'disabled' : ''} title="Build a house">+</button>` : ''}
    </div>`;
  }).join('')}</div><p class="muted tiny">★ = full colour set. Tap a property to see its rents.</p></section>`;
}

function renderGame() {
  const s = state, m = me();
  if (selected === null) selected = m ? m.pos : 0;
  const anim = lastRolls !== null && s.rolls !== lastRolls;
  if (anim && m && G.current(s).id === pid) selected = m.pos;
  lastRolls = s.rolls;

  const panel = document.querySelector('.panel');
  const scroll = panel ? panel.scrollTop : 0;
  app.innerHTML = `
  <div class="game">
    <div class="board">${SPACES.map((_, i) => tileHTML(s, i)).join('')}${centerHTML(s, anim)}</div>
    <aside class="panel">
      <section class="box head">
        <div><small>ROOM</small> <b class="code">${code}</b> <span class="pill">${store.mode === 'online' ? 'online' : 'local test'}</span></div>
        <div class="row tight">
          <button class="small ghost" data-do="copy">Copy invite</button>
          ${m && !m.bankrupt && s.status === 'playing' ? '<button class="small ghost" data-do="resign">Resign</button>' : ''}
        </div>
      </section>
      ${actionsHTML(s, m)}
      ${playersHTML(s)}
      ${tileInfoHTML(s, selected, m)}
      ${myPropsHTML(s, m)}
      <section class="box"><h3>Game log</h3><div class="log">${s.log.slice().reverse().map(l => `<div>${esc(l)}</div>`).join('')}</div></section>
    </aside>
  </div>`;
  const np = document.querySelector('.panel');
  if (np) np.scrollTop = scroll;
}

// ---------- events ----------
const handlers = {
  async create() {
    const name = document.getElementById('name').value.trim();
    if (!name) return toast('Please enter your name first');
    localStorage.setItem('mm_name', name);
    const c = genCode();
    const r = await store.transact(c, s => (s ? { error: 'That code is taken, please try again' } : G.applyAction(G.newGame(c, pid), pid, { type: 'join', name })));
    if (r.error) return toast(r.error);
    enterRoom(c);
  },
  async join() {
    const name = document.getElementById('name').value.trim();
    const c = document.getElementById('code').value.trim().toUpperCase();
    if (!name) return toast('Please enter your name first');
    if (c.length !== 5) return toast('Room codes have 5 characters');
    localStorage.setItem('mm_name', name);
    enterRoom(c, name);
  },
  clearCode() { history.replaceState(null, '', location.pathname); renderLanding(); },
  async copy() {
    const link = `${location.origin}${location.pathname}?room=${code}`;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied!'); }
    catch { toast(link); }
  },
  start: () => act('start'),
  async leave() { await act('leave'); leaveRoom(); },
  kick(b) {
    const p = G.playerById(state, b.dataset.id);
    if (p && confirm(`Remove ${p.name}?${state.status === 'playing' ? ' Their properties go back to the bank.' : ''}`)) act('kick', { target: p.id });
  },
  roll: () => act('roll'), buy: () => act('buy'), skip: () => act('skip'), endTurn: () => act('endTurn'),
  payJail: () => act('payJail'), useCard: () => act('useCard'),
  build: b => act('build', { space: +b.dataset.i }),
  sell: b => act('sell', { space: +b.dataset.i }),
  bankrupt() { if (confirm('Declare bankruptcy? You will be out of the game.')) act('bankrupt'); },
  resign() { if (confirm('Resign from the game? Your properties go back to the bank.')) act('bankrupt'); },
  exit: () => leaveRoom(),
};

app.addEventListener('click', e => {
  const b = e.target.closest('[data-do]');
  if (b) { if (!b.disabled) handlers[b.dataset.do]?.(b); return; }
  const t = e.target.closest('[data-tile]');
  if (t && state) { selected = +t.dataset.tile; render(); }
});
app.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'code') handlers.join();
  else if (e.target.id === 'name') (document.querySelector('[data-do="create"]') ? handlers.create : handlers.join)();
});

// ---------- boot ----------
(async () => {
  app.innerHTML = '<main class="landing"><div class="hero spin">🛕</div><p class="mode">Loading…</p></main>';
  try {
    store = await createStore();
  } catch (e) {
    app.innerHTML = `<main class="landing"><div class="card-box"><h3>Could not connect to Firebase</h3><p class="err">${esc(e.message)}</p>
      <p>Check js/firebase-config.js and that <b>Anonymous</b> sign-in is enabled (README step 2).</p></div></main>`;
    return;
  }
  const saved = sessionStorage.getItem('mm_room');
  if (saved) enterRoom(saved); else renderLanding();
})();
