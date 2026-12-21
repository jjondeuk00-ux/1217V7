import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Loader2, Send, Sparkles } from 'lucide-react';
import { AnswerFeedback } from '@/components/AnswerFeedback';

// 편입 정보 Q&A AI (하루 10회). 편입 전형·자격·준비·학교선택 등 질문에 답한다.
const DAILY_LIMIT = 10;
interface Msg { role: 'user' | 'ai'; text: string }
const EXAMPLES = ['편입 일반전형이랑 학사편입 차이가 뭐야?', '편입 영어는 뭐부터 시작해야 해?', '학점이 낮은데 편입 가능할까?', '지원 학교는 몇 개나 쓰는 게 좋아?'];

export function PyeonipQA() {
  const { profile } = useAuth();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profile?.id) return;
    const kst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    supabase.from('ai_qa_usage').select('count').eq('user_id', profile.id).eq('qa_date', kst).maybeSingle()
      .then(({ data }) => setRemaining(DAILY_LIMIT - (data?.count ?? 0)));
  }, [profile?.id]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, loading]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || loading) return;
    if (remaining !== null && remaining <= 0) { setErr(`오늘 질문 ${DAILY_LIMIT}회를 다 썼어. 내일 다시!`); return; }
    setErr(''); setInput('');
    const history = msgs.map(m => ({ role: m.role, text: m.text }));
    setMsgs(m => [...m, { role: 'user', text: question }]);
    setLoading(true);
    const { data, error } = await supabase.functions.invoke('pyeonip-qa', { body: { question, history } });
    setLoading(false);
    if (error || !data?.answer) {
      let msg = '답변을 못 받았어. 잠시 후 다시 시도해.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) { msg = j.error; if (typeof j.remaining === 'number') setRemaining(j.remaining); } } } catch { /* keep */ }
      setErr(msg); return;
    }
    setMsgs(m => [...m, { role: 'ai', text: data.answer as string }]);
    if (typeof data.remaining === 'number') setRemaining(data.remaining);
  }

  return (
    <div className="mt-4">
      <div className="rounded-2xl border border-line bg-paper p-4 shadow-sm">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-caption font-bold text-neutral-800 inline-flex items-center gap-1.5"><Sparkles size={16} className="text-primary-800" /> 편입 Q&A</h2>
          <span className="text-micro font-bold text-neutral-500">오늘 남은 질문 <b className="text-primary-800">{remaining ?? '-'}</b>/{DAILY_LIMIT}</span>
        </div>
        <p className="text-micro text-neutral-500 mb-3">편입 전형·자격·공부 방법·학교 선택 등 무엇이든 물어봐. (학교별 모집인원·경쟁률 같은 정확한 수치는 공식 모집요강을 꼭 확인해줘)</p>

        {msgs.length === 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {EXAMPLES.map(e => (
              <button key={e} onClick={() => ask(e)} className="text-micro font-semibold text-neutral-600 border border-line bg-primary-100 rounded-full px-2.5 py-1 hover:border-primary-500">{e}</button>
            ))}
          </div>
        )}

        <div className="space-y-2 max-h-[52vh] overflow-y-auto">
          {msgs.map((m, i) => (
            <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div className={`max-w-[86%] rounded-2xl px-3.5 py-2 text-body leading-relaxed whitespace-pre-wrap ${m.role === 'user' ? 'bg-primary-600 text-white' : 'bg-primary-100 text-neutral-800'}`}>{m.text}</div>
              {m.role === 'ai' && <AnswerFeedback sourceType="qa" sourceId={String(i)} label="이 답변 도움됐어?" />}
            </div>
          ))}
          {loading && <div className="flex justify-start"><div className="rounded-2xl px-3.5 py-2 bg-primary-100 text-neutral-500 text-caption inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> 생각 중…</div></div>}
          <div ref={endRef} />
        </div>

        {err && <p className="text-micro text-danger mt-2">{err}</p>}

        <div className="flex items-end gap-1.5 mt-3">
          <textarea rows={1} value={input} onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && !e.shiftKey) { e.preventDefault(); ask(input); } }}
            placeholder={remaining !== null && remaining <= 0 ? '오늘 질문을 다 썼어 (내일 다시)' : '편입 관련 질문을 적어줘'}
            disabled={loading || (remaining !== null && remaining <= 0)}
            className="flex-1 border border-line rounded-xl px-3 py-2 text-caption text-neutral-800 outline-none focus:border-primary-500 resize-y bg-paper disabled:bg-primary-100" />
          <button onClick={() => ask(input)} disabled={loading || !input.trim() || (remaining !== null && remaining <= 0)}
            className="shrink-0 flex items-center justify-center w-10 h-10 rounded-xl bg-primary-600 text-white hover:bg-primary-600 disabled:opacity-50" aria-label="질문">
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}
