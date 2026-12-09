// メッセージ入力欄（案件詳細の「メッセージ」）
// ・改行：Enter で改行。送信は「送信」ボタン（PCは Ctrl+Enter／⌘+Enter でも送信）
//   ※ Enter で送信にすると、スマホや日本語入力の変換確定で誤送信しやすいため
// ・絵文字：入力中の位置に差し込む
// ・スタンプ：選ぶと1件のメッセージとしてすぐ送る（本文は「絵文字＋ひとこと」の普通の文字なので、
//   通知メールや Power Automate 側でもそのまま読める。サーバー側の変更は不要）
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import Icon from './Icon';

export const STAMPS = [
  { emoji: '👍', text: '了解しました' },
  { emoji: '🙏', text: 'よろしくお願いします' },
  { emoji: '🙇', text: 'ありがとうございます' },
  { emoji: '👀', text: '確認します' },
  { emoji: '✅', text: '対応しました' },
  { emoji: '⏳', text: '少々お待ちください' },
  { emoji: '📞', text: 'お電話します' },
  { emoji: '🎉', text: 'お疲れさまでした' },
];
const stampBody = s => `${s.emoji} ${s.text}`;
/** 本文がスタンプそのものなら、そのスタンプを返す（表示を大きくするため） */
export function findStamp(body) {
  const t = String(body || '').trim();
  return STAMPS.find(s => stampBody(s) === t) || null;
}

const EMOJIS = [
  '😊', '😄', '🙂', '😅', '😂', '🥲', '😢', '😮', '🤔', '😌',
  '🙇', '🙏', '👍', '👌', '👏', '🙌', '💪', '✨', '🎉', '💦',
  '✅', '⭕', '❌', '⚠️', '❗', '❓', '💡', '📝', '📅', '⏰',
  '📞', '📧', '📦', '🚗', '🖥️', '🏢', '📍', '🔧', '☀️', '☔',
];
const MAX_LEN = 1000; // サーバー側の上限と同じ

export default function MessageComposer({ onSend, sending }) {
  const [text, setText] = useState('');
  const [panel, setPanel] = useState(null); // null | 'emoji' | 'stamp'
  const taRef = useRef(null);
  const wrapRef = useRef(null);
  const caretRef = useRef(null); // 絵文字を差し込む位置（パネルを開くとカーソル位置が失われるため保存）
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  // キーボードショートカットの案内はPC（マウス操作）のときだけ出す
  const canHover = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;

  // 入力に合わせて高さを伸ばす（最大6行程度、それ以上は欄の中でスクロール）
  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 168)}px`;
  }, [text]);

  // パネルの外を押したら閉じる
  useEffect(() => {
    if (!panel) return;
    const onDown = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setPanel(null); };
    const onKey = e => { if (e.key === 'Escape') setPanel(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [panel]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    const ok = await onSend(body);
    if (ok) { setText(''); setPanel(null); }
  };

  const sendStamp = async (s) => {
    if (sending) return;
    const ok = await onSend(stampBody(s));
    if (ok) setPanel(null);
  };

  const rememberCaret = () => {
    const ta = taRef.current;
    if (ta) caretRef.current = [ta.selectionStart, ta.selectionEnd];
  };

  const insertEmoji = (em) => {
    const ta = taRef.current;
    const [start, end] = caretRef.current || [text.length, text.length];
    const next = text.slice(0, start) + em + text.slice(end);
    if (next.length > MAX_LEN) return;
    setText(next);
    const pos = start + em.length;
    caretRef.current = [pos, pos];
    // スマホでキーボードが勝手に開かないよう、フォーカスはPCのときだけ戻す
    if (ta && window.matchMedia?.('(hover: hover)').matches) {
      requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(pos, pos); });
    }
  };

  const onKeyDown = (e) => {
    // 日本語変換中の Enter は無視（変換確定で送信されないように）
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
  };

  const togglePanel = (p) => { rememberCaret(); setPanel(cur => (cur === p ? null : p)); };
  const len = text.length;

  return (
    <div className="mc" ref={wrapRef}>
      {panel === 'emoji' && (
        <div className="mc-panel" role="dialog" aria-label="絵文字を選ぶ">
          <div className="mc-emojis">
            {EMOJIS.map(em => (
              <button key={em} type="button" className="mc-emoji" onClick={() => insertEmoji(em)} aria-label={`絵文字 ${em}`}>{em}</button>
            ))}
          </div>
        </div>
      )}
      {panel === 'stamp' && (
        <div className="mc-panel" role="dialog" aria-label="スタンプを送る">
          <div className="mc-panel-note">選ぶとすぐに送信されます</div>
          <div className="mc-stamps">
            {STAMPS.map(s => (
              <button key={s.text} type="button" className="mc-stamp" onClick={() => sendStamp(s)} disabled={sending}>
                <span className="mc-stamp-emoji">{s.emoji}</span>
                <span className="mc-stamp-text">{s.text}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mc-box">
        <textarea
          ref={taRef}
          className="mc-input"
          rows={1}
          value={text}
          maxLength={MAX_LEN}
          onChange={e => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onSelect={rememberCaret}
          onBlur={rememberCaret}
          placeholder="メッセージを入力（Enterで改行）"
          aria-label="メッセージ"
          disabled={sending}
        />
        <div className="mc-tools">
          <button type="button" className={`mc-tool${panel === 'emoji' ? ' on' : ''}`} onClick={() => togglePanel('emoji')}
            aria-label="絵文字" aria-expanded={panel === 'emoji'}><Icon name="smile" size={20} /></button>
          <button type="button" className={`mc-tool${panel === 'stamp' ? ' on' : ''}`} onClick={() => togglePanel('stamp')}
            aria-label="スタンプ" aria-expanded={panel === 'stamp'}><Icon name="sticker" size={20} /></button>
          <span className="mc-hint">{len > MAX_LEN - 100 ? <span className="num" style={{ color: 'var(--warning)' }}>{len} / {MAX_LEN}</span> : (canHover ? (isMac ? '⌘+Enterでも送信' : 'Ctrl+Enterでも送信') : '')}</span>
          <button type="button" className="btn btn-primary btn-sm mc-send" onClick={send} disabled={sending || !text.trim()}>
            <Icon name="send" size={16} />{sending ? '送信中…' : '送信'}
          </button>
        </div>
      </div>
    </div>
  );
}
