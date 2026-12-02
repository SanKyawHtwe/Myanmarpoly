// Pure game logic. No DOM, no Firebase. Every move goes through applyAction().
import { SPACES, GROUPS, CHANCE, CHEST } from './board.js';

export const START_MONEY = 1500;
export const GO_SALARY = 200;
export const JAIL_FINE = 50;
export const MAX_PLAYERS = 6;
export const TOKENS = ['🐘', '🦚', '🛺', '🪷', '🐅', '⛵'];
export const COLORS = ['#e63946', '#1d8cf0', '#2a9d8f', '#f08c00', '#9b5de5', '#ff5c9d'];

export const fmt = n => `${(Math.round(n) * 1000).toLocaleString('en-US')} Ks`;
export const short = n => (n >= 1000 ? `${+(n / 1000).toFixed(2)}M` : `${n}K`);

const clone = o => JSON.parse(JSON.stringify(o));
const range = n => [...Array(n).keys()];
function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newGame(code, hostId, rng = Math.random) {
  return {
    v: 1, code, hostId, status: 'lobby',
    players: [], turn: 0, phase: 'roll',
    dice: [1, 1], rolls: 0, doubles: 0, rollAgain: false,
    props: {},            // spaceIndex -> { owner, houses }   (houses 5 = hotel)
    pending: null,        // { space } while current player decides to buy
    debts: [],            // [{ id, creditor }] players with negative money
    decks: { chance: shuffle(range(CHANCE.length), rng), chest: shuffle(range(CHEST.length), rng) },
    card: null, log: [], winner: null,
  };
}

// ---------- queries (also used by the UI) ----------
export const playerById = (s, id) => s.players.find(p => p.id === id);
export const current = s => s.players[s.turn];
export const ownerOf = (s, i) => s.props[i]?.owner ?? null;
export const housesOn = (s, i) => s.props[i]?.houses ?? 0;
export const houseCost = i => GROUPS[SPACES[i].group].house;
export const groupSpaces = g => SPACES.map((sp, i) => (sp.group === g ? i : -1)).filter(i => i >= 0);
export const ownsGroup = (s, pid, g) => groupSpaces(g).every(i => ownerOf(s, i) === pid);
const countType = (s, pid, type) => SPACES.filter((sp, i) => sp.type === type && ownerOf(s, i) === pid).length;
const diceSum = s => s.dice[0] + s.dice[1];

export function rentFor(s, i, sum = 7, mods = {}) {
  const sp = SPACES[i], o = ownerOf(s, i);
  if (o === null) return 0;
  if (sp.type === 'property') {
    const h = housesOn(s, i);
    if (h > 0) return sp.rent[h];
    return sp.rent[0] * (ownsGroup(s, o, sp.group) ? 2 : 1);
  }
  if (sp.type === 'station') {
    const r = 25 * 2 ** (countType(s, o, 'station') - 1);
    return mods.double ? r * 2 : r;
  }
  if (sp.type === 'utility') {
    const mult = mods.utility10 || countType(s, o, 'utility') >= 2 ? 10 : 4;
    return sum * mult;
  }
  return 0;
}

// Returns null if allowed, otherwise a reason string.
export function whyCantBuild(s, pid, i) {
  const sp = SPACES[i];
  if (sp.type !== 'property') return 'You can only build on coloured properties';
  if (ownerOf(s, i) !== pid) return 'You do not own this';
  if (!ownsGroup(s, pid, sp.group)) return 'You need the whole colour set first';
  const h = housesOn(s, i);
  if (h >= 5) return 'Already has a hotel';
  const min = Math.min(...groupSpaces(sp.group).map(j => housesOn(s, j)));
  if (h > min) return 'Build evenly across the colour set';
  if (playerById(s, pid).money < houseCost(i)) return 'Not enough money';
  return null;
}
export function whyCantSell(s, pid, i) {
  const sp = SPACES[i];
  if (ownerOf(s, i) !== pid) return 'You do not own this';
  const h = housesOn(s, i);
  if (h === 0) return 'No houses to sell';
  const max = Math.max(...groupSpaces(sp.group).map(j => housesOn(s, j)));
  if (h < max) return 'Sell evenly across the colour set';
  return null;
}

// ---------- the reducer ----------
export function applyAction(state, pid, action, rng = Math.random) {
  if (!state) return { error: 'Room not found' };
  const s = clone(state);
  try {
    const err = reduce(s, pid, action, rng);
    if (err) return { error: err };
    if (s.debts.length) settleDebts(s);
    return { state: s };
  } catch (e) {
    return { error: e.message || String(e) };
  }
}

const cleanName = n => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16);

function log(s, msg) {
  s.log.push(msg);
  if (s.log.length > 80) s.log.splice(0, s.log.length - 80);
}

