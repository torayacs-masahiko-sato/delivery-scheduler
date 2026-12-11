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
import { DELIVERY_LABELS, DELIVERY_ICONS, MEMBER_SCHEDULE_KINDS, MEMBER_SCHEDULE_NOTE_MAX, MEMBER_SCHEDULE_LABEL_MAX, PROJECT_TYPES, MAX_CS_PER_CANDIDATE } from '../constants';
import Icon from '../components/Icon';
import { holidayName } from '../holidays';
import { buildEntries, UNASSIGNED, toKey, pad, salesText } from '../schedule';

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

const MS_KIND = Object.fromEntries(MEMBER_SCHEDULE_KINDS.map(k => [k.key, k]));
// 予定の表示名（「その他」は自由記述の項目名）
const msLabel = ms => (ms.kind === 'other' ? (ms.label || 'その他') : (MS_KIND[ms.kind]?.label || ms.kind));

const DOUBLE_TAP_MS = 350; // スマホのダブルタップと判定する間隔

export default function AssignmentPage({ onNavigate, addToast = () => {}, registerRequest = 0, onRegisterHandled = () => {} }) {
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
  // 案件以外の予定（年休・外出など）。表示中の月の分だけ読み込む
  const [msched, setMsched] = useState([]);
  const [msDialog, setMsDialog] = useState(null); // { row, date, tab } 登録ダイアログ（tab：'project'＝受注案件／'ms'＝年休など）
  const lastTapRef = useRef({ key: '', at: 0 });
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

  useEffect(() => {
    let alive = true;
    const last = new Date(y, m + 1, 0).getDate();
    api.getMemberSchedules(`${prefix}-01`, `${prefix}-${pad(last)}`)
      .then(rows => { if (alive) setMsched(rows || []); })
      .catch(err => { if (alive) { setMsched([]); addToast(`休暇・外出などの予定を読み込めませんでした：${err.message}`, 'error'); } });
    return () => { alive = false; };
  }, [prefix]); // eslint-disable-line react-hooks/exhaustive-deps

  // 「user_id|日付」→ その日の予定
  const msByKey = useMemo(() => {
    const map = {};
    msched.forEach(r => { (map[`${r.user_id}|${r.date}`] ??= []).push(r); });
    Object.values(map).forEach(list => list.sort((a, b) =>
      MEMBER_SCHEDULE_KINDS.findIndex(k => k.key === a.kind) - MEMBER_SCHEDULE_KINDS.findIndex(k => k.key === b.kind)));
    return map;
  }, [msched]);

  // 自分の行（CS部員）か、管理者なら全員の行に登録できる
  const canEditRow = r => !!r.id && (user.role === 'admin' || (user.role === 'cs' && r.id === user.id));
  // 受注案件の登録ができるのは、CS部員本人の行だけ（管理者は従来の登録画面を使う）
  const canRegisterProject = r => user.role === 'cs' && !!r.id && r.id === user.id;
  const openMsDialog = (r, date, tab) => { setTip(null); setMsDialog({ row: r, date, tab: tab || (canRegisterProject(r) ? 'project' : 'ms') }); };
  const myRow = user.role === 'cs' ? members.find(u => u.id === user.id) : null;
  // 下メニュー・ヘッダーの「＋」（CS部員）から来たときは、受注案件の登録画面を開く（CS部員の一覧を読み込んでから）。
  // 開いたら依頼を取り消す（あとで別のタブから担当表に戻ったときに、勝手に開かないように）
  useEffect(() => {
    if (!registerRequest || !myRow) return;
    openMsDialog({ id: myRow.id, name: myRow.display_name, area: myRow.area || '東京' }, todayKey, 'project');
    onRegisterHandled();
  }, [registerRequest, myRow]); // eslint-disable-line react-hooks/exhaustive-deps
  const onProjectCreated = created => {
    setProjects(ps => [created, ...ps]);
    addToast(created.status === 'confirmed' ? '受注案件を日程確定で登録しました' : '受注案件を仮予約（候補日）で登録しました', 'success');
  };
  // セルのダブルクリック（PC）／ダブルタップ（スマホ）。案件や予定のチップの上は対象外（それぞれのクリック動作を優先）
  const onCellDoubleClick = (r, date, ev) => {
    if (!canEditRow(r) || ev.target.closest('.asg-chip, .asg-ms')) return;
    openMsDialog(r, date);
  };
  const onCellPointerUp = (r, date, ev) => {
    if (ev.pointerType !== 'touch' || !canEditRow(r) || ev.target.closest('.asg-chip, .asg-ms')) return;
    const key = `${r.id}|${date}`;
    const now2 = Date.now();
    if (lastTapRef.current.key === key && now2 - lastTapRef.current.at < DOUBLE_TAP_MS) {
      lastTapRef.current = { key: '', at: 0 };
      ev.preventDefault();
      openMsDialog(r, date);
    } else {
      lastTapRef.current = { key, at: now2 };
    }
  };

  const saveMs = async (item, data) => {
    try {
      if (item) {
        const updated = await api.updateMemberSchedule(item.id, data);
        setMsched(list => list.map(x => (x.id === item.id ? updated : x)));
        addToast('予定を変更しました', 'success');
      } else {
        const created = await api.createMemberSchedule(data);
        setMsched(list => [...list, created]);
        addToast('予定を登録しました', 'success');
      }
      return true;
    } catch (err) { addToast(err.message, 'error'); return false; }
  };
  const deleteMs = async (item) => {
    try {
      await api.deleteMemberSchedule(item.id);
      setMsched(list => list.filter(x => x.id !== item.id));
      addToast('予定を削除しました', 'success');
      return true;
    } catch (err) { addToast(err.message, 'error'); return false; }
  };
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
    .map(u => ({ id: u.id, name: u.display_name, area: u.area || '東京' }));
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
          {myRow && (
            <button type="button" className="btn btn-primary btn-sm asg-reg-btn"
              onClick={() => openMsDialog({ id: myRow.id, name: myRow.display_name, area: myRow.area || '東京' }, todayKey, 'project')}>
              <Icon name="plus" size={16} strokeWidth={2.4} />受注案件を登録
            </button>
          )}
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
        <span><i className="lg-ms-off" />休み</span>
        <span><i className="lg-ms-away" />外出・出張</span>
        <span><i className="lg-ms-remote" />在宅勤務</span>
        <span><i className="lg-ms-other" />その他</span>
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
                  <tr key={r.id || r.name} className={user.role === 'cs' && r.id === user.id ? 'asg-own-row' : undefined}>
                    <th className="asg-mem" scope="row">
                      <div className="asg-mem-in">
                        <b className={r.name === UNASSIGNED ? 'asg-unassigned' : ''}>{memberLabel(r)}</b>
                        {user.role === 'cs' && r.id === user.id && <span className="asg-you">あなた</span>}
                        {r.area && <span className="asg-area">{r.area}</span>}
                        {r.unknown && <span className="asg-area">登録なし</span>}
                        <div className="asg-count">確定 {okCount}・仮 {tentCount}</div>
                      </div>
                    </th>
                    {days.map(x => {
                      const list = mine.filter(e => e.date === x.k)
                        .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
                      const blk = (blockedByDate[x.k] || []).find(b => r.area && b.area === r.area);
                      const editable = canEditRow(r);
                      const msList = r.id ? (msByKey[`${r.id}|${x.k}`] || []) : [];
                      return (
                        <td key={x.k}
                          className={`${x.cls ? `asg-${x.cls}` : ''}${x.k === todayKey ? ' asg-today' : ''}${blk ? ' asg-blocked' : ''}${editable ? ' asg-editable' : ''}`}
                          title={blk ? `予定不可${blk.time_from ? ` ${blk.time_from}〜${blk.time_to}` : ''}${blk.reason ? `：${blk.reason}` : ''}` : (editable ? 'ダブルクリックで年休・外出などを登録' : undefined)}
                          onDoubleClick={editable ? ev => onCellDoubleClick(r, x.k, ev) : undefined}
                          onPointerUp={editable ? ev => onCellPointerUp(r, x.k, ev) : undefined}>
                          <div className="asg-cell">
                            {msList.map(ms => {
                              const kd = MS_KIND[ms.kind] || { label: ms.kind, tone: 'other' };
                              const lb = msLabel(ms);
                              return (
                                <button key={ms.id} type="button" className={`asg-ms ${kd.tone}`}
                                  onClick={editable ? () => openMsDialog(r, x.k, 'ms') : undefined}
                                  title={`${lb}${ms.note ? `：${ms.note}` : ''}（登録：${ms.created_by || '—'}）`}
                                  aria-label={`${r.name}さん ${lb}${ms.note ? ` ${ms.note}` : ''}${editable ? '（押すと変更できます）' : ''}`}
                                  style={editable ? undefined : { cursor: 'default' }}>
                                  <span className="asg-ms-label">{lb}</span>
                                  {ms.note && <span className="asg-ms-note">{ms.note}</span>}
                                </button>
                              );
                            })}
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
        PCは案件にカーソルを合わせると概要、クリックで詳細を表示します。スマホは案件をタップしてください。表は左右にスクロールできます。<br />
        {user.role === 'admin'
          ? '各CS部員の行の日付欄をダブルクリック（スマホはダブルタップ）すると、年休・外出などの予定を登録できます。'
          : '自分の行の日付欄をダブルクリック（スマホはダブルタップ）すると、受注した案件や、年休・外出などの予定を登録できます。'}
      </div>

      {msDialog && (
        <CellDialog row={msDialog.row} date={msDialog.date} tab={msDialog.tab}
          onTab={t => setMsDialog(d => ({ ...d, tab: t }))}
          canProject={canRegisterProject(msDialog.row)}
          items={msByKey[`${msDialog.row.id}|${msDialog.date}`] || []}
          members={members} onCreated={onProjectCreated}
          onSave={saveMs} onDelete={deleteMs} onClose={() => setMsDialog(null)} />
      )}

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
        <dt>営業</dt><dd>{p.origin === 'cs' ? salesText(p) : (e.cand?.sales_rep || p.sales_rep || '—')}</dd>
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
          <dt>営業担当</dt><dd>{p.origin === 'cs' ? salesText(p) : (e.cand?.sales_rep || p.sales_rep || '—')}</dd>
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

// ── 日付欄をダブルクリックしたときのダイアログ ─────────────────────
// CS部員本人の行：「受注案件を登録」「年休・外出など」をタブで切り替え／管理者：年休などのみ
function CellDialog({ row, date, tab, onTab, canProject, items, members, onCreated, onSave, onDelete, onClose }) {
  useEffect(() => {
    const onKey = ev => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const showProject = canProject && tab === 'project';
  return (
    <div className="asg-overlay" onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="asg-dialog" role="dialog" aria-modal="true" aria-labelledby="ms-title">
        <div className="asg-dialog-head">
          <div className="asg-dialog-id">{row.name}さん・{row.area}</div>
          <div className="asg-dialog-title" id="ms-title">{showProject ? '受注案件を登録' : `${fmtMD(date)}の予定`}</div>
          <button className="asg-dialog-x" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        {canProject && (
          <div className="cd-tabs" role="tablist" aria-label="登録する内容">
            <button type="button" role="tab" aria-selected={tab === 'project'} className={`cd-tab${tab === 'project' ? ' on' : ''}`} onClick={() => onTab('project')}>
              <Icon name="box" size={16} />受注案件
            </button>
            <button type="button" role="tab" aria-selected={tab !== 'project'} className={`cd-tab${tab !== 'project' ? ' on' : ''}`} onClick={() => onTab('ms')}>
              <Icon name="calendar" size={16} />年休・外出など{items.length > 0 && <span className="cd-tab-count num">{items.length}</span>}
            </button>
          </div>
        )}
        {showProject
          ? <CsProjectForm row={row} date={date} members={members} onCreated={p => { onCreated(p); onClose(); }} onCancel={onClose} />
          : <MemberSchedulePanel row={row} date={date} items={items} onSave={onSave} onDelete={onDelete} onClose={onClose} />}
      </div>
    </div>
  );
}

// ── CS部員が受注した案件の登録フォーム ──────────────────────────
// 日程は「仮予約（候補日1〜3件）」か「日程確定（1件）」。CS担当は本人が最初から入っている
const emptySlot = (date, me) => ({ date, time: '', cs: [me] });
function CsProjectForm({ row, date, members, onCreated, onCancel }) {
  const [form, setForm] = useState({ client_name: '', project_type: [], delivery_method: 'onsite', memo: '' });
  const [mode, setMode] = useState('tentative');
  const [slots, setSlots] = useState([emptySlot(date, row.name)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const csNames = members.map(m => m.display_name);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setSlot = (i, patch) => setSlots(list => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const toggleType = t => set('project_type', form.project_type.includes(t) ? form.project_type.filter(x => x !== t) : [...form.project_type, t]);
  const toggleCs = (i, n) => setSlots(list => list.map((s, j) => {
    if (j !== i) return s;
    if (s.cs.includes(n)) return { ...s, cs: s.cs.filter(x => x !== n) };
    return s.cs.length >= MAX_CS_PER_CANDIDATE ? s : { ...s, cs: [...s.cs, n] };
  }));
  const shown = mode === 'confirmed' ? slots.slice(0, 1) : slots;

  const submit = async ev => {
    ev.preventDefault();
    if (busy) return;
    // 画面側でも先にチェック（サーバー側でも同じ内容を確認している）
    if (!form.client_name.trim()) return setError('顧客名を入力してください');
    if (!form.project_type.length) return setError('案件内容を1つ以上選んでください');
    if (!form.memo.trim()) return setError('備考を入力してください');
    for (let i = 0; i < shown.length; i++) {
      const label = mode === 'confirmed' ? '確定日' : `第${i + 1}候補`;
      if (!shown[i].date) return setError(`${label}の日付を入力してください`);
      if (!shown[i].cs.length) return setError(`${label}のCS担当者を1名以上選んでください`);
    }
    setError(''); setBusy(true);
    const toSlot = s => ({ date: s.date, time: s.time, cs_members: s.cs });
    try {
      const created = await api.createCsProject({
        client_name: form.client_name.trim(), project_type: form.project_type.join('・'),
        delivery_method: form.delivery_method, memo: form.memo.trim(), mode,
        ...(mode === 'confirmed' ? { confirmed: toSlot(shown[0]) } : { candidates: shown.map(toSlot) }),
      });
      onCreated(created);
    } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <form className="ms-body cp-form" onSubmit={submit} noValidate>
      <div className="form-group">
        <label htmlFor="cp-client">顧客名 <span className="req">必須</span></label>
        <input id="cp-client" value={form.client_name} onChange={e => set('client_name', e.target.value)} placeholder="株式会社〇〇" maxLength={100} />
      </div>
      <fieldset className="np-fieldset">
        <legend>案件内容 <span className="req">必須</span><span className="np-note">複数選択できます</span></legend>
        <div className="cp-chips">
          {PROJECT_TYPES.map(t => (
            <label key={t} className={`cp-chip${form.project_type.includes(t) ? ' on' : ''}`}>
              <input type="checkbox" checked={form.project_type.includes(t)} onChange={() => toggleType(t)} />{t}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="np-fieldset">
        <legend>納品方法 <span className="req">必須</span></legend>
        <div className="np-choice-2">
          {['remote', 'onsite'].map(v => (
            <label key={v} className={`np-choice${form.delivery_method === v ? ' on' : ''}`} style={{ minHeight: 46 }}>
              <input type="radio" name="cp-dm" checked={form.delivery_method === v} onChange={() => set('delivery_method', v)} />
              <Icon name={DELIVERY_ICONS[v]} size={17} />{DELIVERY_LABELS[v]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="form-group">
        <label htmlFor="cp-memo" style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>備考 <span className="req">必須</span></span><span className="num">{form.memo.length} / 50</span>
        </label>
        <input id="cp-memo" value={form.memo} maxLength={50} onChange={e => set('memo', e.target.value)} placeholder="案件の概要を簡潔に（50文字以内）" />
      </div>

      <fieldset className="np-fieldset">
        <legend>日程 <span className="req">必須</span></legend>
        <div className="seg cp-mode" role="group" aria-label="日程の種類">
          <button type="button" className={`seg-btn${mode === 'tentative' ? ' active' : ''}`} aria-pressed={mode === 'tentative'} onClick={() => setMode('tentative')}>仮予約（候補日）</button>
          <button type="button" className={`seg-btn${mode === 'confirmed' ? ' active' : ''}`} aria-pressed={mode === 'confirmed'} onClick={() => setMode('confirmed')}>日程確定</button>
        </div>
        <p className="np-help" style={{ margin: '8px 0 10px' }}>
          {mode === 'tentative'
            ? '候補日を1〜3件入れます。お客様と決まったら、案件詳細の候補日から「確定」してください。'
            : '日程が決まっている場合はこちら。登録と同時に「日程確定」になります。'}
        </p>
        {shown.map((sl, i) => (
          <div key={i} className="cp-slot">
            <div className="cp-slot-head">
              <b>{mode === 'confirmed' ? '確定日' : `第${i + 1}候補`}</b>
              {mode === 'tentative' && slots.length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSlots(list => list.filter((_, j) => j !== i))}>削除</button>
              )}
            </div>
            <div className="cp-slot-row">
              <label className="cp-slot-field">日付<input type="date" value={sl.date} onChange={e => setSlot(i, { date: e.target.value })} /></label>
              <label className="cp-slot-field">開始時刻（任意）<input type="time" value={sl.time} onChange={e => setSlot(i, { time: e.target.value })} /></label>
            </div>
            <div className="cp-cs" role="group" aria-label={`CS担当（最大${MAX_CS_PER_CANDIDATE}名）`}>
              <span className="cp-cs-label">CS担当</span>
              {csNames.map(n => (
                <button key={n} type="button" className={`cp-cs-btn${sl.cs.includes(n) ? ' on' : ''}`} aria-pressed={sl.cs.includes(n)} onClick={() => toggleCs(i, n)}>
                  {sl.cs.includes(n) && <Icon name="check" size={13} strokeWidth={3} />}{n}
                </button>
              ))}
            </div>
          </div>
        ))}
        {mode === 'tentative' && slots.length < 3 && (
          <button type="button" className="np-add-url" onClick={() => setSlots(list => [...list, emptySlot('', row.name)])}>
            <Icon name="plus" size={16} />候補日を追加（最大3件）
          </button>
        )}
      </fieldset>

      {error && <p className="cp-error" role="alert">{error}</p>}
      <div className="asg-dialog-foot" style={{ padding: '6px 0 0' }}>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>閉じる</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? '登録中…' : mode === 'confirmed' ? '日程確定で登録' : '仮予約で登録'}
        </button>
      </div>
    </form>
  );
}

// ── 案件以外の予定（年休・外出など）：その日の一覧と、追加・変更・削除 ──────
function MemberSchedulePanel({ row, date, items, onSave, onDelete, onClose }) {
  const [editing, setEditing] = useState(null);     // 変更中の予定（null＝新規追加）
  const [kind, setKind] = useState('');
  const [label, setLabel] = useState('');           // 「その他」の項目名
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  // 同じ種類は1日1件（「その他」は項目名が違えば複数可なので、使用済みにしない）
  const usedKinds = new Set(items.filter(i => i.id !== editing?.id && i.kind !== 'other').map(i => i.kind));
  const full = !editing && items.length >= 3; // サーバー側の上限（1日3件）と同じ

  const startEdit = it => { setEditing(it); setKind(it.kind); setLabel(it.label || ''); setNote(it.note || ''); setConfirmDel(null); };
  const reset = () => { setEditing(null); setKind(''); setLabel(''); setNote(''); };
  const needLabel = kind === 'other' && !label.trim();

  const submit = async ev => {
    ev.preventDefault();
    if (!kind || needLabel || busy) return;
    setBusy(true);
    const ok = await onSave(editing, { user_id: row.id, date, kind, label: kind === 'other' ? label.trim() : '', note: note.trim() });
    setBusy(false);
    if (ok) reset();
  };
  const remove = async it => {
    setBusy(true);
    const ok = await onDelete(it);
    setBusy(false);
    if (ok) { setConfirmDel(null); if (editing?.id === it.id) reset(); }
  };

  return (
    <div className="ms-body">
      {items.length > 0 && (
        <ul className="ms-list" aria-label="登録済みの予定">
          {items.map(it => {
            const kd = MS_KIND[it.kind] || { label: it.kind, tone: 'other' };
            return (
              <li key={it.id} className={`ms-item${editing?.id === it.id ? ' editing' : ''}`}>
                <span className={`asg-ms ${kd.tone} static`}><span className="asg-ms-label">{msLabel(it)}</span></span>
                <span className="ms-item-text">
                  {it.note || <span className="ms-muted">メモなし</span>}
                  <span className="ms-muted ms-by">登録：{it.created_by || '—'}</span>
                </span>
                {confirmDel === it.id ? (
                  <span className="ms-item-actions">
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(it)} disabled={busy}>削除する</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDel(null)} disabled={busy}>やめる</button>
                  </span>
                ) : (
                  <span className="ms-item-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEdit(it)} disabled={busy}>変更</button>
                    <button type="button" className="btn btn-ghost btn-sm ms-del" onClick={() => setConfirmDel(it.id)} disabled={busy}>削除</button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {full ? (
        <p className="ms-muted" style={{ margin: '4px 0 0' }}>1日に登録できる予定は3件までです。変更するか、削除してから追加してください。</p>
      ) : (
        <form onSubmit={submit} className="ms-form">
          <fieldset className="ms-kinds">
            <legend>{editing ? '予定を変更' : '予定を追加'}</legend>
            <div className="ms-kind-grid">
              {MEMBER_SCHEDULE_KINDS.map(k => {
                const used = usedKinds.has(k.key);
                return (
                  <label key={k.key} className={`ms-kind ${k.tone}${kind === k.key ? ' on' : ''}${used ? ' used' : ''}`}>
                    <input type="radio" name="ms-kind" value={k.key} checked={kind === k.key} disabled={used}
                      onChange={() => setKind(k.key)} />
                    {k.key === 'other' ? 'その他（自由記述）' : k.label}
                    {used && <span className="ms-used">登録済</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
          {kind === 'other' && (
            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="ms-note-label" htmlFor="ms-label">
                <span>項目名 <span className="req">必須</span></span><span className="num">{label.length} / {MEMBER_SCHEDULE_LABEL_MAX}</span>
              </label>
              <input id="ms-label" value={label} maxLength={MEMBER_SCHEDULE_LABEL_MAX} onChange={e => setLabel(e.target.value)}
                placeholder="例：研修、健康診断、棚卸" autoFocus />
            </div>
          )}
          <label className="ms-note-label" htmlFor="ms-note">
            メモ（任意）<span className="num">{note.length} / {MEMBER_SCHEDULE_NOTE_MAX}</span>
          </label>
          <input id="ms-note" value={note} maxLength={MEMBER_SCHEDULE_NOTE_MAX} onChange={e => setNote(e.target.value)}
            placeholder="外出先・時間帯など（例：品川 13時〜）" />
          <div className="asg-dialog-foot" style={{ padding: '14px 0 0' }}>
            {editing
              ? <button type="button" className="btn btn-ghost" onClick={reset} disabled={busy}>変更をやめる</button>
              : <button type="button" className="btn btn-ghost" onClick={onClose}>閉じる</button>}
            <button type="submit" className="btn btn-primary" disabled={!kind || needLabel || busy}>
              {busy ? '保存中…' : editing ? '変更を保存' : '登録する'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
