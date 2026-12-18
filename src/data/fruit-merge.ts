/**
 * 合成大西瓜（水果版）的纯逻辑：只处理圆形的简易物理 + 合成 + 计分 + 结束判定。
 * 不依赖 React，方便测试。为了性能，step 会直接修改传入的 game 对象。
 *
 * 坐标：世界宽 WORLD.width、高 WORLD.height，y 向下。界面按比例缩放。
 * 物理：Verlet 积分 + 位置修正（每帧分几个子步），水果之间按质量（≈面积）互相推开，
 *       碰墙碰地不反弹；地面只有很小的滚动阻力，落在斜面上会滚开；水果之间有接触摩擦，堆得住。
 *       滚动的旋转角只用来显示（按水平速度 / 半径算）。
 */

export type FruitKind = { name: string; emoji: string; radius: number; color: string };

/** 合成链：两个一样的碰到一起，变成下一个 */
export const FRUITS: readonly FruitKind[] = [
  { name: '蓝莓', emoji: '🫐', radius: 13, color: '#C9D0F5' },
  { name: '樱桃', emoji: '🍒', radius: 18, color: '#F7C6CC' },
  { name: '草莓', emoji: '🍓', radius: 24, color: '#FBD0CC' },
  { name: '柠檬', emoji: '🍋', radius: 29, color: '#FCEFB4' },
  { name: '橙子', emoji: '🍊', radius: 35, color: '#FDDDB5' },
  { name: '苹果', emoji: '🍎', radius: 43, color: '#F9CBC0' },
  { name: '桃子', emoji: '🍑', radius: 51, color: '#FDD9C8' },
  { name: '菠萝', emoji: '🍍', radius: 60, color: '#F6E7A8' },
  { name: '椰子', emoji: '🥥', radius: 70, color: '#E6D8C8' },
  { name: '哈密瓜', emoji: '🍈', radius: 82, color: '#DDEFC0' },
  { name: '西瓜', emoji: '🍉', radius: 96, color: '#C8EBC9' },
];

export const WATERMELON = FRUITS.length - 1;

export const WORLD = {
  width: 360,
  height: 520,
  /** 拿在手上的水果的高度 */
  dropY: 34,
  /** 警戒线：水果顶部越过这条线并停留太久就结束 */
  dangerY: 86,
};

const GRAVITY = 1700;
const SUBSTEPS = 8;
const STEP = 1 / 60;
/** 空气阻尼：每个子步速度乘以它。越接近 1 滚得越久 */
const DAMPING = 0.9992;
/** 地面滚动阻力：在地上时每个子步水平速度减掉这个比例 */
const ROLL_RESIST = 0.01;
/** 水果之间的接触摩擦：每个子步抵消这个比例的相对切向速度，让堆能立住、不会像滚珠一样一直滑 */
const CONTACT_FRICTION = 0.05;
/** 慢到这个速度（世界单位/子步）以下就额外刹车，防止堆起来以后一直轻微抖动 */
const REST_SPEED = 0.012;
const REST_BRAKE = 0.75;
/** 刚掉下的水果在这段时间内不算越线 */
const SETTLE_GRACE = 1.2;
/** 越线超过这么久就结束 */
const OVER_LIMIT = 2;
const DROP_COOLDOWN = 0.45;
/** 合成出来的新水果从这个比例长到原大小 */
const GROW_FROM = 0.55;
const GROW_TIME = 0.14;

/** 能掉下来的只有前 5 种，越小越常见 */
const DROP_WEIGHTS = [30, 26, 20, 14, 10];

/** 合成出第 n 级得的分；两个西瓜合在一起额外得 WATERMELON_BONUS */
export const MERGE_SCORE = FRUITS.map((_, level) => (level * (level + 1)) / 2);
export const WATERMELON_BONUS = 100;

export type Fruit = {
  id: number;
  level: number;
  x: number;
  y: number;
  /** 上一子步的位置（Verlet 用它算速度） */
  px: number;
  py: number;
  /** 当前半径（合成后会从小长到 FRUITS[level].radius） */
  r: number;
  /** 显示用的滚动角度（弧度） */
  angle: number;
  /** 出现了多久（秒） */
  age: number;
};

export type MergeEvent = { level: number; x: number; y: number; score: number };