function reduce(s, pid, a, rng) {
  const me = playerById(s, pid);

  // --- lobby / meta actions ---
  if (a.type === 'join') {
    const name = cleanName(a.name);
    if (!name) return 'Please enter your name';
    if (me) { if (s.status === 'lobby') me.name = name; return; }
    const same = s.players.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (same) { swapId(s, same.id, pid); log(s, `${same.name} reconnected.`); return; }
    if (s.status !== 'lobby') return 'This game has already started. To get your seat back, join with exactly the same name you used before.';
    if (s.players.length >= MAX_PLAYERS) return 'This room is full (6 players)';
    const used = new Set(s.players.map(p => p.slot));
    let slot = 0; while (used.has(slot)) slot++;
    s.players.push({ id: pid, name, slot, pos: 0, money: START_MONEY, inJail: false, jailTurns: 0, jailCards: [], bankrupt: false });
    log(s, `${name} joined.`);
    return;
  }
  if (a.type === 'leave') {
    if (s.status !== 'lobby' || !me) return;
    s.players = s.players.filter(p => p.id !== pid);
    if (s.hostId === pid && s.players.length) s.hostId = s.players[0].id;
    log(s, `${me.name} left.`);
    return;
  }
  if (a.type === 'kick') {
    if (s.hostId !== pid) return 'Only the host can remove players';
    const t = playerById(s, a.target);
    if (!t || t.id === pid) return 'Cannot remove that player';
    if (s.status === 'lobby') { s.players = s.players.filter(p => p.id !== t.id); log(s, `${t.name} was removed.`); return; }
    if (s.status !== 'playing' || t.bankrupt) return;
    log(s, `The host removed ${t.name} from the game.`);
    goBankrupt(s, t);
    return;
  }
  if (a.type === 'start') {
    if (s.hostId !== pid) return 'Only the host can start the game';
    if (s.status !== 'lobby') return 'The game has already started';
    if (s.players.length < 2) return 'You need at least 2 players';
    s.status = 'playing'; s.turn = 0; s.phase = 'roll';
    log(s, `Game started! ${s.players[0].name} goes first.`);
    return;
  }

  // --- in-game actions ---
  if (s.status !== 'playing') return 'The game is not running';
  if (!me || me.bankrupt) return 'You are not playing in this game';
  const myTurn = current(s).id === pid;
  const blocked = s.debts.length > 0;
  const needTurn = () => (!myTurn ? 'It is not your turn' : blocked ? 'Waiting for a player to settle their debt' : null);

  switch (a.type) {
    case 'roll': {
      const e = needTurn(); if (e) return e;
      if (s.phase !== 'roll') return 'You cannot roll now';
      doRoll(s, me, rng);
      return;
    }
    case 'payJail': {
      const e = needTurn(); if (e) return e;
      if (s.phase !== 'roll' || !me.inJail) return 'You are not in jail';
      if (me.money < JAIL_FINE) return 'Not enough money';
      me.money -= JAIL_FINE; me.inJail = false; me.jailTurns = 0;
      log(s, `${me.name} paid ${fmt(JAIL_FINE)} to leave jail.`);
      return;
    }
    case 'useCard': {
      const e = needTurn(); if (e) return e;
      if (s.phase !== 'roll' || !me.inJail) return 'You are not in jail';
      if (!me.jailCards.length) return 'You have no Get Out of Jail card';
      returnJailCard(s, me.jailCards.pop());
      me.inJail = false; me.jailTurns = 0;
      log(s, `${me.name} used a Get Out of Jail Free card.`);
      return;
    }
    case 'buy': {
      const e = needTurn(); if (e) return e;
      if (s.phase !== 'buy' || !s.pending) return 'Nothing to buy';
      const i = s.pending.space, sp = SPACES[i];
      if (me.money < sp.price) return 'Not enough money';
      me.money -= sp.price;
      s.props[i] = { owner: pid, houses: 0 };
      s.pending = null; s.phase = s.rollAgain ? 'roll' : 'end';
      log(s, `${me.name} bought ${sp.name} for ${fmt(sp.price)}.`);
      return;
    }
    case 'skip': {
      const e = needTurn(); if (e) return e;
      if (s.phase !== 'buy') return 'Nothing to skip';
      log(s, `${me.name} did not buy ${SPACES[s.pending.space].name}.`);
      s.pending = null; s.phase = s.rollAgain ? 'roll' : 'end';
      return;
    }
    case 'build': {
      const e = needTurn(); if (e) return e;
      const i = +a.space;
      const why = whyCantBuild(s, pid, i); if (why) return why;
      me.money -= houseCost(i);
      s.props[i].houses++;
      log(s, `${me.name} built ${s.props[i].houses === 5 ? 'a hotel' : 'a house'} on ${SPACES[i].name}.`);
      return;
    }
    case 'sell': {
      const i = +a.space;
      const why = whyCantSell(s, pid, i); if (why) return why;
      const wasHotel = s.props[i].houses === 5;
      s.props[i].houses--;
      me.money += houseCost(i) / 2;
      log(s, `${me.name} sold ${wasHotel ? 'a hotel' : 'a house'} on ${SPACES[i].name} for ${fmt(houseCost(i) / 2)}.`);
      settleDebts(s);
      return;
    }
    case 'bankrupt': {
      log(s, `${me.name} declared bankruptcy.`);
      goBankrupt(s, me);
      return;
    }
    case 'endTurn': {
      const e = needTurn(); if (e) return e;
      if (s.phase !== 'end') return 'Finish your move first';
      nextTurn(s);
      return;
    }
  }
  return 'Unknown action';
}

