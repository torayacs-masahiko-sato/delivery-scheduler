import { useState, useEffect } from 'react';
import { api } from '../api';
import { useAuth } from '../hooks/useAuth';
import { StatusBadge, formatDate, formatDateRange, relativeTime } from '../components/StatusBadge';
import StaffPicker from '../components/StaffPicker';
import { AutoCancelLine, fmtYmd, leftText } from '../components/AutoCancelInfo';
import Icon from '../components/Icon';
import { DELIVERY_LABELS, DELIVERY_ICONS } from '../constants';
import { buildEntries, UNASSIGNED, todayKey } from '../schedule';

const AREAS = ['東京', '大阪'];
const WD = ['日', '月', '火', '水', '木', '金', '土'];

// 状態の切り替え（件数つき）。色は状態ごとに固定：候補日待ち＝黄、仮スケ＝青、確定＝緑、キャンセル＝赤
const STATUS_FILTERS = [
  { key: 'pending',   label: '候補日待ち', color: 'var(--warning)' },
  { key: 'scheduled', label: '仮スケ済',   color: 'var(--accent-lt)' },
  { key: 'confirmed', label: '確定',       color: 'var(--success-lt)' },
  { key: 'cancelled', label: 'キャンセル', color: 'var(--danger-lt)' },
];

// 削除機能を許可するステータス（管理者のみ）
const DELETABLE_STATUSES = ['confirmed', 'cancelled'];

