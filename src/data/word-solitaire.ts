/**
 * 食材分类接龙（Word Solitaire 玩法）的纯逻辑，不依赖 React，方便测试。
 *
 * 规则：
 * - 上方有几个「类别槽」。类别牌（👑）放进空槽，开始计数 0/N。
 * - 词牌只能放进自己类别已经打开的槽，放进去就消失，计数 +1；收满 N 个，类别清空，槽位空出来。
 * - 牌列里只能把词牌叠在「同类别」的牌上（规则 A）；空列放什么都行。
 * - 每列最多 maxColumnCards 张（暗牌明牌都算）。默认 6：一个类别最多 1+5 张，整类总能放进一个空列。
 *   所以每一列翻开的部分永远是同一类别，可以从任意一张开始连同上面的一起拿走。
 * - 一列翻开的牌被拿光后，下面的暗牌自动翻开（不算步数）。
 * - 点牌堆每次翻一张到弃牌堆（算一步）；牌堆翻完后再点就把弃牌堆整叠翻回去（不算步数）。
 * - 放错不扣步数，所有类别都清空就赢。
 */

export type WSPack = 'kitchen' | 'general' | 'math';
export type WSPackChoice = WSPack | 'all';

export const WS_PACKS: readonly { id: WSPackChoice; name: string }[] = [
  { id: 'all', name: '全部' },
  { id: 'kitchen', name: '厨房' },
  { id: 'general', name: '常识' },
  { id: 'math', name: '算式' },
];

export type WordCategory = { id: string; name: string; emoji: string; pack: WSPack; words: readonly string[] };

const kitchen = (id: string, name: string, emoji: string, words: string[]): WordCategory => ({ id, name, emoji, pack: 'kitchen', words });
const general = (id: string, name: string, emoji: string, words: string[]): WordCategory => ({ id, name, emoji, pack: 'general', words });