function swapId(s, oldId, newId) {
  for (const p of s.players) if (p.id === oldId) p.id = newId;
  if (s.hostId === oldId) s.hostId = newId;
  for (const pr of Object.values(s.props)) if (pr.owner === oldId) pr.owner = newId;
  for (const d of s.debts) { if (d.id === oldId) d.id = newId; if (d.creditor === oldId) d.creditor = newId; }
  if (s.card?.by === oldId) s.card.by = newId;
  if (s.winner === oldId) s.winner = newId;
}

function doRoll(s, p, rng) {
  const d1 = 1 + Math.floor(rng() * 6), d2 = 1 + Math.floor(rng() * 6);
  s.dice = [d1, d2]; s.rolls++; s.card = null; s.pending = null;
  const sum = d1 + d2, dbl = d1 === d2;
  log(s, `${p.name} rolled ${d1} + ${d2}${dbl ? ' (doubles!)' : ''}.`);

  if (p.inJail) {
    s.rollAgain = false;
    if (dbl) {
      p.inJail = false; p.jailTurns = 0;
      log(s, `${p.name} rolled doubles and leaves jail.`);
    } else if (++p.jailTurns >= 3) {
      p.inJail = false; p.jailTurns = 0;
      log(s, `${p.name} must pay the ${fmt(JAIL_FINE)} fine after 3 tries.`);
      charge(s, p, JAIL_FINE, null);
    } else {
      s.phase = 'end';
      return;
    }
  } else if (dbl) {
    if (++s.doubles >= 3) {
      log(s, `Three doubles in a row! ${p.name} goes to jail.`);
      sendToJail(s, p);
      s.phase = 'end';
      return;
    }
    s.rollAgain = true;
  } else {
    s.rollAgain = false;
  }

  moveBy(s, p, sum, rng);
  if (p.inJail) s.rollAgain = false;
  s.phase = s.pending ? 'buy' : s.rollAgain ? 'roll' : 'end';
}

function passGo(s, p) {
  p.money += GO_SALARY;
  log(s, `${p.name} passed GO and collected ${fmt(GO_SALARY)}.`);
}

function moveBy(s, p, steps, rng) {
  const from = p.pos;
  p.pos = (from + steps) % 40;
  if (p.pos < from) passGo(s, p);
  land(s, p, diceSum(s), {}, rng);
}

function moveTo(s, p, to, mods, rng) {
  if (to < p.pos) passGo(s, p);
  p.pos = to;
  land(s, p, diceSum(s), mods, rng);
}

function sendToJail(s, p) {
  p.pos = 10; p.inJail = true; p.jailTurns = 0;
  s.rollAgain = false; s.doubles = 0;
}

function land(s, p, sum, mods, rng) {
  const i = p.pos, sp = SPACES[i];
  switch (sp.type) {
    case 'property': case 'station': case 'utility': {
      const o = ownerOf(s, i);
      if (o === null) { s.pending = { space: i }; log(s, `${p.name} landed on ${sp.name} (for sale).`); return; }
      if (o === p.id) { log(s, `${p.name} landed on their own ${sp.name}.`); return; }
      const owner = playerById(s, o);
      const rent = rentFor(s, i, sum, mods);
      log(s, `${p.name} landed on ${sp.name} and pays ${fmt(rent)} rent to ${owner.name}.`);
      charge(s, p, rent, o);
      return;
    }
    case 'tax':
      log(s, `${p.name} pays ${sp.name}: ${fmt(sp.amount)}.`);
      charge(s, p, sp.amount, null);
      return;
    case 'chance': case 'chest':
      drawCard(s, p, sp.type, rng);
      return;
    case 'gotojail':
      log(s, `${p.name} goes to jail!`);
      sendToJail(s, p);
      return;
    default:
      if (sp.type !== 'go') log(s, `${p.name} landed on ${sp.name}.`);
  }
}

