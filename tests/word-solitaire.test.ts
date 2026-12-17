import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyMove,
  autoTarget,
  dealWordSolitaire,
  drawCard,
  evaluateExpression,
  findHint,
  isWordSolitaireWon,
  labelWidth,
  dealLevel,
  levelConfig,
  makeMathCategories,
  solveWordSolitaire,
  WORD_CATEGORIES,
  WS_DEFAULT_CONFIG,
  WS_PACKS,
  type WSCard,
  type WSState,
} from '../src/data/word-solitaire.ts';

function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
}

let nextId = 1000;
const cat = (id: string, label = id): WSCard => ({ id: nextId++, kind: 'category', cat: id, label });
const word = (id: string, label: string): WSCard => ({ id: nextId++, kind: 'word', cat: id, label });

function board(partial: Partial<WSState>): WSState {
  return {
    columns: [],
    stock: [],
    waste: [],
    slots: [null, null],
    info: { fruit: { name: '水果', emoji: '🍎', total: 2 }, meat: { name: '肉类', emoji: '🥩', total: 2 } },
    maxColumnCards: 6,
    moves: 0,
    cleared: 0,
    ...partial,
  };
}

test('word bank has no word in two categories', () => {
  const seen = new Map<string, string>();
  for (const category of WORD_CATEGORIES) {
    for (const w of category.words) {
      assert.equal(seen.has(w), false, `${w} 同时在 ${seen.get(w)} 和 ${category.name}`);
      seen.set(w, category.name);
    }
    assert.ok(category.words.length >= WS_DEFAULT_CONFIG.maxWords, `${category.name} 词不够`);
    assert.ok(category.name.length <= 3, `${category.name} 名字太长，牌上放不下`);
    assert.ok(category.words.every((w) => labelWidth(w) <= 4), `${category.name} 有词太长`);
  }
});

test('deal uses every card once and leaves one face-up card per column', () => {
  const state = dealWordSolitaire(WS_DEFAULT_CONFIG, seeded(7));
  const cards = [...state.stock, ...state.columns.flatMap((col) => [...col.down, ...col.up])];
  const ids = new Set(cards.map((card) => card.id));
  assert.equal(ids.size, cards.length);
  const categories = Object.keys(state.info);
  assert.equal(categories.length, WS_DEFAULT_CONFIG.categories);
  for (const id of categories) {
    assert.equal(cards.filter((card) => card.kind === 'category' && card.cat === id).length, 1);
    assert.equal(cards.filter((card) => card.kind === 'word' && card.cat === id).length, state.info[id].total);
  }
  state.columns.forEach((col, c) => {
    assert.equal(col.up.length, 1);
    assert.equal(col.down.length + 1, WS_DEFAULT_CONFIG.columnSizes[c]);
  });
});

test('every deal is solvable, in every pack', () => {
  for (const pack of WS_PACKS) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const state = dealWordSolitaire({ ...WS_DEFAULT_CONFIG, pack: pack.id }, seeded(seed));
      assert.equal(Object.keys(state.info).length, WS_DEFAULT_CONFIG.categories, `${pack.name} seed ${seed}`);
      assert.equal(solveWordSolitaire(state).status, 'solved', `${pack.name} seed ${seed}`);
    }
  }
});

test('packs only use their own categories', () => {
  const kitchen = dealWordSolitaire({ ...WS_DEFAULT_CONFIG, pack: 'kitchen' }, seeded(5));
  const kitchenIds = new Set(WORD_CATEGORIES.filter((c) => c.pack === 'kitchen').map((c) => c.id));
  assert.ok(Object.keys(kitchen.info).every((id) => kitchenIds.has(id)));
  const math = dealWordSolitaire({ ...WS_DEFAULT_CONFIG, pack: 'math' }, seeded(5));
  assert.ok(Object.keys(math.info).every((id) => id.startsWith('math-')));
});

