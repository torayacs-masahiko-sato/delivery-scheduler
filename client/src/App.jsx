import { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { useToast, ToastContainer } from './hooks/useToast';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import NewProjectPage from './pages/NewProjectPage';
import DetailPage from './pages/DetailPage';
import CalendarPage from './pages/CalendarPage';
import AdminUsersPage from './pages/AdminUsersPage';
import ListPage from './pages/ListPage';
import AssignmentPage from './pages/AssignmentPage';
import SecurityModal from './components/SecurityModal';

import Icon from './components/Icon';

// ── 右上のアカウントメニュー ─────────────────────────────
// 下のメニューを5つに収めるため、使用頻度の低い「メンバー」「テーマ切替」「セキュリティ設定」「ログアウト」をここにまとめる
function AccountMenu({ user, onMembers, onSecurity, onLogout, membersActive }) {
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const isLight = theme === 'light';
  const roleLabel = { admin: '管理者', sales: '営業', cs: 'CS部員' }[user.role] || '';
  const pick = fn => () => { setOpen(false); fn(); };
  return (
    <div className="acct" ref={ref}>
      <button type="button" className={`acct-btn${membersActive ? ' active' : ''}`} onClick={() => setOpen(o => !o)}
        aria-haspopup="menu" aria-expanded={open} aria-label={`${user.name}さんのメニュー`}>
        {(user.name || '?').slice(0, 1)}
      </button>
      {open && (
        <div className="acct-menu" role="menu">
          <div className="acct-head">
            <div className="acct-name">{user.name}</div>
            <div className="acct-role">{roleLabel}{user.area ? `・${user.area}` : ''}</div>
          </div>
          {user.role === 'admin' && (
            <button type="button" role="menuitem" className="acct-item" onClick={pick(onMembers)}><Icon name="users" />メンバー管理</button>
          )}
          <button type="button" role="menuitem" className="acct-item" onClick={pick(toggleTheme)}>
            <Icon name={isLight ? 'moon' : 'sun'} />{isLight ? 'ダークモードにする' : 'ライトモードにする'}
          </button>
          <button type="button" role="menuitem" className="acct-item" onClick={pick(onSecurity)}><Icon name="lock" />セキュリティ設定</button>
          <button type="button" role="menuitem" className="acct-item danger" onClick={pick(onLogout)}><Icon name="logout" />ログアウト</button>
        </div>
      )}
    </div>
  );
}

// ── スプラッシュ（起動準備中）────────────────────────────────
function SplashScreen() {
  const [dots, setDots] = useState('');
  useEffect(() => {
    const t = setInterval(() => setDots(d => d.length >= 3 ? '' : d + '.'), 600);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{
      position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 24,
      background: 'var(--navy, #0f1623)',
    }}>
      <div style={{ color: '#60a5fa' }}><Icon name="box" size={52} strokeWidth={1.6} /></div>
      <div style={{ fontWeight: 700, fontSize: '1.25rem', color: '#fff', letterSpacing: '0.02em' }}>
        納品スケジューラー
      </div>
      {/* スピナー */}
      <div style={{
        width: 36, height: 36, borderRadius: '50%',
        border: '3px solid rgba(59,130,246,0.2)',
        borderTopColor: '#3b82f6',
        animation: 'spin 0.9s linear infinite',
      }} />
      <div style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.5)' }}>
        起動準備中{dots}
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// ── サーバー疎通確認 ─────────────────────────────────────────
async function pingServer(retries = 60, intervalMs = 2000) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
      if (res.ok) return true;
    } catch { /* サーバー未起動 */ }
    await new Promise(r => setTimeout(r, intervalMs));
  }
  return false;
}