/** 固定词库：同一个词只出现在一个类别里，避免一张牌能放两个地方。算式类别是每局现生成的，见 makeMathCategories */
export const WORD_CATEGORIES: readonly WordCategory[] = [
  kitchen('fruit', '水果', '🍎', ['苹果', '香蕉', '葡萄', '西瓜', '草莓', '芒果', '橙子', '樱桃', '猕猴桃']),
  kitchen('greens', '绿叶菜', '🥬', ['菠菜', '生菜', '白菜', '芹菜', '油麦菜', '空心菜', '茼蒿', '苋菜', '菜心']),
  kitchen('roots', '根茎类', '🥔', ['土豆', '胡萝卜', '红薯', '山药', '莲藕', '芋头', '白萝卜', '牛蒡']),
  kitchen('mushroom', '菌菇', '🍄', ['香菇', '金针菇', '杏鲍菇', '木耳', '平菇', '口蘑', '鸡枞', '竹荪']),
  kitchen('meat', '肉类', '🥩', ['牛肉', '猪肉', '羊肉', '鸡翅', '排骨', '培根', '鸭腿', '牛腩', '五花肉']),
  kitchen('seafood', '海鲜', '🦐', ['虾仁', '螃蟹', '扇贝', '鱿鱼', '生蚝', '带鱼', '三文鱼', '龙虾']),
  kitchen('soy', '豆制品', '🫘', ['豆腐', '豆浆', '腐竹', '豆干', '千张', '油豆腐', '腐乳', '豆皮']),
  kitchen('dairy', '乳制品', '🥛', ['牛奶', '酸奶', '奶酪', '黄油', '淡奶油', '炼乳', '奶粉', '马苏里拉']),
  kitchen('staple', '主食', '🍚', ['米饭', '面条', '馒头', '饺子', '包子', '花卷', '烙饼', '米粉']),
  kitchen('seasoning', '调料', '🧂', ['酱油', '陈醋', '食盐', '白糖', '料酒', '蚝油', '花椒', '八角', '孜然']),
  kitchen('drink', '饮料', '🧋', ['咖啡', '奶茶', '可乐', '果汁', '柠檬水', '绿茶', '苏打水', '椰汁']),
  kitchen('dessert', '甜点', '🍰', ['蛋糕', '布丁', '冰淇淋', '马卡龙', '提拉米苏', '蛋挞', '泡芙', '慕斯']),
  kitchen('nuts', '坚果', '🥜', ['核桃', '杏仁', '腰果', '花生', '开心果', '榛子', '松子', '碧根果']),
  kitchen('tools', '厨具', '🍳', ['炒锅', '菜刀', '砧板', '锅铲', '漏勺', '擀面杖', '蒸笼', '汤勺']),
  kitchen('dishes', '家常菜', '🍲', ['宫保鸡丁', '鱼香肉丝', '番茄炒蛋', '地三鲜', '京酱肉丝', '干煸豆角', '糖醋里脊', '红烧茄子']),

  general('tv', '电视剧', '📺', ['甄嬛传', '琅琊榜', '庆余年', '武林外传', '还珠格格', '繁花', '狂飙', '父母爱情']),
  general('movie', '电影', '🎬', ['哪吒', '流浪地球', '满江红', '长津湖', '战狼', '独行月球', '热辣滚烫', '唐探']),
  general('classic', '名著', '📖', ['红楼梦', '水浒传', '三国演义', '西游记', '聊斋志异', '儒林外史']),
  general('animal', '动物', '🐼', ['熊猫', '长颈鹿', '企鹅', '袋鼠', '狐狸', '海豚', '刺猬', '老虎', '骆驼']),
  general('insect', '昆虫', '🦋', ['蝴蝶', '蜜蜂', '蚂蚁', '蜻蜓', '萤火虫', '螳螂', '瓢虫', '蚊子']),
  general('flower', '花卉', '🌷', ['玫瑰', '郁金香', '向日葵', '百合', '牡丹', '樱花', '康乃馨', '茉莉']),
  general('country', '国家', '🌏', ['日本', '法国', '巴西', '埃及', '加拿大', '意大利', '泰国', '印度', '澳大利亚']),
  general('city', '城市', '🏙️', ['成都', '杭州', '西安', '重庆', '青岛', '厦门', '温哥华', '苏州', '大理']),
  general('province', '省份', '🗺️', ['四川', '广东', '云南', '浙江', '江苏', '山东', '湖南', '福建']),
  general('dynasty', '朝代', '🏯', ['秦朝', '汉朝', '唐朝', '宋朝', '元朝', '明朝', '清朝', '隋朝']),
  general('planet', '行星', '🪐', ['水星', '金星', '火星', '木星', '土星', '地球', '天王星', '海王星']),
  general('solar-term', '节气', '🌾', ['立春', '谷雨', '夏至', '冬至', '霜降', '惊蛰', '小满', '白露']),
  general('instrument', '乐器', '🎻', ['钢琴', '吉他', '小提琴', '二胡', '架子鼓', '古筝', '长笛', '萨克斯']),
  general('sport', '运动', '🏸', ['篮球', '羽毛球', '游泳', '滑雪', '网球', '乒乓球', '跑步', '攀岩']),
  general('job', '职业', '💼', ['医生', '老师', '律师', '厨师', '消防员', '程序员', '警察', '记者']),
  general('color', '颜色', '🎨', ['红色', '橙色', '紫色', '粉色', '灰色', '青色', '金色', '银色']),
  general('shape', '形状', '🔺', ['圆形', '三角形', '正方形', '椭圆', '菱形', '梯形', '五角星', '扇形']),
  general('transport', '交通', '🚇', ['地铁', '高铁', '飞机', '轮船', '自行车', '出租车', '公交车', '电动车']),
  general('weather', '天气', '⛅', ['下雨', '晴天', '下雪', '台风', '雾霾', '冰雹', '彩虹', '打雷']),
  general('zodiac', '星座', '✨', ['白羊座', '金牛座', '双子座', '巨蟹座', '狮子座', '天蝎座', '处女座', '射手座']),
  general('festival', '节日', '🧧', ['春节', '中秋节', '端午节', '元宵节', '圣诞节', '情人节', '国庆节', '重阳节']),
  general('appliance', '家电', '🔌', ['冰箱', '洗衣机', '空调', '电视机', '吸尘器', '吹风机', '洗碗机', '加湿器']),
  general('furniture', '家具', '🛋️', ['沙发', '衣柜', '书架', '餐桌', '床头柜', '茶几', '椅子', '鞋柜']),
  general('clothes', '服装', '👕', ['衬衫', '毛衣', '外套', '裙子', '牛仔裤', '围巾', '手套', '帽子']),
  general('body', '身体', '👂', ['眼睛', '鼻子', '耳朵', '嘴巴', '膝盖', '肩膀', '手肘', '脚踝']),
  general('stationery', '文具', '✏️', ['铅笔', '橡皮', '尺子', '订书机', '胶水', '剪刀', '圆规', '便利贴']),
  general('subject', '科目', '📚', ['语文', '英语', '物理', '化学', '历史', '地理', '生物', '美术']),
  general('code', '编程', '💻', ['Python', 'Java', 'Swift', 'Rust', 'Kotlin', 'Ruby', 'Go', 'C++']),
];