test('math cards are correct and never fit two targets', () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const categories = makeMathCategories(6, 5, seeded(seed));
    const all = new Set<string>();
    for (const category of categories) {
      const target = Number(category.id.replace('math-', ''));
      assert.equal(category.name, `=${target}`);
      assert.equal(category.words.length, 5, `seed ${seed} ${category.name}`);
      for (const expression of category.words) {
        assert.equal(evaluateExpression(expression), target, `${expression} 应该等于 ${target}`);
        assert.ok(Number.isInteger(Number(expression.split(/[+−×÷]/)[0])));
        assert.equal(all.has(expression), false);
        all.add(expression);
      }
    }
  }
});

test('category opens a slot and words count up until it clears', () => {
  const fruit = cat('fruit');
  const apple = word('fruit', '苹果');
  const banana = word('fruit', '香蕉');
  let state = board({ columns: [{ down: [], up: [fruit] }, { down: [], up: [apple] }], waste: [banana] });

  assert.equal(applyMove(state, { from: 'column', col: 1, index: 0 }, { to: 'slot', slot: 0 }), null, '类别没打开不能放词');

  let result = applyMove(state, { from: 'column', col: 0, index: 0 }, { to: 'slot', slot: 0 })!;
  state = result.state;
  assert.deepEqual(state.slots[0], { cat: 'fruit', done: 0 });
  assert.equal(applyMove(state, { from: 'waste' }, { to: 'slot', slot: 1 }), null, '不能放进空槽');

  state = applyMove(state, { from: 'waste' }, { to: 'slot', slot: 0 })!.state;
  assert.deepEqual(state.slots[0], { cat: 'fruit', done: 1 });

  result = applyMove(state, { from: 'column', col: 1, index: 0 }, { to: 'slot', slot: 0 })!;
  assert.equal(result.completed, 'fruit');
  assert.equal(result.state.slots[0], null);
  assert.equal(result.state.cleared, 1);
  assert.equal(result.state.moves, 3);
});

test('rule A: words stack only on the same category, empty columns take anything', () => {
  const apple = word('fruit', '苹果');
  const banana = word('fruit', '香蕉');
  const beef = word('meat', '牛肉');
  const hidden = word('meat', '猪肉');
  const state = board({ columns: [{ down: [hidden], up: [apple] }, { down: [], up: [banana] }, { down: [], up: [beef] }, { down: [], up: [] }] });

  assert.equal(applyMove(state, { from: 'column', col: 2, index: 0 }, { to: 'column', col: 0 }), null, '牛肉不能叠在苹果上');

  const stacked = applyMove(state, { from: 'column', col: 1, index: 0 }, { to: 'column', col: 0 })!.state;
  assert.deepEqual(stacked.columns[0].up.map((card) => card.label), ['苹果', '香蕉']);
  assert.equal(stacked.columns[1].up.length, 0);

  // 整叠搬到空列后，底下的暗牌自动翻开
  const moved = applyMove(stacked, { from: 'column', col: 0, index: 0 }, { to: 'column', col: 3 })!.state;
  assert.deepEqual(moved.columns[3].up.map((card) => card.label), ['苹果', '香蕉']);
  assert.deepEqual(moved.columns[0].up.map((card) => card.label), ['猪肉']);
  assert.equal(moved.columns[0].down.length, 0);
});

test('a category card carries its stacked words into a slot', () => {
  const fruit = cat('fruit');
  const apple = word('fruit', '苹果');
  const state = board({ columns: [{ down: [], up: [fruit, apple] }], info: { fruit: { name: '水果', emoji: '🍎', total: 3 } } });
  assert.equal(applyMove(state, { from: 'column', col: 0, index: 0 }, { to: 'column', col: 0 }), null);
  const next = applyMove(state, { from: 'column', col: 0, index: 0 }, { to: 'slot', slot: 1 })!.state;
  assert.deepEqual(next.slots[1], { cat: 'fruit', done: 1 });
});

