import { ChevronLeft } from 'lucide-react';
import { useState } from 'react';

// WF73 약관·정책 보기 — 이용약관 / 개인정보 처리방침 뷰어
// ※ 실제 문구는 출시 전 법률 검토를 받아 채워야 함. 프로토타입의 '빈칸/검토 후 작성' 라벨을 그대로 유지한다.

export type LegalDoc = 'terms' | 'privacy';

type Section = { h: string; body: string };

const PRIVACY: { title: string; effective: string; version: string; sections: Section[] } = {
  title: '개인정보 처리방침',
  effective: '시행일 2027년 ○월 ○일',
  version: '버전 1.0',
  sections: [
    { h: '1. 수집하는 개인정보', body: '[빈칸: 법률 검토 후 작성] 가입 시 이메일·닉네임, 학습 기록(오답노트·풀이 시간·플랜), 결제 기록 등을 수집해요.' },
    { h: '2. 이용 목적', body: '맞춤 리포트와 복습 일정을 만들고, 멘토 매칭과 결제·환불을 처리하기 위해 사용해요.' },
    { h: '3. 보관 기간', body: '탈퇴하면 바로 파기해요. 다만 결제 기록은 전자상거래법에 따라 5년간 보관해요.' },
    { h: '4. 제3자 제공', body: '매칭된 멘토에게 학습 리포트를 공유해요. (내가 동의한 경우에만)' },
    { h: '5. 문의처', body: '개인정보 보호책임자 · 이메일 [빈칸: 출시 전 기재]' },
  ],
};

const TERMS: { title: string; effective: string; version: string; sections: Section[] } = {
  title: '이용약관',
  effective: '시행일 2027년 ○월 ○일',
  version: '버전 1.0',
  sections: [
    { h: '1. 목적', body: '[빈칸: 법률 검토 후 작성] 이 약관은 꼬집 서비스 이용에 관한 회사와 회원의 권리·의무를 정해요.' },
    { h: '2. 서비스 내용', body: '오답노트·암기장·기출 맞춤 리포트·멘토 상담 등 편입 학습 기능을 제공해요.' },
    { h: '3. 회원의 의무', body: '기출 원문·유료 자료를 무단으로 올리거나, 다른 사람을 괴롭히는 글을 쓰면 안 돼요. 어기면 글을 내리고 이용을 제한할 수 있어요.' },
    { h: '4. 결제·환불', body: '유료 결제와 환불은 관련 법령과 별도 안내에 따라 처리해요. [빈칸: 출시 전 기재]' },
    { h: '5. 책임의 한계', body: '회원이 올린 글·자료의 내용은 작성자 본인에게 책임이 있어요.' },
  ],
};

export function LegalViewer({ doc, onClose }: { doc: LegalDoc; onClose: () => void }) {
  const [current, setCurrent] = useState<LegalDoc>(doc);
  const d = current === 'privacy' ? PRIVACY : TERMS;

  return (
    <div className="fixed inset-0 z-[60] bg-primary-50 flex flex-col max-w-[460px] mx-auto">
      <div className="sticky top-0 z-10 bg-primary-50 px-5 pt-4 pb-2">
        <button onClick={onClose} className="inline-flex items-center gap-2.5 text-screen font-bold text-neutral-900">
          <ChevronLeft size={24} className="shrink-0" />{d.title}
        </button>
        <p className="text-caption text-neutral-500 mt-1">{d.effective} · {d.version}</p>
      </div>

      <div className="px-5 pt-1 pb-3">
        <div className="flex gap-1 bg-primary-200 rounded-control p-1">
          {(['privacy', 'terms'] as LegalDoc[]).map(k => (
            <button key={k} onClick={() => setCurrent(k)}
              className={`flex-1 py-2 rounded-[11px] text-caption font-bold transition-colors ${current === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>
              {k === 'privacy' ? '개인정보 처리방침' : '이용약관'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-8">
        <div className="rounded-card bg-paper">
          {d.sections.map((s, i) => (
            <div key={s.h} className={`px-[18px] py-4 ${i < d.sections.length - 1 ? 'border-b border-line' : ''}`}>
              <p className="text-body font-bold text-neutral-900 mb-1.5">{s.h}</p>
              <p className="text-caption text-neutral-600 leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