/** 牌上大概占几个汉字宽：中文算 1，英文数字算半个 */
export function labelWidth(label: string) {
  return [...label].reduce((sum, ch) => sum + (/[\u0000-\u00ff]/.test(ch) ? 0.55 : 1), 0);
}

/** 算式类别：类别牌是「= 24」，词牌是 12×2、10+14、30−6 这样的算式 */
export function makeMathCategories(count: number, wordsPerCategory: number, random: () => number = Math.random): WordCategory[] {
  const targets = shuffle(Array.from({ length: 49 }, (_, i) => i + 12), random).slice(0, count);
  return targets.map((target) => {
    const words = new Set<string>();
    for (let tries = 0; words.size < wordsPerCategory && tries < 200; tries += 1) {
      const expression = makeExpression(target, random);
      if (expression) words.add(expression);
    }
    return { id: `math-${target}`, name: `=${target}`, emoji: '🔢', pack: 'math' as const, words: [...words] };
  });
}

function makeExpression(target: number, random: () => number): string | null {
  const pick = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  switch (pick(0, 3)) {
    case 0: {
      const a = pick(1, target - 1);
      return `${a}+${target - a}`;
    }
    case 1: {
      const b = pick(1, 30);
      return `${target + b}−${b}`;
    }
    case 2: {
      const factors = [];
      for (let a = 2; a * a <= target; a += 1) if (target % a === 0) factors.push(a);
      if (factors.length === 0) return null;
      const a = factors[pick(0, factors.length - 1)];
      return random() < 0.5 ? `${a}×${target / a}` : `${target / a}×${a}`;
    }
    default: {
      const b = pick(2, 6);
      return `${target * b}÷${b}`;
    }
  }
}

/** 算式的值，测试用。不合法返回 NaN */
export function evaluateExpression(expression: string): number {
  const match = /^(\d+)([+−×÷])(\d+)$/.exec(expression);
  if (!match) return Number.NaN;
  const a = Number(match[1]);
  const b = Number(match[3]);
  if (match[2] === '+') return a + b;
  if (match[2] === '−') return a - b;
  if (match[2] === '×') return a * b;
  return a / b;
}

export type WSCard = { id: number; kind: 'category' | 'word'; cat: string; label: string };
/** down：盖着的牌，最后一张在最上面；up：翻开的牌，最后一张在最上面 */
export type WSColumn = { down: WSCard[]; up: WSCard[] };
export type WSSlot = { cat: string; done: number } | null;
export type WSCategoryInfo = { name: string; emoji: string; total: number };

export type WSState = {
  columns: WSColumn[];
  /** stock[0] 是下一张会翻出来的牌 */
  stock: WSCard[];
  /** 最后一张是能拿的那张 */
  waste: WSCard[];
  slots: WSSlot[];
  /** 这一局用到的类别：名字、图标、要收几个词 */
  info: Record<string, WSCategoryInfo>;
  /** 每列最多几张（暗牌明牌都算） */
  maxColumnCards: number;
  moves: number;
  cleared: number;
};

export type WSSource = { from: 'waste' } | { from: 'column'; col: number; index: number };
export type WSTarget = { to: 'slot'; slot: number } | { to: 'column'; col: number };

