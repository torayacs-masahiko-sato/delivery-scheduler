export const STATUS_MAP = {
  pending:   { label: '候補日待ち',  cls: 'badge-pending' },
  scheduled: { label: '仮スケ設定済', cls: 'badge-scheduled' },
  confirmed: { label: '日程確定',    cls: 'badge-confirmed' },
  delivered: { label: '納品済み',    cls: 'badge-delivered' },
  cancelled: { label: 'キャンセル',  cls: 'badge-cancelled' },
};

export function StatusBadge({ status }) {
  const s = STATUS_MAP[status] || STATUS_MAP.pending;
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
}

/**
 * 確定日（期間対応）の表示：「2026年12月14日(月)〜12月16日(水) 10:00」
 * date = 'YYYY-MM-DD' または 'YYYY-MM-DD HH:MM'（開始日）、dateTo = 終了日 'YYYY-MM-DD'（期間でなければ空）
 * withTime=false のときは時刻を出さない（カードなど日付だけの場所用）
 */
export function formatDateRange(date, dateTo, withTime = true) {
  if (!date) return '—';
  const m = String(date).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/);
  if (!m) return String(date);
  const startText = formatDate(`${m[1]}-${m[2]}-${m[3]}`);
  let text = startText;
  if (dateTo && dateTo > `${m[1]}-${m[2]}-${m[3]}`) {
    const e = new Date(dateTo);
    const sameYear = dateTo.slice(0, 4) === m[1];
    const endText = isNaN(e) ? dateTo : e.toLocaleDateString('ja-JP', sameYear
      ? { month: 'long', day: 'numeric', weekday: 'short' }
      : { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    text = `${startText}〜${endText}`;
  }
  if (withTime && m[4]) text += ` ${m[4]}`;
  return text;
}

export function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  const date = d.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
  const hasTime = dateStr.includes(' ') || dateStr.includes('T');
  if (hasTime) {
    const time = d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    return `${date} ${time}`;
  }
  return date;
}

export function relativeTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const now = new Date();
  const diff = Math.floor((now - d) / 1000);
  if (diff < 60) return 'たった今';
  if (diff < 3600) return `${Math.floor(diff / 60)}分前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}時間前`;
  return `${Math.floor(diff / 86400)}日前`;
}
