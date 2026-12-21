import { useEffect } from 'react';
import { ArrowRight, Sparkles, Target, NotebookPen, Quote } from 'lucide-react';
import { trackVisit } from '@/lib/track';

// 인스타 유입 전용 랜딩(모바일 퍼스트). 미끼 = '무료 편입 레벨테스트' 하나에 집중해 가입 전환.
//  URL ?ref=ig 일 때 일반 랜딩 대신 노출.
export function InstaLanding({ onStart }: { onStart: () => void }) {
  useEffect(() => { trackVisit(); }, []);
  return (
    <div className="min-h-screen bg-primary-100 text-neutral-800">
      <div className="max-w-[440px] mx-auto px-5 pt-10 pb-16">
        {/* 브랜드 */}
        <div className="flex items-center gap-2 font-extrabold text-section mb-7">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-primary-600 text-white">꼬</span> 꼬집
        </div>

        {/* 히어로 — 미끼 */}
        <span className="inline-flex items-center gap-1 text-micro font-bold text-primary-800 bg-success-soft rounded-full px-3 py-1 mb-3">
          <Sparkles size={13} /> 1분 무료 편입 레벨테스트
        </span>
        <h1 className="text-screen sm:text-display font-black leading-[1.25] tracking-tight">
          편입 영어,<br />지금 내 실력<br /><span className="text-primary-800">몇 점일까?</span>
        </h1>
        <p className="text-body text-neutral-600 mt-3 leading-relaxed">
          AI가 즉석에서 진단 문제를 내고, <b>영역별(독해·논리·문법·어휘) 약점</b>까지 짚어줘요.
          <b className="text-primary-800"> 종합·영역별·약점·학교별</b> 중 골라서.
        </p>

        <button onClick={onStart}
          className="w-full mt-6 flex items-center justify-center gap-2 text-section font-bold px-6 py-4 rounded-2xl bg-primary-600 text-white hover:bg-primary-600 shadow-sm">
          무료로 내 실력 진단받기 <ArrowRight size={18} />
        </button>
        <p className="text-micro text-neutral-500 text-center mt-2">30초 가입 · 이메일/구글</p>

        {/* 왜 꼬집 — 3개만 */}
        <div className="mt-9 space-y-2.5">
          {[
            { icon: Target, t: '내 약점을 콕 짚어줘', d: '틀린 이유(원인)까지 분석해 지금 뭘 해야 할지 알려줘요.' },
            { icon: NotebookPen, t: '오답이 데이터로 남아', d: '왜 틀렸는지 사고과정을 남기면, 나에게만 맞는 처방이 나와요.' },
            { icon: Quote, t: '편입 전용 AI 멘토', d: '누구에게나 같은 답을 주는 범용 AI와 달라요.' },
          ].map(f => (
            <div key={f.t} className="flex items-start gap-3 bg-paper border border-line rounded-2xl p-3.5">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-primary-100 text-primary-800 shrink-0"><f.icon size={18} /></span>
              <div>
                <p className="text-body font-bold">{f.t}</p>
                <p className="text-caption text-neutral-600 leading-relaxed">{f.d}</p>
              </div>
            </div>
          ))}
        </div>

        {/* 오늘의 속담 미리보기(미끼 보조) */}
        <div className="mt-6 rounded-2xl border border-line bg-primary-100 p-4">
          <p className="text-micro font-bold text-primary-600 mb-1">📜 오늘의 편입 속담 (가입하면 매일)</p>
          <p className="text-section font-black text-neutral-800" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>“A fish is the last to discover water.”</p>
          <p className="text-caption text-neutral-600 mt-1">자기가 속한 환경일수록 오히려 인식하기 어렵다 — 주제/제목 추론에서 비유적 선지로 자주 나와요.</p>
        </div>

        <button onClick={onStart}
          className="w-full mt-7 flex items-center justify-center gap-2 text-section font-bold px-6 py-3.5 rounded-2xl bg-primary-600 text-white hover:bg-primary-600">
          지금 무료로 시작하기 <ArrowRight size={17} />
        </button>
        <p className="text-micro text-neutral-500 text-center mt-6">편입 영어·수학 · 오답의 ‘왜’를 남기는 AI 멘토</p>
      </div>
    </div>
  );
}
