import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Vite already installs esbuild. Use it to test the same TypeScript modules
// that the preview imports, without starting a second dev server.
const { build } = createRequire(import.meta.resolve('vite'))('esbuild');
const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};
globalThis.location = { search: '' };
globalThis.FileReader = class {
  readAsDataURL(file) {
    file.arrayBuffer().then((bytes) => {
      this.result = `data:${file.type};base64,${Buffer.from(bytes).toString('base64')}`;
      this.onload();
    }, (error) => { this.error = error; this.onerror(); });
  }
};
const bundle = async (entry) => {
  const result = await build({ entryPoints: [new URL(entry, import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false });
  return `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`;
};
const source = await bundle('./mockSupabase.ts');
let revision = 0;
const load = async () => (await import(`${source}#${revision++}`)).supabase;
const field = (result) => { assert.equal(result.error, null); return result.data; };

test('queries: projection, chained filters, multi-order, ranges and cardinality', async () => {
  const db = await load();
  const rows = [
    { id: 'a', title: 'First', score: 9, passed: true, tags: ['a', 'b'], info: { valid: true }, extra: 'hidden' },
    { id: 'b', title: 'Second', score: 7, passed: false, tags: ['b'], info: { valid: false } },
    { id: 'c', title: 'Third', score: 6, passed: null, tags: ['b'], info: { valid: true } },
  ];
  field(await db.from('verify').insert(rows));
  const result = await db.from('verify').select('key:id,score', { count: 'exact' })
    .in('id', ['a', 'b', 'c']).neq('title', 'Missing').gt('score', 5).gte('score', 6).lt('score', 10).lte('score', 9)
    .like('title', '%i%').ilike('title', '%I%').contains('tags', ['b'])
    .or('id.eq.a,and(id.eq.c,passed.is.null)').order('score', { ascending: false }).order('title').range(1, 1);
  assert.deepEqual(field(result), [{ key: 'c', score: 6 }]);
  assert.equal(result.count, 2);
  const head = await db.from('verify').select('id', { count: 'exact', head: true }).not('passed', 'is', null).limit(1);
  assert.equal(field(head), null);
  assert.equal(head.count, 2);
  assert.equal(field(await db.from('verify').select().is('passed', null).maybeSingle()).id, 'c');
  assert.equal(field(await db.from('verify').select().match({ id: 'z' }).maybeSingle()), null);
  assert.equal((await db.from('verify').select().single()).error.code, 'PGRST116');
  field(await db.from('verify').upsert({ id: 'a', score: 10 }));
  field(await db.from('verify').delete().eq('id', 'b'));
  assert.equal(field(await db.from('verify').select().contains('info', { valid: true }).order('score', { ascending: false }).limit(1).single()).score, 10);
  assert.equal(field(await db.from('verify').select().eq('id', 'b').maybeSingle()), null);
});

test('note: write, reload collection, reconstruct and update review', async () => {
  let db = await load();
  const saved = field(await db.from('notes').insert({ subject: 'english', area: '독해', problem_text: 'Preview passage', fields: { answer_no: '1' } }).select().single());
  assert.ok(saved.id && saved.created_at);
  db = await load();
  assert.equal(field(await db.from('notes').select().match({ user_id: 'demo', id: saved.id }).single()).problem_text, 'Preview passage');
  assert.match(field(await db.functions.invoke('reconstruct-problem', { body: { note_id: saved.id } })).exam_sheet.question, /미리보기 예시/);
  field(await db.from('notes').update({ review_count: 1 }).eq('id', saved.id));
  assert.equal(field(await db.from('notes').select().eq('id', saved.id).single()).review_count, 1);
});

test('vocabulary: folder, word, RPC quiz input and quiz history', async () => {
  const db = await load();
  const folder = field(await db.from('vocab_folders').insert({ name: 'Preview words' }).select().single());
  const word = field(await db.from('vocabulary').insert({ en: 'preview', ko: '미리보기', folder_id: folder.id }).select().single());
  const list = field(await db.rpc('vocab_page', { p_view: 'folder', p_folder_ids: [folder.id] }));
  assert.equal(list[0].id, word.id);
  const quiz = field(await db.from('vocab_quiz_sessions').insert({ words: list, total: 1, results: { [word.id]: true } }).select().single());
  assert.equal(quiz.total, 1);
});

test('plan: add/edit/complete and read completed count from persisted rows', async () => {
  let db = await load();
  const task = field(await db.from('assignments').insert({ title: 'Plan fixture' }).select().single());
  field(await db.from('assignments').update({ title: 'Edited task', done: true, status: 'done' }).eq('id', task.id));
  db = await load();
  const row = field(await db.from('assignments').select().match({ owner_id: 'demo', id: task.id }).single());
  assert.deepEqual([row.title, row.done, row.status], ['Edited task', true, 'done']);
  assert.equal((await db.from('assignments').select('id', { count: 'exact', head: true }).match({ id: task.id, done: true })).count, 1);
});

test('exam: query school/year answer key and persist a grading result', async () => {
  const db = await load();
  const key = field(await db.from('exam_bank').select('answer_key').match({ school: '한양대', year: '2025', subject: 'english' }).not('answer_key', 'is', null).single()).answer_key;
  assert.equal(key.length, 35);
  const answers = [...key]; answers[0] = 0;
  const correct = answers.filter((value, n) => value === key[n]).length;
  const result = field(await db.from('my_exams').insert({ school: '한양대', year: '2025', my_answers: answers, answer_key: key, correct, total: key.length }).select().single());
  assert.equal(result.correct, 34);
});

test('question board and community: insert, list, comment and sample AI', async () => {
  const db = await load();
  for (const board_type of ['question', 'community']) {
    const post = field(await db.from('board_posts').insert({ body: 'Local post', board_type }).select().single());
    assert.equal(field(await db.from('board_posts').select().match({ board_type, id: post.id }).single()).body, 'Local post');
    field(await db.from('board_comments').insert({ post_id: post.id, body: 'Local comment' }));
    if (board_type === 'question') field(await db.functions.invoke('ai-board-answer', { body: { post_id: post.id } }));
    const list = field(await db.from('board_comments').select().eq('post_id', post.id));
    assert.equal(list.length, board_type === 'question' ? 2 : 1);
  }
});

test('market and consult: pending transfer persists and market library joins item', async () => {
  let db = await load();
  assert.equal(field(await db.rpc('market_request_transfer', { p_item: 'i1', p_depositor: '테스트' })), 'pending');
  const request = field(await db.from('consult_requests').insert({ title: 'Preview consultation' }).select().single());
  assert.equal(field(await db.from('consult_offers').select().eq('request_id', request.id)).length, 1);
  field(await db.from('consult_requests').update({ chosen_mentor_id: 'm1', status: 'matched' }).eq('id', request.id));
  assert.equal(field(await db.rpc('consult_request_transfer', { p_req: request.id, p_depositor: '테스트' })), 'pending');
  db = await load();
  const purchase = field(await db.from('market_purchases').select('status,market_items(title)').match({ item_id: 'i1', buyer_id: 'demo' }).single());
  assert.equal(purchase.status, 'pending');
  assert.ok(purchase.market_items.title);
  assert.equal(field(await db.from('consult_payments').select('status').eq('request_id', request.id).single()).status, 'pending');
});

test('mentor: editable profile and seeded payout; storage: local upload survives reload', async () => {
  let db = await load();
  field(await db.from('profiles').update({ mentor_intro: 'Preview mentor' }).eq('id', 'demo'));
  assert.ok(field(await db.from('mentor_payouts').select().eq('mentor_id', 'demo')).length);
  const file = new Blob(['example'], { type: 'image/png' });
  field(await db.storage.from('notes').upload('demo/photo.png', file));
  db = await load();
  assert.equal(db.__profile().mentor_intro, 'Preview mentor');
  const signedUrl = field(await db.storage.from('notes').createSignedUrl('demo/photo.png')).signedUrl;
  assert.equal(signedUrl, 'data:image/png;base64,ZXhhbXBsZQ==');
  assert.equal(db.storage.from('notes').getPublicUrl('demo/photo.png').data.publicUrl, signedUrl);
  field(await db.storage.from('notes').remove(['demo/photo.png']));
  assert.notEqual(db.storage.from('notes').getPublicUrl('demo/photo.png').data.publicUrl, signedUrl);
});
