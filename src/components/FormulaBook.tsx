import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Formula } from '@/types';
import { MATH_UNIT_NAMES, MATH_UNITS } from '@/types';
import { Check, RotateCcw, Trash2, Sigma, ChevronLeft, ChevronRight } from 'lucide-react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { LoadingCards } from '@/components/LoadingCards';

// 저장된 공식 텍스트(유니코드·약식 표기 포함)를 LaTeX로 바꿔 KaTeX로 손글씨처럼 렌더
const UNI: [RegExp, string][] = [
  [/∬/g, '\\iint '], [/∭/g, '\\iiint '], [/∮/g, '\\oint '], [/∫/g, '\\int '],
  [/∑/g, '\\sum '], [/∏/g, '\\prod '], [/∞/g, '\\infty '], [/√/g, '\\sqrt '],
  [/∂/g, '\\partial '], [/∇/g, '\\nabla '], [/∈/g, '\\in '], [/∉/g, '\\notin '],
  [/∴/g, '\\therefore '], [/∵/g, '\\because '], [/≤/g, '\\leq '], [/≥/g, '\\geq '],
  [/≠/g, '\\neq '], [/≈/g, '\\approx '], [/≡/g, '\\equiv '], [/±/g, '\\pm '],
  [/∓/g, '\\mp '], [/×/g, '\\times '], [/÷/g, '\\div '], [/·/g, '\\cdot '],
  [/→/g, '\\to '], [/⇒/g, '\\Rightarrow '], [/↔/g, '\\leftrightarrow '],
  [/π/g, '\\pi '], [/θ/g, '\\theta '], [/λ/g, '\\lambda '], [/μ/g, '\\mu '],
  [/σ/g, '\\sigma '], [/α/g, '\\alpha '], [/β/g, '\\beta '], [/γ/g, '\\gamma '],
  [/δ/g, '\\delta '], [/Δ/g, '\\Delta '], [/ε/g, '\\varepsilon '], [/ω/g, '\\omega '],
  [/Ω/g, '\\Omega '], [/φ/g, '\\varphi '], [/¹/g, '^{1}'], [/²/g, '^{2}'],
  [/³/g, '^{3}'], [/⁴/g, '^{4}'], [/ⁿ/g, '^{n}'], [/½/g, '\\tfrac{1}{2}'],
];
function toLatex(raw: string): string {
  let t = (raw || '').trim().replace(/^\$+|\$+$/g, '');
  t = t.replace(/\^\(([^()]*)\)/g, '^{$1}').replace(/_\(([^()]*)\)/g, '_{$1}');
  for (const [re, rep] of UNI) t = t.replace(re, rep);
  t = t.replace(/\\sqrt\s*\(([^()]*)\)/g, '\\sqrt{$1}');
  return t;
}
function renderMath(raw: string): string {
  try {
    return katex.renderToString(toLatex(raw), { displayMode: true, throwOnError: false, strict: false });
  } catch {
    return raw;
  }
}
// 공식의 핵심(마지막 '=' 뒤)을 빈칸(▨)으로 가린 LaTeX. '='가 없으면 통째로 가림.
function maskedMath(raw: string): string {
  const f = (raw || '').trim().replace(/^\$+|\$+$/g, '');
  const eq = f.lastIndexOf('=');
  const front = eq > 0 ? toLatex(f.slice(0, eq + 1)) + ' \\;\\boxed{\\;\\Large ?\\;}' : '\\boxed{\\;\\Large ?\\;}';
  try { return katex.renderToString(front, { displayMode: true, throwOnError: false, strict: false }); }
  catch { return '?'; }
}