export type MergeGame = {
  fruits: Fruit[];
  nextId: number;
  score: number;
  /** 手上拿着的 */
  current: number;
  /** 预览的下一个 */
  next: number;
  /** 还要等多久才能再放 */
  cooldown: number;
  /** 越线累计了多久 */
  overTimer: number;
  over: boolean;
  /** 最大合成到第几级 */
  biggest: number;
  /** 水果增删时 +1，界面靠它决定要不要重新渲染列表 */
  version: number;
  /** 剩余没算的时间（固定步长用） */
  carry: number;
};

export function randomDropLevel(random: () => number = Math.random) {
  const total = DROP_WEIGHTS.reduce((sum, w) => sum + w, 0);
  let roll = random() * total;
  for (let level = 0; level < DROP_WEIGHTS.length; level += 1) {
    roll -= DROP_WEIGHTS[level];
    if (roll < 0) return level;
  }
  return 0;
}

export function createMergeGame(random: () => number = Math.random): MergeGame {
  return {
    fruits: [],
    nextId: 1,
    score: 0,
    current: randomDropLevel(random),
    next: randomDropLevel(random),
    cooldown: 0,
    overTimer: 0,
    over: false,
    biggest: 0,
    version: 0,
    carry: 0,
  };
}

/** 把瞄准位置限制在容器里（按手上水果的半径） */
export function clampAim(level: number, x: number) {
  const r = FRUITS[level].radius;
  return Math.min(WORLD.width - r, Math.max(r, x));
}

export function canDrop(game: MergeGame) {
  return !game.over && game.cooldown <= 0;
}

/** 在 x 处放下手上的水果。冷却中或已结束返回 false */
export function dropFruit(game: MergeGame, x: number, random: () => number = Math.random): boolean {
  if (!canDrop(game)) return false;
  const level = game.current;
  // 加一点点看不出来的左右偏移：完全对齐的一摞会一直立着不倒，现实里不可能
  const cx = clampAim(level, x + (random() - 0.5) * 0.6);
  game.fruits.push(makeFruit(game, level, cx, WORLD.dropY, FRUITS[level].radius));
  game.current = game.next;
  game.next = randomDropLevel(random);
  game.cooldown = DROP_COOLDOWN;
  game.version += 1;
  return true;
}

/** 直接放一个水果（测试和调试用） */
export function spawnFruit(game: MergeGame, level: number, x: number, y: number) {
  const fruit = makeFruit(game, level, x, y, FRUITS[level].radius);
  game.fruits.push(fruit);
  game.version += 1;
  return fruit;
}

function makeFruit(game: MergeGame, level: number, x: number, y: number, r: number): Fruit {
  return { id: game.nextId++, level, x, y, px: x, py: y, r, angle: 0, age: 0 };
}

/**
 * 推进 dt 秒（内部按 1/60 秒的固定步长走，最多补 4 步，防止切后台回来一下子算太多）。
 * 返回这段时间里发生的合成。
 */
export function stepMergeGame(game: MergeGame, dt: number): MergeEvent[] {
  const events: MergeEvent[] = [];
  if (game.over) return events;
  game.carry = Math.min(game.carry + dt, STEP * 4);
  while (game.carry >= STEP) {
    game.carry -= STEP;
    tick(game, events);
    if (game.over) break;
  }
  return events;
}

function tick(game: MergeGame, events: MergeEvent[]) {
  const h = STEP / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s += 1) {
    integrate(game, h);
    collide(game, events);
    collide(game, events);
  }

  game.cooldown = Math.max(0, game.cooldown - STEP);
  let overLine = false;
  for (const fruit of game.fruits) {
    fruit.age += STEP;
    if (fruit.age > SETTLE_GRACE && fruit.y - fruit.r < WORLD.dangerY) overLine = true;
  }
  game.overTimer = overLine ? game.overTimer + STEP : 0;
  if (game.overTimer >= OVER_LIMIT) game.over = true;
}

function integrate(game: MergeGame, h: number) {
  const g = GRAVITY * h * h;
  for (const f of game.fruits) {
    // 合成出来的新水果慢慢长大，避免一下子把周围的炸开
    const target = FRUITS[f.level].radius;
    if (f.r < target) f.r = Math.min(target, f.r + (target * (1 - GROW_FROM) * h) / GROW_TIME);

    let vx = (f.x - f.px) * DAMPING;
    let vy = (f.y - f.py) * DAMPING;
    if (vx * vx + vy * vy < REST_SPEED * REST_SPEED) {
      vx *= REST_BRAKE;
      vy *= REST_BRAKE;
    }
    // 限速，防止穿透
    const limit = f.r * 0.45;
    const speed = Math.hypot(vx, vy);
    if (speed > limit) {
      vx *= limit / speed;
      vy *= limit / speed;
    }
    f.px = f.x;
    f.py = f.y;
    f.x += vx;
    f.y += vy + g;
    f.angle += vx / f.r;
  }
}

