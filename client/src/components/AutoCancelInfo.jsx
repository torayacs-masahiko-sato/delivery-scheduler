// 自動キャンセル予定日の表示（仮スケ設定済みの案件のみ）。
// 期限の計算はサーバー（project.auto_cancel）で行い、画面は表示だけ（計算ルールを1か所にまとめるため）。
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
export function fmtYmd(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}（${WEEK[new Date(y, m - 1, d).getDay()]}）`;
}
/** 残り営業日に応じた色：期限切れ・残り2営業日以下は赤、5営業日以下は黄 */
export function urgencyColor(left) {
  if (left <= 2) return 'var(--danger)';
  if (left <= 5) return 'var(--warning)';
  return 'var(--text-sub)';
}
export function leftText(left) {
  if (left < 0) return '期限超過（警告後にキャンセル）';
  if (left === 0) return '本日';
  return `あと${left}営業日`;
}

/** 一覧・カード用の1行表示 */
export function AutoCancelLine({ ac, style }) {
  if (!ac || !ac.enabled) return null;
  return (
    <div style={{ fontSize: '0.75rem', color: urgencyColor(ac.business_days_left), ...style }}>
      ⏰ 自動キャンセル予定 {fmtYmd(ac.deadline)}（{leftText(ac.business_days_left)}）
    </div>
  );
}

const overlay = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 };
const panel = { background: 'var(--glass-bg)', backdropFilter: 'var(--glass-blur)', WebkitBackdropFilter: 'var(--glass-blur)', border: '1px solid var(--glass-border)', borderRadius: 20, padding: 24, width: '100%', maxWidth: 420 };
const EXTEND_DAYS = 10; // サーバーの AUTO_CANCEL_EXTEND_DAYS と同じ値

/** 案件詳細用：期限・カウント開始日・延長履歴と、管理者の延長ボタン */
export default function AutoCancelInfo({ project, isAdmin, onUpdated, addToast }) {
  const ac = project.auto_cancel;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  if (!ac || !ac.enabled) return null;
  const history = project.auto_cancel_extensions || [];
  const color = urgencyColor(ac.business_days_left);

  const extend = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await api.extendAutoCancel(project.id, { reason: reason.trim() });
      addToast(`自動キャンセル予定日を ${fmtYmd(updated.auto_cancel?.deadline)} に延長しました`);
      setOpen(false); setReason('');
      onUpdated(updated);
    } catch (err) {
      addToast(err.message, 'error');
    } finally { setSaving(false); }
  };

  return (
    <div style={{ padding: '10px 12px', borderRadius: 10, marginBottom: 12, background: 'rgba(245,158,11,0.07)', border: `1px solid ${ac.business_days_left <= 2 ? 'rgba(239,68,68,0.4)' : 'rgba(245,158,11,0.25)'}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)' }}>⏰ 自動キャンセル予定日（確定期限）</div>
          <div style={{ fontSize: '0.95rem', fontWeight: 700, color }}>
            {fmtYmd(ac.deadline)} <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{leftText(ac.business_days_left)}</span>
          </div>
        </div>
        {isAdmin && (
          <button type="button" className="btn btn-ghost btn-sm" style={{ whiteSpace: 'nowrap' }} onClick={() => setOpen(true)}>
            ＋ 期限を{EXTEND_DAYS}営業日延長
          </button>
        )}
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-sub)', marginTop: 4, lineHeight: 1.6 }}>
        {ac.deferred
          ? `候補日（${fmtYmd(ac.earliest_candidate)}〜）が先のため、1ヶ月前の ${fmtYmd(ac.count_start)} からカウントしています`
          : '仮スケ設定から10営業日でカウントしています'}
        {ac.extension_days > 0 && `（延長 計${ac.extension_days}営業日）`}
      </div>
      {history.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <button type="button" onClick={() => setShowHistory(v => !v)}
            style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-sub)', fontSize: '0.72rem', cursor: 'pointer' }}>
            延長の履歴 {history.length}件 {showHistory ? '▲' : '▼'}
          </button>
          {showHistory && [...history].reverse().map((h, i) => (
            <div key={i} style={{ fontSize: '0.72rem', lineHeight: 1.6, marginTop: 4 }}>
              {new Date(h.at).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })} {h.by}：{fmtYmd(h.old_deadline)} → {fmtYmd(h.new_deadline)}{h.reason ? `（${h.reason}）` : ''}
            </div>
          ))}
        </div>
      )}

      {/* ぼかし効果のあるパネル内でも全画面に出すため body 直下に表示 */}
      {open && createPortal(
        <div style={overlay}>
          <div style={panel}>
            <div style={{ fontWeight: 700, fontSize: '1.05rem', marginBottom: 8 }}>自動キャンセル期限の延長</div>
            <div style={{ fontSize: '0.84rem', lineHeight: 1.7, marginBottom: 12 }}>
              {project.case_id} ／ {project.client_name}<br />
              期限を <b>{EXTEND_DAYS}営業日</b> 延長します。<br />
              現在の期限：<b>{fmtYmd(ac.deadline)}</b>
            </div>
            <div className="form-group">
              <label>延長の理由（任意・200文字以内）</label>
              <textarea value={reason} maxLength={200} onChange={e => setReason(e.target.value)}
                placeholder="例：お客様の社内決裁待ち" style={{ minHeight: 60 }} aria-label="延長の理由" />
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-sub)', marginBottom: 12 }}>※ 延長は履歴と案件のメッセージ欄に記録されます（メール通知はしません）</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setOpen(false)} disabled={saving}>閉じる</button>
              <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={extend} disabled={saving}>{saving ? '保存中...' : '延長する'}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
