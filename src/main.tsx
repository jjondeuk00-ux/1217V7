import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerServiceWorker } from '@/lib/push';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// 웹 푸시용 서비스워커 등록 (알림 구독은 사용자가 '알림 켜기' 누를 때 진행)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { registerServiceWorker(); });
}
