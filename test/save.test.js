import test from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.self = { APP_VERSION: 'test' };
globalThis.localStorage = {
  get length() { return data.size; }, key: (i) => [...data.keys()][i] ?? null,
  getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { if (data.full) throw new Error('plein'); data.set(k, String(v)); }, removeItem: (k) => data.delete(k),
};
const { listSaves, loadSave, writeSave, clearSave, campaignSaves } = await import('../src/save.js');
const save = (name, more = {}) => ({ scenarioId: name, state: { v: 1 }, turnCount: 2, ...more });

test('plusieurs parties : chacune est enregistrée, reprise et supprimée séparément', () => {
  data.clear(); data.set('m44quality', 'low');
  assert.ok(writeSave('a', save('cobra'))); assert.ok(writeSave('b', save('cobra', { turnCount: 7 })));
  assert.equal(listSaves().length, 2); assert.equal(loadSave('b').turnCount, 7);
  clearSave('a');
  assert.deepEqual(listSaves().map((s) => s.id), ['b']); assert.equal(loadSave('a'), null);
  assert.equal(data.get('m44quality'), 'low');
});

test('la plus récente est en tête ; une sauvegarde illisible est ignorée', () => {
  data.clear();
  data.set('m44save:x', JSON.stringify({ ...save('x'), savedAt: 10 })); data.set('m44save:y', JSON.stringify({ ...save('y'), savedAt: 20 })); data.set('m44save:z', '{oups');
  assert.deepEqual(listSaves().map((s) => s.id), ['y', 'x']);
});

test('la partie enregistrée par une version d\'avant la 0.28.0 est conservée', () => {
  data.clear(); data.set('m44save', JSON.stringify({ ...save('pegasus-bridge'), savedAt: 5 }));
  assert.equal(listSaves()[0].scenarioId, 'pegasus-bridge'); assert.equal(data.has('m44save'), false);
  assert.equal(listSaves().length, 1);
});

test('campagne : sa partie en cours est retrouvée ; stockage plein signalé', () => {
  data.clear(); writeSave('a', save('cobra')); writeSave('c', save('saint-nizier', { campaign: { id: 'vercors', results: [] } }));
  assert.deepEqual(campaignSaves('vercors').map((s) => s.id), ['c']);
  data.full = true; assert.equal(writeSave('d', save('cobra')), false); data.full = false;
});
