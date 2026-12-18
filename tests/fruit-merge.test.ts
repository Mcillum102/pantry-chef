import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canDrop,
  clampAim,
  createMergeGame,
  dropFruit,
  FRUITS,
  MERGE_SCORE,
  spawnFruit,
  stepMergeGame,
  WATERMELON,
  WATERMELON_BONUS,
  WORLD,
  type MergeGame,
} from '../src/data/fruit-merge.ts';

function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
}

function run(game: MergeGame, seconds: number) {
  const events = [];
  for (let t = 0; t < seconds; t += 1 / 60) events.push(...stepMergeGame(game, 1 / 60));
  return events;
}

function maxOverlap(game: MergeGame) {
  let worst = 0;
  for (let i = 0; i < game.fruits.length; i += 1) {
    for (let j = i + 1; j < game.fruits.length; j += 1) {
      const a = game.fruits[i];
      const b = game.fruits[j];
      worst = Math.max(worst, a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  return worst;
}

test('a dropped fruit falls and rests on the floor', () => {
  const game = createMergeGame(seeded(1));
  const level = game.current;
  assert.ok(dropFruit(game, 180));
  run(game, 2);
  const fruit = game.fruits[0];
  assert.equal(fruit.level, level);
  assert.ok(Math.abs(fruit.y - (WORLD.height - fruit.r)) < 0.5, `y=${fruit.y}`);
  assert.ok(Math.abs(fruit.y - fruit.py) < 0.05, '应该停住了');
});

test('only the first five fruits can be dropped', () => {
  const random = seeded(3);
  const game = createMergeGame(random);
  const seen = new Set<number>();
  for (let i = 0; i < 300; i += 1) {
    seen.add(game.current);
    game.cooldown = 0;
    game.fruits = [];
    dropFruit(game, 180, random);
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
});

test('drop needs a cooldown and stays inside the walls', () => {
  const game = createMergeGame(seeded(2));
  assert.ok(dropFruit(game, -50));
  assert.equal(game.fruits[0].x, FRUITS[game.fruits[0].level].radius);
  assert.equal(canDrop(game), false);
  assert.equal(dropFruit(game, 100), false);
  run(game, 0.5);
  assert.equal(canDrop(game), true);
  assert.equal(clampAim(4, 9999), WORLD.width - FRUITS[4].radius);
});

test('two of the same fruit merge into the next one and score', () => {
  const game = createMergeGame();
  spawnFruit(game, 2, 150, WORLD.height - 30);
  spawnFruit(game, 2, 150, WORLD.height - 120);
  const events = run(game, 2);
  assert.equal(game.fruits.length, 1);
  assert.equal(game.fruits[0].level, 3);
  assert.equal(game.fruits[0].r, FRUITS[3].radius, '合成后长到原大小');
  assert.equal(game.score, MERGE_SCORE[3]);
  assert.deepEqual(events.map((e) => e.level), [3]);
  assert.equal(game.biggest, 3);
});

test('merges chain: the new fruit merges again with a neighbour', () => {
  const game = createMergeGame();
  spawnFruit(game, 3, 180, WORLD.height - FRUITS[3].radius);
  spawnFruit(game, 2, 180, WORLD.height - 200);
  spawnFruit(game, 2, 180, WORLD.height - 280);
  run(game, 3);
  assert.deepEqual(game.fruits.map((f) => f.level), [4]);
  assert.equal(game.score, MERGE_SCORE[3] + MERGE_SCORE[4]);
});

test('different fruits stack instead of merging', () => {
  const game = createMergeGame();
  spawnFruit(game, 4, 180, WORLD.height - 40);
  spawnFruit(game, 1, 180, WORLD.height - 200);
  run(game, 3);
  assert.equal(game.fruits.length, 2);
  const [big, small] = game.fruits;
  assert.ok(small.y < big.y, '小的停在上面或旁边');
  assert.ok(maxOverlap(game) < 1, `重叠 ${maxOverlap(game)}`);
});

test('a fruit landing on a slope rolls off and then stops', () => {
  const game = createMergeGame();
  spawnFruit(game, 4, 180, WORLD.height - FRUITS[4].radius);
  const cherry = spawnFruit(game, 1, 200, 200);
  run(game, 4);
  assert.ok(cherry.x - 200 > 40, `应该滚开一段：x=${cherry.x.toFixed(0)}`);
  assert.ok(cherry.x - 200 < 160, `不该滚太远：x=${cherry.x.toFixed(0)}`);
  assert.ok(Math.abs(cherry.angle) > 1, '滚的时候会转');
  assert.ok(Math.hypot(cherry.x - cherry.px, cherry.y - cherry.py) < 0.01, '最后会停下');
});

test('two watermelons disappear with a bonus', () => {
  const game = createMergeGame();
  spawnFruit(game, WATERMELON, 100, WORLD.height - 100);
  spawnFruit(game, WATERMELON, 260, WORLD.height - 100);
  const events = run(game, 3);
  assert.equal(game.fruits.length, 0);
  assert.equal(game.score, WATERMELON_BONUS);
  assert.equal(events.at(-1)?.level, WATERMELON + 1);
});

test('a busy pile stays inside the box, settles and does not sink', () => {
  const random = seeded(11);
  const game = createMergeGame(random);
  for (let i = 0; i < 60 && !game.over; i += 1) {
    dropFruit(game, 30 + random() * 300, random);
    run(game, 0.5);
  }
  run(game, 3);
  for (const f of game.fruits) {
    assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y));
    assert.ok(f.x >= f.r - 0.01 && f.x <= WORLD.width - f.r + 0.01, `x=${f.x}`);
    assert.ok(f.y <= WORLD.height - f.r + 0.01, `y=${f.y}`);
  }
  assert.ok(maxOverlap(game) < 3, `最大重叠 ${maxOverlap(game).toFixed(2)}`);
  if (!game.over) {
    const fastest = Math.max(...game.fruits.map((f) => Math.hypot(f.x - f.px, f.y - f.py)));
    assert.ok(fastest < 0.05, `还在动：${fastest}`);
  }
  assert.ok(game.score > 0);
});

test('dropping on the same spot again and again does not build a tower', () => {
  const random = seeded(21);
  const game = createMergeGame(random);
  for (let i = 0; i < 40 && !game.over; i += 1) {
    dropFruit(game, 180, random);
    run(game, 0.5);
  }
  run(game, 2);
  const xs = game.fruits.map((f) => f.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 120, `都挤在中间：${Math.min(...xs).toFixed(0)}–${Math.max(...xs).toFixed(0)}`);
  assert.equal(game.over, false);
});

test('stacking past the danger line ends the game', () => {
  const game = createMergeGame();
  const levels = [9, 8, 7, 6, 5, 4, 3, 2];
  let y = WORLD.height;
  for (const level of levels) {
    const r = FRUITS[level].radius;
    spawnFruit(game, level, 180, y - r);
    y -= 2 * r;
  }
  run(game, 6);
  assert.equal(game.over, true);
  assert.equal(dropFruit(game, 180), false);
});

test('same seed gives the same game', () => {
  const play = () => {
    const random = seeded(5);
    const game = createMergeGame(random);
    for (let i = 0; i < 25; i += 1) {
      dropFruit(game, 40 + random() * 280, random);
      run(game, 0.6);
    }
    return { score: game.score, levels: game.fruits.map((f) => f.level), xs: game.fruits.map((f) => f.x.toFixed(3)) };
  };
  assert.deepEqual(play(), play());
});
