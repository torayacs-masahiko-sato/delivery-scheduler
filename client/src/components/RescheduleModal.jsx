// 管理者用「日程変更（リスケ）」画面：確定済み案件の日時・CS担当を、理由付きで変更する。
// 入力 → 変更内容の確認 → 保存 の2段階。保存すると履歴が残り、案件のメッセージ欄にも記録される。
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import StaffPicker from './StaffPicker';
import { formatDateRange } from './StatusBadge';
import { MAX_CS_PER_CANDIDATE } from '../constants';

function splitConfirmed(value) {
  const m = String(value || '').match(/(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
  return { date: m ? m[1] : '', time: m && m[2] ? m[2] : '' };
}

const overlay = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' };
const panel = { background: 'var(--glass-bg)', backdropFilter: 'var(--glass-blur)', WebkitBackdropFilter: 'var(--glass-blur)', border: '1px solid var(--glass-border)', borderRadius: 20, padding: 24, width: '100%', maxWidth: 440, maxHeight: '92vh', overflowY: 'auto' };
const REASON_MAX = 200;
const REASON_EXAMPLES = ['お客様のご都合', '機器の納期遅延', '天候・交通事情', '担当者の都合'];

export default function RescheduleModal({ project, projectArea, csMembers, onClose, onSaved, addToast }) {
  const initial = splitConfirmed(project.confirmed_date);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [dateTo, setDateTo] = useState(project.confirmed_date_to || '');   // 期間の場合の終了日（任意）
  const [cs, setCs] = useState(project.cs_members || []);
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [step, setStep] = useState('input');
  const [showCsPicker, setShowCsPicker] = useState(false);
  const [conflict, setConflict] = useState(null);
  const [saving, setSaving] = useState(false);

  const oldText = project.confirmed_date || '';
  const oldTo = project.confirmed_date_to || '';
  const newText = time ? `${date} ${time}` : date;
  const newTo = dateTo && dateTo > date ? dateTo : '';   // 開始日と同じ・空なら「期間なし」
  const dateChanged = newText !== oldText || newTo !== oldTo;
  const oldCs = project.cs_members || [];
  const csChanged = !(oldCs.length === cs.length && oldCs.every(n => cs.includes(n)));

  // 日時を変えたら、予定不可日・他の営業の予定と重ならないかを確認（画面に表示するだけ。最終判定はサーバー）
  useEffect(() => {
    if (!date || !dateChanged) { setConflict(null); return; }
    let cancelled = false;
    api.getConflicts(date, time, project.id, projectArea)
      .then(r => { if (!cancelled) setConflict(r); })
      .catch(() => { if (!cancelled) setConflict(null); });
    return () => { cancelled = true; };
  }, [date, time, dateTo]);

  const validate = () => {
    if (!date) return '変更後の日付を入力してください';
    if (dateTo && dateTo < date) return '終了日は開始日以降の日付にしてください';
    if (!cs.length) return 'CS担当者を1名以上選択してください';
    if (cs.length > MAX_CS_PER_CANDIDATE) return `CS担当者は最大${MAX_CS_PER_CANDIDATE}名までです`;
    if (!dateChanged && !csChanged) return '日時もCS担当も変更されていません';
    if (conflict?.blocked) return 'この日時は予定不可日に設定されています';
    if (!reason.trim()) return '変更理由を入力してください';
    return null;
  };
  const goConfirm = () => {
    const err = validate();
    if (err) { addToast(err, 'error'); return; }
    setStep('confirm');
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await api.reschedule(project.id, { date, date_to: newTo, time, cs_members: cs, reason: reason.trim(), notify });
      addToast(notify ? '日程を変更し、関係者に通知しました' : '日程を変更しました');
      onSaved(updated);
    } catch (err) {
      addToast(err.message, 'error');
      setStep('input'); // 失敗時は入力画面へ（入力内容は残る）
    } finally { setSaving(false); }
  };

  if (step === 'confirm') {
    const Row = ({ label, before, after, changed }) => (
      <div className="card" style={{ marginBottom: 8, padding: '10px 12px' }}>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginBottom: 4 }}>{label}{changed ? '' : '（変更なし）'}</div>
        {changed && <div style={{ fontSize: '0.8rem', color: 'var(--text-sub)', textDecoration: 'line-through' }}>{before}</div>}
        <div style={{ fontSize: '0.92rem', fontWeight: 600 }}>{changed ? '→ ' : ''}{after}</div>
      </div>
    );
    return (
      <div style={overlay}>
        <div style={panel}>
          <div style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: 4 }}>日程変更の確認</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-sub)', marginBottom: 12 }}>{project.case_id} ／ {project.client_name}</div>
          <Row label="日時" before={formatDateRange(oldText, oldTo)} after={formatDateRange(newText, newTo)} changed={dateChanged} />
          <Row label="CS担当" before={oldCs.join('、') || 'なし'} after={cs.join('、')} changed={csChanged} />
          <div className="card" style={{ marginBottom: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginBottom: 4 }}>変更理由</div>
            <div style={{ fontSize: '0.92rem', fontWeight: 600, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{reason.trim()}</div>
          </div>
          <div style={{ fontSize: '0.78rem', margin: '6px 0 12px', color: notify ? 'var(--text)' : 'var(--warning)', lineHeight: 1.6 }}>
            {notify
              ? '※ 担当営業・CS担当者（変更前の担当者を含む）に日程変更の通知メールを送信します'
              : '※ 通知メールは送信しません（関係者へ別途ご連絡ください）'}
            <br />※ 変更内容は履歴と案件のメッセージ欄に記録されます
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1, whiteSpace: 'nowrap' }} onClick={() => setStep('input')} disabled={saving}>← 修正する</button>
            <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={save} disabled={saving}>{saving ? '保存中...' : 'この内容で日程を変更する'}</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={overlay}>
      <div style={panel}>
        <div style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: 4 }}>📅 日程変更（リスケ）</div>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-sub)', marginBottom: 14, lineHeight: 1.6 }}>
          現在の確定日時：<b>{formatDateRange(oldText, oldTo)}</b><br />
          現在のCS担当：{oldCs.join('、') || 'なし'}
        </div>

        <div className="form-group">
          <label>変更後の日時 *</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} style={{ flex: 3 }} aria-label="変更後の日付" />
            <input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ flex: 2 }} aria-label="変更後の時刻" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-sub)', whiteSpace: 'nowrap' }}>〜 終了日</span>
            <input type="date" value={dateTo} min={date || undefined} onChange={e => setDateTo(e.target.value)} style={{ flex: 1 }} aria-label="変更後の終了日" />
            {dateTo && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDateTo('')} style={{ whiteSpace: 'nowrap' }}>期間なし</button>
            )}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginTop: 4 }}>※ 複数日にわたる場合のみ終了日を入力（1日だけなら空欄）</div>
          {conflict?.blocked && (
            <div style={{ fontSize: '0.78rem', color: 'var(--danger)', marginTop: 6 }}>
              ⛔ この日時は予定不可日です{conflict.blockedInfo?.reason ? `（${conflict.blockedInfo.reason}）` : ''}
            </div>
          )}
          {!conflict?.blocked && conflict?.sales_reps?.length > 0 && (
            <div style={{ fontSize: '0.78rem', color: 'var(--warning)', marginTop: 6 }}>
              ⚠️ この日時は {conflict.sales_reps.join('、')} さんの案件の予定・候補と重なっています（変更は可能）
            </div>
          )}
        </div>

        <div className="form-group">
          <label>CS担当 *（1〜{MAX_CS_PER_CANDIDATE}名）</label>
          <button type="button" className="btn btn-ghost btn-full" style={{ justifyContent: 'space-between' }} onClick={() => setShowCsPicker(true)}>
            <span>{cs.length ? cs.join('、') : 'CS担当を選択'}</span><span>▾</span>
          </button>
          {/* ぼかし効果のあるパネルの内側だと選択画面が全画面にならないため、画面全体（body直下）に表示 */}
          {showCsPicker && createPortal(
            <StaffPicker title="CS担当を選択" members={csMembers} value={cs} onChange={setCs}
              onClose={() => setShowCsPicker(false)} multi={true} max={MAX_CS_PER_CANDIDATE} addToast={addToast} />,
            document.body
          )}
        </div>

        <div className="form-group">
          <label>変更理由 *（{REASON_MAX}文字以内）</label>
          <textarea value={reason} maxLength={REASON_MAX} onChange={e => setReason(e.target.value)}
            placeholder="例：お客様のご都合により延期" style={{ minHeight: 70 }} aria-label="変更理由" />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {REASON_EXAMPLES.map(r => (
              <button key={r} type="button" className="filter-chip" onClick={() => setReason(v => (v.trim() ? `${v.trim()}／${r}` : r))}>{r}</button>
            ))}
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', margin: '4px 0 14px', cursor: 'pointer' }}>
          <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} style={{ width: 'auto', margin: 0 }} />
          担当営業・CS担当者に通知メールを送る
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-ghost" style={{ flex: 1, whiteSpace: 'nowrap' }} onClick={onClose}>キャンセル</button>
          <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={goConfirm}>変更内容を確認</button>
        </div>
      </div>
    </div>
  );
}
