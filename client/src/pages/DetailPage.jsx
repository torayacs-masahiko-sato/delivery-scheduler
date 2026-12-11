import { useState, useEffect, useRef } from 'react';
import ProjectEditModal from '../components/ProjectEditModal';
import RescheduleModal from '../components/RescheduleModal';
import RestoreModal from '../components/RestoreModal';
import AutoCancelInfo from '../components/AutoCancelInfo';
import { UrlListEditor, UrlListView, validateUrlRows, cleanUrlRows } from '../components/UrlListEditor';
import { api } from '../api';
import { useAuth } from '../hooks/useAuth';
import { StatusBadge, formatDate, formatDateTime, formatDateRange, STATUS_MAP } from '../components/StatusBadge';
import StaffPicker from '../components/StaffPicker';

import { DELIVERY_LABELS, DELIVERY_ICONS, MAX_CS_PER_CANDIDATE } from '../constants';
import Icon from '../components/Icon';
import MessageComposer, { findStamp } from '../components/MessageComposer';

// 候補日の上限：CS受注案件は最大3件、通常の案件は希望候補日数（サーバー側と同じ）
const candidateCap = p => (p?.origin === 'cs' ? 3 : (p?.candidate_days || 1));

export default function DetailPage({ projectId, onBack, addToast, onRefresh }) {
  const { user } = useAuth();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [salesUsers, setSalesUsers] = useState([]);
  const [csMembers, setCsMembers] = useState([]);

  // 候補日追加・編集フォーム
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingCandidateId, setEditingCandidateId] = useState(null); // null=新規追加, id=編集中
  const [newCandidate, setNewCandidate] = useState({ date: '', date_to: '', time: '', cs_members: [], sales_rep: '' });
  const [conflicts, setConflicts] = useState(null);
  const [showCandidateCsPicker, setShowCandidateCsPicker] = useState(false);
  const [showCandidateSalesPicker, setShowCandidateSalesPicker] = useState(false);
  // 候補日を新規追加する前の確認画面（編集時は表示しない）
  const [showCandConfirm, setShowCandConfirm] = useState(false);
  // 関連URLの編集画面
  const [showUrlEditor, setShowUrlEditor] = useState(false);
  const [urlDraft, setUrlDraft] = useState([]);

  // 確定モーダル（CS部員選択）
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [selectedCs, setSelectedCs] = useState([]);

  // 設定完了モーダル（不足理由入力）
  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [shortageReason, setShortageReason] = useState('');

  // キャンセルモーダル
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  // 確定済み案件のCS担当者変更（管理者専用）
  const [showEditCsPicker, setShowEditCsPicker] = useState(false);
  const [editingCs, setEditingCs] = useState(false);

  // 案件ごとのメッセージ（営業⇔管理者）
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [sendingMessage, setSendingMessage] = useState(false);
  // メッセージ欄への移動用・履歴の自動スクロール用
  const chatRef = useRef(null);
  const chatListRef = useRef(null);
  const candRef = useRef(null);   // 画面下の操作バーから候補日欄へ移動する用
  // 管理者の「案件情報を編集」画面
  const [showEditModal, setShowEditModal] = useState(false);
  // 管理者の「日程変更（リスケ）」画面と、変更履歴の開閉
  const [showReschedule, setShowReschedule] = useState(false);
  const [showRestore, setShowRestore] = useState(false);
  const [showCancelHistory, setShowCancelHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (chatListRef.current) chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
  }, [messages]);

  const loadMessages = () => {
    setMessagesLoading(true);
    api.getMessages(projectId).then(setMessages).catch(() => {}).finally(() => setMessagesLoading(false));
  };

  const load = () => {
    setLoading(true);
    api.getProject(projectId).then(p => {
      setProject(p);
      setSelectedCs(p.cs_members || []);
    }).catch(err => {
      // 権限がない案件（他の営業の案件など）や削除済みの案件を開いた場合は理由を表示する
      addToast(err.message, 'error');
    }).finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    loadMessages();
    api.getUsers().then(setSalesUsers).catch(() => {});
    api.getCsMembers().then(setCsMembers).catch(() => {});
  }, [projectId]);

  const projectArea = (() => {
    if (!project) return null;
    const u = salesUsers.find(u => u.display_name === project.sales_rep);
    return u?.area || '東京';
  })();

  // 営業用：CS選択なしで直接確定（確定した候補日固有のCS担当者を引き継ぐ）
  const handleConfirmDirect = async (candidate) => {
    const dateStr = formatCandDate(candidate);
    if (!confirm(`「${dateStr}」でスケジュールを確定しますか？`)) return;
    setBusy(true);
    try {
      const updated = await api.confirmSchedule(projectId, {
        confirmed_date: candidate.candidate_date,
        confirmed_date_to: candidate.candidate_date_to || '',   // 期間の候補日なら終了日も確定日に引き継ぐ
        confirmed_time: candidate.candidate_time,
        cs_members: candidate.cs_members || [],   // ★ その候補日固有のCS担当者のみを引き継ぐ
        sales_rep: candidate.sales_rep || project.sales_rep,
        shortage_reason: project.shortage_reason || '',
      });
      setProject(updated);
      addToast('スケジュールを確定しました！');
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 管理者用：CS選択モーダルを開く（その候補日固有のCS担当者を初期表示）
  const openConfirmModal = (candidate) => {
    setConfirmTarget(candidate);
    setSelectedCs(candidate.cs_members || []);
    setShortageReason('');
    setShowConfirmModal(true);
  };

  // 仮スケジュール確定（CS部員選択のみ・不足理由は設定完了時に入力済み）
  const handleConfirmSchedule = async () => {
    if (!confirmTarget) return;
    if (selectedCs.length > MAX_CS_PER_CANDIDATE) { addToast(`CS部員は最大${MAX_CS_PER_CANDIDATE}名まで選択できます`, 'error'); return; }
    setBusy(true);
    try {
      const updated = await api.confirmSchedule(projectId, {
        confirmed_date: confirmTarget.candidate_date,
        confirmed_date_to: confirmTarget.candidate_date_to || '',   // 期間の候補日なら終了日も確定日に引き継ぐ
        confirmed_time: confirmTarget.candidate_time,
        cs_members: selectedCs,
        sales_rep: confirmTarget.sales_rep || project.sales_rep,
        shortage_reason: project.shortage_reason || '',
      });
      setProject(updated);
      setShowConfirmModal(false);
      addToast('スケジュールを確定しました！');
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const toggleCs = (name) => {
    setSelectedCs(prev =>
      prev.includes(name) ? prev.filter(n => n !== name)
        : prev.length >= MAX_CS_PER_CANDIDATE ? (addToast(`CS部員は最大${MAX_CS_PER_CANDIDATE}名まで選択できます`, 'error'), prev)
        : [...prev, name]
    );
  };

  const handleCancel = async () => {
    if (!cancelReason.trim()) { addToast('キャンセル理由を入力してください', 'error'); return; }
    setBusy(true);
    try {
      const updated = await api.cancelProject(projectId, { reason: cancelReason });
      setProject(updated);
      addToast('案件をキャンセルしました');
      setShowCancelModal(false);
      setCancelReason('');
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const handleRemind = async () => {
    if (!confirm('CS部管理者と自身にリマインドメールを送信しますか？')) return;
    setBusy(true);
    try {
      await api.sendReminder(projectId, user.login_id);
      addToast('リマインドメールを送信しました');
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 仮スケ設定済みの案件について、管理者から営業担当へ日程確定の催促メールを送信
  const handleRemindConfirm = async () => {
    if (!confirm(`${project.sales_rep}さんへ日程確定の催促メールを送信しますか？`)) return;
    setBusy(true);
    try {
      await api.sendConfirmReminder(projectId);
      addToast('催促メールを送信しました');
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 確定済み案件のCS担当者を変更（管理者専用・変更通知メール送信）
  const handleUpdateConfirmedCs = async (names) => {
    if (!names.length) { addToast('CS担当者を1名以上選択してください', 'error'); return; }
    setEditingCs(true);
    try {
      const updated = await api.updateConfirmedCsMembers(projectId, names);
      setProject(p => ({ ...p, ...updated }));
      addToast('CS担当者を変更し、変更通知メールを送信しました');
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setEditingCs(false); }
  };

  const checkConflict = async (date, time) => {
    if (!date) { setConflicts(null); return; }
    const result = await api.getConflicts(date, time, projectId, projectArea).catch(() => null);
    setConflicts(result);
  };

  // 候補日の編集を開始（フォームに既存の値をセット）
  const handleEditCandidateStart = (candidate) => {
    setEditingCandidateId(candidate.id);
    setNewCandidate({
      date: candidate.candidate_date,
      date_to: candidate.candidate_date_to || '',
      time: candidate.candidate_time || '',
      cs_members: candidate.cs_members || [],
      sales_rep: candidate.sales_rep || project.sales_rep || '',
    });
    setConflicts(null);
    setShowAddForm(true);
  };

  const handleCancelEdit = () => {
    setEditingCandidateId(null);
    setNewCandidate({ date: '', date_to: '', time: '', cs_members: [], sales_rep: project?.sales_rep || '' });
    setConflicts(null);
    setShowAddForm(false);
  };

  // 「追加する」押下：入力チェック → 新規追加なら確認画面へ、編集ならそのまま保存
  const handleAddCandidate = (e) => {
    e.preventDefault();
    if (conflicts?.blocked || conflicts?.sales_reps?.length >= 2) { addToast('この日程は登録できません', 'error'); return; }
    if (!(newCandidate.cs_members || []).length) { addToast('CS担当者を1名以上選択してください', 'error'); return; }

    // 編集モードでなければ希望日数の上限チェック
    if (!editingCandidateId) {
      const maxDays = candidateCap(project);
      if ((project.candidates?.length || 0) >= maxDays) {
        addToast(`希望候補日数（${maxDays}日）を超えて登録することはできません`, 'error'); return;
      }
    }

    if (!editingCandidateId) { setShowCandConfirm(true); return; }
    saveCandidate();
  };

  // 実際の保存処理（確認画面の「この内容で登録する」、または編集の保存から呼ばれる）
  const saveCandidate = async () => {
    if (busy) return; // 二重登録防止
    setBusy(true);
    try {
      let updatedCands;
      if (editingCandidateId) {
        updatedCands = await api.updateCandidate(projectId, editingCandidateId, newCandidate);
        addToast('候補日を修正しました');
      } else {
        updatedCands = await api.addCandidate(projectId, newCandidate);
        addToast('候補日を追加しました');
      }
      setProject(p => ({ ...p, candidates: updatedCands }));
      setNewCandidate({ date: '', date_to: '', time: '', cs_members: [] });
      setEditingCandidateId(null);
      setConflicts(null);
      setShowAddForm(false);
      setShowCandConfirm(false);
      onRefresh();
    } catch (err) {
      // 失敗時は確認画面を閉じて入力フォームに戻す（入力内容は保持）
      setShowCandConfirm(false);
      addToast(err.message, 'error');
    }
    finally { setBusy(false); }
  };

  const handleDeleteCandidate = async (candidateId) => {
    const c = (project.candidates || []).find(x => x.id === candidateId);
    const label = c ? `${c.label || ''} ${formatCandDate(c)}`.trim() : 'この候補日';
    const remainingAfter = (project.candidates || []).length - 1;
    const notes = [];
    if (project.status === 'scheduled') {
      notes.push('※ 営業担当には自動で通知されません。必要に応じてメッセージでお知らせいただくか、候補日を整えてから「候補日の設定完了」で再通知してください。');
      if (remainingAfter === 0) notes.push('※ 候補日が0件になるため、案件は「候補日待ち」に戻ります。');
    }
    if (!confirm(`「${label}」を削除しますか？${notes.length ? '\n\n' + notes.join('\n') : ''}`)) return;
    setBusy(true);
    try {
      await api.deleteCandidate(projectId, candidateId);
      // ステータスが「候補日待ち」に戻る場合もあるため、案件ごと読み直す
      const fresh = await api.getProject(projectId);
      setProject(fresh);
      addToast('候補日を削除しました');
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 設定完了ボタン押下 → 不足チェック → 必要なら理由入力モーダル → API呼び出し
  const handleFinalizeCandidates = () => {
    const maxDays = candidateCap(project);
    const currentCount = project.candidates?.length || 0;
    if (currentCount > maxDays) { addToast(`希望候補日数（${maxDays}日）を超えています。${currentCount - maxDays}件削除してください`, 'error'); return; }
    if (currentCount === 0) { addToast('候補日を1件以上登録してください', 'error'); return; }
    // CS担当者必須チェック（すべての候補日に1名以上設定されているか）
    const missingCs = (project.candidates || []).some(c => !(c.cs_members || []).length);
    if (missingCs) { addToast('すべての候補日にCS担当者を1名以上設定してください', 'error'); return; }
    // 確認画面を表示（候補日が希望日数より少ない場合は、同じ画面で不足理由も入力）
    setShortageReason('');
    setShowFinalizeModal(true);
  };

  const doFinalize = async (reason) => {
    if (busy) return; // 二重送信防止（メールが2通飛ばないように）
    setBusy(true);
    try {
      // shortage_reason を保存（cs_membersは各候補日の設定がfinalize時にサーバー側で自動集約される）
      if (reason) {
        await api.updateProject(projectId, { shortage_reason: reason });
      }
      const updated = await api.finalizeCandidates(projectId);
      setProject(updated);
      setShowFinalizeModal(false);
      setShortageReason('');
      addToast('候補日の設定が完了し、通知メールを送信しました');
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const handleStatusChange = async (newStatus) => {
    setBusy(true);
    try {
      const updated = await api.updateProject(projectId, { status: newStatus });
      setProject(updated);
      addToast(`ステータスを「${STATUS_MAP[newStatus]?.label}」に変更しました`);
      onRefresh();
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 希望候補日数の上限に達していても、管理者が候補日を追加できるよう上限を1件増やす
  const handleIncreaseMaxDays = async () => {
    const maxDays = project.candidate_days || 1;
    setBusy(true);
    try {
      const updated = await api.updateProject(projectId, { candidate_days: maxDays + 1 });
      setProject(p => ({ ...p, ...updated, candidates: p.candidates }));
      addToast(`候補日の上限を${maxDays + 1}日に増やしました`);
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 希望候補日数を1日減らす（登録済みの候補日数より少なくはできない。サーバー側でも同じチェック）
  const handleDecreaseMaxDays = async () => {
    const maxDays = project.candidate_days || 1;
    const count = (project.candidates || []).length;
    if (maxDays <= 1) { addToast('希望候補日数は1日より少なくできません', 'error'); return; }
    if (maxDays - 1 < count) { addToast(`候補日が${count}件登録されています。先に不要な候補日を「削除」してください`, 'error'); return; }
    setBusy(true);
    try {
      const updated = await api.updateProject(projectId, { candidate_days: maxDays - 1 });
      setProject(p => ({ ...p, ...updated, candidates: p.candidates }));
      addToast(`候補日の上限を${maxDays - 1}日に減らしました`);
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 関連URLの編集（管理者・担当営業）。編集用の小さな画面を開き、行の追加・削除・コメント入力ができる
  const openUrlEditor = () => {
    const current = project.client_urls || [];
    setUrlDraft(current.length ? current.map(r => ({ url: r.url || '', label: r.label || '' })) : [{ url: '', label: '' }]);
    setShowUrlEditor(true);
  };
  const handleSaveUrls = async () => {
    const err = validateUrlRows(urlDraft);
    if (err) { addToast(err, 'error'); return; }
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.updateProject(projectId, { client_urls: cleanUrlRows(urlDraft) });
      setProject(p => ({ ...p, ...updated, candidates: p.candidates }));
      setShowUrlEditor(false);
      addToast('関連URLを更新しました');
    } catch (e) { addToast(e.message, 'error'); }   // 失敗時は編集画面を開いたまま（入力内容は残る）
    finally { setBusy(false); }
  };

  // 備考の編集（担当営業・管理者）
  const handleEditMemo = async () => {
    const next = window.prompt('備考を入力してください（50文字以内・必須）', project.memo || '');
    if (next === null) return; // キャンセル
    const trimmed = next.trim();
    if (!trimmed) { addToast('備考は必須です。空にはできません', 'error'); return; }
    if (trimmed.length > 50) { addToast('備考は50文字以内で入力してください', 'error'); return; }
    setBusy(true);
    try {
      const updated = await api.updateProject(projectId, { memo: trimmed });
      setProject(p => ({ ...p, ...updated, candidates: p.candidates }));
      addToast('備考を更新しました');
    } catch (err) { addToast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // 案件ごとのメッセージ送信（営業⇔管理者）
  // メッセージ送信。成功したら true を返す（入力欄を空にするかどうかの判定に使う）
  const handleSendMessage = async (body) => {
    if (!body.trim()) return false;
    setSendingMessage(true);
    try {
      const created = await api.sendMessage(projectId, {
        body,
        sender_name: user.name,
        sender_role: isAdmin ? 'admin' : 'sales',
        sender_login_id: user.login_id,
      });
      setMessages(m => [...m, created]);
      return true;
    } catch (err) { addToast(err.message, 'error'); return false; }
    finally { setSendingMessage(false); }
  };

  const handleDelete = async () => {
    if (!confirm('この案件を削除しますか？')) return;
    try {
      await api.deleteProject(projectId);
      addToast('案件を削除しました');
      onRefresh(); onBack();
    } catch (err) { addToast(err.message, 'error'); }
  };

  if (loading) return <div className="empty-state">読み込み中...</div>;
  if (!project) return <div className="empty-state">案件が見つかりません</div>;

  const isAdmin = user.role === 'admin';
  // 本人の案件：担当営業 または 依頼した営業（日程確定で担当営業が変わっても、依頼した本人は引き続き見られる）
  const isOwner = user.role === 'sales' && (project.sales_rep === user.name || project.requested_by === user.name);
  // CS受注案件（担当表から登録）を登録したCS部員本人。候補日・確定・日程変更・CS担当変更ができる
  const isCsOrigin = project.origin === 'cs';
  const isCsOwner = user.role === 'cs' && isCsOrigin && !!project.owner_user_id && project.owner_user_id === user.id;
  // 日程を動かせる人：管理者、またはCS受注案件の本人
  const canManage = isAdmin || isCsOwner;
  // 担当者として基本情報・メッセージを扱える人
  const isOwnerLike = isOwner || isCsOwner;
  const isCancelled = project.status === 'cancelled';
  const isConfirmed = project.status === 'confirmed';
  const isDelivered = project.status === 'delivered';
  const isPending = project.status === 'pending';
  const isScheduled = project.status === 'scheduled';

  const canEditCandidates = canManage && !isCancelled && !isDelivered && !isConfirmed;
  const hasAnyCandidates = (project.candidates?.length || 0) > 0;
  const canConfirm = hasAnyCandidates && (isOwnerLike || isAdmin) && !isCancelled && !isConfirmed && !isDelivered;
  // リマインドは営業担当が管理者へ候補日設定を促すための機能なので、営業（担当者）のみ
  const canRemind = isPending && isOwner && !isAdmin;
  // 仮スケ設定済みの案件について、管理者が営業担当へ日程確定を催促できる
  // CS受注案件は営業がいないため対象外
  const canRemindConfirm = isScheduled && isAdmin && hasAnyCandidates && !isCsOrigin;
  const canCancel = !isCancelled && !isDelivered;

  const cands = project.candidates || [];
  // CS受注案件は「希望候補日数」の依頼がないため、候補日は最大3件・1件以上あれば揃っている扱い（サーバー側と同じ）
  const maxDays = isCsOrigin ? 3 : (project.candidate_days || 1);
  const candidatesReady = isCsOrigin ? cands.length > 0 : cands.length === maxDays;
  const candidatesShort = cands.length < maxDays;
  const candidatesOver = cands.length > maxDays;

  const formatCandDate = (c) => {
    let s = formatDate(c.candidate_date);
    if (c.candidate_date_to) s += `〜${formatDate(c.candidate_date_to)}`;
    if (c.candidate_time) s += ` ${c.candidate_time}`;
    return s;
  };

  return (
    <>
      {/* 確定モーダル（管理者用・CS部員は設定完了時に選択済み） */}
      {showConfirmModal && confirmTarget && (
        <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:300,display:'flex',alignItems:'center',justifyContent:'center',padding:16 }}>
          <div style={{ background: 'var(--navy-mid)', boxShadow: 'var(--shadow)',border:'1px solid var(--glass-border)',borderRadius:20,padding:24,width:'100%',maxWidth:400 }}>
            <div style={{ fontWeight:700,fontSize:'1.1rem',marginBottom:16 }}>スケジュールを確定</div>

            <div style={{ padding:'10px 12px',background:'rgba(34,197,94,0.08)',border:'1px solid rgba(34,197,94,0.25)',borderRadius:8,marginBottom:16 }}>
              <div style={{ fontSize:'0.72rem',color:'var(--success)',marginBottom:2 }}>確定日</div>
              <div style={{ fontWeight:600,color:'var(--success)',fontSize:'1rem' }}>
                {formatCandDate(confirmTarget)}
              </div>
              {confirmTarget.sales_rep && (
                <div style={{ fontSize:'0.8rem',color:'var(--success)',marginTop:4 }}>
                  担当営業：{confirmTarget.sales_rep}
                </div>
              )}
            </div>

            {/* CS部員の確認表示（この候補日に設定済みのCS担当者） */}
            {(confirmTarget.cs_members || []).length > 0 && (
              <div style={{ padding:'8px 12px',background:'rgba(59,130,246,0.07)',border:'1px solid rgba(59,130,246,0.2)',borderRadius:8,marginBottom:16,fontSize:'0.82rem' }}>
                <div style={{ fontSize:'0.7rem',color:'var(--text-sub)',marginBottom:4 }}>この日程のCS担当者</div>
                {(confirmTarget.cs_members || []).map(name => (
                  <div key={name} style={{ color:'var(--accent-lt)' }}>✓ {name}</div>
                ))}
              </div>
            )}

            <div style={{ display:'flex',gap:8 }}>
              <button className="btn btn-ghost" style={{ flex:1 }} onClick={() => setShowConfirmModal(false)}>キャンセル</button>
              <button className="btn btn-success" style={{ flex:1 }} onClick={handleConfirmSchedule} disabled={busy}>
                {busy ? '確定中...' : '確定する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 関連URLの編集モーダル */}
      {showUrlEditor && (
        <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:300,display:'flex',alignItems:'center',justifyContent:'center',padding:16,overflowY:'auto' }}>
          <div style={{ background: 'var(--navy-mid)', boxShadow: 'var(--shadow)',border:'1px solid var(--glass-border)',borderRadius:20,padding:24,width:'100%',maxWidth:440,maxHeight:'92vh',overflowY:'auto' }}>
            <div style={{ fontWeight:700,fontSize:'1.1rem',marginBottom:4 }}>関連URLの編集</div>
            <div style={{ fontSize:'0.76rem',color:'var(--text-sub)',marginBottom:12,lineHeight:1.6 }}>
              URLごとにコメント（例：契約場所、納品場所）を付けられます。不要な行は「✕ 削除」で消してください。
            </div>
            <UrlListEditor rows={urlDraft} onChange={setUrlDraft} idPrefix="detail" />
            <div style={{ display:'flex',gap:8,marginTop:16 }}>
              <button type="button" className="btn btn-ghost" style={{ flex:1,whiteSpace:'nowrap' }} onClick={() => setShowUrlEditor(false)} disabled={busy}>キャンセル</button>
              <button type="button" className="btn btn-primary" style={{ flex:2 }} onClick={handleSaveUrls} disabled={busy}>{busy ? '保存中...' : '保存する'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 候補日の新規追加の確認モーダル */}
      {showCandConfirm && (
        <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:300,display:'flex',alignItems:'center',justifyContent:'center',padding:16,overflowY:'auto' }}>
          <div style={{ background: 'var(--navy-mid)', boxShadow: 'var(--shadow)',border:'1px solid var(--glass-border)',borderRadius:20,padding:24,width:'100%',maxWidth:400 }}>
            <div style={{ fontWeight:700,fontSize:'1.1rem',marginBottom:4 }}>候補日の登録内容の確認</div>
            <div style={{ fontSize:'0.78rem',color:'var(--text-sub)',marginBottom:14 }}>
              {project?.client_name}（{project?.case_id || ''}）／ 第{(project?.candidates?.length || 0) + 1}候補（希望候補日数：{project?.candidate_days || 1}日）
            </div>
            <div className="card" style={{ marginBottom:12 }}>
              {[
                ['日程', newCandidate.date_to && newCandidate.date_to !== newCandidate.date
                  ? `${formatDate(newCandidate.date)}〜${formatDate(newCandidate.date_to)}`
                  : formatDate(newCandidate.date)],
                ['開始時刻', newCandidate.time || '指定なし'],
                ['営業メンバー', newCandidate.sales_rep || project?.sales_rep || '—'],
                ['CS部員', (newCandidate.cs_members || []).join('、') || '—'],
              ].map(([k, v]) => (
                <div key={k} style={{ display:'flex',gap:10,padding:'6px 0',borderBottom:'1px solid var(--border)',fontSize:'0.88rem' }}>
                  <div style={{ width:84,flexShrink:0,color:'var(--text-sub)',fontSize:'0.78rem' }}>{k}</div>
                  <div style={{ flex:1,fontWeight:600,wordBreak:'break-all' }}>{v}</div>
                </div>
              ))}
            </div>
            {conflicts?.sales_reps?.length === 1 && (
              <div style={{ fontSize:'0.78rem',color:'var(--warning)',marginBottom:12 }}>
                この日時は {conflicts.sales_reps[0]}さんが仮抑え中です（登録は可能）
              </div>
            )}
            <div style={{ display:'flex',gap:8 }}>
              <button type="button" className="btn btn-ghost" style={{ flex:1,whiteSpace:'nowrap' }} onClick={() => setShowCandConfirm(false)} disabled={busy}>← 修正する</button>
              <button type="button" className="btn btn-primary" style={{ flex:2 }} onClick={saveCandidate} disabled={busy}>
                {busy ? '登録中...' : 'この内容で登録する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 候補日の設定完了の確認モーダル（不足時は理由入力も兼ねる） */}
      {showFinalizeModal && (() => {
        const maxD = project?.candidate_days || 1;
        const list = project?.candidates || [];
        const isShort = list.length < maxD;
        const csAll = [...new Set(list.flatMap(c => c.cs_members || []))];
        const handleOk = () => {
          if (isShort && !shortageReason.trim()) { addToast('不足理由を入力してください', 'error'); return; }
          doFinalize(isShort ? shortageReason.trim() : '');
        };
        return (
          <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:300,display:'flex',alignItems:'center',justifyContent:'center',padding:16,overflowY:'auto' }}>
            <div style={{ background: 'var(--navy-mid)', boxShadow: 'var(--shadow)',border:'1px solid var(--glass-border)',borderRadius:20,padding:24,width:'100%',maxWidth:420,maxHeight:'92vh',overflowY:'auto' }}>
              <div style={{ fontWeight:700,fontSize:'1.1rem',marginBottom:4 }}>候補日の設定内容の確認</div>
              <div style={{ fontSize:'0.78rem',color:'var(--text-sub)',marginBottom:14,lineHeight:1.6 }}>
                {project?.client_name}{project?.case_id ? `（${project.case_id}）` : ''}<br />
                担当営業：{project?.sales_rep || '—'} ／ 候補日 {list.length}/{maxD} 件
              </div>

              {list.map((c, idx) => (
                <div key={c.id} className="card" style={{ marginBottom:8,padding:'10px 12px' }}>
                  <div style={{ fontSize:'0.72rem',color:'var(--text-sub)',marginBottom:2 }}>{c.label || `第${idx + 1}候補`}</div>
                  <div style={{ fontWeight:600,fontSize:'0.92rem' }}>{formatCandDate(c)}</div>
                  <div style={{ fontSize:'0.75rem',color:'var(--text-sub)',marginTop:4,lineHeight:1.6 }}>
                    営業：{c.sales_rep || project?.sales_rep || '—'}<br />
                    CS：{(c.cs_members || []).join('、') || '—'}
                  </div>
                </div>
              ))}

              {isShort && (
                <div style={{ marginTop:12 }}>
                  <div style={{ fontSize:'0.82rem',color:'var(--warning)',fontWeight:600,marginBottom:6 }}>
                    候補日が希望日数（{maxD}日）より{maxD - list.length}件少ない状態です
                  </div>
                  <div className="form-group">
                    <label>不足理由 *</label>
                    <textarea
                      value={shortageReason}
                      onChange={e => setShortageReason(e.target.value)}
                      placeholder="希望日数を満たせなかった理由を入力してください"
                      style={{ minHeight:70 }}
                    />
                  </div>
                </div>
              )}

              <div style={{ fontSize:'0.75rem',color:'var(--text-sub)',margin:'10px 0 14px',lineHeight:1.6 }}>
                ※「設定完了」すると、担当営業{csAll.length ? `とCS部員（${csAll.join('、')}）` : ''}に通知メールが送信されます。送信後の取り消しはできません。
              </div>

              <div style={{ display:'flex',gap:8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex:1,whiteSpace:'nowrap' }} disabled={busy}
                  onClick={() => { setShowFinalizeModal(false); setShortageReason(''); }}>
                  ← 修正する
                </button>
                <button type="button" className="btn btn-success" style={{ flex:2 }} onClick={handleOk}
                  disabled={busy || (isShort && !shortageReason.trim())}>
                  {busy ? '送信中...' : isShort ? '理由を添えて設定完了' : 'この内容で設定完了'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* キャンセルモーダル */}
      {showCancelModal && (
        <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.7)',zIndex:300,display:'flex',alignItems:'center',justifyContent:'center',padding:16 }}>
          <div style={{ background: 'var(--navy-mid)', boxShadow: 'var(--shadow)',border:'1px solid var(--glass-border)',borderRadius:20,padding:24,width:'100%',maxWidth:380 }}>
            <div style={{ fontWeight:700,fontSize:'1.1rem',marginBottom:8,color:'var(--danger)' }}>キャンセル確認</div>
            <div style={{ fontSize:'0.82rem',color:'var(--text-sub)',marginBottom:16,lineHeight:1.6 }}>
              キャンセルすると候補日は削除されます。<br />{isAdmin ? 'キャンセル後も、管理者は「キャンセルを取り消す」で元に戻せます。' : 'キャンセル後に再開が必要な場合は、管理者に取り消しを依頼してください。'}
            </div>
            <div className="form-group">
              <label>キャンセル理由 *</label>
              <textarea value={cancelReason} onChange={e => setCancelReason(e.target.value)}
                placeholder="キャンセルの理由を入力してください" style={{ minHeight:80 }} autoFocus />
            </div>
            <div style={{ display:'flex',gap:8 }}>
              <button className="btn btn-ghost" style={{ flex:1 }} onClick={() => { setShowCancelModal(false); setCancelReason(''); }}>戻る</button>
              <button className="btn btn-danger" style={{ flex:1 }} onClick={handleCancel} disabled={busy||!cancelReason.trim()}>
                {busy ? '処理中...' : 'キャンセルする'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ヘッダー：戻る＋「…」メニュー（編集・状態変更・キャンセル・削除はここにまとめる） */}
      <div className="dt-bar">
        <button type="button" className="dt-back" onClick={onBack}><Icon name="chevronLeft" size={20} strokeWidth={2.2} />戻る</button>
        <DetailMenu items={[
          isAdmin && !isCancelled && { label: '案件情報を編集', icon: 'edit', onClick: () => setShowEditModal(true) },
          canManage && isConfirmed && { label: '日程変更（リスケ）', icon: 'calendar', onClick: () => setShowReschedule(true) },
          ...(isAdmin && !isCancelled ? Object.entries(STATUS_MAP)
            .filter(([key]) => key !== project.status && key !== 'cancelled')
            .map(([key, { label }]) => ({ label: `状態を「${label}」に変更`, icon: 'refresh', onClick: () => handleStatusChange(key), group: '管理者：状態の変更' })) : []),
          canCancel && { label: 'この案件をキャンセル', icon: 'ban', onClick: () => setShowCancelModal(true), danger: true, group: '取り消しが難しい操作' },
          isAdmin && { label: '案件を削除', icon: 'trash', onClick: handleDelete, danger: true, group: '取り消しが難しい操作' },
        ].filter(Boolean)} disabled={busy} />
      </div>

      {/* 案件の見出し */}
      <div className="dt-hero">
        <div className="dt-hero-top">
          {project.case_id && <span className="dt-id num">{project.case_id}</span>}
          <StatusBadge status={project.status} />
        </div>
        <h1 className="dt-title">{project.client_name}</h1>
        <p className="dt-sub">
          <span>{project.project_type || '—'}</span>
          <span><Icon name={DELIVERY_ICONS[project.delivery_method] || 'car'} size={15} />{DELIVERY_LABELS[project.delivery_method] || '—'}</span>
          {isCsOrigin
            ? <span className="cs-origin"><Icon name="wrench" size={13} />CS受注・{project.sales_rep}</span>
            : <span><Icon name="user" size={15} />営業 {project.sales_rep}</span>}
        </p>
      </div>
      {!isCancelled && <ProgressSteps status={project.status} />}
      {showEditModal && (
        <ProjectEditModal
          project={project}
          onClose={() => setShowEditModal(false)}
          onSaved={(updated) => {
            if (updated) setProject(p => ({ ...p, ...updated, candidates: p.candidates }));
            setShowEditModal(false);
            onRefresh();
          }}
          addToast={addToast}
        />
      )}

      {/* 確定バナー */}
      {isConfirmed && project.confirmed_date && (
        <div className="confirmed-banner">
          <span style={{ color:'var(--success-lt)', display:'flex' }}><Icon name="check" size={22} strokeWidth={2.6} /></span>
          <div style={{ flex:1 }}>
            <div style={{ fontSize:'0.72rem',color:'var(--success)',marginBottom:2 }}>確定日</div>
            <div className="date-text">{formatDateRange(project.confirmed_date, project.confirmed_date_to)}</div>
            {(project.cs_members||[]).length > 0 && (
              <div style={{ fontSize:'0.75rem',color:'var(--success)',marginTop:2 }}>CS担当：{project.cs_members.join('、')}</div>
            )}
            {canManage && (
              <div style={{ marginTop:8, display:'flex', gap:6, flexWrap:'wrap' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowReschedule(true)}
                  style={{ borderColor:'rgba(34,197,94,0.4)',color:'var(--success)' }}
                >
                  日程変更（リスケ）
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowEditCsPicker(true)}
                  disabled={editingCs}
                  style={{ borderColor:'rgba(34,197,94,0.4)',color:'var(--success)' }}
                >
                  CS担当者を変更
                </button>
                {showEditCsPicker && (
                  <StaffPicker
                    title="CS担当者を変更（変更通知メールを送信します）"
                    members={csMembers}
                    value={project.cs_members || []}
                    onChange={handleUpdateConfirmedCs}
                    onClose={() => setShowEditCsPicker(false)}
                    multi={true}
                    max={MAX_CS_PER_CANDIDATE}
                    addToast={addToast}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 日程変更（リスケ）の履歴：確定済み・納品済みの案件で、変更があった場合に表示 */}
      {(project.reschedule_history || []).length > 0 && (
        <div className="card" style={{ marginBottom:16, padding:'10px 14px' }}>
          <button type="button" onClick={() => setShowHistory(v => !v)} aria-expanded={showHistory}
            style={{ background:'none', border:'none', padding:0, color:'var(--text)', fontFamily:'inherit', fontSize:'0.85rem', fontWeight:600, cursor:'pointer', width:'100%', textAlign:'left' }}>
            日程変更（リスケ）の履歴：{project.reschedule_history.length}回 {showHistory ? '▲' : '▼'}
          </button>
          {showHistory && (
            <div style={{ marginTop:8, display:'flex', flexDirection:'column', gap:8 }}>
              {[...project.reschedule_history].reverse().map((h, i) => (
                <div key={i} style={{ fontSize:'0.78rem', lineHeight:1.6, borderTop: i ? '1px solid var(--border)' : 'none', paddingTop: i ? 8 : 0 }}>
                  <div style={{ color:'var(--text-sub)' }}>
                    {new Date(h.at).toLocaleString('ja-JP', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' })}　{h.by || '管理者'} が変更
                  </div>
                  <div>日時：{formatDateRange(h.old_date, h.old_date_to)} → <b>{formatDateRange(h.new_date, h.new_date_to)}</b></div>
                  {(h.old_cs || []).join() !== (h.new_cs || []).join() && (
                    <div>CS担当：{(h.old_cs || []).join('、') || 'なし'} → <b>{(h.new_cs || []).join('、')}</b></div>
                  )}
                  <div>理由：{h.reason}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {showReschedule && (
        <RescheduleModal
          project={project}
          projectArea={projectArea}
          csMembers={csMembers}
          onClose={() => setShowReschedule(false)}
          onSaved={(updated) => {
            if (updated) setProject(p => ({ ...p, ...updated }));
            setShowReschedule(false);
            setShowHistory(true);
            loadMessages();   // チャット欄に記録された変更内容を表示
            onRefresh();
          }}
          addToast={addToast}
        />
      )}

      {/* キャンセルバナー */}
      {isCancelled && (
        <div style={{ padding:'12px 14px',borderRadius:10,marginBottom:16,background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.3)' }}>
          <div style={{ fontSize:'0.72rem',color:'var(--danger)',marginBottom:4 }}>キャンセル済み</div>
          <div style={{ fontSize:'0.88rem' }}>理由：{project.cancel_reason || '—'}</div>
          {isAdmin ? (
            <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop:10 }} onClick={() => setShowRestore(true)}>
              キャンセルを取り消す
            </button>
          ) : (
            <div style={{ fontSize:'0.75rem',color:'var(--text-sub)',marginTop:6 }}>再開が必要な場合は管理者にご連絡ください</div>
          )}
        </div>
      )}
      {showRestore && (
        <RestoreModal
          project={project}
          onClose={() => setShowRestore(false)}
          onSaved={(updated) => {
            if (updated) setProject(p => ({ ...p, ...updated }));
            setShowRestore(false);
            loadMessages();   // チャット欄に記録された取り消し内容を表示
            onRefresh();
          }}
          addToast={addToast}
        />
      )}
      {/* キャンセル・取り消しの履歴（取り消しが1回以上あった案件のみ表示） */}
      {(project.cancel_history || []).some(h => h.type === 'restore') && (
        <div className="card" style={{ marginBottom: 16, padding: '10px 12px' }}>
          <button type="button" onClick={() => setShowCancelHistory(v => !v)}
            style={{ background:'none',border:'none',padding:0,color:'var(--text)',fontSize:'0.84rem',cursor:'pointer',width:'100%',textAlign:'left' }}>
            キャンセル・取り消しの履歴：{project.cancel_history.length}件 {showCancelHistory ? '▲' : '▼'}
          </button>
          {showCancelHistory && (
            <div style={{ marginTop: 8 }}>
              {[...project.cancel_history].reverse().map((h, i) => (
                <div key={i} style={{ fontSize:'0.78rem',lineHeight:1.6,padding:'6px 0',borderTop: i ? '1px solid var(--glass-border)' : 'none' }}>
                  <div style={{ color:'var(--text-sub)' }}>{formatDateTime(h.at)}　{h.by}</div>
                  <div><b>{h.type === 'restore' ? `キャンセル取り消し（→ ${h.to === 'confirmed' ? '日程確定' : '候補日待ち'}）` : 'キャンセル'}</b></div>
                  <div>理由：{h.reason || '—'}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 案件情報（ラベルと値の一覧。見出しと重なる案件ID・状態はここには出さない） */}
      <dl className="card dt-info">
        {project.requested_by && project.requested_by !== project.sales_rep && (
          <div className="dt-row"><dt>依頼した営業</dt><dd>{project.requested_by}</dd></div>
        )}
        {!isCsOrigin && <div className="dt-row"><dt>希望候補日数</dt><dd className="num">{maxDays}日分</dd></div>}
        {(project.cs_members||[]).length > 0 && !isConfirmed && (
          <div className="dt-row"><dt>CS担当者</dt><dd>{project.cs_members.join('、')}</dd></div>
        )}
        {project.confirmed_date && !isConfirmed && (
          <div className="dt-row"><dt>確定日時</dt><dd className="num">{formatDateRange(project.confirmed_date, project.confirmed_date_to)}</dd></div>
        )}
        {project.shortage_reason && (
          <div className="dt-row"><dt>不足理由</dt><dd style={{ color:'var(--warning)' }}>{project.shortage_reason}</dd></div>
        )}
        {(isOwnerLike || isAdmin) && (
          <div className="dt-row">
            <dt>関連URL</dt>
            <dd>
              <UrlListView rows={project.client_urls} />
              <button className="btn btn-ghost btn-sm" onClick={openUrlEditor} disabled={busy} style={{ marginTop: (project.client_urls || []).length ? 6 : 0 }}>
                {(project.client_urls || []).length ? '編集' : '＋ 追加'}
              </button>
            </dd>
          </div>
        )}
        <div className="dt-row"><dt>最終更新</dt><dd className="num">{formatDateTime(project.updated_at)}</dd></div>
      </dl>

      {(project.memo || isOwnerLike || isAdmin) && (
        <div className="card">
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom: project.memo ? 8 : 0 }}>
            <div className="section-title" style={{ marginBottom:0 }}>備考</div>
            {(isOwnerLike || isAdmin) && (
              <button className="btn btn-ghost btn-sm" onClick={handleEditMemo} disabled={busy} style={{ padding:'2px 8px', fontSize:'0.72rem' }}>
                {project.memo ? '編集' : '+ 追加'}
              </button>
            )}
          </div>
          {project.memo ? (
            <div style={{ fontSize:'0.9rem',lineHeight:1.6 }}>{project.memo}</div>
          ) : (isOwnerLike || isAdmin) ? (
            <div style={{ fontSize:'0.85rem', color:'var(--text-sub)' }}>未登録</div>
          ) : null}
        </div>
      )}

      {/* 候補日セクション */}
      {!isCancelled && (
        <div className="card" ref={candRef} style={{ scrollMarginTop: 80 }}>
          {/* 仮スケ設定済み：自動キャンセル予定日（確定期限）と、管理者の延長ボタン */}
          {isScheduled && (
            <AutoCancelInfo project={project} isAdmin={isAdmin} addToast={addToast}
              onUpdated={(updated) => { setProject(p => ({ ...p, ...updated })); loadMessages(); onRefresh(); }} />
          )}
          <div style={{ display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12 }}>
            <div className="section-title" style={{ marginBottom:0 }}>{isConfirmed ? '確定スケジュール' : '候補日'}</div>
            <div style={{ display:'flex', gap:6, flexWrap:'wrap', justifyContent:'flex-end' }}>
              {canEditCandidates && !editingCandidateId && !isCsOrigin && (
                // 希望候補日数の増減（−：登録済みの候補日数より少なくはできない）。CS受注案件は最大3件固定のため出さない
                <div style={{ display:'flex', alignItems:'center', gap:4, fontSize:'0.75rem', color:'var(--text-sub)', whiteSpace:'nowrap' }}>
                  候補日数
                  <button className="btn btn-ghost btn-sm" onClick={handleDecreaseMaxDays} aria-label="候補日数を1日減らす"
                    disabled={busy || maxDays <= 1 || maxDays - 1 < cands.length}
                    title={maxDays - 1 < cands.length ? '登録済みの候補日より少なくはできません（先に候補日を削除してください）' : '希望候補日数を1日減らします'}
                    style={{ padding:'2px 10px', minWidth:32 }}>−</button>
                  <b style={{ color:'var(--text)', minWidth:28, textAlign:'center' }}>{maxDays}日</b>
                  <button className="btn btn-ghost btn-sm" onClick={handleIncreaseMaxDays} aria-label="候補日数を1日増やす"
                    disabled={busy || maxDays >= 10} title="希望候補日数を1日増やして、追加で候補日を登録できるようにします"
                    style={{ padding:'2px 10px', minWidth:32 }}>＋</button>
                </div>
              )}
              {canEditCandidates && cands.length < maxDays && !editingCandidateId && (
                <button className="btn btn-ghost btn-sm" onClick={() => {
                  setEditingCandidateId(null);
                  if (!showAddForm) setNewCandidate(c => ({ ...c, sales_rep: c.sales_rep || project.sales_rep || '' }));
                  setShowAddForm(v => !v);
                }}>
                  {showAddForm ? '閉じる' : '+ 追加'}
                </button>
              )}
            </div>
          </div>

          {/* 候補日追加フォーム */}
          {showAddForm && canEditCandidates && (
            <form onSubmit={handleAddCandidate} style={{ marginBottom:12,padding:12,background:'rgba(59,130,246,0.06)',borderRadius:8,border:'1px solid rgba(59,130,246,0.2)' }}>
              <div style={{ fontSize:'0.78rem',color:'var(--text-sub)',marginBottom:8 }}>
                {editingCandidateId
                  ? `候補日を修正（希望候補日数：${maxDays}日）`
                  : `第${cands.length+1}候補を追加（希望候補日数：${maxDays}日）`}
              </div>
              <div className="date-range-row" style={{ marginBottom:6 }}>
                <div className="date-range-field">
                  <div className="date-range-field-label"><span>開始日 *</span></div>
                  <input type="date" value={newCandidate.date}
                    onChange={e => { setNewCandidate(c => ({ ...c, date: e.target.value })); checkConflict(e.target.value, newCandidate.time); }} required />
                </div>
                <div className="date-range-field">
                  <div className="date-range-field-label">
                    <span>終了日（期間指定の場合）</span>
                    {newCandidate.date_to && (
                      <button type="button" className="date-range-clear-btn"
                        onClick={() => setNewCandidate(c => ({ ...c, date_to: '' }))}>
                        取消
                      </button>
                    )}
                  </div>
                  <input type="date" value={newCandidate.date_to}
                    onChange={e => setNewCandidate(c => ({ ...c, date_to: e.target.value }))}
                    min={newCandidate.date} />
                </div>
              </div>
              <div style={{ marginBottom:8 }}>
                <div style={{ fontSize:'0.72rem',color:'var(--text-sub)',marginBottom:4 }}>開始時刻（任意）</div>
                <input type="time" style={{ width:130 }} value={newCandidate.time}
                  onChange={e => { setNewCandidate(c => ({ ...c, time: e.target.value })); checkConflict(newCandidate.date, e.target.value); }} />
              </div>
              {/* 候補日ごとの営業メンバー選択（管理者のみ） */}
              {isAdmin && !isCsOrigin && salesUsers.length > 0 && (
                <div className="form-group" style={{ marginBottom:8 }}>
                  <div style={{ fontSize:'0.72rem', color:'var(--text-sub)', marginBottom:6, fontWeight:600, textTransform:'none', letterSpacing:0 }}>
                    この候補日の営業メンバー
                  </div>
                  <button
                    type="button"
                    className={`picker-trigger${!newCandidate.sales_rep ? ' empty' : ''}`}
                    onClick={() => setShowCandidateSalesPicker(true)}
                  >
                    <span className="picker-trigger-chips">
                      {newCandidate.sales_rep
                        ? <span className="picker-trigger-chip">{newCandidate.sales_rep}</span>
                        : '営業メンバーを選択'}
                    </span>
                    <span className="picker-trigger-arrow">▼</span>
                  </button>
                  {showCandidateSalesPicker && (
                    <StaffPicker
                      title="この候補日の営業メンバー"
                      members={salesUsers}
                      value={newCandidate.sales_rep ? [newCandidate.sales_rep] : []}
                      onChange={(names) => setNewCandidate(prev => ({ ...prev, sales_rep: names[0] || '' }))}
                      onClose={() => setShowCandidateSalesPicker(false)}
                      multi={false}
                      addToast={addToast}
                    />
                  )}
                </div>
              )}
              {/* 候補日ごとのCS部員選択（管理者のみ・必須） */}
              {canManage && csMembers.length > 0 && (
                <div className="form-group" style={{ marginBottom:8 }}>
                  <div style={{ fontSize:'0.72rem',color:'var(--text-sub)',marginBottom:6,fontWeight:600,textTransform:'none',letterSpacing:0 }}>
                    この候補日のCS部員 *（1〜{MAX_CS_PER_CANDIDATE}名）
                  </div>
                  <button
                    type="button"
                    className={`picker-trigger${(newCandidate.cs_members||[]).length === 0 ? ' empty' : ''}`}
                    onClick={() => setShowCandidateCsPicker(true)}
                  >
                    <span className="picker-trigger-chips">
                      {(newCandidate.cs_members || []).length > 0
                        ? newCandidate.cs_members.map(name => (
                            <span key={name} className="picker-trigger-chip">{name}</span>
                          ))
                        : 'CS部員を選択（必須）'}
                    </span>
                    <span className="picker-trigger-arrow">▼</span>
                  </button>
                  {showCandidateCsPicker && (
                    <StaffPicker
                      title="この候補日のCS部員（必須）"
                      members={csMembers}
                      value={newCandidate.cs_members || []}
                      onChange={(names) => setNewCandidate(prev => ({ ...prev, cs_members: names }))}
                      onClose={() => setShowCandidateCsPicker(false)}
                      multi={true}
                      max={MAX_CS_PER_CANDIDATE}
                      addToast={addToast}
                    />
                  )}
                </div>
              )}
              {conflicts && (
                conflicts.blocked ? (
                  <div style={{ fontSize:'0.78rem',color:'var(--danger)',marginBottom:8 }}>
                    管理者により予定不可{conflicts.blockedInfo?.reason ? `（${conflicts.blockedInfo.reason}）` : ''}
                  </div>
                ) : conflicts.sales_reps?.length >= 2 ? (
                  <div style={{ fontSize:'0.78rem',color:'var(--danger)',marginBottom:8 }}>
                    {conflicts.sales_reps.join('さんと ')}さんが抑えているため登録不可
                  </div>
                ) : conflicts.sales_reps?.length === 1 ? (
                  <div style={{ fontSize:'0.78rem',color:'var(--warning)',marginBottom:8 }}>
                    {conflicts.sales_reps[0]}さんが仮抑え中（登録は可能）
                  </div>
                ) : null
              )}
              <div style={{ display:'flex',gap:8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleCancelEdit}>キャンセル</button>
                <button type="submit" className="btn btn-primary btn-sm"
                  disabled={busy || conflicts?.blocked || conflicts?.sales_reps?.length >= 2 || !(newCandidate.cs_members||[]).length}>
                  {editingCandidateId ? '修正を保存' : '確認画面へ'}
                </button>
              </div>
            </form>
          )}

          {/* 確定済み表示 */}
          {isConfirmed && project.confirmed_date && (
            <div style={{ padding:'12px 14px',borderRadius:8,background:'rgba(34,197,94,0.08)',border:'1px solid rgba(34,197,94,0.25)' }}>
              <div style={{ fontSize:'1rem',fontWeight:600,color:'var(--success)' }}>{formatDateRange(project.confirmed_date, project.confirmed_date_to)}</div>
            </div>
          )}

          {/* 候補日一覧 */}
          {!isConfirmed && cands.length === 0 && (
            <div style={{ color:'var(--text-sub)',fontSize:'0.85rem' }}>
              {isPending ? '管理者が候補日を設定します（営業からの設定はできません）' : '候補日がありません'}
            </div>
          )}
          {!isConfirmed && cands.map(c => (
            <div key={c.id} className="confirm-card">
              <div style={{ flex:1 }}>
                <div style={{ fontSize:'0.72rem',color:'var(--text-sub)',marginBottom:2 }}>{c.label}</div>
                <div className="confirm-date">{formatCandDate(c)}</div>
                {c.sales_rep && !isCsOrigin && (
                  <div style={{ fontSize:'0.72rem',color:'var(--text-sub)',marginTop:3 }}>
                    {c.sales_rep}
                  </div>
                )}
                {(c.cs_members || []).length > 0 && (
                  <div style={{ fontSize:'0.72rem',color:'var(--accent-lt)',marginTop:3 }}>
                    CS：{(c.cs_members || []).join('、')}
                  </div>
                )}
              </div>
              <div style={{ display:'flex',gap:8 }}>
                {canEditCandidates && (
                  <button className="btn btn-ghost btn-sm" onClick={() => handleEditCandidateStart(c)} disabled={busy}>
                    編集
                  </button>
                )}
                {canConfirm && (
                  isAdmin
                    ? <button className="btn btn-success btn-sm" onClick={() => openConfirmModal(c)} disabled={busy}>確定</button>
                    : <button className="btn btn-success btn-sm" onClick={() => handleConfirmDirect(c)} disabled={busy}>確定</button>
                )}
                {canEditCandidates && (
                  <button className="btn btn-ghost btn-sm" onClick={() => handleDeleteCandidate(c.id)} disabled={busy}
                    style={{ color:'var(--danger)',borderColor:'rgba(239,68,68,0.3)' }}>削除</button>
                )}
              </div>
            </div>
          ))}

          {/* 進捗表示・CS部員選択・設定完了ボタン（管理者のみ） */}
          {!isConfirmed && canManage && (isPending || isScheduled) && (
            <div style={{ marginTop:12 }}>
              {/* 進捗バー */}
              <div style={{
                padding:'8px 12px',borderRadius:8,marginBottom:12,fontSize:'0.8rem',
                background: candidatesReady ? 'rgba(34,197,94,0.08)' : candidatesOver ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)',
                border: `1px solid ${candidatesReady ? 'rgba(34,197,94,0.25)' : candidatesOver ? 'rgba(239,68,68,0.25)' : 'rgba(245,158,11,0.25)'}`,
                color: candidatesReady ? 'var(--success)' : candidatesOver ? 'var(--danger)' : 'var(--warning)',
              }}>
                {candidatesReady && `候補日 ${cands.length}/${maxDays} 件 — 希望日数ちょうどです`}
                {candidatesOver && `候補日 ${cands.length}/${maxDays} 件 — 希望日数を超えています。${cands.length - maxDays}件削除してください`}
                {candidatesShort && `候補日 ${cands.length}/${maxDays} 件 — あと${maxDays - cands.length}件追加してください`}
              </div>

              {/* 候補日ごとのCS担当まとめ表示 */}
              {(() => {
                const allCs = [...new Set(cands.flatMap(c => c.cs_members || []))];
                return allCs.length > 0 ? (
                  <div style={{ marginBottom:12,padding:'8px 12px',background:'rgba(59,130,246,0.06)',border:'1px solid rgba(59,130,246,0.2)',borderRadius:8 }}>
                    <div style={{ fontSize:'0.72rem',color:'var(--text-sub)',marginBottom:4 }}>設定済みCS担当者（各候補日に設定）</div>
                    <div style={{ fontSize:'0.85rem',color:'var(--accent-lt)' }}>{allCs.join('、')}</div>
                    <div style={{ fontSize:'0.7rem',color:'var(--text-sub)',marginTop:4 }}>
                      ※ 各候補日のCS部員は候補日追加フォームで変更できます
                    </div>
                  </div>
                ) : (
                  <div style={{ marginBottom:12,padding:'8px 12px',background:'rgba(255,255,255,0.03)',border:'1px solid var(--border)',borderRadius:8,fontSize:'0.8rem',color:'var(--text-sub)' }}>
                    CS部員未選択（候補日追加フォームで選択してください）
                  </div>
                );
              })()}

              <div style={{ fontSize:'0.76rem', color:'var(--text-sub)' }}>
                準備ができたら、画面下の「候補日の設定完了」で営業へ通知します。
              </div>
            </div>
          )}
        </div>
      )}

      {/* メッセージ（営業⇔管理者のやり取り） */}
      {(isOwnerLike || isAdmin) && (
        <div className="card" ref={chatRef} style={{ scrollMarginTop: 70 }}>
          <div className="section-title">メッセージ（営業・管理者間の連絡）</div>
          <div style={{ fontSize:'0.72rem', color:'var(--text-sub)', marginTop:-6, marginBottom:8 }}>
            {messages.length ? `これまでのやり取り ${messages.length}件（古い順・最新が一番下）` : '仮スケ設定後・日程確定後も、この欄でやり取りできます'}
          </div>
          <div ref={chatListRef} style={{
            display:'flex', flexDirection:'column', gap:8,
            maxHeight:380, overflowY:'auto', marginBottom:12,
            padding: messages.length ? '4px 2px' : 0,
          }}>
            {messagesLoading ? (
              <div style={{ fontSize:'0.8rem', color:'var(--text-sub)', textAlign:'center', padding:'12px 0' }}>読み込み中...</div>
            ) : messages.length === 0 ? (
              <div style={{ fontSize:'0.8rem', color:'var(--text-sub)', textAlign:'center', padding:'12px 0' }}>まだメッセージはありません</div>
            ) : messages.map(m => {
              const mine = m.sender_login_id === user.login_id;
              const stamp = findStamp(m.body);
              return (
                <div key={m.id} className={`msg${mine ? ' mine' : ''}${stamp ? ' is-stamp' : ''}`}>
                  <div className="msg-meta">
                    <span className="msg-name">{m.sender_name}</span>
                    <span className={`msg-role ${m.sender_role === 'admin' ? 'admin' : m.sender_role === 'cs' ? 'cs' : 'sales'}`}>{m.sender_role === 'admin' ? '管理者' : m.sender_role === 'cs' ? 'CS' : '営業'}</span>
                    <span className="num">{formatDateTime(m.created_at)}</span>
                  </div>
                  {stamp ? (
                    <div className="msg-stamp"><span className="msg-stamp-emoji">{stamp.emoji}</span><span className="msg-stamp-text">{stamp.text}</span></div>
                  ) : (
                    <div className="msg-body">{m.body}</div>
                  )}
                </div>
              );
            })}
          </div>
          <MessageComposer onSend={handleSendMessage} sending={sendingMessage} />
        </div>
      )}

      {/* 画面下に固定する操作バー：その時点で一番やるべき操作を1つだけ大きく出す */}
      <ActionBar
        messageCount={(isOwnerLike || isAdmin) ? messages.length : null}
        onMessages={() => chatRef.current?.scrollIntoView({ behavior:'smooth', block:'start' })}
        primary={(() => {
          const toCands = () => candRef.current?.scrollIntoView({ behavior:'smooth', block:'start' });
          if (isCsOwner && isScheduled && hasAnyCandidates) return { label: '候補日から日程を確定する', onClick: toCands, tone: 'success' };
          if (isAdmin && isPending) {
            if (cands.length) return { label: '候補日の設定完了（営業へ通知）', onClick: handleFinalizeCandidates, tone: 'success' };
            if (canEditCandidates) return { label: '候補日を追加する', onClick: () => {
              setEditingCandidateId(null);
              setNewCandidate(c => ({ ...c, sales_rep: c.sales_rep || project.sales_rep || '' }));
              setShowAddForm(true); setTimeout(toCands, 50);
            } };
          }
          if (canRemindConfirm) return { label: `${project.sales_rep}さんへ日程確定を催促`, onClick: handleRemindConfirm };
          if (canRemind) return { label: 'リマインドを送る（管理者・自分へメール）', onClick: handleRemind, tone: 'warn' };
          if (isOwner && canConfirm) return { label: '候補日から日程を確定する', onClick: toCands, tone: 'success' };
          return null;
        })()}
        disabled={busy}
      />
    </>
  );
}

// ── 進み具合（依頼 → 候補日の提示 → 日程確定 → 納品） ─────────
const STEPS = ['依頼', '候補日の提示', '日程確定', '納品'];
// 状態ごとに「いま進めている段階」の番号（0始まり）。納品済みはすべて完了
const CURRENT_STEP = { pending: 1, scheduled: 2, confirmed: 3, delivered: 4 };
function ProgressSteps({ status }) {
  const cur = CURRENT_STEP[status] ?? 1;
  return (
    <ol className="dt-steps" aria-label="進み具合">
      {STEPS.map((label, i) => {
        const state = i < cur ? 'done' : i === cur ? 'current' : 'todo';
        return (
          <li key={label} className={`dt-step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="dt-step-dot">{state === 'done' && <Icon name="check" size={13} strokeWidth={3} />}</span>
            <span className="dt-step-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

// ── 「…」メニュー（頻度の低い操作・取り消しにくい操作をまとめる） ──
function DetailMenu({ items, disabled }) {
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
  if (!items.length) return null;
  let lastGroup = null;
  return (
    <div className="acct" ref={ref}>
      <button type="button" className="dt-more" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open}
        aria-label="その他の操作（編集・キャンセル・削除など）"><Icon name="more" size={20} /></button>
      {open && (
        <div className="acct-menu dt-menu" role="menu">
          {items.map((it, i) => {
            const head = it.group && it.group !== lastGroup ? it.group : null;
            lastGroup = it.group || null;
            return (
              <div key={i}>
                {head && <div className="dt-menu-group">{head}</div>}
                <button type="button" role="menuitem" className={`acct-item${it.danger ? ' danger' : ''}`} disabled={disabled}
                  onClick={() => { setOpen(false); it.onClick(); }}>
                  <Icon name={it.icon} />{it.label}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── 画面下の操作バー ─────────────────────────────────
function ActionBar({ primary, messageCount, onMessages, disabled }) {
  if (!primary && messageCount === null) return null;
  const cls = primary?.tone === 'success' ? 'btn-success' : primary?.tone === 'ghost' ? 'btn-ghost' : primary?.tone === 'warn' ? 'btn-warn' : 'btn-primary';
  return (
    <div className="dt-actionbar">
      <div className="dt-actionbar-in">
        {messageCount !== null && (
          <button type="button" className={`dt-msg-btn${primary ? '' : ' wide'}`} onClick={onMessages}
            aria-label={`メッセージ（${messageCount}件）`}>
            <Icon name="message" size={22} />
            {!primary && <span>メッセージ</span>}
            {messageCount > 0 && <span className="dt-msg-count num">{messageCount}</span>}
          </button>
        )}
        {primary && (
          <button type="button" className={`btn ${cls} dt-primary`} onClick={primary.onClick} disabled={disabled}>{primary.label}</button>
        )}
      </div>
    </div>
  );
}
