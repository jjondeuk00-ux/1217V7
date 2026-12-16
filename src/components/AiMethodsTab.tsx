import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Area, Subject } from '@/types';
import { MATH_UNIT_NAMES } from '@/types';
import { BookOpen, Plus, Trash2, Loader2, X } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';

const AREAS: Area[] = ['독해', '논리', '문법'];

interface MethodRow {
  id: string;
  subject: string;
  area: string;
  title: string;
  content: string;
  added_by: string | null;
  created_at: string;
}

function fmt(ts: string) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

// 멘토가 인터넷 등에서 긁어온 편입영어/편입수학 학습법·풀이 메커니즘을 계속 쌓는 탭.
// 오답노트/게시판 답변용 AI(ai-mentor-comment, ai-board-answer)가 답변 만들 때
// 여기 쌓인 자료 중 지금 문제와 관련된 걸 자동으로 검색해서 참고하기 때문에,
// 여기에 넣을수록 그 과목 전용 AI 에이전트가 점점 고도화됨.
export function AiMethodsTab() {
  const { profile } = useAuth();
  const myId = profile?.id;
  const [subject, setSubject] = useState<Subject>('english');
  const [rows, setRows] = useState<MethodRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    setLoading(true);
    const { data } = await supabase
      .from('ai_methods')
      .select('id, subject, area, title, content, added_by, created_at')
      .order('created_at', { ascending: false });
    setRows((data || []) as MethodRow[]);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function submit() {
    if (saving) return;
    const t = title.trim();
    const c = content.trim();
    if (!t) { setErr('제목을 입력해 주세요.'); return; }
    if (!c) { setErr('내용을 입력해줘.'); return; }
    setSaving(true); setErr('');
    const { data, error } = await supabase.functions.invoke('save-method', {
      body: { subject, area, title: t, content: c },
    });
    setSaving(false);
    if (error || !data?.ok) {
      let msg = '저장에 실패했어.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setErr(msg);
      return;
    }
    setTitle(''); setArea(''); setContent(''); setAdding(false);
    load();
  }

  async function remove(id: string) {
    if (!confirm('이 학습자료를 삭제할까?')) return;
    await supabase.from('ai_methods').delete().eq('id', id);
    load();
  }

  const filtered = rows.filter(r => r.subject === subject);

  return (
    <div>
      <p className="text-[11px] text-[#8b859b] mb-2">
        여기에 등록한 학습법·풀이 메커니즘은 오답노트·게시판 AI 자동답변이 문제 풀 때 참고자료로 써요. 쌓일수록 그 과목 AI가 고도화돼요.
      </p>
      <div className="flex gap-2 mb-3">
        {([['english', '📘 편입영어'], ['math', '📐 편입수학']] as [Subject, string][]).map(([s, l]) => (
          <button
            key={s}
            onClick={() => setSubject(s)}
            className={`flex-1 text-sm font-bold py-2 rounded-xl border transition-colors ${
              subject === s
                ? (s === 'math' ? 'bg-[#f1ecfa] text-[#734db8] border-[#e0d5f3]' : 'bg-[#f1ecfa] text-[#4b2c83] border-[#e0d5f3]')
                : 'bg-white text-[#6f6a80] border-[#eee7f8]'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {!adding ? (
        <button
          onClick={() => setAdding(true)}
          className="w-full mb-3 flex items-center justify-center gap-1.5 rounded-xl border border-[#eee7f8] bg-white py-2.5 text-sm font-bold text-[#6f6a80] hover:border-[#8f6bd0] transition-colors"
        >
          <Plus size={15} /> 학습법·메커니즘 추가
        </button>
      ) : (
        <div className="border border-[#eee7f8] rounded-xl p-3 mb-3 bg-[#f1ecfa]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#6f6a80]">새 학습자료</span>
            <button onClick={() => { setAdding(false); setErr(''); }} className="text-[#8b859b] hover:text-[#6f6a80]">
              <X size={15} />
            </button>
          </div>
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="제목 (예: 빈칸추론 논리흐름 잡는 법)"
            className="w-full border border-[#eee7f8] rounded-lg px-3 py-2 text-sm outline-none focus:border-[#8f6bd0] bg-white mb-2"
          />
          <div className="flex gap-1.5 flex-wrap mb-2">
            {(subject === 'english' ? AREAS : MATH_UNIT_NAMES).map(a => (
              <button
                key={a}
                type="button"
                onClick={() => setArea(v => (v === a ? '' : a))}
                className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors ${
                  area === a
                    ? (subject === 'math' ? 'bg-[#f1ecfa] text-[#734db8] border-[#e0d5f3]' : 'bg-[#f1ecfa] text-[#4b2c83] border-[#e0d5f3]')
                    : 'bg-white text-[#6f6a80] border-[#eee7f8]'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            rows={6}
            placeholder="긁어온 학습법·풀이 메커니즘을 그대로 붙여넣어."
            className="w-full border border-[#eee7f8] rounded-lg px-3 py-2 text-sm outline-none focus:border-[#8f6bd0] resize-y bg-white"
          />
          {err && <p className="text-[11px] text-red-500 mt-1.5">{err}</p>}
          <button
            onClick={submit}
            disabled={saving}
            className="mt-2 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#734db8] hover:bg-[#734db8] text-white text-sm font-bold transition-colors disabled:opacity-60"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            {saving ? '저장 중…' : '저장'}
          </button>
        </div>
      )}

      {loading ? (
        <LoadingCards />
      ) : filtered.length === 0 ? (
        <EmptyState emoji="🧠" title="아직 등록된 학습자료가 없어요" desc="인터넷 등에서 찾은 실전 학습법을 붙여넣어 이 과목 AI를 고도화해보세요." />
      ) : (
        <div className="space-y-1.5">
          {filtered.map(m => (
            <div key={m.id} className="rounded-lg px-3 py-2 text-sm bg-[#f1ecfa] border border-[#eee7f8]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[#30253f] flex items-center gap-1 min-w-0">
                  <BookOpen size={12} className="shrink-0 text-[#8b859b]" />
                  <span className="truncate">{m.title}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {m.area && <span className="text-[10px] bg-white border border-[#eee7f8] rounded-full px-2 py-0.5 text-[#6f6a80]">{m.area}</span>}
                  <span className="text-[10px] text-[#a39bb5]">{fmt(m.created_at)}</span>
                  {m.added_by === myId && (
                    <button onClick={() => remove(m.id)} className="text-red-400 hover:text-red-600" aria-label="삭제">
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[#6f6a80] mt-1 whitespace-pre-wrap leading-relaxed">{m.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
