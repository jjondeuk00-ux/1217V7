import { useEffect, useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { AnnotateOverlay, type AnnotateHandle } from '@/components/AnnotateOverlay';
import { Check, RotateCcw, Trash2, BookText, ChevronLeft, ChevronRight, FileDown, Sparkles, Loader2, Pencil, Eraser, Undo2, Layers } from 'lucide-react';
import { toast } from '@/lib/toast';
import { LoadingCards } from '@/components/LoadingCards';

const PEN_COLORS = ['#111111', '#e02424', '#2563eb'];

const PAGE_SIZE = 6;

// 문법 암기장 — 영어 문법 포인트를 카테고리별 책꽂이로 모아 외운다. (공식암기장과 같은 구조, 수식 대신 텍스트)
interface GrammarPoint {
  id: string; user_id: string; note_id?: string | null;
  title: string; content: string; unit: string; topic: string; learned: boolean; created_at: string;
  formatted?: string | null;
}

// 강조 마크업(<h>형광 <r>빨강 <b>파랑 <u>밑줄)을 스타일 span으로 (인라인)
function renderInline(text: string, kp: string) {
  return (text || '').split(/(<[hrbu]>[\s\S]*?<\/[hrbu]>)/g).map((p, i) => {
    const m = p.match(/^<([hrbu])>([\s\S]*?)<\/\1>$/);
    if (!m) return <span key={kp + i}>{p}</span>;
    const inner = m[2];
    if (m[1] === 'h') return <mark key={kp + i} className="rounded px-0.5" style={{ background: '#f1ecfa', color: 'inherit' }}>{inner}</mark>;
    if (m[1] === 'r') return <span key={kp + i} className="text-danger font-bold">{inner}</span>;
    if (m[1] === 'b') return <span key={kp + i} className="text-blue-600 font-bold">{inner}</span>;
    return <span key={kp + i} className="underline decoration-2 decoration-primary-400 underline-offset-2 font-bold">{inner}</span>;
  });
}
const isTableLine = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isSepLine = (l: string) => /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(l) && l.includes('-');
const splitRow = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

// AI 재구성 노트를 렌더: 마크다운 표(| a | b |)는 진짜 표로, 나머지는 강조 마크업 텍스트로.
function renderNote(text: string) {
  const lines = (text || '').split('\n');
  const out: JSX.Element[] = [];
  let buf: string[] = [];
  const flush = (k: string) => {
    if (!buf.length) return;
    const t = buf.join('\n').replace(/\n+$/,'');
    if (t.trim()) out.push(<span key={k} className="whitespace-pre-wrap">{renderInline(t, k + '-')}</span>);
    buf = [];
  };
  let i = 0;
  while (i < lines.length) {
    if (isTableLine(lines[i]) && i + 1 < lines.length && isSepLine(lines[i + 1])) {
      flush('t' + i);
      const header = splitRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableLine(lines[i]) && !isSepLine(lines[i])) { rows.push(splitRow(lines[i])); i++; }
      const cols = Math.max(header.length, ...rows.map(r => r.length));
      out.push(
        <table key={'tbl' + i} className="my-2 w-full text-body border-collapse table-fixed">
          <thead>
            <tr>{Array.from({ length: cols }).map((_, c) => (
              <th key={c} className="border border-primary-200 bg-primary-100 px-2 py-1.5 text-left font-bold text-neutral-800 align-top">{renderInline(header[c] || '', `h${i}-${c}-`)}</th>
            ))}</tr>
          </thead>
          <tbody>{rows.map((r, ri) => (
            <tr key={ri}>{Array.from({ length: cols }).map((_, c) => (
              <td key={c} className="border border-primary-100 bg-paper/70 px-2 py-1.5 align-top text-neutral-800">{renderInline(r[c] || '', `c${i}-${ri}-${c}-`)}</td>
            ))}</tr>
          ))}</tbody>
        </table>
      );
    } else {
      buf.push(lines[i]); i++;
    }
  }
  flush('end');
  return out;
}