export default function DashboardPage({ onNavigate }) {
  const { user } = useAuth();
  // デフォルトは「候補日待ち」（営業・管理者共通）
  const [statusFilter, setStatusFilter] = useState('pending');
  // 管理者用：表示対象メンバー（'all' または 営業の display_name）
  const [memberFilter, setMemberFilter] = useState('all');
  // 管理者用：表示対象CS部員（'all' または CS部員の display_name）
  const [csFilter, setCsFilter] = useState('all');
  // 管理者用：エリアフィルター（デフォルトは自分のエリアのみ）
  const [areaFilter, setAreaFilter] = useState(user.area || '東京');
  const [salesUsers, setSalesUsers] = useState([]);
  const [csMembers, setCsMembers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showSalesPicker, setShowSalesPicker] = useState(false);
  const [showCsPicker, setShowCsPicker] = useState(false);

  // 選択削除モード
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [deleting, setDeleting] = useState(false);

  const load = () => {
    const calls = [api.getProjects(), Promise.resolve(null)]; // 件数はホーム側で数えるため /stats は使わない
    if (user.role === 'admin') calls.push(api.getUsers(), api.getCsMembers());
    return Promise.all(calls).then(([p, s, u, cs]) => {
      setProjects(p);
      if (u) setSalesUsers(u);
      if (cs) setCsMembers(cs);
    }).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  // ステータス切り替え時は選択モードをリセット
  useEffect(() => {
    setSelectMode(false);
    setSelectedIds([]);
  }, [statusFilter]);

  // display_name → area のマップ（管理者がエリア絞り込みに使用）
  const areaByName = {};
  salesUsers.forEach(u => { areaByName[u.display_name] = u.area || '東京'; });

  // 状態以外の絞り込み（エリア・営業・CS）。状態ボタンの件数もこの条件で数える
  const matchScope = p => {
    if (user.role === 'sales') return (p.sales_rep === user.name || p.requested_by === user.name);

    // 管理者：CS部員個別指定があれば対象案件を絞り込み（案件レベル・候補日レベルどちらのCS割当も対象）
    if (csFilter !== 'all') {
      const projectCs = p.cs_members || [];
      const candidateCs = (p.candidates || []).flatMap(c => c.cs_members || []);
      if (!projectCs.includes(csFilter) && !candidateCs.includes(csFilter)) return false;
    }

    // 管理者：メンバー個別指定があれば最優先
    if (memberFilter !== 'all') return p.sales_rep === memberFilter;

    // 管理者：エリアフィルター（'all'なら全エリア）
    if (areaFilter === 'all') return true;
    return (areaByName[p.sales_rep] || '東京') === areaFilter;
  };
  const scoped = projects.filter(matchScope);
  const filtered = scoped.filter(p => p.status === statusFilter);
  const countOf = key => scoped.filter(p => p.status === key).length;
  const actions = buildActions(user, scoped, projects);

  const visibleSalesUsers = user.role === 'admin' && areaFilter !== 'all'
    ? salesUsers.filter(u => (u.area || '東京') === areaFilter)
    : salesUsers;

  const pageSubText = user.role === 'sales'
    ? `${user.name}の案件`
    : [
        memberFilter !== 'all' ? `${memberFilter}の案件` : (areaFilter === 'all' ? '全エリアの案件' : `${areaFilter}エリアの案件`),
        csFilter !== 'all' ? `（CS：${csFilter}）` : '',
      ].join('');

  const canDelete = (user.role === 'admin' || user.role === 'sales') && DELETABLE_STATUSES.includes(statusFilter);

  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };
  const selectAll = () => setSelectedIds(filtered.map(p => p.id));
  const clearSelection = () => setSelectedIds([]);

  const handleBulkDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    if (!confirm(`選択した${selectedIds.length}件の案件を削除しますか？\nこの操作は取り消せません。`)) return;
    setDeleting(true);
    try {
      await api.bulkDeleteProjects(selectedIds, user.login_id);
      setSelectedIds([]);
      setSelectMode(false);
      await load();
    } catch (err) {
      alert(err.message);
    } finally { setDeleting(false); }
  };

  const handleDeleteAllInStatus = async () => {
    const label = STATUS_FILTERS.find(f => f.key === statusFilter)?.label || statusFilter;
    const count = filtered.length;
    if (count === 0) return;
    const scopeText = user.role === 'sales' ? '自分が担当する' : '現在の絞り込み条件（メンバー・エリア）に一致する';
    if (!confirm(`「${label}」の案件を全て削除しますか？（${count}件）\n※${scopeText}案件が全て対象です。\nこの操作は取り消せません。`)) return;
    setDeleting(true);
    try {
      // 現在のフィルタ条件に一致するIDのみ削除（表示中のものだけ安全に削除）
      const idsToDelete = filtered.map(p => p.id);
      await api.bulkDeleteProjects(idsToDelete, user.login_id);
      setSelectedIds([]);
      setSelectMode(false);
      await load();
    } catch (err) {
      alert(err.message);
    } finally { setDeleting(false); }
  };

  return (
    <>
      <ActionPanel user={user} actions={actions} scopeText={pageSubText} loading={loading} onNavigate={onNavigate} />

      {/* 管理者専用：エリア・営業・CS部員で絞り込み */}
      {user.role === 'admin' && (
        <div className="home-filters">
          <div className="seg" role="group" aria-label="エリア">
            {[...AREAS, 'all'].map(a => (
              <button key={a} type="button" className={`seg-btn${areaFilter === a ? ' active' : ''}`}
                aria-pressed={areaFilter === a} onClick={() => { setAreaFilter(a); setMemberFilter('all'); }}>
                {a === 'all' ? '全エリア' : a}
              </button>
            ))}
          </div>
          <div className="home-pickers">
            <button type="button" className={`picker-trigger compact${memberFilter === 'all' ? ' empty' : ''}`} onClick={() => setShowSalesPicker(true)}>
              <Icon name="user" size={16} />
              <span className="picker-trigger-text">{memberFilter !== 'all' ? memberFilter : '営業：全員'}</span>
              <Icon name="chevronDown" size={16} className="picker-trigger-arrow" />
            </button>
            <button type="button" className={`picker-trigger compact${csFilter === 'all' ? ' empty' : ''}`} onClick={() => setShowCsPicker(true)}>
              <Icon name="wrench" size={16} />
              <span className="picker-trigger-text">{csFilter !== 'all' ? csFilter : 'CS：全員'}</span>
              <Icon name="chevronDown" size={16} className="picker-trigger-arrow" />
            </button>
            {(memberFilter !== 'all' || csFilter !== 'all') && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMemberFilter('all'); setCsFilter('all'); }}>クリア</button>
            )}
          </div>
          {showSalesPicker && (
            <StaffPicker title="営業メンバーで絞り込み" members={visibleSalesUsers}
              value={memberFilter !== 'all' ? [memberFilter] : []}
              onChange={(names) => setMemberFilter(names[0] || 'all')}
              onClose={() => setShowSalesPicker(false)} multi={false} />
          )}
          {showCsPicker && (
            <StaffPicker title="CS部員で絞り込み" members={csMembers}
              value={csFilter !== 'all' ? [csFilter] : []}
              onChange={(names) => setCsFilter(names[0] || 'all')}
              onClose={() => setShowCsPicker(false)} multi={false} />
          )}
        </div>
      )}

      {/* 状態の切り替え（件数つき）。件数カードと絞り込みを1つにまとめた */}
      <nav className="status-tabs" aria-label="状態で絞り込み">
        {STATUS_FILTERS.map(f => (
          <button key={f.key} type="button" className={`status-tab${statusFilter === f.key ? ' active' : ''}`}
            aria-pressed={statusFilter === f.key} onClick={() => setStatusFilter(f.key)}
            style={{ '--tab-color': f.color }}>
            <b className="num">{loading ? '—' : countOf(f.key)}</b>
            <span>{f.label}</span>
          </button>
        ))}
      </nav>

      {/* 削除操作バー（確定済み・キャンセルタブでのみ表示。営業は自分の案件のみ削除可能） */}
      {canDelete && filtered.length > 0 && (
        <div className="delete-bar">
          {user.role === 'sales' && (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)' }}>
              ご自身が担当する案件のみ削除できます
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {!selectMode ? (
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelectMode(true)}>
                <Icon name="check" size={16} />選んで削除
              </button>
              <button className="btn btn-danger btn-sm" onClick={handleDeleteAllInStatus} disabled={deleting}>
                {deleting ? '削除中...' : `表示中を一括削除（${filtered.length}件）`}
              </button>
            </>
          ) : (
            <>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-sub)' }}>
                {selectedIds.length}件を選択中
              </span>
              <button className="btn btn-ghost btn-sm" onClick={selectAll}>全て選択</button>
              <button className="btn btn-ghost btn-sm" onClick={clearSelection}>選択解除</button>
              <button className="btn btn-danger btn-sm" onClick={handleBulkDeleteSelected}
                disabled={deleting || selectedIds.length === 0}>
                {deleting ? '削除中...' : `選択した${selectedIds.length}件を削除`}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => { setSelectMode(false); setSelectedIds([]); }}>
                キャンセル
              </button>
            </>
          )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="empty-state">読み込み中…</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
            <path d="M20 7H4a2 2 0 00-2 2v9a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2z"/>
            <path d="M16 3H8a2 2 0 00-2 2v2h12V5a2 2 0 00-2-2z"/>
          </svg>
          <div>{STATUS_FILTERS.find(f => f.key === statusFilter)?.label}の案件はありません</div>
        </div>
      ) : (
        filtered.map(project => (
          <ProjectCard
            key={project.id}
            project={project}
            onNavigate={onNavigate}
            selectMode={selectMode}
            selected={selectedIds.includes(project.id)}
            onToggleSelect={() => toggleSelect(project.id)}
          />
        ))
      )}
    </>
  );
}