export type WSConfig = {
  categories: number;
  slots: number;
  minWords: number;
  maxWords: number;
  /** 每列发几张牌（最上面一张翻开），列数 = 数组长度 */
  columnSizes: readonly number[];
  /** 用哪些主题的词 */
  pack: WSPackChoice;
  /** 每列最多几张（暗牌明牌都算） */
  maxColumnCards: number;
};

export const WS_DEFAULT_CONFIG: WSConfig = {
  categories: 6,
  slots: 3,
  minWords: 3,
  maxWords: 5,
  columnSizes: [3, 3, 4, 4, 5],
  pack: 'all',
  maxColumnCards: 6,
};

/** 固定种子的随机数（mulberry32），同一关在两台手机上发出一样的牌 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 闯关难度：关卡越往后类别越多、每类词越多、开局暗牌越多，槽位从 4 个降到 3 个、再到 2 个。
 * 闯关模式所有主题混在一起出。
 */
export function levelConfig(level: number): WSConfig {
  const n = Math.max(1, Math.floor(level));
  const categories = Math.min(8, 4 + Math.floor((n - 1) / 4));
  const slots = n <= 4 ? 4 : n <= 30 ? 3 : 2;
  const maxWords = Math.min(6, 3 + Math.floor(n / 5));
  const minWords = Math.min(maxWords, 3 + Math.floor(n / 12));
  const columnSizes = n <= 3 ? [2, 2, 3, 3, 3] : n <= 10 ? [2, 3, 3, 4, 4] : n <= 20 ? [3, 3, 4, 4, 5] : [3, 4, 4, 5, 5];
  return { categories, slots, minWords, maxWords, columnSizes, pack: 'all', maxColumnCards: 6 };
}

/** 第 level 关的牌局（固定） */
export function dealLevel(level: number): WSState {
  return dealWordSolitaire(levelConfig(level), seededRandom(level * 7919 + 17));
}

// ---------- 发牌 ----------

/** 发一局保证有解的牌。random 可注入，便于测试 */
export function dealWordSolitaire(config: WSConfig = WS_DEFAULT_CONFIG, random: () => number = Math.random): WSState {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const state = randomDeal(config, random);
    const topHasCategory = state.columns.some((col) => col.up[col.up.length - 1]?.kind === 'category');
    if (!topHasCategory) continue;
    if (solveWordSolitaire(state, 20000).status === 'solved') return state;
  }
  return orderedDeal(config, random);
}

/** 按主题挑这一局的类别。「全部」时算式最多占 2 类，免得整局都在算数 */
function chooseCategories(config: WSConfig, random: () => number): WordCategory[] {
  const count = config.categories;
  if (config.pack === 'math') return makeMathCategories(count, config.maxWords, random);
  const fixed = WORD_CATEGORIES.filter((category) => config.pack === 'all' || category.pack === config.pack);
  if (config.pack !== 'all') return shuffle([...fixed], random).slice(0, count);
  const mathCount = Math.floor(random() * 3);
  return shuffle([...shuffle([...fixed], random).slice(0, count - mathCount), ...makeMathCategories(mathCount, config.maxWords, random)], random);
}

function buildCards(config: WSConfig, random: () => number) {
  const categories = chooseCategories(config, random);
  const info: Record<string, WSCategoryInfo> = {};
  const groups: { category: WSCard; words: WSCard[] }[] = [];
  let id = 0;
  for (const category of categories) {
    const span = config.maxWords - config.minWords + 1;
    const count = Math.min(category.words.length, config.minWords + Math.floor(random() * span));
    const words = shuffle([...category.words], random).slice(0, count);
    info[category.id] = { name: category.name, emoji: category.emoji, total: words.length };
    groups.push({
      category: { id: id++, kind: 'category', cat: category.id, label: category.name },
      words: words.map((label) => ({ id: id++, kind: 'word', cat: category.id, label })),
    });
  }
  return { info, groups };
}

function emptyState(config: WSConfig, info: Record<string, WSCategoryInfo>): WSState {
  return {
    columns: config.columnSizes.map(() => ({ down: [], up: [] })),
    stock: [],
    waste: [],
    slots: Array.from({ length: config.slots }, () => null),
    info,
    maxColumnCards: config.maxColumnCards,
    moves: 0,
    cleared: 0,
  };
}

