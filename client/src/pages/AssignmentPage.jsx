// 月間アサイン表：横軸＝日付・曜日、縦軸＝CS部員。各日の担当案件をチップで表示する。
// ・PC：チップにカーソルで概要（開始時刻・作業・営業・備考）、クリックで詳細ダイアログ
// ・スマホ：タップで詳細ダイアログ（カーソルが無いため）
// ・土曜＝青、日曜・祝日＝赤の列。祝日は holidays.js で計算（外部サービス不要）
// ・予定不可日（メンバー画面で登録）は、そのエリアのCS部員の欄を斜線で表示
// データは既存の /api/projects・/api/cs-members・/api/blocked-dates をそのまま使い、画面側で集計する
// （サーバー側の変更を不要にして、既存機能への影響をなくすため）
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { api } from '../api';
import { useAuth } from '../hooks/useAuth';
import { DELIVERY_LABELS } from '../constants';
import Icon from '../components/Icon';
import { holidayName } from '../holidays';
import { buildEntries, UNASSIGNED, toKey, pad } from '../schedule';

const WD = ['日', '月', '火', '水', '木', '金', '土'];
const AREAS = ['東京', '大阪'];
const KIND = {
  confirmed: { label: '確定', cls: 'ok' },
  tentative: { label: '仮予約', cls: 'tent' },
  delivered: { label: '納品済', cls: 'done' },
};
const fmtMD = k => {
  const d = new Date(`${k}T00:00:00`);
  return isNaN(d) ? k : `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
};
const fmtRange = (from, to) => (to && to > from ? `${fmtMD(from)}〜${fmtMD(to)}` : fmtMD(from));
// カーソル操作ができる端末か（スマホ・タブレットはタップで詳細を開く）
const canHover = () => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

export default function AssignmentPage({ onNavigate }) {
  const { user } = useAuth();
  const now = new Date();
  const todayKey = toKey(now.getFullYear(), now.getMonth(), now.getDate());
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const [blocked, setBlocked] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [area, setArea] = useState('all');
  const [showTent, setShowTent] = useState(true);
  const [tip, setTip] = useState(null);       // { e, rect }
  const [selected, setSelected] = useState(null);
  const boardRef = useRef(null);
  const tipRef = useRef(null);

  const load = () => {
    setLoading(true); setError('');
    Promise.all([api.getProjects(), api.getCsMembers(), api.getBlockedDates()])
      .then(([p, cs, b]) => { setProjects(p || []); setMembers(cs || []); setBlocked(b || []); })
      .catch(err => setError(err.message || '読み込みに失敗しました'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const allEntries = useMemo(() => buildEntries(projects), [projects]);

  const { y, m } = ym;
  const prefix = `${y}-${pad(m + 1)}`;
  const days = useMemo(() => {
    const n = new Date(y, m + 1, 0).getDate();
    return Array.from({ length: n }, (_, i) => {
      const k = toKey(y, m, i + 1);
      const w = new Date(y, m, i + 1).getDay();
      const hol = holidayName(k);
      return { k, d: i + 1, w, hol, cls: hol || w === 0 ? 'sun' : w === 6 ? 'sat' : '' };
    });
  }, [y, m]);

  // 表示する行（CS部員）。登録済みのCS部員＋案件に名前だけ残っている人（削除済みなど）＋CS未割当
  const monthEntries = allEntries.filter(e => e.date.startsWith(prefix) && (showTent || e.kind !== 'tentative'));
  const areaOf = {};
  members.forEach(u => { areaOf[u.display_name] = u.area || '東京'; });
  const rows = members
    .filter(u => area === 'all' || (u.area || '東京') === area)
    .map(u => ({ name: u.display_name, area: u.area || '東京' }));
  if (area === 'all') {
    const extra = [...new Set(monthEntries.map(e => e.member))]
      .filter(n => n !== UNASSIGNED && !(n in areaOf)).sort();
    extra.forEach(n => rows.push({ name: n, area: '', unknown: true }));
    if (monthEntries.some(e => e.member === UNASSIGNED)) rows.push({ name: UNASSIGNED, area: '' });
  }
  const rowNames = new Set(rows.map(r => r.name));
  const visible = monthEntries.filter(e => rowNames.has(e.member));

  // 予定不可日：日付 → その日が不可のエリアと理由
  const blockedByDate = {};
  blocked.forEach(b => { (blockedByDate[b.date] ??= []).push(b); });

  const countProjects = f => new Set(visible.filter(f).map(e => e.p.id)).size;
  const stats = [
    { label: '確定', value: countProjects(e => e.kind === 'confirmed') },
    { label: '仮予約', value: countProjects(e => e.kind === 'tentative') },
    { label: '納品済', value: countProjects(e => e.kind === 'delivered') },
    { label: '時間重複', value: countProjects(e => e.dups?.length), warn: true },
  ];

  // 月を開いたとき、今日の列が見える位置まで横スクロール
  useEffect(() => {
    const el = boardRef.current;
    if (!el || loading) return;
    const th = el.querySelector('th.asg-today');
    const lead = el.querySelector('th.asg-mem')?.offsetWidth || 0;
    el.scrollLeft = th ? Math.max(0, th.offsetLeft - lead - 8) : 0;
  }, [y, m, loading, area]);

  // ツールチップを画面からはみ出さない位置に置く
  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!tip || !el) return;
    const r = tip.rect;
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = r.left + r.width / 2 - w / 2;
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    let top = r.top - h - 8;
    if (top < 64) top = r.bottom + 8; // 上に入らなければ下に出す（ヘッダーの下）
    el.style.left = `${x}px`;
    el.style.top = `${top}px`;
  }, [tip]);

  // スクロールしたらツールチップを閉じる（位置がずれるため）
  useEffect(() => {
    if (!tip) return;
    const close = () => setTip(null);
    window.addEventListener('scroll', close, { passive: true });
    return () => window.removeEventListener('scroll', close);
  }, [tip]);

  // 詳細ダイアログは Esc キーで閉じる
  useEffect(() => {
    if (!selected) return;
    const onKey = ev => { if (ev.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const moveMonth = diff => {
    setTip(null);
    setYm(({ y, m }) => {
      const d = new Date(y, m + diff, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };
  const isThisMonth = y === now.getFullYear() && m === now.getMonth();

  const showTip = (e, ev) => { if (canHover()) setTip({ e, rect: ev.currentTarget.getBoundingClientRect() }); };
  const openDetail = e => { setTip(null); setSelected(e); };

  const memberLabel = r => (r.name === UNASSIGNED ? 'CS未割当' : r.name);

  return (
    <>
      <div className="page-title">月間アサイン表</div>
      <div className="page-sub">CS部員ごとの担当案件（確定・仮予約）</div>

      <div className="asg-toolbar">
        <div className="asg-month">
          <button className="btn btn-ghost btn-sm" onClick={() => moveMonth(-1)} aria-label="前の月"><Icon name="chevronLeft" size={18} /></button>
          <span className="asg-month-label">{y}年 {m + 1}月</span>
          <button className="btn btn-ghost btn-sm" onClick={() => moveMonth(1)} aria-label="次の月"><Icon name="chevronRight" size={18} /></button>
          {!isThisMonth && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setTip(null); setYm({ y: now.getFullYear(), m: now.getMonth() }); }}>今月</button>
          )}
        </div>
        <div className="asg-filters">
          <div className="seg" role="group" aria-label="エリア">
            {[['all', '全エリア'], ...AREAS.map(a => [a, a])].map(([k, label]) => (
              <button key={k} type="button" className={`seg-btn${area === k ? ' active' : ''}`} aria-pressed={area === k}
                onClick={() => { setTip(null); setArea(k); }}>{label}</button>
            ))}
          </div>
          <label className="asg-toggle">
            <input type="checkbox" checked={showTent} onChange={e => { setTip(null); setShowTent(e.target.checked); }} />
            仮予約を表示
          </label>
        </div>
      </div>

      <div className="asg-stats">
        {stats.map(s => (
          <div key={s.label} className={`asg-stat${s.warn && s.value ? ' warn' : ''}`}>
            <span>{s.label}</span><b>{s.value}</b>
          </div>
        ))}
      </div>

      <div className="asg-legend">
        <span><i className="lg-ok" />確定</span>
        <span><i className="lg-tent" />仮予約（候補日）</span>
        <span><i className="lg-done" />納品済</span>
        <span><i className="lg-dup" />時間重複</span>
        <span><i className="lg-sat" />土曜</span>
        <span><i className="lg-sun" />日曜・祝日</span>
        <span><i className="lg-blocked" />予定不可日</span>
      </div>

      {loading ? (
        <div className="loading">読み込み中…</div>
      ) : error ? (
        <div className="card" style={{ color: 'var(--danger)' }}>
          {error}
          <div style={{ marginTop: 10 }}><button className="btn btn-ghost btn-sm" onClick={load}>再読み込み</button></div>
        </div>
      ) : rows.length === 0 ? (
        <div className="card text-sub">表示するCS部員がいません。メンバー画面でCS部員を登録してください。</div>
      ) : (
        <div className="asg-board" ref={boardRef} onScroll={() => tip && setTip(null)}>
          <table className="asg-table">
            <thead>
              <tr>
                <th className="asg-mem" scope="col"><div className="asg-mem-in asg-corner">CS部員</div></th>
                {days.map(x => (
                  <th key={x.k} scope="col" title={x.hol || undefined}
                    className={`asg-day ${x.cls ? `asg-${x.cls}` : ''}${x.k === todayKey ? ' asg-today' : ''}`}>
                    <span className="asg-dn">{x.d}</span>
                    <span className="asg-dw">{WD[x.w]}</span>
                    {x.hol && <span className="asg-hol">{x.hol}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const mine = visible.filter(e => e.member === r.name);
                const okCount = new Set(mine.filter(e => e.kind !== 'tentative').map(e => e.p.id)).size;
                const tentCount = new Set(mine.filter(e => e.kind === 'tentative').map(e => e.p.id)).size;
                return (
                  <tr key={r.name}>
                    <th className="asg-mem" scope="row">
                      <div className="asg-mem-in">
                        <b className={r.name === UNASSIGNED ? 'asg-unassigned' : ''}>{memberLabel(r)}</b>
                        {r.area && <span className="asg-area">{r.area}</span>}
                        {r.unknown && <span className="asg-area">登録なし</span>}
                        <div className="asg-count">確定 {okCount}・仮 {tentCount}</div>
                      </div>
                    </th>
                    {days.map(x => {
                      const list = mine.filter(e => e.date === x.k)
                        .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
                      const blk = (blockedByDate[x.k] || []).find(b => r.area && b.area === r.area);
                      return (
                        <td key={x.k}
                          className={`${x.cls ? `asg-${x.cls}` : ''}${x.k === todayKey ? ' asg-today' : ''}${blk ? ' asg-blocked' : ''}`}
                          title={blk ? `予定不可${blk.time_from ? ` ${blk.time_from}〜${blk.time_to}` : ''}${blk.reason ? `：${blk.reason}` : ''}` : undefined}>
                          <div className="asg-cell">
                            {list.map((e, i) => (
                              <Chip key={`${e.p.id}-${e.cand?.id || 'c'}-${i}`} e={e}
                                onEnter={ev => showTip(e, ev)} onLeave={() => setTip(null)} onOpen={() => openDetail(e)} />
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th className="asg-mem" scope="row"><div className="asg-mem-in asg-corner">日別件数</div></th>
                {days.map(x => {
                  const v = new Set(visible.filter(e => e.date === x.k).map(e => e.p.id)).size;
                  return (
                    <td key={x.k} className={`${x.cls ? `asg-${x.cls}` : ''}${x.k === todayKey ? ' asg-today' : ''}`}>
                      <div className="asg-total">{v ? <><b>{v}</b> 件</> : '—'}</div>
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="list-hint">
        PCは案件にカーソルを合わせると概要、クリックで詳細を表示します。スマホは案件をタップしてください。表は左右にスクロールできます。
      </div>

      {tip && (
        <div className="asg-tip" ref={tipRef} role="tooltip">
          <TipBody e={tip.e} />
        </div>
      )}

      {selected && (
        <DetailDialog e={selected} onClose={() => setSelected(null)}
          onOpenProject={() => { const id = selected.p.id; setSelected(null); onNavigate('detail', id); }} />
      )}
    </>
  );
}

// ── 案件チップ（1件の予定） ────────────────────────────
function Chip({ e, onEnter, onLeave, onOpen }) {
  const k = KIND[e.kind];
  const dup = e.dups?.length > 0;
  const tag = dup ? '重複'
    : e.kind === 'tentative' ? `仮 ${e.candIndex + 1}/${e.candCount}`
    : e.dayCount > 1 ? `${e.dayIndex + 1}/${e.dayCount}日` : '';
  return (
    <button type="button" className={`asg-chip ${k.cls}${dup ? ' dup' : ''}`}
      onMouseEnter={onEnter} onMouseLeave={onLeave} onFocus={onEnter} onBlur={onLeave} onClick={onOpen}
      aria-label={`${k.label} ${e.time || '時刻未定'} ${e.p.client_name}`}>
      <span className="asg-chip-top">
        <span className="asg-chip-time">{e.time || '時刻未定'}</span>
        {tag && <span className={`asg-chip-tag${dup ? ' warn' : ''}`}>{tag}</span>}
      </span>
      <span className="asg-chip-name">{e.p.client_name}</span>
    </button>
  );
}

// ── カーソルを合わせたときの概要 ───────────────────────
function TipBody({ e }) {
  const p = e.p;
  const k = KIND[e.kind];
  return (
    <>
      <div className="asg-tip-head">
        <span className={`asg-pill ${k.cls}`}>{k.label}</span>
        <span className="asg-tip-id">{p.case_id || ''}</span>
      </div>
      <div className="asg-tip-name">{p.client_name}</div>
      <dl>
        <dt>開始</dt><dd>{fmtMD(e.date)} {e.time || '時刻未定'}</dd>
        <dt>作業</dt><dd>{p.project_type || '—'}</dd>
        <dt>方法</dt><dd>{DELIVERY_LABELS[p.delivery_method] || '—'}</dd>
        <dt>営業</dt><dd>{e.cand?.sales_rep || p.sales_rep || '—'}</dd>
        <dt>備考</dt><dd>{p.memo || 'なし'}</dd>
      </dl>
      {e.dups?.length > 0 && (
        <div className="asg-tip-warn">
          時間重複：{e.dups.map(d => `${d.p.client_name}（${d.time || '時刻未定'}）`).join('、')}
        </div>
      )}
      <div className="asg-tip-hint">クリックで詳細を表示</div>
    </>
  );
}

// ── クリック／タップで開く詳細 ─────────────────────────
function DetailDialog({ e, onClose, onOpenProject }) {
  const p = e.p;
  const k = KIND[e.kind];
  const confirmedDate = p.confirmed_date ? String(p.confirmed_date).split(' ') : [];
  return (
    <div className="asg-overlay" onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="asg-dialog" role="dialog" aria-modal="true" aria-labelledby="asg-dialog-title">
        <div className="asg-dialog-head">
          <div className="asg-dialog-id"><span className={`asg-pill ${k.cls}`}>{k.label}</span>{p.case_id || ''}</div>
          <div className="asg-dialog-title" id="asg-dialog-title">{p.client_name}</div>
          <button className="asg-dialog-x" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        <dl className="asg-dialog-body">
          <dt>日時</dt>
          <dd>
            {e.kind === 'tentative' ? (
              <div className="asg-cands">
                {e.cands.map((c, i) => (
                  <div key={c.id || i} className={`asg-cand${i === e.candIndex ? ' cur' : ''}`}>
                    <span>候補{i + 1}　{fmtRange(c.candidate_date, c.candidate_date_to)} {c.candidate_time || '時刻未定'}</span>
                    <span className="asg-cand-cs">CS：{(c.cs_members || []).join('、') || '未割当'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <span>{fmtRange(confirmedDate[0], p.confirmed_date_to)} {confirmedDate[1] || '時刻未定'}</span>
            )}
          </dd>
          <dt>作業種別</dt><dd>{p.project_type || '—'}</dd>
          <dt>訪問方法</dt><dd>{DELIVERY_LABELS[p.delivery_method] || '—'}</dd>
          <dt>営業担当</dt><dd>{e.cand?.sales_rep || p.sales_rep || '—'}</dd>
          {e.kind !== 'tentative' && (<><dt>CS担当</dt><dd>{(p.cs_members || []).join('、') || '未割当'}</dd></>)}
          <dt>備考</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{p.memo || 'なし'}</dd>
        </dl>
        {e.dups?.length > 0 && (
          <div className="asg-dialog-warn">
            {e.member === UNASSIGNED ? '' : `${e.member}さんは`}{fmtMD(e.date)}に次の予定と時間が重なっています：
            {e.dups.map(d => `${d.p.client_name}（${d.time || '時刻未定'}）`).join('、')}
          </div>
        )}
        <div className="asg-dialog-foot">
          <button className="btn btn-ghost" onClick={onClose}>閉じる</button>
          <button className="btn btn-primary" onClick={onOpenProject}>案件詳細を開く</button>
        </div>
      </div>
    </div>
  );
}