function ProjectCard({ project, onNavigate, selectMode, selected, onToggleSelect }) {
  const hasCandidates = project.candidates?.length > 0;
  const hasConfirmed  = !!project.confirmed_date && (project.status === 'confirmed' || project.status === 'delivered');
  const isCancelled = project.status === 'cancelled';

  const handleClick = () => {
    if (selectMode) onToggleSelect();
    else onNavigate('detail', project.id);
  };

  return (
    <button type="button" className={`card project-card${selectMode && selected ? ' selected' : ''}`} onClick={handleClick}
      aria-pressed={selectMode ? selected : undefined}>
      <div className="pc-top">
        <span className="pc-id num">{project.case_id || ''}</span>
        {selectMode
          ? <span className={`pc-check${selected ? ' on' : ''}`} aria-hidden="true">{selected && <Icon name="check" size={14} strokeWidth={3} />}</span>
          : <StatusBadge status={project.status} />}
      </div>
      <div className="pc-client">{project.client_name}</div>
      <div className="pc-meta">
        <span>{project.project_type || '—'}</span>
        <span><Icon name={DELIVERY_ICONS[project.delivery_method] || 'car'} size={14} />{DELIVERY_LABELS[project.delivery_method] || '—'}</span>
        {project.origin === 'cs'
          ? <span className="cs-origin"><Icon name="wrench" size={12} />CS受注・{project.sales_rep}</span>
          : <span><Icon name="user" size={14} />{project.sales_rep}</span>}
        <span className="pc-time">{relativeTime(project.updated_at)}</span>
      </div>

      {isCancelled && <div className="pc-foot danger">理由：{project.cancel_reason || '—'}</div>}

      {hasConfirmed && (
        <div className="pc-foot ok">
          <Icon name="check" size={16} strokeWidth={2.4} />
          <span>確定 <b className="num">{formatDateRange(project.confirmed_date, project.confirmed_date_to)}</b></span>
        </div>
      )}

      {hasCandidates && !hasConfirmed && !isCancelled && (
        <div className="pc-foot">
          <div className="pc-cands">
            {project.candidates.map((c, i) => (
              <span key={c.id} className="pc-cand num">
                <span className="pc-cand-no">{i + 1}</span>{fmtYmd(c.candidate_date)}{c.candidate_time ? ` ${c.candidate_time}` : ''}
              </span>
            ))}
          </div>
          {project.status === 'scheduled' && <AutoCancelLine ac={project.auto_cancel} style={{ marginTop: 6 }} />}
        </div>
      )}

      {!hasCandidates && !hasConfirmed && !isCancelled && (
        <div className="pc-foot warn"><Icon name="calendar" size={16} />候補日の設定待ち（希望 {project.candidate_days || 1}日分）</div>
      )}
    </button>
  );
}