function drawCard(s, p, deck, rng) {
  const list = deck === 'chance' ? CHANCE : CHEST;
  const idx = s.decks[deck].shift();
  const c = list[idx];
  s.card = { deck, text: c.text, by: p.id };
  log(s, `${p.name} drew ${deck === 'chance' ? 'Chance' : 'Community Chest'}: “${c.text}”`);
  if (c.kind !== 'jailCard') s.decks[deck].push(idx);

  switch (c.kind) {
    case 'money':
      if (c.amount >= 0) p.money += c.amount; else charge(s, p, -c.amount, null);
      break;
    case 'move':
      moveTo(s, p, c.to, {}, rng);
      break;
    case 'back':
      p.pos = (p.pos - c.steps + 40) % 40;
      land(s, p, diceSum(s), {}, rng);
      break;
    case 'nearest': {
      let j = p.pos;
      do { j = (j + 1) % 40; } while (SPACES[j].type !== c.target);
      moveTo(s, p, j, c.target === 'station' ? { double: true } : { utility10: true }, rng);
      break;
    }
    case 'jail':
      sendToJail(s, p);
      break;
    case 'jailCard':
      p.jailCards.push(deck);
      break;
    case 'repairs': {
      let cost = 0;
      for (const pr of Object.values(s.props)) {
        if (pr.owner !== p.id) continue;
        cost += pr.houses === 5 ? c.hotel : pr.houses * c.house;
      }
      if (cost > 0) { log(s, `${p.name} pays ${fmt(cost)} for repairs.`); charge(s, p, cost, null); }
      break;
    }
    case 'each':
      for (const o of s.players) {
        if (o.id === p.id || o.bankrupt) continue;
        if (c.amount < 0) charge(s, p, -c.amount, o.id);
        else charge(s, o, c.amount, p.id);
      }
      break;
  }
}

function returnJailCard(s, deck) {
  const list = deck === 'chance' ? CHANCE : CHEST;
  s.decks[deck].push(list.findIndex(c => c.kind === 'jailCard'));
}

// Pay money. If the payer goes below zero they are put in debt and must sell or go bankrupt.
function charge(s, p, amount, creditorId) {
  p.money -= amount;
  if (creditorId) playerById(s, creditorId).money += amount;
  if (p.money < 0 && !s.debts.some(d => d.id === p.id)) {
    s.debts.push({ id: p.id, creditor: creditorId });
    log(s, `${p.name} is short ${fmt(-p.money)} and must sell houses or declare bankruptcy.`);
  }
}

function settleDebts(s) {
  s.debts = s.debts.filter(d => {
    const p = playerById(s, d.id);
    if (p.money >= 0 && !p.bankrupt) { log(s, `${p.name} has paid off their debt.`); return false; }
    return !p.bankrupt;
  });
}

function goBankrupt(s, p) {
  const debt = s.debts.find(d => d.id === p.id);
  const creditor = debt?.creditor ? playerById(s, debt.creditor) : null;
  const toCreditor = creditor && !creditor.bankrupt;

  for (const [i, pr] of Object.entries(s.props)) {
    if (pr.owner !== p.id) continue;
    if (toCreditor) {
      if (pr.houses) creditor.money += (pr.houses * houseCost(+i)) / 2; // buildings are sold to the bank
      s.props[i] = { owner: creditor.id, houses: 0 };
    } else {
      delete s.props[i]; // back to the bank, for sale again
    }
  }
  // The creditor already received the full payment; take back what the debtor could not cover.
  if (toCreditor && p.money < 0) creditor.money += p.money;
  for (const d of p.jailCards) returnJailCard(s, d);
  p.jailCards = []; p.money = 0; p.bankrupt = true; p.inJail = false;
  s.debts = s.debts.filter(d => d.id !== p.id);
  log(s, `${p.name} is bankrupt${toCreditor ? `; their properties go to ${creditor.name}` : ''}.`);

  const alive = s.players.filter(x => !x.bankrupt);
  if (alive.length <= 1) {
    s.status = 'finished';
    s.winner = alive[0]?.id ?? null;
    s.pending = null;
    if (alive[0]) log(s, `🏆 ${alive[0].name} wins the game!`);
    return;
  }
  if (current(s).id === p.id) nextTurn(s);
}

function nextTurn(s) {
  s.doubles = 0; s.rollAgain = false; s.pending = null;
  do { s.turn = (s.turn + 1) % s.players.length; } while (s.players[s.turn].bankrupt);
  s.phase = 'roll';
  log(s, `It is ${s.players[s.turn].name}'s turn.`);
}
