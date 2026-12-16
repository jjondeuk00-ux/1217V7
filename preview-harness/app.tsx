import { createRoot } from 'react-dom/client';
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
  return <details className="fixed bottom-20 right-2 z-[100] max-w-xs rounded-xl border border-slate-200 bg-white text-sm leading-snug text-slate-800 shadow-sm">
    <summary className="cursor-pointer px-3 py-2 font-bold focus-visible:outline focus-visible:outline-2">미리보기 예시</summary>
    <div className="grid gap-1 px-3 pb-3">
      <p className="max-w-56">실서버 미연결 · AI 응답과 입금은 예시이며 실제로 처리되지 않아요.</p>
      {([['student', '학생'], ['mentor', '합격자 멘토'], ['guest', '비회원'], ['onboarding', '처음 방문(온보딩)']] as const).map(([mode, label]) =>
        <button key={mode} type="button" aria-pressed={initialMode() === mode} className="min-h-11 rounded-lg px-2 text-left hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 aria-pressed:font-bold" onClick={() => switchTo(mode)}>{label}</button>)}
      <button type="button" className="min-h-11 rounded-lg px-2 text-left hover:bg-slate-100 focus-visible:outline focus-visible:outline-2" onClick={reset}>데이터 초기화</button>
    </div>
  </details>;
}

createRoot(document.getElementById('root')!).render(<><App /><PreviewControls /></>);
