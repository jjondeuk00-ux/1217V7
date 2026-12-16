import { useEffect, useState } from 'react';
import { GraduationCap, X, HelpCircle, ChevronRight } from 'lucide-react';

// 의무교육 온보딩 — 오답노트 쓰는 법(원인 분류 + 사고과정 3단계)을 첫 진입 시 가르친다.
//  왜 작성법이 중요한가: 사고과정·원인 데이터가 쌓여야 오답 DNA·오답 예측·맞춤 처방이 돌아가기 때문.
//  localStorage로 1회성(닫으면 안 뜸), 작은 '사용법 다시 보기'로 재열람 가능.

const KEY = 'kkojib_onboard_write_v1';

const STEPS: { title: string; desc: string }[] = [
  { title: '틀린 문제 올리기', desc: '사진으로 찍거나 붙여넣고, 영역(독해·논리·문법)과 목표 학교를 골라요.' },
  { title: '오답 원인 고르기', desc: '왜 틀렸는지 원인을 콕 짚어요. 이게 쌓이면 꼬집이 “내가 반복해서 무너지는 지점”(오답 DNA)을 잡아 줘요.' },
  { title: '사고과정 3단계 남기기', desc: '①처음 어떻게 판단했나 ②정답의 근거 ③어떻게 생각했어야 했나. 정답이 아니라 “내 생각”을 남기는 게 핵심이에요.' },
  { title: '그러면 이렇게 돌아와요', desc: '다시 풀 때 “지난번 내 사고 오류”를 되살려 주고, 시험 전 “또 틀릴 유형”을 미리 경고해요. 범용 AI는 못 하는 거예요.' },
];

export function OnboardingGuide() {
  const [open, setOpen] = useState<boolean>(() => {
    try { return localStorage.getItem(KEY) !== '1'; } catch { return true; }
  });
  // 처음 한 번만 펼쳐 보여 주고, 다음부터는 '다시 보기' 한 줄로 접어요 (UX 개선 12.06)
  useEffect(() => { try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ } }, []);
  const dismiss = () => {
    try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ }
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mb-3 inline-flex items-center gap-1 text-micro font-bold text-primary-600 hover:underline"
      >
        <HelpCircle size={14} /> 오답노트 쓰는 법 다시 보기
      </button>
    );
  }

  return (
    <div className="mb-4 rounded-2xl bg-paper p-4 relative">
      <button onClick={dismiss} aria-label="닫기" className="absolute top-3 right-3 text-neutral-500 hover:text-neutral-600">
        <X size={18} />
      </button>
      <p className="inline-flex items-center gap-1.5 text-body font-extrabold text-neutral-800 mb-0.5 pr-6">
        <GraduationCap size={18} className="text-primary-600" /> 오답노트, 이렇게 쓰면 AI가 제대로 처방해요
      </p>
      <p className="text-micro text-neutral-600 mb-3">답만 적는 오답노트와 달라요. “왜 틀렸는지”를 남기면 꼬집이 그걸 기억해 나에게만 맞는 처방을 내려 줘요.</p>

      <div className="space-y-2">
        {STEPS.map((s, i) => (
          <div key={i} className="flex items-start gap-2.5 rounded-control bg-primary-50 p-2.5">
            <span className="shrink-0 w-7 h-7 rounded-full bg-paper text-primary-600 font-black text-caption inline-flex items-center justify-center">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-caption font-bold text-neutral-900">{s.title}</p>
              <p className="text-micro text-neutral-600 leading-relaxed mt-0.5">{s.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <button
        onClick={dismiss}
        className="w-full mt-3 inline-flex items-center justify-center gap-1 py-2.5 rounded-control bg-primary-600 text-white text-caption font-bold"
      >
        알겠어요, 시작할게요 <ChevronRight size={16} />
      </button>
    </div>
  );
}
