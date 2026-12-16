import { createRoot } from 'react-dom/client';
import { useEffect, useRef } from 'react';
import { MoreHorizontal, Grape } from 'lucide-react';
import App from '@/App';
import '@/index.css';
import { MODE_KEY, initialMode } from './mockAuth';
import { DATA_KEY, FILE_KEY } from './store';

if (initialMode() !== 'onboarding') localStorage.setItem('kkojib_onb_done', '1');
// Do not allow a service worker left by a previous preview to fetch app data.
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then((items) => {
  for (const registration of items) void registration.unregister();
}).catch(() => {});

const switchTo = (mode: string) => {
  if (mode === 'onboarding') localStorage.removeItem('kkojib_onb_done');
  localStorage.setItem(MODE_KEY, JSON.stringify(mode));
  location.reload();
};
function reset() {
  if (!window.confirm('이 브라우저에 저장한 꼬집 미리보기 데이터만 초기화할까요?')) return;
  for (const key of Object.keys(localStorage)) {
    if (key === DATA_KEY || key === FILE_KEY || key === MODE_KEY || /^kkoj(?:ib|ip)[_:-]/i.test(key)) localStorage.removeItem(key);
  }
  location.reload();
}
function PreviewControls() {
  return <details className="kk-preview-controls" onKeyDown={(e) => {
    if (e.key !== 'Escape' || !e.currentTarget.open) return;
    e.currentTarget.open = false;
    e.currentTarget.querySelector('summary')?.focus();
  }}>
    <summary aria-label="미리보기 예시" title="미리보기 예시"><MoreHorizontal size={20} /></summary>
    <div className="kk-preview-menu">
      <p className="font-bold text-neutral-900">미리보기 예시</p>
      <p className="text-neutral-600">실서버 미연결 · AI 응답과 입금은 예시예요.</p>
      {([['student', '학생'], ['mentor', '합격자 멘토'], ['guest', '비회원'], ['onboarding', '처음 방문(온보딩)']] as const).map(([mode, label]) =>
        <button key={mode} type="button" aria-pressed={initialMode() === mode} className="kk-text justify-start aria-pressed:bg-primary-100" onClick={() => switchTo(mode)}>{label}</button>)}
      <button type="button" className="kk-text justify-start text-danger" onClick={reset}>데이터 초기화</button>
    </div>
  </details>;
}

function PreviewShell() {
  const scroll = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = scroll.current;
    const update = () => frame.current?.classList.toggle('kk-scrolled', (viewport?.scrollTop || window.scrollY) > 24);
    viewport?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('scroll', update, { passive: true });
    return () => { viewport?.removeEventListener('scroll', update); window.removeEventListener('scroll', update); };
  }, []);
  return <div className="kk-preview-shell">
    <aside className="relative">
      <div className="kk-preview-intro">
        <span className="grid size-touch place-items-center rounded-control bg-primary-600 text-white"><Grape size={23} /></span>
        <p className="mt-4 text-display font-black text-neutral-900">꼬집</p>
        <p className="mt-2 text-body text-neutral-600">편입 공부를, 하루 한 걸음.</p>
      </div>
      <PreviewControls />
    </aside>
    <div className="kk-preview-frame" ref={frame}>
      <div className="kk-preview-viewport">
        <div id="kkojip-overlays" />
        <div id="kkojip-scroll" className="kk-preview-scroll" ref={scroll}><App /></div>
      </div>
    </div>
  </div>;
}

createRoot(document.getElementById('root')!).render(<PreviewShell />);