// ── 要対応：役割ごとに「今やること」を並べる ─────────────────
// 管理者：候補日の設定・自動キャンセルが近い案件・CS部員の時間重複
// 営業：お客様への候補日提示と確定日の連絡（仮スケ設定済）
// CS部員：今日から7日間の担当予定
function buildActions(user, scoped, all) {
  const list = [];
  const daysSince = d => Math.max(0, Math.floor((Date.now() - new Date(d)) / 86400000));
  if (user.role === 'admin') {
    scoped.filter(p => p.status === 'pending').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .forEach(p => list.push({ key: `p${p.id}`, tone: 'warn', icon: 'calendar', title: '候補日を設定する',
        sub: `${p.client_name}・依頼から${daysSince(p.created_at || p.updated_at)}日`, to: ['detail', p.id] }));
    scoped.filter(p => p.status === 'scheduled' && p.auto_cancel?.enabled && p.auto_cancel.business_days_left <= 5)
      .sort((a, b) => a.auto_cancel.business_days_left - b.auto_cancel.business_days_left)
      .forEach(p => list.push({ key: `s${p.id}`, tone: 'accent', icon: 'clock', title: '日程確定を催促する',
        sub: `${p.client_name}・自動キャンセル ${fmtYmd(p.auto_cancel.deadline)}（${leftText(p.auto_cancel.business_days_left)}）`, to: ['detail', p.id] }));
    // 時間重複は、エリア等の絞り込みに関係なく全案件で判定（見落とし防止）
    const today = todayKey();
    const seen = new Set();
    buildEntries(all).filter(e => e.dups?.length && e.member !== UNASSIGNED && e.date >= today && e.kind !== 'delivered')
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach(e => {
        const k = `${e.member}|${e.date}`;
        if (seen.has(k)) return; seen.add(k);
        const d = new Date(`${e.date}T00:00:00`);
        list.push({ key: `d${k}`, tone: 'danger', icon: 'alert', title: '時間の重複を確認する',
          sub: `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）${e.member}さん・${[e.p, ...e.dups.map(x => x.p)].map(p => p.client_name).filter((v, i, arr) => arr.indexOf(v) === i).join('／')}`, to: ['assign'] });
      });
  } else if (user.role === 'sales') {
    scoped.filter(p => p.status === 'scheduled')
      .sort((a, b) => (a.auto_cancel?.business_days_left ?? 99) - (b.auto_cancel?.business_days_left ?? 99))
      .forEach(p => list.push({ key: `s${p.id}`, tone: 'accent', icon: 'clock', title: 'お客様と日程を決めて連絡する',
        sub: `${p.client_name}${p.auto_cancel?.enabled ? `・自動キャンセル ${fmtYmd(p.auto_cancel.deadline)}` : ''}`, to: ['detail', p.id] }));
  } else {
    // CS部員：自分が受注した案件で、日程がまだ仮予約のもの（候補日から確定する）
    all.filter(p => p.origin === 'cs' && p.owner_user_id === user.id && p.status === 'scheduled')
      .forEach(p => list.push({ key: `o${p.id}`, tone: 'warn', icon: 'clock', title: '受注案件の日程を確定する',
        sub: `${p.client_name}・候補日${(p.candidates || []).length}件`, to: ['detail', p.id] }));
    const today = todayKey();
    const end = new Date(); end.setDate(end.getDate() + 7);
    const endKey = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    buildEntries(all).filter(e => e.member === user.name && e.kind === 'confirmed' && e.date >= today && e.date <= endKey)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      .forEach(e => {
        const d = new Date(`${e.date}T00:00:00`);
        list.push({ key: `c${e.p.id}${e.date}`, tone: 'ok', icon: 'calendar', title: `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）${e.time || '時刻未定'}`,
          sub: `${e.p.client_name}・${e.p.project_type || ''}`, to: ['detail', e.p.id] });
      });
  }
  return list;
}