/** 完全随机发牌，之后由求解器检查能不能解 */
function randomDeal(config: WSConfig, random: () => number): WSState {
  const { info, groups } = buildCards(config, random);
  const cards = shuffle(groups.flatMap((group) => [group.category, ...group.words]), random);
  const state = emptyState(config, info);
  let cursor = 0;
  config.columnSizes.forEach((size, c) => {
    const pile = cards.slice(cursor, cursor + size);
    cursor += pile.length;
    state.columns[c] = { down: pile.slice(0, -1), up: pile.slice(-1) };
  });
  state.stock = cards.slice(cursor);
  return state;
}

/**
 * 保底发牌：按「先清哪几类」的顺序倒着铺，先清的放在最上面、牌堆最前面，
 * 每批里类别牌又压在自己的词上面，所以按顺序玩一定能解。
 */
function orderedDeal(config: WSConfig, random: () => number): WSState {
  const { info, groups } = buildCards(config, random);
  const playOrder: WSCard[] = [];
  for (let i = 0; i < groups.length; i += config.slots) {
    const batch = groups.slice(i, i + config.slots);
    playOrder.push(...shuffle(batch.map((group) => group.category), random));
    playOrder.push(...shuffle(batch.flatMap((group) => group.words), random));
  }

  const tableauCount = Math.min(
    config.columnSizes.reduce((sum, size) => sum + size, 0),
    playOrder.length,
  );
  const inTableau = new Set(shuffle(playOrder.map((card) => card.id), random).slice(0, tableauCount));
  const state = emptyState(config, info);
  const piles: WSCard[][] = config.columnSizes.map(() => []);

  // 从最晚要用的牌开始往下垫，越早要用的越靠上
  for (const card of [...playOrder].reverse()) {
    if (!inTableau.has(card.id)) continue;
    let best = -1;
    piles.forEach((pile, c) => {
      const room = config.columnSizes[c] - pile.length;
      if (room > 0 && (best < 0 || room > config.columnSizes[best] - piles[best].length)) best = c;
    });
    if (best < 0) break;
    piles[best].push(card);
  }
  piles.forEach((pile, c) => {
    state.columns[c] = { down: pile.slice(0, -1), up: pile.slice(-1) };
  });
  state.stock = playOrder.filter((card) => !inTableau.has(card.id));
  return state;
}

function shuffle<T>(items: T[], random: () => number) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// ---------- 规则 ----------

/** 能被一起拿走的一叠：同一类别，只有最底下那张可以是类别牌 */
function isRun(cards: WSCard[]) {
  return cards.length > 0 && cards.every((card, i) => card.cat === cards[0].cat && (i === 0 || card.kind === 'word'));
}

function isEmptyColumn(col: WSColumn) {
  return col.down.length === 0 && col.up.length === 0;
}

/** 从 source 拿起的牌；拿不了返回 null */
export function pickCards(state: WSState, source: WSSource): WSCard[] | null {
  if (source.from === 'waste') {
    const top = state.waste[state.waste.length - 1];
    return top ? [top] : null;
  }
  const col = state.columns[source.col];
  if (!col || source.index < 0 || source.index >= col.up.length) return null;
  const run = col.up.slice(source.index);
  return isRun(run) ? run : null;
}

/** 这叠牌能不能放到 target（不检查「放回原列」，见 applyMove） */
export function canPlace(state: WSState, cards: WSCard[], target: WSTarget): boolean {
  if (!isRun(cards)) return false;
  const first = cards[0];
  if (target.to === 'slot') {
    if (target.slot < 0 || target.slot >= state.slots.length) return false;
    const slot = state.slots[target.slot];
    if (first.kind === 'category') return slot === null;
    return slot !== null && slot.cat === first.cat;
  }
  const col = state.columns[target.col];
  if (!col) return false;
  if (col.down.length + col.up.length + cards.length > state.maxColumnCards) return false;
  if (isEmptyColumn(col)) return true;
  const top = col.up[col.up.length - 1];
  return Boolean(top) && first.kind === 'word' && top.cat === first.cat;
}

