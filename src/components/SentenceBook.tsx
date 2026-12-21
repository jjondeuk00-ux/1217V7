import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { MathText } from '@/components/MathText';
import { dueToday } from '@/lib/reviewStats';
import { Sparkles, Loader2, Trash2, ChevronDown, ChevronRight, Check, Layers, RotateCw, BookOpen } from 'lucide-react';
import { LoadingCards } from '@/components/LoadingCards';

// 구문 복습장 — 오답노트에서 "해석 안 됐던 문장"으로 넘어온 문장들.
// 각 문장을 AI로 분석해 문장구조·쓰인문법·단어·해석을 복습한다.
interface Sentence {
  id: string;
  sentence: string;
  structure: string | null;
  grammar: string | null;
  vocab: string | null;
  translation: string | null;
  analyzed: boolean;
  learned: boolean;
  created_at: string;
  exam_id: string | null;
  reviewed_at?: string | null;
}

const SELECT = 'id, sentence, structure, grammar, vocab, translation, analyzed, learned, created_at, exam_id, reviewed_at';

// onStartReview: 복습노트에서 열 때 '오늘 구문 복습(해석 입력)' 버튼이 해석 입력 복습(SyntaxDrill)을 시작
// streak: 넘겨주면 통계 셋째 칸을 '연속 n일'로 표시
export function SentenceBook({ onStartReview, streak }: { onStartReview?: () => void; streak?: number | null } = {}) {
  const { profile } = useAuth();
  const myId = profile?.id;
  const [rows, setRows] = useState<Sentence[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errId, setErrId] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [filter, setFilter] = useState<'all' | 'todo'>('all');
  const [examName, setExamName] = useState<Record<string, string>>({}); // exam_id → 시험지명
  const [examFilter, setExamFilter] = useState<string>('all'); // 'all' | exam_id | 'none'(시험지 없는 것)

  async function load() {
    if (!myId) return;
    const { data } = await supabase
      .from('sentences')
      .select(SELECT)
      .eq('user_id', myId)
      .order('created_at', { ascending: false });
    const list = (data || []) as Sentence[];
    setRows(list);
    const ids = [...new Set(list.map(r => r.exam_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: ex } = await supabase.from('my_exams').select('id, title, school, year').in('id', ids);
      const m: Record<string, string> = {};
      for (const e of (ex || []) as { id: string; title: string | null; school: string | null; year: string | null }[]) {
        m[e.id] = (e.title || `${e.school || ''} ${e.year || ''}`).trim() || '시험지';
      }
      setExamName(m);
    }
    setLoaded(true);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [myId]);

  async function analyze(s: Sentence) {
    if (busyId) return;
    setBusyId(s.id); setErrId(null); setErrMsg('');
    setOpenId(s.id);
    const { data, error } = await supabase.functions.invoke('ai-syntax', { body: { sentence: s.sentence } });
    setBusyId(null);
    if (error || !data || (!data.structure && !data.translation)) {
      let msg = '구문 분석을 하지 못했어요. 잠시 후 다시 시도해 주세요.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep */ }
      setErrId(s.id); setErrMsg(msg);
      return;
    }
    const patch = {
      structure: data.structure ?? '',
      grammar: data.grammar ?? '',
      vocab: data.vocab ?? '',
      translation: data.translation ?? '',
      analyzed: true,
    };
    await supabase.from('sentences').update(patch).eq('id', s.id);
    setRows(prev => prev.map(r => (r.id === s.id ? { ...r, ...patch } : r)));
  }

  async function toggleLearned(s: Sentence) {
    const v = !s.learned;
    setRows(prev => prev.map(r => (r.id === s.id ? { ...r, learned: v } : r)));
    await supabase.from('sentences').update({ learned: v }).eq('id', s.id);
  }
  async function remove(id: string) {
    setRows(prev => prev.filter(r => r.id !== id));
    if (openId === id) setOpenId(null);
    await supabase.from('sentences').delete().eq('id', id);
  }

  const examIds = [...new Set(rows.map(r => r.exam_id).filter(Boolean))] as string[];
  const shown = rows
    .filter(r => (filter === 'todo' ? !r.learned : true))
    .filter(r => (examFilter === 'all' ? true : examFilter === 'none' ? !r.exam_id : r.exam_id === examFilter));

  if (!loaded) return <LoadingCards />;

  const todo = rows.filter(r => !r.learned).length;
  const dueN = rows.filter(r => !r.learned && dueToday(r.reviewed_at)).length;
  const done = rows.filter(r => r.learned).length;
  const TONES = [
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
  ];
  const folders: { id: string; name: string; total: number; done: number }[] = [
    ...examIds.map(id => {
      const fr = rows.filter(r => r.exam_id === id);
      return { id, name: examName[id] || '시험지', total: fr.length, done: fr.filter(r => r.learned).length };
    }),
    ...(rows.some(r => !r.exam_id) ? [{ id: 'none', name: '기타 구문', total: rows.filter(r => !r.exam_id).length, done: rows.filter(r => !r.exam_id && r.learned).length }] : []),
  ];

  return (
    <div className="space-y-3">
      {/* 통계 3칸 — 피그마 WF23 */}
      <div className="flex items-stretch rounded-card bg-paper py-4">
        <div className="flex-1 flex flex-col items-center gap-0.5"><span className="text-screen font-bold text-neutral-900 leading-tight">{onStartReview ? dueN : todo}개</span><span className="text-micro text-neutral-500">오늘 복습</span></div>
        <div className="flex-1 flex flex-col items-center gap-0.5 "><span className="text-screen font-bold text-neutral-900 leading-tight">{rows.length}개</span><span className="text-micro text-neutral-500">보관 구문</span></div>
        {streak != null
          ? <div className="flex-1 flex flex-col items-center gap-0.5"><span className="text-screen font-bold text-neutral-900 leading-tight">{streak}일</span><span className="text-micro text-neutral-500">연속</span></div>
          : <div className="flex-1 flex flex-col items-center gap-0.5"><span className="text-screen font-bold text-neutral-900 leading-tight">{done}개</span><span className="text-micro text-neutral-500">외운 구문</span></div>}
      </div>

      {/* CTA — 복습 필요만 보기 */}
      <button onClick={() => (onStartReview ? onStartReview() : setFilter(filter === 'todo' ? 'all' : 'todo'))}
        className="w-full flex items-center justify-center gap-2 rounded-control min-h-action py-3.5 text-white text-section font-bold bg-primary-600">
        <Sparkles size={16} /> {onStartReview ? '오늘 구문 복습 (해석 입력)' : filter === 'todo' ? `복습 필요 ${todo}개 · 전체 보기` : '복습 필요한 구문만 보기'}
      </button>

      {/* 폴더별(시험지별) 복습 — 피그마 WF23 */}
      {folders.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5 mb-2 px-0.5">
            <p className="text-body font-bold text-neutral-800">폴더별 복습</p>
            {examFilter !== 'all' && <button onClick={() => setExamFilter('all')} className="ml-auto text-micro font-bold text-neutral-500 hover:text-primary-600">전체 보기</button>}
          </div>
          <div className="rounded-card bg-paper overflow-hidden">
          {folders.map((f, i) => {
            const tone = TONES[i % TONES.length];
            const on = examFilter === f.id;
            return (
              <button key={f.id} onClick={() => setExamFilter(on ? 'all' : f.id)}
                className={`w-full flex items-center gap-3 px-4 py-3.5 ${i > 0 ? 'border-t border-line' : ''} ${on ? 'bg-neutral-100' : 'bg-paper'}`}>
                <span className="shrink-0 w-10 h-10 rounded-control flex items-center justify-center" style={{ background: tone.bg }}><Layers size={19} style={{ color: tone.fg }} /></span>
                <span className="flex-1 min-w-0 text-left">
                  <span className="block text-section font-bold text-neutral-900 truncate">{f.name}</span>
                  <span className="block text-caption text-neutral-600">구문 {f.total} · 복습 {f.total - f.done}</span>
                </span>
                <ChevronRight size={17} className="shrink-0 text-neutral-500" />
              </button>
            );
          })}
          </div>
        </div>
      )}

      {/* 최근 구문 */}
      <div className="flex items-center gap-2">
        <p className="text-body font-bold text-neutral-800">최근 구문</p>
        <span className="text-caption text-neutral-500">{shown.length}개</span>
        <div className="ml-auto inline-flex gap-1">
          {([['all', '전체'], ['todo', '복습 필요']] as ['all' | 'todo', string][]).map(([f, l]) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`text-micro font-bold rounded-full px-3 py-1 transition-colors ${filter === f ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{l}</button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="text-center py-10 text-neutral-500">
          <BookOpen size={28} className="mx-auto mb-2 text-neutral-500" />
          <p className="text-caption font-bold text-neutral-600">아직 구문이 없어요</p>
          <p className="text-micro mt-1">오답노트 작성 시 "해석이 안 됐던 문장" 칸에 넣으면 여기로 와요.</p>
        </div>
      ) : (
        <div className="rounded-card bg-paper overflow-hidden">
          {shown.map((s, si) => {
            const open = openId === s.id;
            const summary = [s.grammar, s.structure].map(v => (v || '').split('\n')[0].trim()).filter(Boolean).join(' · ');
            return (
              <div key={s.id} className={`p-4 space-y-2.5 ${si > 0 ? 'border-t border-line' : ''}`}>
                {/* 문장 + 완료/삭제 */}
                <div className="flex items-start gap-2.5">
                  <button onClick={() => toggleLearned(s)} title={s.learned ? '복습 완료' : '복습 필요'}
                    className={`shrink-0 mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${s.learned ? 'bg-success border-success text-white' : 'bg-paper border-primary-200 text-transparent'}`}><Check size={13} /></button>
                  <p className="flex-1 text-body font-medium text-neutral-900 leading-[1.5] break-words">{s.sentence}</p>
                  <button onClick={() => remove(s.id)} className="shrink-0 text-primary-300 hover:text-danger" aria-label="삭제"><Trash2 size={14} /></button>
                </div>

                {/* 분석 요약 인셋(피그마) 또는 구문 분석 버튼 */}
                {s.analyzed ? (
                  <button onClick={() => setOpenId(open ? null : s.id)} className="w-full flex items-center gap-2 bg-neutral-100 rounded-control px-3 py-2.5">
                    <span className="shrink-0 w-[22px] h-[22px] rounded-lg flex items-center justify-center bg-primary-100"><Layers size={12} className="text-primary-600" /></span>
                    <span className="flex-1 min-w-0 text-left text-caption text-neutral-600 truncate">{summary || '구문 분석 보기'}</span>
                    {open ? <ChevronDown size={14} className="shrink-0 text-neutral-500" /> : <ChevronRight size={14} className="shrink-0 text-neutral-500" />}
                  </button>
                ) : (
                  <button onClick={() => analyze(s)} disabled={busyId === s.id}
                    className="inline-flex items-center gap-1.5 text-micro font-bold text-white bg-primary-600 rounded-control px-3 py-2 disabled:opacity-50">
                    {busyId === s.id ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} {busyId === s.id ? '분석 중…' : '구문 분석'}
                  </button>
                )}

                {errId === s.id && <p className="text-micro text-danger">{errMsg}</p>}

                {open && s.analyzed && (
                  <div className="border-t border-line pt-2.5 space-y-2.5 text-caption">
                    <Section label="문장 구조" value={s.structure} />
                    <Section label="쓰인 문법" value={s.grammar} />
                    <Section label="단어" value={s.vocab} />
                    <Section label="해석" value={s.translation} accent />
                    <button onClick={() => analyze(s)} disabled={busyId === s.id} className="inline-flex items-center gap-1 text-micro font-bold text-primary-600 disabled:opacity-50"><RotateCw size={11} /> 다시 분석</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Section({ label, value, accent }: { label: string; value: string | null; accent?: boolean }) {
  if (!value) return null;
  return (
    <div>
      <p className={`text-micro font-bold mb-0.5 ${accent ? 'text-primary-600' : 'text-neutral-600'}`}>{label}</p>
      <div className={`whitespace-pre-wrap leading-relaxed ${accent ? 'text-neutral-900' : 'text-neutral-800'}`}>
        <MathText text={value} />
      </div>
    </div>
  );
}
