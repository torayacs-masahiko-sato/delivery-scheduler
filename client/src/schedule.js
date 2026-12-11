// 案件データを「CS部員×日付」の予定に分解する共通処理。
// 月間アサイン表（AssignmentPage）とホームの「要対応（時間の重複）」で同じ判定を使うため、ここにまとめる。
export const UNASSIGNED = '__unassigned__';
export const pad = n => String(n).padStart(2, '0');
/** 月は0始まり（Date と同じ） */
export const toKey = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
// 担当営業の欄の表示（CS受注案件は営業がいないため「CS受注（名前）」と出す）
export const salesText = p => (p?.origin === 'cs' ? `CS受注（${p.sales_rep}）` : (p?.sales_rep || '—'));
export const todayKey = () => { const n = new Date(); return toKey(n.getFullYear(), n.getMonth(), n.getDate()); };

// 期間指定（開始〜終了）を日付の配列に展開する。データ不備で無限に伸びないよう最大62日
export function expandRange(from, to) {
  const out = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from || ''))) return out;
  const d = new Date(`${from}T00:00:00`);
  if (isNaN(d)) return out;
  const end = to && to > from ? new Date(`${to}T00:00:00`) : new Date(d);
  for (let i = 0; d <= end && i < 62; i++) {
    out.push(toKey(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/**
 * 案件一覧を「CS部員×日付」の予定に分解する。
 * 確定・納品済：確定日（期間なら各日）× 案件のCS担当
 * 候補日待ち・仮スケ設定済：各候補日 × 候補日ごとのCS担当（＝仮予約）
 * CS担当が未設定のものは「CS未割当」の行に出す
 */
export function buildEntries(projects) {
  const list = [];
  for (const p of projects) {
    if (p.status === 'cancelled') continue;
    if ((p.status === 'confirmed' || p.status === 'delivered') && p.confirmed_date) {
      const [date, time = ''] = String(p.confirmed_date).split(' ');
      const days = expandRange(date, p.confirmed_date_to);
      const members = (p.cs_members || []).length ? p.cs_members : [UNASSIGNED];
      days.forEach((dk, di) => members.forEach(m => list.push({
        p, kind: p.status === 'delivered' ? 'delivered' : 'confirmed',
        date: dk, time, member: m, dayIndex: di, dayCount: days.length,
      })));
    } else if (p.status === 'pending' || p.status === 'scheduled') {
      const cands = [...(p.candidates || [])].sort((a, b) =>
        `${a.candidate_date} ${a.candidate_time || ''}`.localeCompare(`${b.candidate_date} ${b.candidate_time || ''}`));
      cands.forEach((c, ci) => {
        const days = expandRange(c.candidate_date, c.candidate_date_to);
        const members = (c.cs_members || []).length ? c.cs_members : [UNASSIGNED];
        days.forEach((dk, di) => members.forEach(m => list.push({
          p, kind: 'tentative', date: dk, time: c.candidate_time || '', member: m,
          cand: c, candIndex: ci, candCount: cands.length, cands, dayIndex: di, dayCount: days.length,
        })));
      });
    }
  }
  // 時間重複：同じCS部員・同じ日に別案件があり、開始時刻が同じ、またはどちらかが時刻未定
  // （候補日登録時の重複チェック /api/schedule/conflicts と同じ考え方）
  const byMemberDay = {};
  for (const e of list) {
    if (e.member === UNASSIGNED) continue;
    (byMemberDay[`${e.member}|${e.date}`] ??= []).push(e);
  }
  for (const g of Object.values(byMemberDay)) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = g[i], b = g[j];
      if (a.p.id === b.p.id) continue;
      if (!a.time || !b.time || a.time === b.time) {
        (a.dups ??= []).push(b);
        (b.dups ??= []).push(a);
      }
    }
  }
  return list;
}