function cloneState(state: WSState): WSState {
  return {
    ...state,
    columns: state.columns.map((col) => ({ down: [...col.down], up: [...col.up] })),
    stock: [...state.stock],
    waste: [...state.waste],
    slots: state.slots.map((slot) => (slot ? { ...slot } : null)),
  };
}

function flipTop(col: WSColumn) {
  if (col.up.length === 0 && col.down.length > 0) col.up.push(col.down.pop()!);
}

/** 执行一步移动。不合法返回 null；completed 是这一步收齐的类别 id */
export function applyMove(state: WSState, source: WSSource, target: WSTarget): { state: WSState; completed: string | null } | null {
  if (source.from === 'column' && target.to === 'column' && source.col === target.col) return null;
  const cards = pickCards(state, source);
  if (!cards || !canPlace(state, cards, target)) return null;

  const next = cloneState(state);
  if (source.from === 'waste') {
    next.waste.pop();
  } else {
    const col = next.columns[source.col];
    col.up.splice(source.index);
    flipTop(col);
  }

  let completed: string | null = null;
  if (target.to === 'slot') {
    const first = cards[0];
    const slot = first.kind === 'category' ? { cat: first.cat, done: 0 } : next.slots[target.slot]!;
    slot.done += cards.filter((card) => card.kind === 'word').length;
    if (slot.done >= next.info[first.cat].total) {
      next.slots[target.slot] = null;
      next.cleared += 1;
      completed = first.cat;
    } else {
      next.slots[target.slot] = slot;
    }
  } else {
    next.columns[target.col].up.push(...cards);
  }
  next.moves += 1;
  return { state: next, completed };
}

/** 点牌堆：翻一张（+1 步）；牌堆空了就把弃牌堆翻回去（不算步数） */
export function drawCard(state: WSState): WSState {
  if (state.stock.length === 0 && state.waste.length === 0) return state;
  const next = cloneState(state);
  if (next.stock.length > 0) {
    next.waste.push(next.stock.shift()!);
    next.moves += 1;
  } else {
    next.stock = next.waste;
    next.waste = [];
  }
  return next;
}

/** 点一下时自动找的去处：优先进槽，其次叠到同类别上，最后才是空列 */
export function autoTarget(state: WSState, source: WSSource): WSTarget | null {
  const cards = pickCards(state, source);
  if (!cards) return null;
  for (let slot = 0; slot < state.slots.length; slot += 1) {
    if (canPlace(state, cards, { to: 'slot', slot })) return { to: 'slot', slot };
  }
  const fromCol = source.from === 'column' ? source.col : -1;
  for (let col = 0; col < state.columns.length; col += 1) {
    if (col === fromCol || isEmptyColumn(state.columns[col])) continue;
    if (canPlace(state, cards, { to: 'column', col })) return { to: 'column', col };
  }
  // 空列只在有意义时自动用：整列翻开部分挪走能翻出暗牌，或者从弃牌堆停放一张类别牌
  const worthEmpty =
    source.from === 'column'
      ? source.index === 0 && state.columns[source.col].down.length > 0
      : cards[0].kind === 'category';
  if (!worthEmpty) return null;
  const empty = state.columns.findIndex((col, index) => index !== fromCol && isEmptyColumn(col));
  return empty >= 0 ? { to: 'column', col: empty } : null;
}

export function isWordSolitaireWon(state: WSState) {
  return state.cleared === Object.keys(state.info).length;
}

// ---------- 求解与提示 ----------
// 牌堆可以无限次翻回去、每次翻一张，所以牌堆和弃牌堆里的牌其实随时都能拿到（只是多花步数）。
// 求解时把它们当成一个「随时可取」的池子，状态空间小很多。

type SolverSlot = { cat: string; left: number } | null;
type SolverNode = { cols: WSColumn[]; pool: WSCard[]; slots: SolverSlot[]; left: number; max: number };

export type WSPlanStep =
  | { type: 'open'; cardId: number; col: number | null }
  | { type: 'move'; from: number; to: number }
  | { type: 'park'; cardId: number; to: number };

