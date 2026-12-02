// Plays many random bot games to check the rules engine never crashes or breaks invariants.
// Run: node tests/bots.test.mjs
import * as G from '../js/game.js';
import { SPACES } from '../js/board.js';

let seed = 42;
const rng = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const assert = (c, m) => { if (!c) throw new Error(m); };

function step(s, pid, a) {
  const r = G.applyAction(s, pid, a, rng);
  if (r.error) throw new Error(`Action ${JSON.stringify(a)} by ${pid} failed: ${r.error}`);
  return r.state;
}

let finished = 0, totalTurns = 0, bankrupts = 0, builds = 0;
for (let g = 0; g < 300; g++) {
  const n = 2 + (g % 5);
  let s = G.newGame('TEST1', 'p0', rng);
  for (let k = 0; k < n; k++) s = step(s, `p${k}`, { type: 'join', name: `Bot${k}` });
  s = step(s, 'p0', { type: 'start' });

  for (let t = 0; t < 4000 && s.status === 'playing'; t++) {
    const totalMoney = s.players.reduce((a, p) => a + p.money, 0);
    if (s.debts.length) {
      const d = s.debts[0], p = G.playerById(s, d.id);
      const sellable = Object.keys(s.props).map(Number).find(i => !G.whyCantSell(s, p.id, i));
      if (sellable !== undefined && rng() < 0.9) s = step(s, p.id, { type: 'sell', space: sellable });
      else { s = step(s, p.id, { type: 'bankrupt' }); bankrupts++; }
      continue;
    }
    const cp = G.current(s);
    if (s.phase === 'roll') {
      if (cp.inJail && cp.jailCards.length && rng() < 0.5) s = step(s, cp.id, { type: 'useCard' });
      else if (cp.inJail && cp.money >= 50 && rng() < 0.3) s = step(s, cp.id, { type: 'payJail' });
      else { s = step(s, cp.id, { type: 'roll' }); totalTurns++; }
    } else if (s.phase === 'buy') {
      const price = SPACES[s.pending.space].price;
      s = step(s, cp.id, { type: cp.money >= price && rng() < 0.8 ? 'buy' : 'skip' });
    } else if (s.phase === 'end') {
      for (let b = 0; b < 3; b++) {
        const i = Object.keys(s.props).map(Number).find(i => !G.whyCantBuild(s, cp.id, i) && cp.money > 300);
        if (i === undefined) break;
        s = step(s, cp.id, { type: 'build', space: i }); builds++;
      }
      s = step(s, cp.id, { type: 'endTurn' });
    }
    // invariants
    for (const [i, pr] of Object.entries(s.props)) {
      assert(pr.houses >= 0 && pr.houses <= 5, 'bad house count');
      assert(!G.playerById(s, pr.owner).bankrupt, `bankrupt player owns ${SPACES[i].name}`);
    }
    for (const p of s.players) {
      assert(p.pos >= 0 && p.pos < 40, 'bad position');
      if (p.money < 0) assert(s.debts.some(d => d.id === p.id) || p.bankrupt, `${p.name} negative without debt`);
    }
    assert(!G.current(s).bankrupt || s.status === 'finished', 'turn on bankrupt player');
    assert(s.decks.chance.length + s.players.reduce((a, p) => a + p.jailCards.filter(d => d === 'chance').length, 0) === 17, 'chance deck lost cards');
    assert(s.decks.chest.length + s.players.reduce((a, p) => a + p.jailCards.filter(d => d === 'chest').length, 0) === 16, 'chest deck lost cards');
    assert(JSON.stringify(s).length < 100000, 'state too large');
    void totalMoney;
  }
  if (s.status === 'finished') finished++;
}

// Error paths
let s = G.newGame('X', 'a', rng);
assert(G.applyAction(s, 'a', { type: 'start' }).error, 'start with 0 players should fail');
s = step(s, 'a', { type: 'join', name: 'A' });
s = step(s, 'b', { type: 'join', name: 'B' });
assert(G.applyAction(s, 'b', { type: 'start' }).error, 'non-host start should fail');
s = step(s, 'a', { type: 'start' });
assert(G.applyAction(s, 'b', { type: 'roll' }).error, 'out-of-turn roll should fail');
assert(G.applyAction(s, 'c', { type: 'join', name: 'C' }).error, 'join after start should fail');
s = step(s, 'zz', { type: 'join', name: 'b' }); // reclaim seat by name
assert(s.players[1].id === 'zz', 'seat takeover failed');

console.log(`OK — 300 games, ${finished} finished, ${totalTurns} rolls, ${builds} buildings, ${bankrupts} bankruptcies.`);
