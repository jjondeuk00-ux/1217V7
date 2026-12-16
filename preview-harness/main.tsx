import { AuthScreen } from '@/components/AuthScreen';
import { GrammarQuiz } from '@/components/GrammarQuiz';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import '../src/index.css';
import { HomeTab } from '@/components/HomeTab';
import App from '@/App';
import { PlanTab } from '@/components/PlanTab';
import { EwhaTenBlank } from '@/components/EwhaTenBlank';
import { ConsultHub } from '@/components/ConsultHub';
import { Market } from '@/components/Market';
import { SettingsScreen } from '@/components/SettingsScreen';
import { ReportSheet } from '@/components/ReportSheet';
import { EmptyState } from '@/components/EmptyState';
import { MyExamGrader } from '@/components/MyExamGrader';
import { VocabHub } from '@/components/VocabHub';
import { NoteCollect } from '@/components/NoteCollect';

import { SolveLogForm, SolveLogCard, EMPTY_SOLVE } from '@/components/SolveLog';
const v = new URLSearchParams(location.search).get('v') || (new URLSearchParams(location.search).get('order') ? 'app' : 'home');
function Solve() { const [s, set] = useState({ ...EMPTY_SOLVE, minutes: 92, order: ['어휘', '논리', '문법'], skipped: [41], guessed: [29] }); return <div className="space-y-3 mt-4"><SolveLogForm value={s} onChange={set} numQ={50} areas={['어휘','문법','논리','독해','텐블랭크 41~50']} limitMin={100} /><SolveLogCard v={s} numQ={50} limitMin={100} /></div>; }
try { if (!new URLSearchParams(location.search).get('onb')) localStorage.setItem('kkojib_onb_done', '1'); else localStorage.removeItem('kkojib_onb_done'); } catch {}
if (v === 'app') createRoot(document.getElementById('root')!).render(<App />); else createRoot(document.getElementById('root')!).render(
  <div className="max-w-[480px] mx-auto px-4 pb-24 min-h-screen">
    {v === 'signup' && <AuthScreen initial="signup" />}
    {v === 'quiz' && <GrammarQuiz onClose={() => alert('close')} onGoNote={() => alert('go notes')} />}
    {v === 'home' && <HomeTab onGo={(t) => alert('go ' + t)} notes={[]} />}
    {v === 'plan' && <PlanTab />}
    {v === 'ten' && <div className="mt-4"><EwhaTenBlank /></div>}
    {v === 'solve' && <Solve />}
    {v === 'consult' && <ConsultHub />}
    {v === 'market' && <Market />}
    {v === 'grader' && <MyExamGrader />}
    {v === 'collect' && <div className="mt-4"><NoteCollect notes={[{ id: 'n1', user_id: 'demo', subject: 'english', area: '독해', type: '빈칸', source: '기출 · 이화여대 2023', source_page: null, problem_text: 'Calculus is (A) different from the mathematics that you have studied previously. Calculus is less static and more (B).', one_line: '빈칸이 주제라면 가장 큰 개념 고르기', causes: ['단어 뜻 몰라서'], fields: { answer_no: '5', my_answer: '3', a1: 'utterly를 완전히로 알고 stationary와 짝이 맞는다고 봤어요.', a2: 'less static and more (B)이므로 B는 dynamic.', review_log: JSON.stringify({ at: '2026-12-05T03:00:00Z', ok: false, qa: [{ q: '이 글의 핵심 소재는?', a: '미적분과 이전 수학의 차이' }], why: [], pick: '3', ai: { good: '방향은 잘 잡았어요.', careful: '', check: '③ stationary가 static과 같은 뜻인지 확인해 보세요.' } }) }, review_count: 2, wrong_count: 1, pass: false, created_at: '2026-12-05T03:00:00Z', image_urls: [] }, { id: 'n2', user_id: 'demo', subject: 'english', area: '문법', type: '시제', source: '교재 · 해커스 리딩 1200제', source_page: '84', problem_text: 'By the time the committee reached a decision, the funds ____ already been spent.', one_line: 'by the time 절이 과거면 주절은 과거완료', causes: [], fields: {}, review_count: 3, wrong_count: 0, pass: true, created_at: '2026-11-30T03:00:00Z', image_urls: [] }] as any} onRefresh={() => {}} /></div>}
    {v === 'vocab' && <VocabHub notes={[]} initialFolder={new URLSearchParams(location.search).get('f') || undefined} />}
    {v === 'settings' && <SettingsScreen onClose={() => {}} onEditProfile={() => {}} />}
    {v === 'report' && <div className="mt-4"><EmptyState title="아직 올라온 질문이 없어요" desc="모르는 문제를 올리면 AI 멘토가 바로 답해줘요." /><ReportSheet targetId="x" authorId="y" onClose={() => {}} onBlocked={() => {}} /></div>}
  </div>
);