export type WSSolveResult = { status: 'solved'; plan: WSPlanStep[] } | { status: 'stuck' } | { status: 'unknown' };

function toNode(state: WSState): SolverNode {
  return {
    cols: state.columns.map((col) => ({ down: [...col.down], up: [...col.up] })),
    // 弃牌堆顶那张排最前：求解器优先用它，提示就少让人翻牌
    pool: [...state.waste].reverse().concat(state.stock),
    slots: state.slots.map((slot) => (slot ? { cat: slot.cat, left: state.info[slot.cat].total - slot.done } : null)),
    left: Object.keys(state.info).length - state.cleared,
    max: state.maxColumnCards,
  };
}

function cloneNode(node: SolverNode): SolverNode {
  return {
    cols: node.cols.map((col) => ({ down: [...col.down], up: [...col.up] })),
    pool: [...node.pool],
    slots: node.slots.map((slot) => (slot ? { ...slot } : null)),
    left: node.left,
    max: node.max,
  };
}

function feed(node: SolverNode, index: number, count: number) {
  const slot = node.slots[index]!;
  slot.left -= count;
  if (slot.left <= 0) {
    node.slots[index] = null;
    node.left -= 1;
  }
}

/** 把所有「放进已打开的槽」这种稳赚不亏的步骤先走完 */
function settle(node: SolverNode) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = node.pool.length - 1; i >= 0; i -= 1) {
      const card = node.pool[i];
      if (card.kind !== 'word') continue;
      const slot = node.slots.findIndex((s) => s?.cat === card.cat);
      if (slot < 0) continue;
      node.pool.splice(i, 1);
      feed(node, slot, 1);
      changed = true;
    }
    for (const col of node.cols) {
      const first = col.up[0];
      if (!first || first.kind !== 'word') continue;
      const slot = node.slots.findIndex((s) => s?.cat === first.cat);
      if (slot < 0) continue;
      const count = col.up.length;
      col.up = [];
      flipTop(col);
      feed(node, slot, count);
      changed = true;
    }
  }
}

function nodeKey(node: SolverNode) {
  const cols = node.cols.map((col) => `${col.down.length}|${col.up.map((card) => card.id).join('.')}`).join('/');
  const pool = node.pool.map((card) => card.id).sort((a, b) => a - b).join('.');
  const slots = node.slots.filter(Boolean).map((slot) => `${slot!.cat}:${slot!.left}`).sort().join('.');
  return `${cols}#${pool}#${slots}`;
}

function* expand(node: SolverNode, info: Record<string, WSCategoryInfo>): Generator<[WSPlanStep, SolverNode]> {
  // 顺序：先开牌列里的类别（不用翻牌），再开池子里的，最后才是挪牌
  const emptySlot = node.slots.findIndex((slot) => slot === null);
  if (emptySlot >= 0) {
    for (let c = 0; c < node.cols.length; c += 1) {
      const first = node.cols[c].up[0];
      if (!first || first.kind !== 'category') continue;
      const child = cloneNode(node);
      const col = child.cols[c];
      const words = col.up.length - 1;
      col.up = [];
      flipTop(col);
      child.slots[emptySlot] = { cat: first.cat, left: info[first.cat].total };
      feed(child, emptySlot, words);
      yield [{ type: 'open', cardId: first.id, col: c }, child];
    }
    for (const card of node.pool) {
      if (card.kind !== 'category') continue;
      const child = cloneNode(node);
      child.pool = child.pool.filter((c) => c.id !== card.id);
      child.slots[emptySlot] = { cat: card.cat, left: info[card.cat].total };
      yield [{ type: 'open', cardId: card.id, col: null }, child];
    }
  }

  const emptyCol = node.cols.findIndex(isEmptyColumn);
  for (let a = 0; a < node.cols.length; a += 1) {
    const run = node.cols[a].up;
    if (run.length === 0) continue;
    for (let b = 0; b < node.cols.length; b += 1) {
      if (a === b) continue;
      const target = node.cols[b];
      if (target.down.length + target.up.length + run.length > node.max) continue;
      if (isEmptyColumn(target)) {
        // 空列都一样，只试第一个；整列搬到空列没有意义
        if (b !== emptyCol || node.cols[a].down.length === 0) continue;
      } else {
        const top = target.up[target.up.length - 1];
        if (!top || run[0].kind !== 'word' || top.cat !== run[0].cat) continue;
      }
      const child = cloneNode(node);
      child.cols[b].up.push(...child.cols[a].up);
      child.cols[a].up = [];
      flipTop(child.cols[a]);
      yield [{ type: 'move', from: a, to: b }, child];
    }
  }

  if (emptyCol >= 0) {
    for (const card of node.pool) {
      if (card.kind !== 'category') continue;
      const child = cloneNode(node);
      child.pool = child.pool.filter((c) => c.id !== card.id);
      child.cols[emptyCol].up.push(card);
      yield [{ type: 'park', cardId: card.id, to: emptyCol }, child];
    }
  }
}