const GRAMMAR_UNITS: { unit: string; topics: string[] }[] = [
  { unit: '문장 형식', topics: ['1~2형식', '3~4형식', '5형식', '자동사·타동사'] },
  { unit: '시제', topics: ['현재·과거·미래', '완료', '진행', '시제일치'] },
  { unit: '조동사', topics: ['기본 조동사', 'have p.p.', '관용표현'] },
  { unit: '수동태', topics: ['기본 수동', '4·5형식 수동', '주의할 수동'] },
  { unit: 'to부정사', topics: ['명사적', '형용사적', '부사적', '의미상 주어'] },
  { unit: '동명사', topics: ['부정사 vs 동명사', '관용표현'] },
  { unit: '분사', topics: ['현재·과거분사', '분사구문', '감정분사'] },
  { unit: '관계사', topics: ['관계대명사', '관계부사', '복합관계사', '계속적 용법'] },
  { unit: '접속사', topics: ['등위·상관', '명사절', '부사절'] },
  { unit: '가정법', topics: ['과거·과거완료', 'if 생략·도치', 'I wish·as if'] },
  { unit: '비교', topics: ['원급', '비교급', '최상급', '관용'] },
  { unit: '도치·강조·생략', topics: ['도치', '강조', '생략·삽입'] },
  { unit: '일치', topics: ['수일치', '시제일치'] },
  { unit: '전치사', topics: ['시간·장소', '주의할 전치사'] },
  { unit: '명사·관사·대명사', topics: ['가산·불가산', '관사', '대명사'] },
  { unit: '형용사·부사', topics: ['용법', '혼동 어휘'] },
  { unit: '기타', topics: [] },
];
const GRAMMAR_UNIT_NAMES = GRAMMAR_UNITS.map(u => u.unit);