test('drawing costs a move, recycling the waste is free', () => {
  const a = word('fruit', '苹果');
  const b = word('fruit', '香蕉');
  let state = board({ stock: [a, b] });
  state = drawCard(drawCard(state));
  assert.deepEqual(state.waste.map((card) => card.label), ['苹果', '香蕉']);
  assert.equal(state.moves, 2);
  state = drawCard(state);
  assert.deepEqual(state.stock.map((card) => card.label), ['苹果', '香蕉']);
  assert.equal(state.waste.length, 0);
  assert.equal(state.moves, 2);
});

test('tap auto-target prefers slots over columns', () => {
  const apple = word('fruit', '苹果');
  const banana = word('fruit', '香蕉');
  const state = board({ columns: [{ down: [], up: [apple] }, { down: [], up: [banana] }], slots: [{ cat: 'fruit', done: 0 }, null] });
  assert.deepEqual(autoTarget(state, { from: 'column', col: 0, index: 0 }), { to: 'slot', slot: 0 });
  const noSlot = { ...state, slots: [null, null] };
  assert.deepEqual(autoTarget(noSlot, { from: 'column', col: 0, index: 0 }), { to: 'column', col: 1 });
});

test('following hints wins the game', () => {
  for (const seed of [3, 11, 42]) {
    let state = dealWordSolitaire(WS_DEFAULT_CONFIG, seeded(seed));
    for (let step = 0; step < 400 && !isWordSolitaireWon(state); step += 1) {
      const hint = findHint(state);
      assert.ok(hint && (hint.kind === 'draw' || hint.kind === 'move'), `seed ${seed} 提示失败：${JSON.stringify(hint)}`);
      if (hint.kind === 'draw') state = drawCard(state);
      else {
        const result = applyMove(state, hint.source, hint.target);
        assert.ok(result, `seed ${seed} 提示的移动不合法`);
        state = result.state;
      }
    }
    assert.equal(isWordSolitaireWon(state), true, `seed ${seed} 没有赢`);
  }
});

test('detects a stuck board', () => {
  // 两个槽都被占着，能收的词被压在不同类别的牌下面，又没有空列可以挪
  const state = board({
    slots: [{ cat: 'fruit', done: 0 }, { cat: 'meat', done: 0 }],
    info: {
      fruit: { name: '水果', emoji: '🍎', total: 1 },
      meat: { name: '肉类', emoji: '🥩', total: 1 },
      nuts: { name: '坚果', emoji: '🥜', total: 1 },
      staple: { name: '主食', emoji: '🍚', total: 1 },
    },
    columns: [
      { down: [word('fruit', '苹果')], up: [word('nuts', '核桃')] },
      { down: [word('meat', '牛肉')], up: [word('staple', '饺子')] },
    ],
  });
  assert.equal(solveWordSolitaire(state).status, 'stuck');
  assert.deepEqual(findHint(state), { kind: 'stuck' });
});

test('a column holds at most maxColumnCards cards', () => {
  const run = [word('fruit', '苹果'), word('fruit', '香蕉'), word('fruit', '葡萄')];
  const state = board({
    maxColumnCards: 6,
    columns: [
      { down: [word('meat', '牛肉'), word('meat', '猪肉'), word('meat', '羊肉')], up: [word('fruit', '西瓜')] },
      { down: [], up: run },
    ],
  });
  assert.equal(applyMove(state, { from: 'column', col: 1, index: 0 }, { to: 'column', col: 0 }), null, '4+3 超过 6 张');
  assert.ok(applyMove(state, { from: 'column', col: 1, index: 1 }, { to: 'column', col: 0 }), '4+2 正好 6 张');
});

test('levels get harder and every level is solvable', () => {
  assert.ok(levelConfig(1).categories < levelConfig(20).categories);
  assert.ok(levelConfig(1).slots > levelConfig(40).slots);
  for (const level of [1, 2, 5, 9, 15, 24, 33, 45, 60]) {
    const a = dealLevel(level);
    const b = dealLevel(level);
    assert.deepEqual(a, b, `第 ${level} 关每次发牌应该一样`);
    assert.equal(solveWordSolitaire(a, 200000).status, 'solved', `第 ${level} 关`);
  }
});
