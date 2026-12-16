import { useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

// 서브탭: 폰에서는 위쪽 가로 스크롤 탭, 데스크탑에서는 왼쪽 세로 라인 탭
// accent: 과목별 강조색 (수학 화면에서는 'violet'을 넘겨 통일감 유지)
// collapsible: 데스크탑에서 사이드바를 접어(이모지만) 본문을 넓게 쓸 수 있게
export function SubTabs<T extends string>({ tabs, value, onChange, accent = 'green', collapsible = false }: {
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  accent?: 'green' | 'violet';
  collapsible?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return collapsible && localStorage.getItem('subnav_collapsed') === '1'; } catch { return false; }
  });
  function toggle() {
    setCollapsed(c => { const n = !c; try { localStorage.setItem('subnav_collapsed', n ? '1' : '0'); } catch { /* ignore */ } return n; });
  }
  const activeCls = accent === 'violet'
    ? 'bg-[#f1ecfa] text-[#4b2c83] border-[#e0d5f3] sm:bg-[#f1ecfa] sm:text-[#4b2c83] sm:border-[#734db8]'
    : 'bg-[#f1ecfa] text-[#4b2c83] border-[#e0d5f3] sm:bg-[#f1ecfa] sm:text-[#4b2c83] sm:border-[#734db8]';
  return (
    <div className={`flex flex-row gap-1.5 overflow-x-auto shrink-0 pb-1 mb-1 border-b border-[#eee7f8] sm:flex-col sm:gap-0 sm:pb-0 sm:mb-0 sm:border-b-0 sm:border-r ${collapsed ? 'sm:pr-1.5' : 'sm:pr-3'}`}>
      {collapsible && (
        <button
          onClick={toggle}
          className="hidden sm:flex items-center justify-center text-[#a39bb5] hover:text-[#4b2c83] py-1.5 mb-1 transition-colors"
          title={collapsed ? '메뉴 펼치기' : '메뉴 접기'}
          aria-label={collapsed ? '메뉴 펼치기' : '메뉴 접기'}
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      )}
      {tabs.map(t => {
        const active = value === t.id;
        const emoji = t.label.split(' ')[0];
        return (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            title={t.label}
            className={`whitespace-nowrap shrink-0 text-[13px] font-bold transition-colors px-3 py-1.5 rounded-full border sm:rounded-r-lg sm:rounded-l-none sm:border-0 sm:border-l-[3px] sm:py-2 ${
              collapsed ? 'sm:px-2 sm:text-center' : 'sm:text-left sm:px-2.5'
            } ${
              active
                ? activeCls
                : 'bg-white text-[#8b859b] border-[#eee7f8] sm:bg-transparent sm:border-transparent hover:text-[#6f6a80] sm:hover:bg-[#f1ecfa]'
            }`}
          >
            <span className="sm:hidden">{t.label}</span>
            <span className="hidden sm:inline">{collapsed ? emoji : t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