// onStartReview: 복습노트에서 열 때 '오늘 문법 복습' 버튼으로 틀린 문제 개념 요약 복습(GrammarReview) 시작
// streak: 넘겨주면 통계 셋째 칸을 '연속 n일'로 표시 / embedded: 복습노트 안이면 자체 제목 숨김
export function GrammarBook({ viewUserId, onStartReview, streak, embedded }: { viewUserId?: string; onStartReview?: () => void; streak?: number | null; embedded?: boolean } = {}) {
  const { profile } = useAuth();
  const myId = profile?.id;
  const viewOnly = !!viewUserId;
  const mine = (uid?: string) => !viewOnly && !!uid && uid === myId;
  const [rows, setRows] = useState<GrammarPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<string>('all'); // 'all'(랜딩) | 대단원(노트 뷰)
  const [adding, setAdding] = useState(false);
  const [nt, setNt] = useState(''); // title
  const [nc, setNc] = useState(''); // content
  const [nu, setNu] = useState(GRAMMAR_UNIT_NAMES[0]);
  const [ntop, setNtop] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [active]);

  async function load() {
    // 멘토가 특정 학생 것을 볼 때(viewUserId)는 그 사람 것만.
    // 그 외엔 grammar_for_me RPC로 '내 것 + 같은 그룹 다른 멘토가 공유한 문법'을 함께 로드
    // (멘토가 어느 계정으로 보든 그룹 공유 문법이 보이도록).
    if (viewUserId) {
      const { data } = await supabase.from('grammar_points')
        .select('id, user_id, note_id, title, content, unit, topic, learned, created_at, formatted')
        .eq('user_id', viewUserId).order('created_at', { ascending: false });
      setRows((data || []) as GrammarPoint[]);
    } else {
      const { data } = await supabase.rpc('grammar_for_me');
      setRows((data || []) as GrammarPoint[]);
    }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [viewUserId]);

  async function addPoint() {
    const t = nt.trim();
    if (!t || !myId) return;
    await supabase.from('grammar_points').insert({ user_id: myId, title: t, content: nc.trim(), unit: nu, topic: ntop });
    setNt(''); setNc(''); setNtop(''); setAdding(false);
    load();
  }
  async function setLearned(id: string, v: boolean) {
    await supabase.from('grammar_points').update({ learned: v }).eq('id', id);
    setRows(prev => prev.map(r => (r.id === id ? { ...r, learned: v } : r)));
  }
  async function remove(id: string) {
    if (!confirm('이 문법 포인트를 삭제할까요?')) return;
    await supabase.from('grammar_points').delete().eq('id', id);
    setRows(prev => prev.filter(r => r.id !== id));
  }

  // AI 노트 정리: 내 문법 중 아직 재구성 안 된 것들을 편입 강조 노트로 재구성해 저장(한 번만)
  const [fmtting, setFmtting] = useState(false);
  const [fmtProg, setFmtProg] = useState('');
  // 학생 개별 필기 (문법노트 위에)
  const [annotId, setAnnotId] = useState<string | null>(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [erase, setErase] = useState(false);
  const [penWidth, setPenWidth] = useState(3.5);
  const annotRef = useRef<AnnotateHandle>(null);
  async function formatOne(r: GrammarPoint) {
    const { data } = await supabase.functions.invoke('grammar-format', { body: { title: r.title, content: r.content, unit: r.unit } });
    if (data?.formatted) {
      await supabase.from('grammar_points').update({ formatted: data.formatted }).eq('id', r.id);
      setRows(prev => prev.map(x => (x.id === r.id ? { ...x, formatted: data.formatted as string } : x)));
      return true;
    }
    return false;
  }
  async function formatAll(force = false) {
    if (fmtting) return;
    const targets = filtered.filter(r => mine(r.user_id) && (force || !r.formatted));
    if (!targets.length) return;
    setFmtting(true);
    let done = 0;
    for (const r of targets) { setFmtProg(`${done}/${targets.length}`); await formatOne(r); done++; }
    setFmtProg(''); setFmtting(false);
  }

  const topicsOf = (u: string) => GRAMMAR_UNITS.find(x => x.unit === u)?.topics ?? [];
  const inTopic = (r: GrammarPoint, u: string, t: string) =>
    r.unit === u && (t === '' ? !topicsOf(u).includes(r.topic || '') : (r.topic || '') === t);
  function match(r: GrammarPoint): boolean {
    if (active === 'all') return true;
    const idx = active.indexOf('::');
    if (idx === -1) return r.unit === active;
    return inTopic(r, active.slice(0, idx), active.slice(idx + 2));
  }
  const filtered = rows.filter(match);
  const unknown = filtered.filter(r => !r.learned);
  const known = filtered.filter(r => r.learned);
  const unformattedMine = filtered.filter(r => mine(r.user_id) && !r.formatted).length;

  // 현재 보고 있는 책(카테고리) 이름 + 페이지네이션 대상(못 외운 것 먼저)
  const activeName = active === 'all' ? '전체'
    : active.includes('::') ? (active.endsWith('::') ? `${active.slice(0, -2)} · 기타` : active.replace('::', ' · '))
    : active;
  const ordered = [...unknown, ...known];
  const pageCount = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const curPage = Math.min(page, pageCount - 1);
  const pageItems = ordered.slice(curPage * PAGE_SIZE, curPage * PAGE_SIZE + PAGE_SIZE);

  // 현재 책을 시험지처럼 PDF로 (새 창 인쇄)
  function exportPdf() {
    if (!ordered.length) return;
    const esc = (s: string) => (s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c));
    // 강조 마크업(<h>/<r>/<b>/<u>)을 스타일 span HTML로
    const inlineHtml = (s: string) => (s || '').split(/(<[hrbu]>[\s\S]*?<\/[hrbu]>)/g).map(p => {
      const m = p.match(/^<([hrbu])>([\s\S]*?)<\/\1>$/);
      if (!m) return esc(p);
      const inner = esc(m[2]);
      if (m[1] === 'h') return `<span class="hl">${inner}</span>`;
      if (m[1] === 'r') return `<span class="r">${inner}</span>`;
      if (m[1] === 'b') return `<span class="b">${inner}</span>`;
      return `<span class="u">${inner}</span>`;
    }).join('');
    // 마크다운 표는 진짜 표로, 나머지는 강조 텍스트로 (앱 화면과 동일)
    const noteHtml = (text: string) => {
      const lines = (text || '').split('\n');
      let html = ''; let buf: string[] = [];
      const flush = () => { const t = buf.join('\n').replace(/\n+$/, ''); if (t.trim()) html += `<div class="c">${inlineHtml(t).replace(/\n/g, '<br>')}</div>`; buf = []; };
      let i = 0;
      while (i < lines.length) {
        if (isTableLine(lines[i]) && i + 1 < lines.length && isSepLine(lines[i + 1])) {
          flush();
          const header = splitRow(lines[i]); i += 2;
          const rows: string[][] = [];
          while (i < lines.length && isTableLine(lines[i]) && !isSepLine(lines[i])) { rows.push(splitRow(lines[i])); i++; }
          const cols = Math.max(header.length, ...rows.map(r => r.length));
          const th = Array.from({ length: cols }).map((_, c) => `<th>${inlineHtml(header[c] || '')}</th>`).join('');
          const tb = rows.map(r => '<tr>' + Array.from({ length: cols }).map((_, c) => `<td>${inlineHtml(r[c] || '')}</td>`).join('') + '</tr>').join('');
          html += `<table class="gt"><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`;
        } else { buf.push(lines[i]); i++; }
      }
      flush();
      return html;
    };
    const body = ordered.map((r, i) => `
      <div class="row">
        <div class="meta2">${esc(r.unit)}${r.topic ? ' · ' + esc(r.topic) : ''}</div>
        <div class="t"><span class="num">${i + 1}.</span> <span class="hl">${esc(r.title)}</span></div>
        ${(r.formatted || r.content) ? `<div class="body">${noteHtml(r.formatted || r.content)}</div>` : ''}
      </div>`).join('');
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>문법 암기장 · ${esc(activeName)}</title>
      <style>
        *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
        @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap');
        body{font-family:'Noto Sans KR',sans-serif;color:#1f2937;max-width:720px;margin:0 auto;padding:26px 22px}
        h1{font-size:18px;margin:0 0 3px;color:#30253f}
        .top{font-size:12px;color:#6f6a80;margin-bottom:16px}
        .row{position:relative;background:#fffdf6;border:1px solid #f1ecfa;border-radius:8px;padding:11px 16px 12px 42px;margin:0 0 13px;page-break-inside:avoid}
        .row::before{content:'';position:absolute;top:0;bottom:0;left:32px;width:2px;background:#f0b9b9}
        .meta2{font-size:11px;font-weight:800;color:#6a5f86;background:#f1ecfa;display:inline-block;border-radius:4px;padding:1px 6px;margin-bottom:5px}
        .t{font-size:16px;font-weight:800;color:#111418}
        .num{color:#6f6a80;font-weight:800}
        .hl{background:linear-gradient(transparent 60%,#f1ecfa 60%);padding:0 2px}
        .body{font-size:14px;font-weight:500;line-height:1.9;margin-top:7px}
        .r{color:#dc2626;font-weight:700}
        .b{color:#2563eb;font-weight:700}
        .u{text-decoration:underline;text-decoration-color:#a58ad6;text-decoration-thickness:2px;text-underline-offset:2px;font-weight:700}
        .c{margin:0}
        .gt{border-collapse:collapse;width:100%;margin:7px 0;font-size:13px}
        .gt th{border:1px solid #e0d5f3;background:#f1ecfa;padding:4px 8px;text-align:left;font-weight:700}
        .gt td{border:1px solid #f1ecfa;background:#fff;padding:4px 8px;vertical-align:top}
      </style></head><body>
      <h1>문법 암기장 — ${esc(activeName)}</h1>
      <div class="top">총 ${ordered.length}개</div>
      ${body}
      <script>window.onload=function(){setTimeout(function(){window.print()},500)}</script>
      </body></html>`;
    const w = window.open('', '_blank');
    if (!w) { toast('팝업이 차단됐어요. 팝업을 허용한 뒤 다시 눌러 주세요.'); return; }
    w.document.write(html); w.document.close();
  }

  function Card({ r }: { r: GrammarPoint }) {
    const editable = mine(r.user_id);
    const shared = !viewOnly && !!r.user_id && r.user_id !== myId;
    const annotating = annotId === r.id;
    return (
      <div className="overflow-hidden [&:not(:first-child)]:border-t border-line">
        {/* 필기 툴바 */}
        {annotating && (
          <div className="flex items-center gap-1.5 px-3 py-2 bg-primary-50 border-b border-line flex-wrap">
            {PEN_COLORS.map(c => (
              <button key={c} onClick={() => { setPenColor(c); setErase(false); }} aria-label="펜 색"
                className={`w-6 h-6 rounded-full border-2 ${!erase && penColor === c ? 'border-primary-600 scale-110' : 'border-paper'} shadow`} style={{ background: c }} />
            ))}
            {[2, 3.5, 6].map(w => (
              <button key={w} onClick={() => { setPenWidth(w); setErase(false); }} aria-label="펜 굵기"
                className={`w-6 h-6 rounded-lg border flex items-center justify-center ${!erase && penWidth === w ? 'border-primary-600 bg-primary-100' : 'border-line bg-paper'}`}>
                <span className="rounded-full bg-[#333]" style={{ width: w + 1, height: w + 1 }} />
              </button>
            ))}
            <button onClick={() => setErase(e => !e)} className={`inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 border ${erase ? 'bg-primary-100 border-primary-300 text-primary-600' : 'bg-paper border-line text-[#8574a8]'}`}><Eraser size={13} /> 지우개</button>
            <button onClick={() => annotRef.current?.undo()} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-line text-[#8574a8]"><Undo2 size={13} /> 취소</button>
            <button onClick={() => { if (confirm('이 노트 필기를 지울까요?')) annotRef.current?.clear(); }} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-danger-soft text-danger"><Trash2 size={13} /> 전체</button>
            <button onClick={() => setAnnotId(null)} className="ml-auto text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1">완료</button>
          </div>
        )}
        <div className="relative p-[15px]">
          {/* 상단: 틴트 아이콘 + 제목 + 카테고리 배지 (피그마 WF24 최근 문법) */}
          <div className="flex items-center gap-2.5">
            <span className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center bg-primary-100">
              <BookText size={15} className="text-primary-600" />
            </span>
            <p className="flex-1 min-w-0 text-body font-bold text-neutral-900 leading-snug break-words">{r.title}</p>
            <span className="shrink-0 text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1 whitespace-nowrap">{shared ? '멘토 · ' : ''}{r.unit}{r.topic ? ` · ${r.topic}` : ''}</span>
          </div>
          {/* 본문 — AI 재구성 강조 노트(있으면) / 원본 */}
          {r.formatted ? (
            <div className="mt-2 text-caption font-normal leading-[1.7] text-neutral-600 whitespace-pre-wrap break-words">{renderNote(r.formatted)}</div>
          ) : r.content ? (
            <p className="mt-2 text-caption font-normal leading-[1.7] text-neutral-600 whitespace-pre-wrap break-words">{r.content}</p>
          ) : null}
          {/* 액션 */}
          <div className="flex items-center gap-2 mt-2.5 flex-wrap">
            <button onClick={() => { setAnnotId(r.id); setErase(false); }} className={`inline-flex items-center gap-1 text-micro font-bold ${annotating ? 'text-primary-600' : 'text-neutral-500 hover:text-primary-600'}`}><Pencil size={13} /> 필기</button>
            {editable && (
              <button onClick={() => formatOne(r)} disabled={fmtting} className="inline-flex items-center gap-1 text-micro font-bold text-primary-600 hover:underline disabled:opacity-50"><Sparkles size={12} /> {r.formatted ? '다시 정리' : 'AI로 정리'}</button>
            )}
            <div className="ml-auto flex items-center gap-2">
              {editable ? (
                r.learned ? (
                  <button onClick={() => setLearned(r.id, false)} className="inline-flex items-center gap-1 text-micro font-bold text-[#8574a8] border border-line bg-paper rounded-lg px-2.5 py-1 hover:border-primary-300"><RotateCcw size={12} /> 다시 모름</button>
                ) : (
                  <button onClick={() => setLearned(r.id, true)} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-2.5 py-1 hover:bg-primary-600"><Check size={12} /> 외웠어요</button>
                )
              ) : (
                <span className="text-micro font-medium text-neutral-500">{shared ? '멘토 공유' : r.learned ? '외움' : '아직 못 외움'}</span>
              )}
              {editable && <button onClick={() => remove(r.id)} className="text-primary-300 hover:text-danger" aria-label="삭제"><Trash2 size={13} /></button>}
            </div>
          </div>
          {annotating && (
            <AnnotateOverlay ref={annotRef} table="grammar_annotations" idField="grammar_id" idValue={r.id} page={0} active color={penColor} erase={erase} penWidth={penWidth} />
          )}
        </div>
      </div>
    );
  }

  const TONES = [
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
    { bg: '#f1ecfa', fg: '#734db8' },
  ];
  const byUnit = GRAMMAR_UNIT_NAMES
    .map(u => ({
      u,
      cnt: rows.filter(r => (r.unit || '기타') === u).length,
      ex: rows.filter(r => (r.unit || '기타') === u).slice(0, 3).map(r => r.title.split(/[ (—·:]/)[0]).filter(Boolean),
    }))
    .filter(g => g.cnt > 0);
  const recent = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 5);

  const addForm = !viewOnly && adding && (
    <div className="mt-3 rounded-card bg-paper p-4 space-y-2">
      <input aria-label="문법 포인트" value={nt} onChange={e => setNt(e.target.value)} placeholder="문법 포인트 (예: 가정법 과거 = If + 과거, would/could + 동사원형)" className="w-full border border-transparent rounded-control px-3 py-2.5 text-caption outline-none focus:border-primary-400 bg-neutral-100" />
      <textarea aria-label="설명·예문" value={nc} onChange={e => setNc(e.target.value)} rows={2} placeholder="설명·예문 (선택)" className="w-full border border-transparent rounded-control px-3 py-2.5 text-caption outline-none focus:border-primary-400 bg-neutral-100 resize-none" />
      <div className="flex items-center gap-2 flex-wrap">
        <select aria-label="단원" value={nu} onChange={e => { setNu(e.target.value); setNtop(''); }} className="border border-transparent rounded-control px-2 py-2 text-caption bg-neutral-100 outline-none">
          {GRAMMAR_UNIT_NAMES.map(u => <option key={u} value={u}>{u}</option>)}
        </select>
        <select aria-label="세부 개념" value={ntop} onChange={e => setNtop(e.target.value)} className="border border-transparent rounded-control px-2 py-2 text-caption bg-neutral-100 outline-none">
          <option value="">소분류(선택)</option>
          {topicsOf(nu).map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <button onClick={addPoint} disabled={!nt.trim()} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600 disabled:opacity-50">추가</button>
        <button onClick={() => { setAdding(false); setNt(''); setNc(''); }} className="text-micro text-[#8574a8]">취소</button>
      </div>
    </div>
  );

  return (
    <div>
      {active === 'all' ? (
        /* ───── 랜딩: 통계 + 개념별 복습 카드 + 최근 문법 ───── */
        <>
          <div className="flex items-end justify-between gap-2 px-0.5">
            <div>
              {!embedded && <h2 className="text-section font-bold text-neutral-900">문법 복습노트</h2>}
              <p className="text-caption text-neutral-500 mt-0.5">{profile?.role === 'mentor' ? '추가하면 그룹 멘티에게 공유돼요.' : '까먹기 전에 개념별로 다시 꺼내줄게.'}</p>
            </div>
            {!viewOnly && !adding && (
              <button onClick={() => setAdding(true)} className="shrink-0 inline-flex items-center gap-1 text-caption font-bold text-primary-600 px-1 py-1.5">직접 추가</button>
            )}
          </div>
          {addForm}

          {loading ? (
            <LoadingCards />
          ) : rows.length === 0 ? (
            <div className="mt-3 space-y-2.5">
              {onStartReview && (
                <button onClick={onStartReview}
                  className="w-full flex items-center justify-center gap-2 rounded-control min-h-action py-3.5 text-white text-section font-bold bg-primary-600">
                  <RotateCcw size={16} /> 오늘 문법 복습 (규칙 확인)
                </button>
              )}
              <p className="text-caption text-center text-neutral-500 py-8">아직 저장된 문법이 없어요. 직접 추가로 채워 보세요.</p>
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {/* 통계 3칸 */}
              <div className="grid grid-cols-3 text-center rounded-card bg-paper py-4">
                {[
                  { v: `${unknown.length}개`, l: '오늘 복습' },
                  { v: `${rows.length}개`, l: '보관 문법' },
                  streak != null ? { v: `${streak}일`, l: '연속' } : { v: `${known.length}개`, l: '외운 문법' },
                ].map(x => (
                  <div key={x.l}><p className="text-screen font-bold text-neutral-900 leading-tight">{x.v}</p><p className="text-micro text-neutral-500 mt-0.5">{x.l}</p></div>
                ))}
              </div>
              {onStartReview && (
                <button onClick={onStartReview}
                  className="w-full flex items-center justify-center gap-2 rounded-control min-h-action py-3.5 text-white text-section font-bold bg-primary-600">
                  <RotateCcw size={16} /> 오늘 문법 복습 (규칙 확인)
                </button>
              )}

              {/* 개념별 복습 헤더 + 카드 (누르면 그 개념 노트로 이동) */}
              <div className="flex items-center gap-1.5 pt-1 px-0.5">
                <p className="text-body font-bold text-neutral-800">문법 개념별 복습</p>
                <span className="ml-auto text-caption font-bold text-primary-600">자동 분류</span>
              </div>
              <div className="rounded-card bg-paper overflow-hidden">
                {byUnit.map((g, i) => {
                  const tone = TONES[i % TONES.length];
                  return (
                    <button key={g.u} onClick={() => setActive(g.u)}
                      className="w-full flex items-center gap-3 bg-paper px-4 py-3.5 [&:not(:first-child)]:border-t border-line">
                      <span className="shrink-0 w-10 h-10 rounded-control flex items-center justify-center" style={{ background: tone.bg }}><Layers size={19} style={{ color: tone.fg }} /></span>
                      <span className="flex-1 min-w-0 text-left">
                        <span className="block text-section font-bold text-neutral-900 truncate">{g.u}</span>
                        <span className="block text-caption text-neutral-600 truncate">{g.cnt}개{g.ex.length ? ` · ${g.ex.join(', ')}` : ''}</span>
                      </span>
                      <ChevronRight size={17} className="shrink-0 text-neutral-500" />
                    </button>
                  );
                })}
              </div>

              {/* 최근 문법 */}
              {recent.length > 0 && (
                <div className="pt-2">
                  <p className="text-body font-bold text-neutral-800 mb-2 px-0.5">최근 문법</p>
                  <div className="rounded-card bg-paper overflow-hidden">{recent.map(r => <Card key={r.id} r={r} />)}</div>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        /* ───── 노트 뷰: 선택한 개념의 문법만 ───── */
        <>
          <div className="flex items-center gap-2 px-0.5">
            <button onClick={() => setActive('all')} className="shrink-0 inline-flex items-center gap-0.5 text-caption font-bold text-primary-600 hover:text-primary-700"><ChevronLeft size={16} /> 개념</button>
            <h2 className="text-section font-bold text-neutral-900 truncate">{activeName}</h2>
            <span className="text-micro font-bold text-neutral-500 shrink-0">{filtered.length}개</span>
            <div className="ml-auto flex items-center gap-1.5 shrink-0">
              {unformattedMine > 0 && (
                <button onClick={() => formatAll(false)} disabled={fmtting} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-2.5 py-1.5 disabled:opacity-60">
                  {fmtting ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} 정리 {fmtting ? fmtProg : `(${unformattedMine})`}
                </button>
              )}
              <button onClick={exportPdf} className="inline-flex items-center gap-1 text-micro font-bold text-primary-800 bg-primary-100 rounded-lg px-2.5 py-1.5"><FileDown size={14} /> PDF</button>
            </div>
          </div>
          {addForm}

          {filtered.length === 0 ? (
            <p className="text-caption text-center text-neutral-500 py-8">이 개념에는 아직 문법이 없어요.</p>
          ) : (
            <>
              <div className="mt-2 rounded-card bg-paper overflow-hidden">
                {pageItems.map(r => <Card key={r.id} r={r} />)}
              </div>
              {pageCount > 1 && (
                <div className="flex items-center justify-center gap-3 mt-4">
                  <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={curPage === 0} className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line bg-paper text-[#8574a8] hover:border-primary-300 disabled:opacity-30 disabled:cursor-not-allowed"><ChevronLeft size={18} /></button>
                  <span className="text-caption font-bold text-[#8574a8]">{curPage + 1} <span className="text-primary-300 font-semibold">/ {pageCount}</span></span>
                  <button onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))} disabled={curPage >= pageCount - 1} className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line bg-paper text-[#8574a8] hover:border-primary-300 disabled:opacity-30 disabled:cursor-not-allowed"><ChevronRight size={18} /></button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
