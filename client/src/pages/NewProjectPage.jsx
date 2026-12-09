import { useState, useEffect } from 'react';
import { api } from '../api';
import { useAuth } from '../hooks/useAuth';
import StaffPicker from '../components/StaffPicker';
import { UrlListEditor, validateUrlRows, cleanUrlRows } from '../components/UrlListEditor';

import { PROJECT_TYPES, DELIVERY_LABELS, DELIVERY_ICONS } from '../constants';
import Icon from '../components/Icon';

// 入力は3ステップに分ける（1画面に項目が多いとスマホで迷いやすいため）
const STEPS = [
  { key: 'basic',   label: '基本情報' },
  { key: 'content', label: '案件の内容' },
  { key: 'days',    label: '候補日数' },
];

export default function NewProjectPage({ onSaved, addToast }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    client_name: '',
    project_type: [],
    sales_rep: user.role === 'sales' ? user.name : '',
    memo: '',
    // 関連URL（複数）。コメントで「契約場所」「納品場所」などの意味を付けられる。最初は空の1行を表示
    client_urls: [{ url: '', label: '' }],
    delivery_method: 'remote',
    candidate_days: 1,
  });
  const [salesUsers, setSalesUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  // 画面の段階: basic → content → days（入力3ステップ）→ confirm(確認)。入力内容はformに残るので戻っても消えない
  const [step, setStep] = useState('basic');
  // 関連URLは任意なので、最初は「追加」ボタンだけ見せる
  const [showUrls, setShowUrls] = useState(false);
  const [showSalesPicker, setShowSalesPicker] = useState(false);

  useEffect(() => { api.getUsers().then(setSalesUsers); }, []);

  const setField = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const toggleProjectType = (type) => {
    setForm(f => {
      const has = f.project_type.includes(type);
      // PROJECT_TYPES の並び順を維持したまま追加・削除する
      const next = has
        ? f.project_type.filter(t => t !== type)
        : PROJECT_TYPES.filter(t => f.project_type.includes(t) || t === type);
      return { ...f, project_type: next };
    });
  };

  const handleMemo = (v) => {
    if (v.length <= 50) setField('memo', v);
  };

  // 登録に使う担当営業名（営業ロールの場合は user.name を確実にセット＝空文字対策）
  const resolveSalesRep = () =>
    (user.role === 'sales' || user.role === 'cs') ? user.name : form.sales_rep;

  // 入力チェック。問題なければ true を返す（確認画面へ進む前・登録直前の両方で使う）
  // 各ステップの入力チェック。問題があれば、そのステップ名を返す（どこを直せばよいか分かるように）
  const validateBasic = () => {
    if (!form.client_name?.trim()) { addToast('顧客名を入力してください', 'error'); return false; }
    if (!resolveSalesRep()?.trim()) { addToast('担当営業を選択してください', 'error'); return false; }
    const urlError = validateUrlRows(form.client_urls);
    if (urlError) { addToast(urlError, 'error'); setShowUrls(true); return false; }
    return true;
  };
  const validateContent = () => {
    if (!form.project_type.length) { addToast('案件内容を1つ以上選択してください', 'error'); return false; }
    if (!form.memo?.trim()) { addToast('備考を入力してください', 'error'); return false; }
    return true;
  };
  const validate = () => {
    if (!validateBasic()) { setStep('basic'); return false; }
    if (!validateContent()) { setStep('content'); return false; }
    return true;
  };
  const go = (to) => { setStep(to); window.scrollTo({ top: 0 }); };
  const next = () => {
    if (step === 'basic' && validateBasic()) go('content');
    else if (step === 'content' && validateContent()) go('days');
  };

  // 入力画面の「確認画面へ」→ 入力チェック後、確認画面を表示する（この時点ではまだ登録しない）
  const handleSubmit = (e) => {
    e.preventDefault();
    if (step !== 'days') { next(); return; }
    if (!validate()) return;
    go('confirm');
  };

  // 確認画面の「修正する」→ 入力内容(form)はそのまま保持して入力画面へ戻る
  const handleBack = () => go('days');

  // 確認画面の「この内容で登録する」→ ここで初めてサーバーへ登録する
  const handleRegister = async () => {
    if (loading) return; // 二重登録防止
    if (!validate()) return;
    setLoading(true);
    try {
      // 複数選択された案件内容は「・」区切りの1つの文字列として保存する
      const project_type = form.project_type.join('・');
      await api.createProject({ ...form, project_type, client_urls: cleanUrlRows(form.client_urls), sales_rep: resolveSalesRep(), candidates: [] });
      addToast('案件を登録しました');
      onSaved();
    } catch (err) {
      // 失敗時は確認画面に留まり、「修正する」または再度の登録ができる
      addToast(err.message, 'error');
    } finally { setLoading(false); }
  };

  const memoLen = form.memo.length;

  // ── 確認画面 ───────────────────────────────────────────
  if (step === 'confirm') {
    const rows = [
      { label: '顧客名', value: form.client_name.trim() },
      {
        label: '関連URL',
        value: cleanUrlRows(form.client_urls).length
          ? cleanUrlRows(form.client_urls).map((r, i) => (
              <div key={i} style={{ marginBottom: 6 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-sub)' }}>{r.label || '（コメントなし）'}</div>
                <div style={{ wordBreak: 'break-all', color: 'var(--accent-lt)' }}>{r.url}</div>
              </div>
            ))
          : <span style={{ color: 'var(--text-sub)' }}>未入力</span>,
      },
      { label: '案件内容', value: form.project_type.join('・') },
      { label: '担当営業', value: resolveSalesRep() },
      { label: '納品方法', value: DELIVERY_LABELS[form.delivery_method] },
      { label: '備考', value: form.memo.trim() },
      { label: '希望候補日数', value: `${form.candidate_days}日` },
    ];
    return (
      <>
        <div className="page-title">登録内容の確認</div>
        <div className="page-sub">内容に間違いがなければ「この内容で登録する」を押してください</div>

        <div className="card">
          {rows.map((r, i) => (
            <div key={r.label} style={{
              padding: '12px 0',
              borderTop: i === 0 ? 'none' : '1px solid var(--border)',
            }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginBottom: 4 }}>{r.label}</div>
              <div style={{ fontSize: '0.95rem', lineHeight: 1.6, wordBreak: 'break-word' }}>{r.value}</div>
            </div>
          ))}
        </div>

        <div style={{ fontSize: '0.78rem', color: 'var(--text-sub)', lineHeight: 1.6, marginBottom: 14 }}>
          ※ 登録すると管理者に通知メールが送信されます
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-ghost" style={{ flex: 1 }}
            onClick={handleBack} disabled={loading}>
            修正する
          </button>
          <button type="button" className="btn btn-primary" style={{ flex: 2 }}
            onClick={handleRegister} disabled={loading}>
            {loading ? '登録中...' : 'この内容で登録する'}
          </button>
        </div>
      </>
    );
  }

  // ── 入力画面（3ステップ） ───────────────────────────────
  const idx = STEPS.findIndex(x => x.key === step);
  return (
    <>
      <div className="page-title">案件を登録</div>
      <ol className="np-steps" aria-label={`手順 ${idx + 1}/${STEPS.length}`}>
        {STEPS.map((x, i) => (
          <li key={x.key} className={i < idx ? 'done' : i === idx ? 'current' : ''} aria-current={i === idx ? 'step' : undefined}>
            <span className="np-steps-bar" />
            <span className="np-steps-label"><span className="num">{i + 1}</span>{x.label}</span>
          </li>
        ))}
      </ol>

      <form onSubmit={handleSubmit} noValidate>
        {step === 'basic' && (
          <div className="card np-card">
            <div className="form-group">
              <label htmlFor="np-client">顧客名 <span className="req">必須</span></label>
              <input id="np-client" value={form.client_name} onChange={e => setField('client_name', e.target.value)}
                placeholder="株式会社〇〇" autoComplete="organization" />
            </div>

            {user.role === 'admin' ? (
              <div className="form-group">
                <label>担当営業 <span className="req">必須</span></label>
                <button type="button" className={`picker-trigger${!form.sales_rep ? ' empty' : ''}`} onClick={() => setShowSalesPicker(true)}>
                  <span className="picker-trigger-chips">
                    {form.sales_rep ? <span className="picker-trigger-chip">{form.sales_rep}</span> : '担当営業を選択してください'}
                  </span>
                  <Icon name="chevronDown" size={16} className="picker-trigger-arrow" />
                </button>
                {showSalesPicker && (
                  <StaffPicker title="担当営業を選択" members={salesUsers}
                    value={form.sales_rep ? [form.sales_rep] : []}
                    onChange={(names) => setField('sales_rep', names[0] || '')}
                    onClose={() => setShowSalesPicker(false)} multi={false} addToast={addToast} />
                )}
              </div>
            ) : (
              <div className="form-group">
                <label>担当営業</label>
                <div className="np-fixed"><Icon name="user" size={16} />{user.name}</div>
              </div>
            )}

            <fieldset className="form-group np-fieldset">
              <legend>納品方法 <span className="req">必須</span></legend>
              <div className="np-choice-2">
                {['remote', 'onsite'].map(v => (
                  <label key={v} className={`np-choice${form.delivery_method === v ? ' on' : ''}`}>
                    <input type="radio" name="delivery_method" value={v} checked={form.delivery_method === v}
                      onChange={() => setField('delivery_method', v)} />
                    <Icon name={DELIVERY_ICONS[v]} size={18} />{DELIVERY_LABELS[v]}
                  </label>
                ))}
              </div>
            </fieldset>

            {showUrls || cleanUrlRows(form.client_urls).length ? (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>関連URL（任意・複数可）</label>
                <div className="np-help">顧客情報・契約場所・納品場所などのURL。コメントで内容を書いておくと分かりやすくなります。</div>
                <UrlListEditor rows={form.client_urls} onChange={v => setField('client_urls', v)} idPrefix="new-project" />
              </div>
            ) : (
              <button type="button" className="np-add-url" onClick={() => setShowUrls(true)}><Icon name="plus" size={16} />関連URLを追加（任意）</button>
            )}
          </div>
        )}

        {step === 'content' && (
          <div className="card np-card">
            <fieldset className="form-group np-fieldset">
              <legend>案件内容 <span className="req">必須</span><span className="np-note">複数選択できます</span></legend>
              <div className="np-choice-2">
                {PROJECT_TYPES.map(type => {
                  const checked = form.project_type.includes(type);
                  return (
                    <label key={type} className={`np-choice${checked ? ' on' : ''}`}>
                      <input type="checkbox" name="project_type" value={type} checked={checked} onChange={() => toggleProjectType(type)} />
                      {type}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <label htmlFor="np-memo">備考 <span className="req">必須</span></label>
                <span className="num" style={{ fontSize: '0.75rem', fontWeight: 600,
                  color: memoLen >= 40 ? (memoLen >= 50 ? 'var(--danger)' : 'var(--warning)') : 'var(--text-sub)' }}>
                  {memoLen} / 50文字
                </span>
              </div>
              <input id="np-memo" value={form.memo} onChange={e => handleMemo(e.target.value)}
                placeholder="案件の概要を簡潔に記載（50文字以内）" maxLength={50} />
            </div>
          </div>
        )}

        {step === 'days' && (
          <div className="card np-card">
            <fieldset className="np-fieldset">
              <legend>希望候補日数</legend>
              <div className="np-help" style={{ marginBottom: 14 }}>管理者がカレンダーを確認し、何日分の候補日を設定してほしいですか？</div>
              <div className="np-days">
                {[1, 2, 3].map(n => (
                  <label key={n} className={`np-day${form.candidate_days === n ? ' on' : ''}`}>
                    <input type="radio" name="candidate_days" value={n} checked={form.candidate_days === n}
                      onChange={() => setField('candidate_days', n)} />
                    <b className="num">{n}</b><span>日分</span>
                  </label>
                ))}
              </div>
              <div className="np-help" style={{ marginTop: 10 }}>管理者がスケジュールを確認し、候補日を設定します</div>
            </fieldset>
          </div>
        )}

        <div className="np-nav">
          {idx > 0 && (
            <button type="button" className="btn btn-ghost" onClick={() => go(STEPS[idx - 1].key)}>
              <Icon name="chevronLeft" size={18} />戻る
            </button>
          )}
          <button type="submit" className="btn btn-primary np-next">
            {step === 'days' ? '確認画面へ' : `次へ：${STEPS[idx + 1].label}`}<Icon name="chevronRight" size={18} strokeWidth={2.3} />
          </button>
        </div>
      </form>
    </>
  );
}
