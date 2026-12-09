/**
 * Engine tests. Run with: node --test tests/
 *
 * These are the tests that matter for the product claim: the same greasy pizza
 * box must land in four different places, and no pack may contain a rule that
 * can never fire.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  evaluate,
  lint,
  nextQuestion,
  binDistribution,
  testPredicate,
  classifyOutcome,
} from '../src/engine.js';
import { ITEMS, ITEM_BY_ID, observationForItem, searchItems } from '../src/catalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const packDir = join(here, '..', 'src', 'rulepacks');

const packs = Object.fromEntries(
  readdirSync(packDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f.replace('.json', ''), JSON.parse(readFileSync(join(packDir, f), 'utf8'))])
);

function verdictFor(packId, itemId, overrides = {}) {
  const pack = packs[packId];
  const item = ITEM_BY_ID[itemId];
  assert.ok(item, `catalogue is missing ${itemId}`);
  const obs = observationForItem(item, overrides);
  return evaluate(pack, obs);
}

test('every pack passes its own linter', () => {
  for (const [id, pack] of Object.entries(packs)) {
    const result = lint(pack);
    assert.deepEqual(result.errors, [], `${id} has errors`);
  }
});

test('every cited source id exists in the pack', () => {
  for (const [id, pack] of Object.entries(packs)) {
    const known = new Set((pack.sources || []).map((s) => s.id));
    for (const rule of pack.rules) {
      for (const cite of [].concat(rule.cite || [])) {
        assert.ok(known.has(cite), `${id}/${rule.id} cites unknown source ${cite}`);
      }
    }
  }
});

test('every pack can answer every catalogue item', () => {
  for (const [id, pack] of Object.entries(packs)) {
    for (const item of ITEMS) {
      const verdict = evaluate(pack, observationForItem(item));
      assert.ok(verdict.bin, `${id} gave no bin for ${item.id}`);
      assert.ok(pack.bins[verdict.bin], `${id} returned unknown bin ${verdict.bin} for ${item.id}`);
    }
  }
});

test('the greasy pizza box lands in four different places', () => {
  assert.equal(verdictFor('seoul', 'pizza-box').bin, 'trash');
  assert.equal(verdictFor('san-francisco', 'pizza-box').bin, 'compost');
  assert.equal(verdictFor('new-york-city', 'pizza-box').bin, 'compost');
  assert.equal(verdictFor('berlin', 'pizza-box').bin, 'rest');
});

test('a clear PET bottle is separated only where that stream exists', () => {
  assert.equal(verdictFor('seoul', 'water-bottle').bin, 'pet');
  assert.equal(verdictFor('new-york-city', 'water-bottle').bin, 'mgp');
  assert.equal(verdictFor('san-francisco', 'water-bottle').bin, 'recycle');
  assert.equal(verdictFor('berlin', 'water-bottle').bin, 'wertstoff');
});

test('plastic film: recycled in Seoul and Berlin, trash in the US cities', () => {
  assert.equal(verdictFor('seoul', 'plastic-bag').bin, 'vinyl');
  assert.equal(verdictFor('berlin', 'plastic-bag').bin, 'wertstoff');
  assert.equal(verdictFor('san-francisco', 'plastic-bag').bin, 'trash');
  assert.equal(verdictFor('new-york-city', 'plastic-bag').bin, 'trash');
});

test('batteries never go in a bin', () => {
  for (const id of ['seoul', 'san-francisco', 'new-york-city', 'berlin', 'generic']) {
    const verdict = verdictFor(id, 'battery');
    assert.equal(verdict.binMeta.impact, 'special', id);
  }
});

test('drinking glass is not bottle glass anywhere', () => {
  for (const id of ['seoul', 'san-francisco', 'new-york-city', 'berlin', 'generic']) {
    const bin = verdictFor(id, 'broken-glass').bin;
    assert.notEqual(bin, 'glass', id);
    assert.notEqual(bin, 'glas', id);
    assert.notEqual(bin, 'recycle', id);
  }
});

test('a coffee cup splits on whether it is still wet inside (NYC)', () => {
  assert.equal(verdictFor('new-york-city', 'coffee-cup', { condition: 'clean' }).bin, 'paper');
  assert.equal(verdictFor('new-york-city', 'coffee-cup', { condition: 'soiled' }).bin, 'trash');
});

test('contamination is measured, not guessed', () => {
  // In San Francisco a plastic bag is landfill, but people recycle film out of habit.
  const verdict = verdictFor('san-francisco', 'plastic-bag');
  assert.equal(verdict.bin, 'trash');
  assert.equal(classifyOutcome(verdict, 'diverted'), 'contamination');

  const recovery = verdictFor('san-francisco', 'water-bottle');
  assert.equal(recovery.binMeta.impact, 'diverted');
  assert.equal(classifyOutcome(recovery, 'landfill'), 'recovery');
});

test('predicates distinguish unknown from false', () => {
  const pred = { attr: 'material', in: ['pet'] };
  assert.equal(testPredicate(pred, { material: 'pet' }), true);
  assert.equal(testPredicate(pred, { material: 'pp' }), false);
  assert.equal(testPredicate(pred, {}), null);
  assert.equal(testPredicate({ all: [pred, { attr: 'condition', eq: 'clean' }] }, { material: 'pet' }), null);
  assert.equal(testPredicate({ any: [pred, { attr: 'material', in: ['pp'] }] }, {}), null);
  assert.equal(testPredicate({ not: pred }, { material: 'pp' }), true);
});

test('a question is asked only when it can change the answer', () => {
  const seoul = packs.seoul;
  // Material known, everything else known: pizza box greasy -> no question needed.
  const settled = nextQuestion(seoul, { material: 'cardboard', condition: 'greasy' }, [{ itemId: 'pizza-box' }]);
  assert.equal(settled, null);

  // Condition unknown and it decides trash vs paper: worth one tap.
  const open = nextQuestion(seoul, { material: 'cardboard' }, [{ itemId: 'pizza-box' }]);
  assert.ok(open, 'expected a question');
  assert.equal(open.attr, 'condition');
  assert.ok(open.gain > 0.15);

  // Distribution actually reflects the split: paper when clean, trash when greasy.
  const dist = binDistribution(seoul, { material: 'cardboard' }, [{ itemId: 'pizza-box' }]);
  assert.deepEqual(Object.keys(dist).sort(), ['paper', 'trash']);
  assert.ok(dist.trash > dist.paper, 'greasy/soiled should dominate the unknown space');
});

test('the linter catches a rule that can never fire', () => {
  const shadowed = {
    id: 'test',
    city: 'Test',
    country: 'XX',
    version: '1',
    bins: { recycling: { label: { en: 'R' }, impact: 'diverted' }, trash: { label: { en: 'T' }, impact: 'landfill' } },
    sources: [],
    rules: [
      { id: 'a', priority: 80, when: { attr: 'material', in: ['pet', 'hdpe'] }, bin: 'recycling' },
      { id: 'b', priority: 80, when: { attr: 'material', in: ['pet'] }, bin: 'trash' },
    ],
  };
  const result = lint(shadowed);
  assert.ok(result.warnings.some((w) => w.code === 'ambiguous-priority'));
});

test('the linter rejects a bin that is not declared', () => {
  const broken = {
    id: 'test',
    city: 'Test',
    country: 'XX',
    version: '1',
    bins: { trash: { label: { en: 'T' }, impact: 'landfill' } },
    sources: [],
    rules: [{ id: 'a', priority: 10, when: { attr: 'material', in: ['pet'] }, bin: 'recycling' }],
  };
  const result = lint(broken);
  assert.ok(result.errors.some((e) => e.code === 'unknown-bin'));
});

test('search finds Korean and English names', () => {
  assert.equal(searchItems('페트병')[0].id, 'water-bottle');
  assert.equal(searchItems('pizza')[0].id, 'pizza-box');
  assert.equal(searchItems('스티로폼')[0].id, 'foam-container');
});