// 공식 암기장 — 수학 오답노트에서 AI가 정리한 암기 공식 모음 (영어 단어장 대응)
// viewUserId가 있으면 그 학생의 공식암기장을 읽기 전용으로 보여줌 (멘토용)
export function FormulaBook({ viewUserId }: { viewUserId?: string } = {}) {
  const { profile } = useAuth();
  const myId = profile?.id;
  const viewOnly = !!viewUserId; // 멘토가 학생 것 볼 때 전체 읽기 전용
  const mine = (uid?: string) => !viewOnly && !!uid && uid === myId;
  const [rows, setRows] = useState<Formula[]>([]);
  const [loading, setLoading] = useState(true);
  // 책꽂이: active = 'all' | 대단원 | '대단원::소단원' | '대단원::'(미분류). shelfPath 비면 대단원 책꽂이.
  const [active, setActive] = useState<string>('all');
  const [shelfPath, setShelfPath] = useState<string[]>([]); // [] 또는 [대단원]
  // 공식 직접 추가 (멘토가 공유용으로, 학생도 본인 것 추가 가능)
  const [adding, setAdding] = useState(false);
  const [nf, setNf] = useState('');
  const [nd, setNd] = useState('');
  const [nu, setNu] = useState(MATH_UNIT_NAMES[0]);
  const [nt, setNt] = useState('');
  // 복습 퀴즈(빈칸): 공식의 '=' 뒤(핵심)를 가리고 떠올리기
  const [mode, setMode] = useState<'book' | 'quiz'>('book');
  const [qi, setQi] = useState(0);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => { setQi(0); setRevealed(false); }, [active, mode]);

  // 멘토 본인 공식암기장 탭은 본인 것만 (학생 것까지 합쳐 보이지 않게).
  const scopeId = viewUserId ?? (profile?.role === 'mentor' ? myId : undefined);
  async function load() {
    let q = supabase
      .from('formulas')
      .select('id, user_id, note_id, formula, description, unit, topic, learned, created_at')
      .order('created_at', { ascending: false });
    if (scopeId) q = q.eq('user_id', scopeId);
    const { data } = await q;
    setRows((data || []) as Formula[]);
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [viewUserId]);

  async function addFormula() {
    const f = nf.trim();
    if (!f || !myId) return;
    await supabase.from('formulas').insert({ user_id: myId, formula: f, description: nd.trim(), unit: nu, topic: nt });
    setNf(''); setNd(''); setNt(''); setAdding(false);
    load();
  }
  async function setLearned(id: string, v: boolean) {
    await supabase.from('formulas').update({ learned: v }).eq('id', id);
    setRows(prev => prev.map(r => (r.id === id ? { ...r, learned: v } : r)));
  }
  async function remove(id: string) {
    await supabase.from('formulas').delete().eq('id', id);
    setRows(prev => prev.filter(r => r.id !== id));
  }

  // 대단원 → 소단원 목록. 소단원이 목록에 없거나 비면 '기타'로 묶는다.
  const topicsOf = (u: string) => MATH_UNITS.find(x => x.unit === u)?.topics ?? [];
  const inTopic = (r: Formula, u: string, t: string) =>
    r.unit === u && (t === '' ? !topicsOf(u).includes(r.topic || '') : (r.topic || '') === t);
  function match(r: Formula): boolean {
    if (active === 'all') return true;
    const idx = active.indexOf('::');
    if (idx === -1) return r.unit === active;
    return inTopic(r, active.slice(0, idx), active.slice(idx + 2));
  }
  const filtered = rows.filter(match);
  const unknown = filtered.filter(r => !r.learned);
  const known = filtered.filter(r => r.learned);

  const cntUnit = (u: string) => rows.filter(r => r.unit === u).length;
  const cntTopic = (u: string, t: string) => rows.filter(r => inTopic(r, u, t)).length;

  // 공식(수식)이 어느 칸에 있든 자동 감지해서 '공식'을 제일 크게 보여줌.
  // (AI가 "이름 | 공식 | 설명" 순서로 뱉어 formula에 이름만 들어간 경우 보정)
  const MATH_RE = /[=∫∑∇√±×÷^<>≤≥πθλεδμσ∞→∂]|\\[a-zA-Z]|\$|\d\s*[/^]|_\{/;
  function splitFormula(r: Formula): { formula: string; desc: string } {
    const f = (r.formula || '').trim();
    const d = (r.description || '').trim();
    const segs = [...f.split('|'), ...d.split('|')].map(s => s.trim()).filter(Boolean);
    const mathSeg = segs.find(s => MATH_RE.test(s));
    if (mathSeg) {
      const rest = segs.filter(s => s !== mathSeg).join(' · ');
      return { formula: mathSeg, desc: rest };
    }
    return { formula: f || d, desc: f && d ? d : '' };
  }

  function Card({ r }: { r: Formula }) {
    const { formula: bigFormula, desc } = splitFormula(r);
    const editable = mine(r.user_id);
    const shared = !viewOnly && !!r.user_id && r.user_id !== myId; // 멘토가 공유한 공식
    return (
      <div className="border border-line rounded-xl p-2.5 mt-2 bg-paper">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-micro text-neutral-500 font-semibold">{shared ? '🎓 ' : ''}{r.unit}</span>
          {editable && <button onClick={() => remove(r.id)} className="text-danger hover:text-danger shrink-0" aria-label="삭제"><Trash2 size={14} /></button>}
        </div>
        {/* 공식이 가장 크고 진하게 — 실제 수식으로 조판(KaTeX) */}
        <div
          className="rounded-lg bg-neutral-50 border border-primary-200 px-3 py-4 text-screen leading-tight text-black text-center overflow-x-auto [&_.katex-display]:my-0 [&_.katex]:font-bold"
          dangerouslySetInnerHTML={{ __html: renderMath(bigFormula) }}
        />
        {desc && <p className="text-micro text-neutral-600 mt-2 text-center">{desc}</p>}
        {!editable ? (
          <div className="mt-2">
            {shared
              ? <span className="text-micro font-semibold text-neutral-500">멘토 공유 공식(읽기 전용)</span>
              : r.learned
                ? <span className="text-micro font-bold text-primary-600">외움으로 표시했어요</span>
                : <span className="text-micro font-semibold text-neutral-500">아직 못 외운 공식</span>}
          </div>
        ) : (
          <div className="flex gap-2 mt-2">
            {r.learned ? (
              <button onClick={() => setLearned(r.id, false)} className="flex items-center gap-1 text-micro font-bold text-neutral-600 border border-line rounded-lg px-3 py-1.5 hover:border-primary-400">
                <RotateCcw size={13} /> 다시 모름
              </button>
            ) : (
              <button onClick={() => setLearned(r.id, true)} className="flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600">
                <Check size={13} /> 외웠어요
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="bg-paper border border-line rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-1.5">
          <Sigma size={16} className="text-primary-600" />
          <h2 className="text-caption font-bold text-neutral-800">공식 암기장</h2>
        </div>
        <p className="text-micro text-neutral-600 mt-0.5">
          {profile?.role === 'mentor'
            ? '여기에 공식을 추가하면 우리 그룹 멘티들 공식암기장에 🎓로 공유돼요.'
            : '수학 오답노트를 저장하면 AI가 외울 공식을 여기로 모아줘요. 직접 추가도 돼요.'}
        </p>

        {!viewOnly && (
          adding ? (
            <div className="mt-3 rounded-xl border border-primary-200 bg-primary-50 p-2.5 space-y-2">
              <input aria-label="공식" value={nf} onChange={e => setNf(e.target.value)} placeholder="공식 (예: \int x^n dx = x^{n+1}/(n+1) + C 또는 ∫x^n dx=…)" className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-400 bg-paper" />
              <input aria-label="공식 설명" value={nd} onChange={e => setNd(e.target.value)} placeholder="설명·언제 쓰는지 (선택)" className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-400 bg-paper" />
              <div className="flex items-center gap-2">
                <select aria-label="단원" value={nu} onChange={e => { setNu(e.target.value); setNt(''); }} className="border border-line rounded-lg px-2 py-1.5 text-caption bg-paper outline-none">
                  {MATH_UNIT_NAMES.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
                <select aria-label="세부 단원" value={nt} onChange={e => setNt(e.target.value)} className="border border-line rounded-lg px-2 py-1.5 text-caption bg-paper outline-none">
                  <option value="">소단원(선택)</option>
                  {topicsOf(nu).map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <button onClick={addFormula} disabled={!nf.trim()} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600 disabled:opacity-50">추가</button>
                <button onClick={() => { setAdding(false); setNf(''); setNd(''); }} className="text-micro text-neutral-600">취소</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setAdding(true)} className="mt-2 inline-flex items-center gap-1 text-micro font-bold text-primary-600 px-2 py-1.5 rounded-lg hover:bg-primary-100">＋ 공식 직접 추가</button>
          )
        )}

        {/* 책꽂이: 대단원(📂) → 소단원(📖). 대단원 책을 누르면 그 안의 소단원 책꽂이로 진입 */}
        {rows.length > 0 && (() => {
          const shelfUnit = shelfPath.length ? shelfPath[0] : null;
          const palette = ['#a58ad6', '#734db8', '#a58ad6', '#734db8', '#a58ad6', '#734db8'];
          const books = shelfUnit
            ? [
                ...topicsOf(shelfUnit).filter(t => cntTopic(shelfUnit, t) > 0).map(t => ({ id: `${shelfUnit}::${t}`, name: t, cnt: cntTopic(shelfUnit, t), kids: false })),
                ...(cntTopic(shelfUnit, '') > 0 ? [{ id: `${shelfUnit}::`, name: '기타', cnt: cntTopic(shelfUnit, ''), kids: false }] : []),
              ]
            : [
                { id: 'all', name: '전체', cnt: rows.length, kids: false },
                ...MATH_UNIT_NAMES.filter(u => cntUnit(u) > 0).map(u => ({ id: u, name: u, cnt: cntUnit(u), kids: true })),
              ];
          const activeIsUnit = active !== 'all' && !active.includes('::');
          const goUp = () => { setShelfPath([]); setActive('all'); };
          const goDown = () => { if (!shelfUnit && activeIsUnit) setShelfPath([active]); };
          return (
            <div className="mt-3">
              <div className="flex items-center gap-1 mb-1 text-micro text-neutral-600 flex-wrap">
                <button onClick={goUp} className="font-bold hover:text-primary-600">전체</button>
                {shelfUnit && (<><span className="text-neutral-500">›</span><span className="font-bold text-primary-600">{shelfUnit}</span></>)}
              </div>
              <div className="flex items-end gap-1.5 overflow-x-auto pb-0.5 px-1 pt-2">
                {books.map((b, i) => {
                  const on = active === b.id;
                  const color = b.id === 'all' ? '#734db8' : palette[i % palette.length];
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => { setActive(b.id); if (b.kids) setShelfPath([b.id]); }}
                      title={`${b.name} (${b.cnt})`}
                      className={`shrink-0 rounded-t-md flex flex-col items-center justify-between py-2.5 px-1 transition-transform ${on ? 'ring-2 ring-primary-500 -translate-y-1.5 shadow-md' : 'hover:-translate-y-1'}`}
                      style={{ width: 38, height: on ? 158 : 148, background: color, color: '#fff' }}
                    >
                      <span className="text-micro font-extrabold leading-none">{b.cnt}</span>
                      <span className="text-micro font-semibold leading-tight overflow-hidden text-center" style={{ writingMode: 'vertical-lr', textOrientation: 'upright', maxHeight: 116, letterSpacing: '-0.04em' }}>{b.name}</span>
                      <span className="text-micro opacity-80 leading-none">{b.id === 'all' ? '📐' : b.kids ? '📂' : '📖'}</span>
                    </button>
                  );
                })}
              </div>
              <div className="relative">
                <div className="h-2.5 rounded-b bg-primary-600 shadow" />
                <div className="flex justify-end gap-1 mt-1.5">
                  <button onClick={goUp} disabled={!shelfUnit} title="상위(대단원)로" className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line bg-paper text-neutral-600 hover:border-primary-400 disabled:opacity-30 disabled:cursor-not-allowed"><ChevronLeft size={16} /></button>
                  <button onClick={goDown} disabled={!(!shelfUnit && activeIsUnit)} title="하위(소단원)로" className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-line bg-paper text-neutral-600 hover:border-primary-400 disabled:opacity-30 disabled:cursor-not-allowed"><ChevronRight size={16} /></button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* 모드 토글: 공식 보기 / 빈칸 복습 퀴즈 */}
      {!loading && rows.length > 0 && (
        <div className="flex items-center gap-2 mt-4">
          <div className="inline-flex gap-1 p-0.5 rounded-lg bg-primary-50 border border-line">
            {([['book', '📖 공식'], ['quiz', '🎯 복습퀴즈']] as ['book' | 'quiz', string][]).map(([m, l]) => (
              <button key={m} onClick={() => setMode(m)} className={`text-caption font-bold px-3 py-1 rounded-md ${mode === m ? 'bg-paper text-primary-600 shadow-sm' : 'text-neutral-600'}`}>{l}</button>
            ))}
          </div>
          <span className="text-micro text-neutral-600">📕 {active === 'all' ? '전체' : active.includes('::') ? (active.endsWith('::') ? active.slice(0, -2) + ' · 기타' : active.replace('::', ' · ')) : active}</span>
        </div>
      )}

      {loading ? (
        <LoadingCards />
      ) : rows.length === 0 ? (
        <p className="text-caption text-center text-neutral-500 py-8">아직 저장된 공식이 없어요. 수학 오답노트를 저장하면 여기에 모여요.</p>
      ) : mode === 'book' ? (
        filtered.length === 0 ? (
          <p className="text-caption text-center text-neutral-500 py-8">이 책에는 아직 공식이 없어요.</p>
        ) : (
          <>
            <div className="mt-2">
              <h3 className="text-micro font-bold text-neutral-600">📕 아직 못 외운 공식 ({unknown.length})</h3>
              {unknown.map(r => <Card key={r.id} r={r} />)}
            </div>
            {known.length > 0 && (
              <div className="mt-5">
                <h3 className="text-micro font-bold text-neutral-600">📗 외운 공식 ({known.length})</h3>
                {known.map(r => <Card key={r.id} r={r} />)}
              </div>
            )}
          </>
        )
      ) : filtered.length === 0 ? (
        <p className="text-caption text-center text-neutral-500 py-8">이 책에는 퀴즈로 풀 공식이 없어요.</p>
      ) : qi >= filtered.length ? (
        <div className="mt-4 rounded-2xl border border-primary-200 bg-primary-50 p-6 text-center">
          <p className="text-section font-extrabold text-primary-600 mb-1">이 책 공식을 다 봤어요</p>
          <p className="text-caption text-neutral-600 mb-3">외운 공식은 외움으로, 헷갈린 공식은 다시 떠올려 보세요.</p>
          <button onClick={() => { setQi(0); setRevealed(false); }} className="text-caption font-bold text-white bg-primary-600 rounded-xl px-4 py-2 hover:bg-primary-600">다시 처음부터</button>
        </div>
      ) : (() => {
        const card = filtered[qi];
        const { formula: bigFormula, desc } = splitFormula(card);
        return (
          <div className="mt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-micro font-bold text-neutral-600">{qi + 1} <span className="text-neutral-500">/ {filtered.length}</span></span>
              <span className="text-micro text-neutral-500">{card.unit}{card.topic ? ` · ${card.topic}` : ''}</span>
            </div>
            <div className="rounded-2xl border border-primary-200 bg-paper p-4 shadow-sm">
              <p className="text-caption font-semibold text-primary-600 mb-2">{desc ? desc : '이 공식을 떠올려 보세요'}</p>
              <div
                className="rounded-lg bg-neutral-50 border border-primary-200 px-3 py-5 text-screen leading-tight text-black text-center overflow-x-auto [&_.katex-display]:my-0 [&_.katex]:font-bold"
                dangerouslySetInnerHTML={{ __html: revealed ? renderMath(bigFormula) : maskedMath(bigFormula) }}
              />
              {!revealed ? (
                <button onClick={() => setRevealed(true)} className="w-full mt-3 py-2.5 rounded-xl text-white text-caption font-bold bg-primary-600 hover:bg-primary-600">정답 보기</button>
              ) : (
                <>
                  {desc && <p className="text-micro text-neutral-600 mt-2 text-center">{desc}</p>}
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => { if (!card.learned) setLearned(card.id, true); setRevealed(false); setQi(i => i + 1); }} className="flex-1 py-2.5 rounded-xl text-white text-caption font-bold bg-primary-600 hover:bg-primary-600">외웠어요</button>
                    <button onClick={() => { if (card.learned) setLearned(card.id, false); setRevealed(false); setQi(i => i + 1); }} className="flex-1 py-2.5 rounded-xl text-caption font-bold border border-line bg-paper text-neutral-600 hover:border-primary-400">아직</button>
                  </div>
                </>
              )}
            </div>
            <div className="flex items-center justify-center gap-3 mt-3">
              <button onClick={() => { setRevealed(false); setQi(i => Math.max(0, i - 1)); }} disabled={qi === 0} className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line bg-paper text-neutral-600 hover:border-primary-400 disabled:opacity-30"><ChevronLeft size={18} /></button>
              <button onClick={() => { setRevealed(false); setQi(i => i + 1); }} className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line bg-paper text-neutral-600 hover:border-primary-400"><ChevronRight size={18} /></button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