function collide(game: MergeGame, events: MergeEvent[]) {
  const fruits = game.fruits;
  let merged: Set<number> | null = null;

  for (let i = 0; i < fruits.length; i += 1) {
    const a = fruits[i];
    for (let j = i + 1; j < fruits.length; j += 1) {
      const b = fruits[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;

      if (a.level === b.level && !(merged?.has(a.id) || merged?.has(b.id))) {
        merged ??= new Set();
        merged.add(a.id);
        merged.add(b.id);
        continue;
      }

      const dist = Math.sqrt(d2) || 0.0001;
      const nx = d2 > 0 ? dx / dist : 0;
      const ny = d2 > 0 ? dy / dist : 1;
      const overlap = min - dist;
      const ma = a.r * a.r;
      const mb = b.r * b.r;
      const pushA = (overlap * mb) / (ma + mb);
      const pushB = (overlap * ma) / (ma + mb);
      a.x -= nx * pushA;
      a.y -= ny * pushA;
      b.x += nx * pushB;
      b.y += ny * pushB;

      // 接触摩擦：减掉一部分相对的切向速度（通过改上一帧位置来改速度）
      const rvx = b.x - b.px - (a.x - a.px);
      const rvy = b.y - b.py - (a.y - a.py);
      const vn = rvx * nx + rvy * ny;
      const tx = (rvx - vn * nx) * CONTACT_FRICTION;
      const ty = (rvy - vn * ny) * CONTACT_FRICTION;
      const shareA = mb / (ma + mb);
      const shareB = ma / (ma + mb);
      a.px -= tx * shareA;
      a.py -= ty * shareA;
      b.px += tx * shareB;
      b.py += ty * shareB;
    }
  }

  for (const f of fruits) {
    if (f.x < f.r) f.x = f.r;
    else if (f.x > WORLD.width - f.r) f.x = WORLD.width - f.r;
    if (f.y > WORLD.height - f.r) {
      f.y = WORLD.height - f.r;
      f.px += (f.x - f.px) * ROLL_RESIST;
    }
  }

  if (merged) mergePairs(game, merged, events);
}

/** 把碰到一起的同级水果两两合成 */
function mergePairs(game: MergeGame, ids: Set<number>, events: MergeEvent[]) {
  const pending = game.fruits.filter((f) => ids.has(f.id));
  const used = new Set<number>();
  const born: Fruit[] = [];

  for (let i = 0; i < pending.length; i += 1) {
    const a = pending[i];
    if (used.has(a.id)) continue;
    // 找离它最近、同级、真正碰到的那个
    let partner: Fruit | null = null;
    let best = Infinity;
    for (let j = i + 1; j < pending.length; j += 1) {
      const b = pending[j];
      if (used.has(b.id) || b.level !== a.level) continue;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < a.r + b.r + 0.5 && d < best) {
        best = d;
        partner = b;
      }
    }
    if (!partner) continue;
    used.add(a.id);
    used.add(partner.id);

    const x = (a.x + partner.x) / 2;
    const y = (a.y + partner.y) / 2;
    if (a.level === WATERMELON) {
      game.score += WATERMELON_BONUS;
      events.push({ level: WATERMELON + 1, x, y, score: WATERMELON_BONUS });
      continue;
    }
    const level = a.level + 1;
    const fruit = makeFruit(game, level, x, y, FRUITS[level].radius * GROW_FROM);
    // 新水果继承两个的平均速度
    fruit.px = x - ((a.x - a.px) + (partner.x - partner.px)) / 2;
    fruit.py = y - ((a.y - a.py) + (partner.y - partner.py)) / 2;
    fruit.age = SETTLE_GRACE; // 合成出来的不享受「刚掉下」的宽限
    born.push(fruit);
    game.score += MERGE_SCORE[level];
    game.biggest = Math.max(game.biggest, level);
    events.push({ level, x, y, score: MERGE_SCORE[level] });
  }

  if (used.size === 0) return;
  game.fruits = game.fruits.filter((f) => !used.has(f.id)).concat(born);
  game.version += 1;
}

/** 有没有水果正越过警戒线（界面用来闪警告） */
export function isInDanger(game: MergeGame) {
  return game.overTimer > 0;
}
