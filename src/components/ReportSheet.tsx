import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle } from 'lucide-react';
import { REPORT_REASONS, reportContent, blockUser } from '@/lib/moderation';

// 신고 바텀시트 (피그마 v2 · WF 78 신고하기 / 78b 신고 완료). 앱스토어 심사 필수(UGC 신고·차단).
// 게시판 글·댓글, 상담방 메시지, 프로필 어디서든 같은 화면을 써요. authorId 가 있으면 차단도 같이 할 수 있어요.
export type ReportTarget = {
  kind: 'post' | 'comment' | 'profile' | 'message';
  id: string;          // 대상 콘텐츠/사용자 id
  authorId?: string;   // 작성자 user_id (차단용)
  authorName?: string; // 표시용
};

// 조사까지 포함해서 둬요 (을/를)
const WHAT: Record<ReportTarget['kind'], string> = { post: '이 글을', comment: '이 댓글을', profile: '이 사용자를', message: '이 메시지를' };

export function ReportSheet({ target, onClose, onBlocked }: { target: ReportTarget; onClose: () => void; onBlocked?: () => void }) {
  const [reason, setReason] = useState('');
  const canBlock = !!target.authorId;
  const [block, setBlock] = useState(canBlock);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { ok: boolean; blocked: boolean }>(null);

  async function submit() {
    if (!reason || busy) return;
    setBusy(true);
    const ok = await reportContent(target.kind, target.id, target.authorId || '', reason);
    const willBlock = block && canBlock;
    if (willBlock && target.authorId) await blockUser(target.authorId);
    setBusy(false); setDone({ ok, blocked: willBlock });
  }
  const close = () => { if (done?.blocked) onBlocked?.(); onClose(); };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(26,23,33,0.32)]" onClick={close} role="dialog" aria-modal="true" aria-label="신고하기">
      <div className="w-full max-w-[480px] rounded-t-[28px] bg-white px-5 pt-3 pb-8" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 28px)' }} onClick={(e) => e.stopPropagation()}>
        <div className="w-9 h-1 rounded-full bg-[#ddd5ec] mx-auto mb-4" />
        {done ? (
          <div className="text-center py-3">
            <CheckCircle size={44} strokeWidth={1.7} className={`mx-auto ${done.ok ? 'text-[#734db8]' : 'text-[#b9a3e8]'}`} />
            <p className="text-[18px] font-bold text-[#30253f] mt-3">{done.ok ? '신고를 접수했어요' : '신고를 접수하지 못했어요'}</p>
            <p className="text-[14px] text-[#6f6a80] mt-1.5 leading-relaxed">
              {done.ok ? '운영진이 24시간 안에 확인하고, 운영 정책에 어긋나면 내용을 내리고 작성자를 제한해요.' : '잠시 후 다시 시도해 주세요.'}
            </p>
            {done.blocked && (
              <div className="mt-4 rounded-[16px] bg-[#f6f3fb] px-4 py-3 text-left">
                <p className="text-[14px] font-bold text-[#30253f]">{target.authorName ? `${target.authorName}님을` : '이 사용자를'} 차단했어요</p>
                <p className="text-[12px] text-[#6f6a80] mt-0.5">이 사용자의 글과 댓글이 보이지 않아요. 차단 목록은 설정 &gt; 계정에서 풀 수 있어요.</p>
              </div>
            )}
            <button onClick={close} className="mt-5 w-full py-[15px] rounded-[16px] bg-[#734db8] text-white text-[16px] font-bold">{target.kind === 'post' || target.kind === 'comment' ? '커뮤니티로 돌아가기' : '확인'}</button>
          </div>
        ) : (
          <>
            <p className="text-[18px] font-bold text-[#30253f]">{WHAT[target.kind]} 신고할까요?</p>
            <p className="text-[13px] text-[#6f6a80] mt-1">신고 이유를 하나 골라 주세요. 신고한 사람은 상대에게 알려지지 않아요.</p>
            <div className="mt-2">
              {REPORT_REASONS.map((r) => (
                <button key={r} onClick={() => setReason(r)} className="w-full flex items-center gap-3 py-2.5 text-left">
                  <span className={`w-5 h-5 rounded-full shrink-0 ${reason === r ? 'border-[6px] border-[#734db8]' : 'border-[1.6px] border-[#ddd5ec]'}`} />
                  <span className={`text-[14px] ${reason === r ? 'font-bold' : ''} text-[#30253f]`}>{r}</span>
                </button>
              ))}
            </div>
            {canBlock && (
              <button onClick={() => setBlock((v) => !v)} className="w-full mt-2 flex items-center gap-3 rounded-[16px] bg-[#f6f3fb] px-4 py-3 text-left">
                <span className="flex-1">
                  <span className="block text-[14px] font-bold text-[#30253f]">이 사용자 차단하기</span>
                  <span className="block text-[12px] text-[#6f6a80]">차단하면 이 사용자의 글과 댓글이 보이지 않아요</span>
                </span>
                <span className={`w-[46px] h-7 rounded-full relative shrink-0 ${block ? 'bg-[#734db8]' : 'bg-[#ddd4ee]'}`}><span className={`absolute top-[3px] w-[22px] h-[22px] rounded-full bg-white transition-all ${block ? 'left-[21px]' : 'left-[3px]'}`} /></span>
              </button>
            )}
            <button onClick={submit} disabled={!reason || busy} className="mt-4 w-full py-[15px] rounded-[16px] bg-[#d65454] text-white text-[16px] font-bold disabled:opacity-40">{busy ? '보내는 중…' : '신고하기'}</button>
          </>
        )}
      </div>
    </div>, document.body);
}
