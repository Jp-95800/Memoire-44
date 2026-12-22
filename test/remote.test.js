// Partie à distance : une partie enregistrée (actions) puis rejouée sur un « autre téléphone » doit être identique.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/engine/game.js';
import { makeRng } from '../src/engine/rng.js';
import { makeDeck } from '../src/engine/cards.js';
import { Ai } from '../src/ai/ai.js';
import { recordActions, replay, encodePayload, decodePayload, mergeIncoming, normPhone, RemotePlayer, messageFor, endStatus } from '../src/remote.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../scenarios/${id}.json`, import.meta.url)));
const fresh = (sc, seed) => new Game(sc, { rng: makeRng(seed), deck: makeDeck() });
const strip = (st) => { const s = JSON.parse(JSON.stringify(st)); return s; };

for (const id of ['pegasus-bridge', 'passe-d-halfaya', 'portes-de-moscou', 'defense-d-arras', 'riviere-matanikau', 'essai-02']) {
  test(`partie à distance rejouée à l'identique : ${id}`, () => {
    const sc = load(id);
    const seed = 12345;
    const a = fresh(sc, seed);
    const log = recordActions(a, []);
    const ais = { allies: new Ai(a, 'allies', makeRng(7)), axis: new Ai(a, 'axis', makeRng(9)) };
    let n = 0;
    while (!a.winner && n++ < 3000 && a.turnCount < 40) ais[a.actor()].step();
    assert.ok(log.length > 20);
    const b = fresh(sc, seed);
    replay(b, JSON.parse(JSON.stringify(log)));
    assert.deepEqual(strip(b.serialize()), strip(a.serialize()));
  });
}

test('rejouer en deux fois (lien reçu en cours de partie) donne le même résultat', () => {
  const sc = load('sidi-rezegh');
  const a = fresh(sc, 99);
  const log = recordActions(a, []);
  const ais = { allies: new Ai(a, 'allies', makeRng(1)), axis: new Ai(a, 'axis', makeRng(2)) };
  let n = 0;
  while (!a.winner && n++ < 600) ais[a.actor()].step();
  const b = fresh(sc, 99);
  const blog = recordActions(b, []);
  replay(b, log.slice(0, 50));
  const r = new RemotePlayer(b, 'axis', log.slice(50));
  while (!r.idle()) r.step();
  assert.deepEqual(b.serialize(), a.serialize());
  assert.deepEqual(blog, log); // le journal du 2e téléphone est le même
});

test('lien : compression et lecture', async () => {
  const p = { v: 1, id: 'abc', sc: 'pegasus-bridge', seed: 5, from: 'allies', log: [['playCard', ['allies', 'c1']], ['endTurn', []]] };
  const s = await encodePayload(p);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodePayload(s), p);
});

test('fusion d\'un lien reçu avec la partie connue', () => {
  const p = { v: 1, id: 'g', sc: 's', seed: 1, from: 'allies', log: [['a', []], ['b', []], ['c', []]] };
  const n = mergeIncoming(p, null);
  assert.equal(n.status, 'new'); assert.equal(n.rec.mySide, 'axis'); assert.equal(n.fresh.length, 3);
  const known = { id: 'g', mySide: 'axis', log: [['a', []]], sentLen: 1 };
  assert.deepEqual(mergeIncoming(p, known).fresh, [['b', []], ['c', []]]);
  assert.equal(mergeIncoming({ ...p, log: [['a', []]] }, { ...known, log: p.log }).status, 'older');
  assert.equal(mergeIncoming({ ...p, log: [['x', []], ['y', []]] }, known).status, 'conflict');
});

test('numéros de téléphone', () => {
  assert.equal(normPhone('06 12 34 56 78'), '33612345678');
  assert.equal(normPhone('+33 6 12 34 56 78'), '33612345678');
  assert.equal(normPhone('0033612345678'), '33612345678');
  assert.equal(normPhone(''), '');
});

test('fin de partie : le résultat reste à envoyer tant que l\'adversaire ne l\'a pas', () => {
  const log = [['a', []], ['b', []]];
  assert.equal(endStatus({ log, sentLen: 1 }), 'toSend');            // j'ai joué le dernier coup
  assert.equal(endStatus({ log, sentLen: 2, endSent: true }), 'sent');
  assert.equal(endStatus({ log, sentLen: 2 }), null);                // c'est lui qui me l'a envoyé
  const m = mergeIncoming({ v: 1, id: 'g', sc: 's', seed: 1, from: 'allies', log }, { id: 'g', mySide: 'axis', log: [['a', []]], sentLen: 1 });
  assert.equal(endStatus({ ...m.rec, log }), null);
});

test('fin de partie : le message annonce à l\'adversaire sa défaite ou sa victoire', () => {
  const camp = { allies: 'Alliés', axis: 'Allemands' };
  const g = (winner) => ({ winner, medalCount: (s) => (s === 'allies' ? 6 : 4) });
  const rec = { scenarioName: 'Test', mySide: 'allies' };
  assert.match(messageFor(rec, g('allies'), camp, 'LIEN'), /Tu as perdu avec les Allemands \(4 à 6 en médailles\).*\nLIEN$/);
  assert.match(messageFor(rec, g('axis'), camp, 'LIEN'), /Tu as gagné avec les Allemands/);
  assert.match(messageFor(rec, g(null), camp, 'LIEN'), /à toi de jouer/);
});