function AppInner() {
  const { user, logout } = useAuth();
  const { toasts, addToast } = useToast();
  const [page, setPage] = useState('dashboard');
  // CS部員が「＋」を押した回数。担当表がこの値の変化を見て、受注案件の登録画面を開く
  const [csRegisterReq, setCsRegisterReq] = useState(0);
  // 詳細画面の「戻る」で元の画面（ホーム・案件一覧・カレンダー）に戻るため、開く前の画面を覚えておく
  const [returnTo, setReturnTo] = useState('dashboard');
  const [detailId, setDetailId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showSecurity, setShowSecurity] = useState(false);
  const [serverReady, setServerReady] = useState(null); // null=確認中, true=OK, false=失敗

  // 起動時にサーバーが応答するまでスプラッシュを表示
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // まず即時試行、応答があればすぐ表示
      try {
        const res = await fetch('/api/health', { signal: AbortSignal.timeout(2000) });
        if (!cancelled && res.ok) { setServerReady(true); return; }
      } catch { /* スリープ中 */ }
      // スリープ中 → スプラッシュを出してリトライ
      if (!cancelled) setServerReady(false);
      const ok = await pingServer();
      if (!cancelled) setServerReady(ok ? true : false);
    })();
    return () => { cancelled = true; };
  }, []);

  // メール内リンク（?p=案件ID）を検知し、ログイン後に自動でその案件を開けるよう保存
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pendingId = params.get('p');
    if (pendingId) {
      sessionStorage.setItem('ds_pending_detail', pendingId);
      // URLをきれいにする（再読み込み時に誤って再検知しないように）
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  // ログイン済みになったタイミングで、保留中の案件詳細へ自動遷移
  useEffect(() => {
    if (!user) return;
    const pendingId = sessionStorage.getItem('ds_pending_detail');
    if (pendingId) {
      setPage('detail');
      setDetailId(pendingId);
      sessionStorage.removeItem('ds_pending_detail');
    }
  }, [user]);

  // 初回確認中（null）はごく短時間なので空表示
  if (serverReady === null) return null;
  // サーバー未応答 → スプラッシュ継続
  if (serverReady === false) return <SplashScreen />;

  if (!user) return <LoginPage />;

  const navigate = (to, id) => {
    if (to === 'detail' && page !== 'detail') setReturnTo(page);
    setPage(to); if (id) setDetailId(id);
  };
  const refresh = () => setRefreshKey(k => k + 1);

  // メニュー：スマホは下に最大5つ（真ん中が「＋登録」）、PCは上部のタブ。「メンバー」は右上のメニューへ移動
  const NAV_BY_ROLE = {
    admin: [['dashboard', 'ホーム', 'home'], ['list', '一覧', 'list'], ['new', '登録', 'plus'], ['calendar', 'カレンダー', 'calendar'], ['assign', '担当表', 'grid']],
    cs:    [['dashboard', 'ホーム', 'home'], ['calendar', 'カレンダー', 'calendar'], ['new', '登録', 'plus'], ['assign', '担当表', 'grid']],
    sales: [['dashboard', 'ホーム', 'home'], ['new', '登録', 'plus'], ['calendar', 'カレンダー', 'calendar']],
  };
  const NAV = (NAV_BY_ROLE[user.role] || NAV_BY_ROLE.sales).map(([key, label, icon]) => ({ key, label, icon }));
  // 月間アサイン表は管理者・CS部員のみ（営業は自分の案件しか取得できず、表が不完全になるため）
  const canAssign = user.role === 'admin' || user.role === 'cs';
  const isActive = key => page === key || (page === 'detail' && key === returnTo);
  const doLogout = () => { logout(); setPage('dashboard'); };
  // 「＋」：CS部員は担当表の「受注案件を登録」を開く（候補日・確定を本人が行うため）。それ以外は通常の案件登録画面
  const isCs = user.role === 'cs';
  const openNew = () => {
    if (isCs) { setPage('assign'); setCsRegisterReq(n => n + 1); }
    else setPage('new');
  };
  const newLabel = isCs ? '受注案件を登録' : '案件を登録';

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="topbar-logo" onClick={() => setPage('dashboard')} aria-label="ホームへ">
          <span className="dot" />納品スケジューラー
        </button>
        <nav className="top-tabs" aria-label="メインメニュー">
          {NAV.filter(n => n.key !== 'new').map(n => (
            <button key={n.key} type="button" className={`top-tab${isActive(n.key) ? ' active' : ''}`}
              aria-current={isActive(n.key) ? 'page' : undefined} onClick={() => setPage(n.key)}>{n.label === '一覧' ? '案件一覧' : n.label}</button>
          ))}
        </nav>
        <div className="topbar-right">
          <button type="button" className="btn btn-primary btn-sm top-new" onClick={openNew}><Icon name="plus" size={16} strokeWidth={2.4} />{newLabel}</button>
          <AccountMenu user={user} membersActive={page === 'users'}
            onMembers={() => setPage('users')} onSecurity={() => setShowSecurity(true)} onLogout={doLogout} />
        </div>
      </header>

      {/* 案件一覧は表を広く見せるため、PCでは画面幅いっぱいに表示 */}
      <main className={`main-content${page === 'list' || page === 'assign' ? ' main-wide' : ''}`} key={page === 'detail' ? detailId : page + refreshKey}>
        {page === 'dashboard' && <DashboardPage onNavigate={navigate} key={refreshKey} />}
        {page === 'new' && <NewProjectPage addToast={addToast} onSaved={() => { refresh(); setPage('dashboard'); }} />}
        {page === 'calendar' && <CalendarPage onNavigate={navigate} key={refreshKey} />}
        {page === 'detail' && detailId && (
          <DetailPage projectId={detailId} onBack={() => setPage(returnTo || 'dashboard')} addToast={addToast} onRefresh={refresh} />
        )}
        {page === 'users' && user.role === 'admin' && <AdminUsersPage addToast={addToast} />}
        {page === 'list' && user.role === 'admin' && <ListPage onNavigate={navigate} addToast={addToast} />}
        {page === 'assign' && canAssign && <AssignmentPage onNavigate={navigate} addToast={addToast} registerRequest={csRegisterReq} onRegisterHandled={() => setCsRegisterReq(0)} />}
      </main>

      <nav className={`bottom-nav${page === 'detail' ? ' on-detail' : ''}`} aria-label="メインメニュー" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
        {NAV.map(n => n.key === 'new' ? (
          <button key={n.key} type="button" className={`nav-fab${page === 'new' ? ' active' : ''}`} onClick={openNew} aria-label={newLabel}>
            <Icon name="plus" size={24} strokeWidth={2.4} />
          </button>
        ) : (
          <button key={n.key} type="button" className={`nav-item${isActive(n.key) ? ' active' : ''}`}
            aria-current={isActive(n.key) ? 'page' : undefined} onClick={() => setPage(n.key)}>
            <Icon name={n.icon} size={21} />{n.label}
          </button>
        ))}
      </nav>

      {showSecurity && <SecurityModal onClose={() => setShowSecurity(false)} addToast={addToast} />}
      <ToastContainer toasts={toasts} />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider><AppInner /></AuthProvider>
    </ThemeProvider>
  );
}
