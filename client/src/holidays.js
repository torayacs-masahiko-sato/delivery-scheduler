// 日本の祝日（国民の祝日に関する法律）を計算で求める。
// 外部サービスに頼らないため、ネットワーク障害でも色分けが消えない。毎年の更新作業も不要。
// 対象：2020年以降（2020・2021年の東京五輪による移動にも対応）。春分・秋分は2099年まで有効な近似式。
// 法改正で祝日が変わった場合は FIXED / HAPPY_MONDAY / SPECIAL を直す。

const pad = n => String(n).padStart(2, '0');
const key = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// 日付が決まっている祝日 [月, 日, 名前]
const FIXED = [
  [1, 1, '元日'], [2, 11, '建国記念の日'], [2, 23, '天皇誕生日'], [4, 29, '昭和の日'],
  [5, 3, '憲法記念日'], [5, 4, 'みどりの日'], [5, 5, 'こどもの日'], [8, 11, '山の日'],
  [11, 3, '文化の日'], [11, 23, '勤労感謝の日'],
];
// 第n月曜日の祝日（ハッピーマンデー） [月, 第何週, 名前]
const HAPPY_MONDAY = [
  [1, 2, '成人の日'], [7, 3, '海の日'], [9, 3, '敬老の日'], [10, 2, 'スポーツの日'],
];
// 東京五輪による特例年（その年は通常ルールの海の日・山の日・スポーツの日を置き換える）
const SPECIAL = {
  2020: [[7, 23, '海の日'], [7, 24, 'スポーツの日'], [8, 10, '山の日']],
  2021: [[7, 22, '海の日'], [7, 23, 'スポーツの日'], [8, 8, '山の日']],
};
const SPECIAL_REPLACED = ['海の日', 'スポーツの日', '山の日'];

function nthMonday(y, m, n) {
  const firstDow = new Date(y, m - 1, 1).getDay();
  const firstMonday = 1 + ((8 - firstDow) % 7);
  return firstMonday + (n - 1) * 7;
}
// 春分・秋分（1980〜2099年の近似式。国立天文台の公表値と一致する）
const vernal = y => Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
const autumnal = y => Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));

const cache = new Map();

/** その年の祝日を { 'YYYY-MM-DD': '祝日名' } で返す（振替休日・国民の休日を含む） */
export function getHolidays(year) {
  if (cache.has(year)) return cache.get(year);
  const h = {};
  const special = SPECIAL[year];
  for (const [m, d, name] of FIXED) {
    if (special && SPECIAL_REPLACED.includes(name)) continue;
    h[key(year, m, d)] = name;
  }
  for (const [m, n, name] of HAPPY_MONDAY) {
    if (special && SPECIAL_REPLACED.includes(name)) continue;
    h[key(year, m, nthMonday(year, m, n))] = name;
  }
  if (special) for (const [m, d, name] of special) h[key(year, m, d)] = name;
  h[key(year, 3, vernal(year))] = '春分の日';
  h[key(year, 9, autumnal(year))] = '秋分の日';

  // 国民の休日：前日と翌日が祝日に挟まれた平日（例：2026年9月22日）
  const base = Object.keys(h).sort();
  for (const k of base) {
    const d = new Date(`${k}T00:00:00`);
    const next = new Date(d); next.setDate(d.getDate() + 1);
    const next2 = new Date(d); next2.setDate(d.getDate() + 2);
    const k1 = key(next.getFullYear(), next.getMonth() + 1, next.getDate());
    const k2 = key(next2.getFullYear(), next2.getMonth() + 1, next2.getDate());
    if (!h[k1] && h[k2] && next.getDay() !== 0) h[k1] = '国民の休日';
  }
  // 振替休日：祝日が日曜なら、その後の最初の祝日でない日が休み
  for (const k of Object.keys(h).sort()) {
    const d = new Date(`${k}T00:00:00`);
    if (d.getDay() !== 0) continue;
    const s = new Date(d);
    do { s.setDate(s.getDate() + 1); } while (h[key(s.getFullYear(), s.getMonth() + 1, s.getDate())]);
    h[key(s.getFullYear(), s.getMonth() + 1, s.getDate())] = '振替休日';
  }
  cache.set(year, h);
  return h;
}

/** 'YYYY-MM-DD' が祝日なら祝日名、違えば '' */
export function holidayName(dateKey) {
  const y = Number(String(dateKey).slice(0, 4));
  if (!y) return '';
  return getHolidays(y)[dateKey] || '';
}
