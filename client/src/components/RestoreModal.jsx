// 管理者用「キャンセルの取り消し」画面：キャンセル済みの案件を元の状態に戻す。
// 入力（戻し先・理由・通知）→ 確認 → 実行 の2段階。実行すると履歴と案件のメッセージ欄に記録される。
import { useState } from 'react';
import { api } from '../api';
import { formatDateRange } from './StatusBadge';

const overlay = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' };
const panel = { background: 'var(--glass-bg)', backdropFilter: 'var(--glass-blur)', WebkitBackdropFilter: 'var(--glass-blur)', border: '1px solid var(--glass-border)', borderRadius: 20, padding: 24, width: '100%', maxWidth: 440, maxHeight: '92vh', overflowY: 'auto' };
const REASON_MAX = 200;
const REASON_EXAMPLES = ['誤ってキャンセルしたため', 'お客様のご要望で再開', '案件が復活したため'];

export default function RestoreModal({ project, onClose, onSaved, addToast }) {
  // 日程確定後にキャンセルされた案件（確定日が残っている）は「日程確定」にも戻せる
  const canRestoreConfirmed = !!project.confirmed_date;
  const [to, setTo] = useState(canRestoreConfirmed ? 'confirmed' : 'pending');
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [step, setStep] = useState('input');
  const [saving, setSaving] = useState(false);

  const toLabel = to === 'confirmed' ? '日程確定' : '候補日待ち';
  const cs = project.cs_members || [];

  const goConfirm = () => {
    if (!reason.trim()) { addToast('取り消しの理由を入力してください', 'error'); return; }
    setStep('confirm');
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await api.restoreProject(project.id, { to, reason: reason.trim(), notify });
      addToast(notify ? `「${toLabel}」に戻し、関係者に通知しました` : `「${toLabel}」に戻しました`);
      onSaved(updated);
    } catch (err) {
      addToast(err.message, 'error');
      setStep('input'); // 失敗時は入力画面へ（入力内容は残る）
    } finally { setSaving(false); }
  };

  const Option = ({ value, title, desc, disabled }) => (
    <label className="card" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', marginBottom: 8,
      cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
      border: to === value ? '1px solid var(--primary)' : undefined }}>
      <input type="radio" name="restore-to" value={value} checked={to === value} disabled={disabled}
        onChange={() => setTo(value)} style={{ width: 'auto', margin: '3px 0 0' }} />
      <div>
        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{title}</div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-sub)', lineHeight: 1.5 }}>{desc}</div>
      </div>
    </label>
  );

  if (step === 'confirm') {
    return (
      <div style={overlay}>
        <div style={panel}>
          <div style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: 4 }}>キャンセル取り消しの確認</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-sub)', marginBottom: 12 }}>{project.case_id} ／ {project.client_name}</div>
          <div className="card" style={{ marginBottom: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginBottom: 4 }}>状態</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-sub)', textDecoration: 'line-through' }}>キャンセル済み</div>
            <div style={{ fontSize: '0.92rem', fontWeight: 600 }}>→ {toLabel}</div>
          </div>
          {to === 'confirmed' ? (
            <div className="card" style={{ marginBottom: 8, padding: '10px 12px' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginBottom: 4 }}>確定日時・CS担当（キャンセル前のまま）</div>
              <div style={{ fontSize: '0.92rem', fontWeight: 600 }}>{formatDateRange(project.confirmed_date, project.confirmed_date_to)}</div>
              <div style={{ fontSize: '0.84rem' }}>CS担当：{cs.join('、') || 'なし'}</div>
            </div>
          ) : (
            <div className="card" style={{ marginBottom: 8, padding: '10px 12px', fontSize: '0.8rem', lineHeight: 1.6 }}>
              候補日は登録し直しになります（キャンセル時に削除済みのため）。
              {canRestoreConfirmed && <><br />キャンセル前の確定日時・CS担当はクリアされます。</>}
            </div>
          )}
          <div className="card" style={{ marginBottom: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginBottom: 4 }}>取り消しの理由</div>
            <div style={{ fontSize: '0.92rem', fontWeight: 600, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{reason.trim()}</div>
          </div>
          <div style={{ fontSize: '0.78rem', margin: '6px 0 12px', color: notify ? 'var(--text)' : 'var(--warning)', lineHeight: 1.6 }}>
            {notify
              ? `※ 担当営業${to === 'confirmed' ? '・CS担当者' : ''}に取り消しの通知メールを送信します`
              : '※ 通知メールは送信しません（関係者へ別途ご連絡ください）'}
            <br />※ 取り消しの内容は履歴と案件のメッセージ欄に記録されます
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1, whiteSpace: 'nowrap' }} onClick={() => setStep('input')} disabled={saving}>← 修正する</button>
            <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={save} disabled={saving}>{saving ? '保存中...' : 'キャンセルを取り消す'}</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={overlay}>
      <div style={panel}>
        <div style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: 4 }}>↩️ キャンセルの取り消し</div>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-sub)', marginBottom: 14, lineHeight: 1.6 }}>
          キャンセル理由：{project.cancel_reason || '—'}
        </div>

        <div className="form-group">
          <label>戻し先 *</label>
          <Option value="confirmed" title="日程確定に戻す"
            desc={canRestoreConfirmed
              ? `キャンセル前の確定日時（${formatDateRange(project.confirmed_date, project.confirmed_date_to)}）・CS担当のまま再開します`
              : '日程確定前にキャンセルされた案件のため選べません'}
            disabled={!canRestoreConfirmed} />
          <Option value="pending" title="候補日待ちに戻す" desc="候補日の登録からやり直します" />
        </div>

        <div className="form-group">
          <label>取り消しの理由 *（{REASON_MAX}文字以内）</label>
          <textarea value={reason} maxLength={REASON_MAX} onChange={e => setReason(e.target.value)}
            placeholder="例：お客様のご要望で再開" style={{ minHeight: 70 }} aria-label="取り消しの理由" />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {REASON_EXAMPLES.map(r => (
              <button key={r} type="button" className="filter-chip" onClick={() => setReason(v => (v.trim() ? `${v.trim()}／${r}` : r))}>{r}</button>
            ))}
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', margin: '4px 0 14px', cursor: 'pointer' }}>
          <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} style={{ width: 'auto', margin: 0 }} />
          担当営業{to === 'confirmed' ? '・CS担当者' : ''}に通知メールを送る
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-ghost" style={{ flex: 1, whiteSpace: 'nowrap' }} onClick={onClose}>閉じる</button>
          <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={goConfirm}>内容を確認</button>
        </div>
      </div>
    </div>
  );
}