function ActionPanel({ user, actions, scopeText, loading, onNavigate }) {
  const [expanded, setExpanded] = useState(false);
  const now = new Date();
  const isCs = user.role === 'cs';
  const shown = expanded ? actions : actions.slice(0, 4);
  return (
    <section className="home-head" aria-labelledby="home-title">
      <p className="home-date num">{now.getMonth() + 1}月{now.getDate()}日（{WD[now.getDay()]}）・{scopeText}</p>
      <h1 id="home-title" className="home-title">
        {isCs ? '要対応・今後7日の担当' : '要対応'} <span className="num" style={{ color: actions.length ? (isCs ? 'var(--success-lt)' : 'var(--warning)') : 'var(--text-sub)' }}>{loading ? '—' : actions.length}</span> 件
      </h1>
      {!loading && (actions.length === 0 ? (
        <div className="action-empty"><Icon name="check" size={18} strokeWidth={2.4} />{isCs ? '今後7日の担当予定はありません' : '今すぐ対応が必要な案件はありません'}</div>
      ) : (
        <div className="action-list">
          {shown.map(a => (
            <button key={a.key} type="button" className="action-item" onClick={() => onNavigate(...a.to)}>
              <span className={`action-icon ${a.tone}`}><Icon name={a.icon} size={18} /></span>
              <span className="action-text"><b>{a.title}</b><span>{a.sub}</span></span>
              <Icon name="chevronRight" size={16} className="action-chev" />
            </button>
          ))}
          {actions.length > 4 && (
            <button type="button" className="action-more" onClick={() => setExpanded(x => !x)}>
              {expanded ? '閉じる' : `ほか ${actions.length - 4} 件を表示`}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
