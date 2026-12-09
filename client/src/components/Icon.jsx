// 線のアイコン（A案デザイン）。絵文字は端末ごとに見た目が変わり、色も揃えられないため、
// アプリ内のアイコンはすべてこのコンポーネントに統一する。
// 使い方：<Icon name="calendar" size={18} />　色は文字色（currentColor）を引き継ぐ。
const PATHS = {
  home:     <><path d="M3 10l9-7 9 7v10a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/></>,
  list:     <><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/></>,
  plus:     <><path d="M12 5v14M5 12h14"/></>,
  calendar: <><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></>,
  grid:     <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 10h18M3 15h18"/></>,
  users:    <><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1a5 5 0 015-5h3a5 5 0 015 5v1"/><path d="M16 4.5a3.5 3.5 0 010 7M21.5 20v-1a5 5 0 00-3.5-4.8"/></>,
  user:     <><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1"/></>,
  sun:      <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/></>,
  moon:     <><path d="M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z"/></>,
  lock:     <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></>,
  logout:   <><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/></>,
  chevronRight: <><path d="M9 6l6 6-6 6"/></>,
  chevronLeft:  <><path d="M15 6l-6 6 6 6"/></>,
  chevronDown:  <><path d="M6 9l6 6 6-6"/></>,
  close:    <><path d="M6 6l12 12M18 6L6 18"/></>,
  more:     <><circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/></>,
  check:    <><path d="M5 12l5 5 9-10"/></>,
  clock:    <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  alert:    <><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.2v.3"/></>,
  info:     <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.3"/></>,
  message:  <><path d="M4 5h16v11H9l-5 4z"/></>,
  edit:     <><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></>,
  trash:    <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></>,
  bell:     <><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 004 0"/></>,
  link:     <><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></>,
  pin:      <><path d="M12 21s-7-6.2-7-11.5a7 7 0 0114 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></>,
  globe:    <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/></>,
  monitor:  <><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></>,
  car:      <><path d="M5 16l1.5-5.5A2 2 0 018.4 9h7.2a2 2 0 011.9 1.5L19 16"/><rect x="3" y="16" width="18" height="4" rx="1.5"/><circle cx="7.5" cy="20" r="1.2"/><circle cx="16.5" cy="20" r="1.2"/></>,
  wrench:   <><path d="M14.7 6.3a4 4 0 00-5.3 5.3L4 17l3 3 5.4-5.4a4 4 0 005.3-5.3l-2.5 2.5-2.5-.5-.5-2.5z"/></>,
  search:   <><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></>,
  refresh:  <><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/></>,
  send:     <><path d="M4 12l16-8-6 16-2.5-6.5z"/></>,
  box:      <><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></>,
  key:      <><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/></>,
  shield:   <><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></>,
  undo:     <><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></>,
  ban:      <><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></>,
  filter:   <><path d="M3 5h18l-7 8v6l-4 2v-8z"/></>,
  copy:     <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/></>,
  mail:     <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></>,
  hourglass:<><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/></>,
  smile:    <><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 007 0"/><path d="M9 9.5v.5M15 9.5v.5"/></>,
  sticker:  <><path d="M20 12.5V5a1 1 0 00-1-1H5a1 1 0 00-1 1v14a1 1 0 001 1h7.5z"/><path d="M12.5 20v-5.5a2 2 0 012-2H20"/><path d="M8.5 10.5h.01M14.5 10.5h.01"/></>,
  sparkle:  <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></>,
};

export default function Icon({ name, size = 18, strokeWidth = 1.9, style, className, title }) {
  const body = PATHS[name] || PATHS.info;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      className={`icon${className ? ` ${className}` : ''}`} style={{ flexShrink: 0, ...style }}
      aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined} aria-label={title}>
      {body}
    </svg>
  );
}
