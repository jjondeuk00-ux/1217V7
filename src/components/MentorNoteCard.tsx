import { useState } from 'react';
import type { Note } from '@/types';
import { getNoteConfig } from '@/types';
import { supabase } from '@/lib/supabase';
import { AreaBadge } from '@/components/AreaBadge';
import { NoteComments } from '@/components/NoteComments';
import { ImageGallery, ZoomableImage } from '@/components/ImageViewer';
import { ExamSheetView } from '@/components/ExamSheetView';
import { ChevronRight, ChevronDown, Trash2, FileText } from 'lucide-react';
import { toast } from '@/lib/toast';

function fmt(ts: string) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function MentorNoteCard({ note, onDeleted }: { note: Note; onDeleted?: () => void }) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showSheet, setShowSheet] = useState(false); // '시험지 제공하기'를 눌렀을 때만 시험지 UI를 연다
  const images = note.image_urls?.length ? note.image_urls : note.image_url ? [note.image_url] : [];

  async function handleDelete() {
    if (!confirm('이 학생의 오답노트를 삭제할까요? 되돌릴 수 없어요.')) return;
    setDeleting(true);
    const { error } = await supabase.from('notes').delete().eq('id', note.id);
    setDeleting(false);
    if (!error) onDeleted?.();
    else toast('삭제하지 못했어요. 다시 시도해 주세요.');
  }

  return (
    <div className="border border-line rounded-xl p-3.5 mt-2.5 bg-paper">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AreaBadge area={note.area} subject={note.subject} />
          {note.subject === 'math' && note.topic && (
            <span className="text-micro text-primary-600 font-semibold truncate">{note.topic}</span>
          )}
          <span
            className={`text-section leading-none ${note.pass ? 'text-amber-400' : 'text-neutral-300'}`}
            aria-label={note.pass ? 'PASS' : '미완료'}
          >
            ★
          </span>
          <span className="text-micro text-neutral-500 font-semibold">복습 {note.review_count}/5</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-micro text-neutral-500">{fmt(note.created_at)}</span>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="text-danger hover:text-danger transition-colors disabled:opacity-50"
            aria-label="오답노트 삭제"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* 멘티가 올린 원본 사진/문제는 항상 그대로 남겨둔다. '시험지 제공하기'는 그 아래에 추가로 열릴 뿐 원본을 대체하지 않는다. */}
      {images.length > 0 && (
        <div className="mt-2">
          <ImageGallery urls={images} alt="문제" className="w-full max-h-[60vh] object-contain rounded-lg border border-line bg-paper" />
        </div>
      )}
      {note.problem_text && (
        <p className="text-caption text-[#444] mt-2 whitespace-pre-wrap leading-relaxed">
          {note.problem_text.slice(0, 120)}{note.problem_text.length > 120 ? '…' : ''}
        </p>
      )}

      {!showSheet ? (
        <button onClick={() => setShowSheet(true)} className="mt-2 inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600">
          <FileText size={13} /> 시험지 제공하기 · 해설하기
        </button>
      ) : (
        <div className="mt-2 border-t border-neutral-50 pt-2">
          <button onClick={() => setShowSheet(false)} className="text-micro font-bold text-neutral-500 hover:text-primary-800 mb-1">시험지 접기 ▲</button>
          <ExamSheetView note={note} hidePhoto />
        </div>
      )}

      {note.causes.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {note.causes.map(c => (
            <span key={c} className="text-micro bg-primary-100 text-neutral-600 rounded-md px-2 py-0.5 font-semibold">{c}</span>
          ))}
        </div>
      )}

      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1 text-primary-800 font-bold text-caption mt-2 hover:text-neutral-800 transition-colors"
      >
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        자세히
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          {getNoteConfig(note).fields.map(f => {
            const val = note.fields[f.k];
            const img = note.fields[`${f.k}_img`];
            if (!val && !img) return null;
            return (
              <div key={f.k} className="text-caption">
                <span className="font-bold text-neutral-600">{f.label}</span>
                {val && <p className="text-[#444] mt-0.5 whitespace-pre-wrap">{val}</p>}
                {img && <ZoomableImage src={img} alt={f.label} className="mt-1 max-h-56 rounded-lg border border-line" />}
              </div>
            );
          })}
          {note.one_line && (
            <div className="bg-primary-100 rounded-lg px-3 py-2 text-caption text-neutral-600 font-semibold">
              ✍️ {note.one_line}
            </div>
          )}
        </div>
      )}

      <NoteComments noteId={note.id} subject={note.subject} />
    </div>
  );
}
