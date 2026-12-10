// 画面共通の定数（案件登録と案件情報の編集で同じ選択肢を使うため、ここで一元管理する）
export const PROJECT_TYPES = ['新規納品', '増設納品', 'PC入替え', 'I/O機器納品', '打合せ', '調査'];
export const DELIVERY_LABELS = { remote: 'リモート', onsite: '現地訪問' };
export const DELIVERY_ICONS = { remote: 'monitor', onsite: 'car' }; // components/Icon.jsx のアイコン名
export const MEMO_MAX = 50; // 備考の文字数上限（サーバー側と同じ）
export const MAX_CS_PER_CANDIDATE = 3; // 1候補日あたりのCS担当者の上限（サーバー側と同じ値）

// 担当表で登録する「案件以外の予定」。key はサーバー（MEMBER_SCHEDULE_KINDS）と同じにすること
// tone：表示色のグループ（off＝休み系、away＝外出系、remote＝在宅）
export const MEMBER_SCHEDULE_KINDS = [
  { key: 'annual', label: '年休',     tone: 'off' },
  { key: 'am_off', label: '午前休',   tone: 'off' },
  { key: 'pm_off', label: '午後休',   tone: 'off' },
  { key: 'out',    label: '外出',     tone: 'away' },
  { key: 'trip',   label: '出張',     tone: 'away' },
  { key: 'remote', label: '在宅勤務', tone: 'remote' },
];
export const MEMBER_SCHEDULE_NOTE_MAX = 50;