/** 从当前局面找一条能清空所有类别的路线。budget 是最多搜索的局面数 */
export function solveWordSolitaire(state: WSState, budget = 30000): WSSolveResult {
  const root = toNode(state);
  settle(root);
  const seen = new Set<string>();
  const plan: WSPlanStep[] = [];
  let remaining = budget;
  let exhausted = false;

  function dfs(node: SolverNode): boolean {
    if (node.left === 0) return true;
    if (remaining <= 0) {
      exhausted = true;
      return false;
    }
    remaining -= 1;
    const key = nodeKey(node);
    if (seen.has(key)) return false;
    seen.add(key);
    for (const [step, child] of expand(node, state.info)) {
      settle(child);
      plan.push(step);
      if (dfs(child)) return true;
      plan.pop();
      if (exhausted) return false;
    }
    return false;
  }

  if (dfs(root)) return { status: 'solved', plan };
  return exhausted ? { status: 'unknown' } : { status: 'stuck' };
}

export type WSHint =
  | { kind: 'draw' }
  | { kind: 'move'; source: WSSource; target: WSTarget }
  | { kind: 'stuck' }
  | { kind: 'unknown' };

/** 提示下一步：先找能直接进槽的，再用求解器找路线；返回 null 表示已经赢了 */
export function findHint(state: WSState): WSHint | null {
  if (isWordSolitaireWon(state)) return null;
  const openSlot = (cat: string) => state.slots.findIndex((slot) => slot?.cat === cat);

  for (let col = 0; col < state.columns.length; col += 1) {
    const first = state.columns[col].up[0];
    if (!first || first.kind !== 'word') continue;
    const slot = openSlot(first.cat);
    if (slot >= 0) return { kind: 'move', source: { from: 'column', col, index: 0 }, target: { to: 'slot', slot } };
  }
  const wasteTop = state.waste[state.waste.length - 1];
  if (wasteTop?.kind === 'word' && openSlot(wasteTop.cat) >= 0) {
    return { kind: 'move', source: { from: 'waste' }, target: { to: 'slot', slot: openSlot(wasteTop.cat) } };
  }
  if ([...state.stock, ...state.waste].some((card) => card.kind === 'word' && openSlot(card.cat) >= 0)) return { kind: 'draw' };

  const result = solveWordSolitaire(state, 20000);
  if (result.status !== 'solved') return { kind: result.status };
  const step = result.plan[0];
  if (!step) return { kind: 'draw' };

  const emptySlot = state.slots.findIndex((slot) => slot === null);
  const fromPool = (cardId: number, target: WSTarget): WSHint =>
    wasteTop?.id === cardId ? { kind: 'move', source: { from: 'waste' }, target } : { kind: 'draw' };

  if (step.type === 'open') {
    const target: WSTarget = { to: 'slot', slot: emptySlot };
    return step.col === null ? fromPool(step.cardId, target) : { kind: 'move', source: { from: 'column', col: step.col, index: 0 }, target };
  }
  if (step.type === 'move') {
    return { kind: 'move', source: { from: 'column', col: step.from, index: 0 }, target: { to: 'column', col: step.to } };
  }
  return fromPool(step.cardId, { to: 'column', col: step.to });
}

/** 步数少的更好 */
export function betterWordSolitaireResult(best: { moves: number } | null, moves: number) {
  return !best || moves < best.moves;
}
