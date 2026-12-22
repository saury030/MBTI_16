// MBTI_16 前端資料層：用來取代 midnight-archive.html 裡的 localStorage。
// 先載入：<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"></script>
// 再載入本檔。anon key 本來就是公開的，安全靠 schema.sql 的 RLS；絕對不要放 service_role key。
(() => {
const SUPABASE_URL = 'https://inofbreplhycibpmmokz.supabase.co', SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imlub2ZicmVwbGh5Y2licG1tb2t6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4Mzc3MTYsImV4cCI6MjExMzQxMzcxNn0.hqwYfq8DJlOXza5oec7k_swGEmh42q2meaqtrafPI1M';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const ERR = { invalid_code: '驗證碼錯誤或已失效', bad_nick: '暱稱需為 1–24 字', login_required: '請先登入', too_many_pending: '待審投稿過多，請稍後再試',
  bad_content: '內容不可空白或超過 2000 字', bad_title: '標題需為 1–80 字', forbidden: '沒有權限', bad_category: '分類不存在', duplicate: '名稱已存在', bad_name: '名稱需為 1–30 字', reserved_nick: '暱稱不可包含「檔案員」或「管理員」', not_found: '找不到內容' };
const ok = ({ data, error }) => { if (error) throw new Error(ERR[error.message] || error.message); return data; };
const day = t => (t || '').slice(0, 10);
const uid = async () => (await sb.auth.getUser()).data.user?.id;

window.MBTI = {
  // ---- 登入 ----
  role: async () => ok(await sb.rpc('my_role')),                       // {role:'admin'|'guest'|'visitor', nickname?, expires_at?}
  async guestLogin(code, nick) {
    const ses = (await sb.auth.getSession()).data.session;
    if (ses && !ses.user.is_anonymous) { await sb.auth.signOut(); }
    if (!(await sb.auth.getSession()).data.session) ok(await sb.auth.signInAnonymously());
    return ok(await sb.rpc('guest_login', { p_code: code, p_nick: nick }));
  },
  async adminLogin(username, password) {                              // 用自訂帳號登入，不需要真的 email
    const u = String(username).trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new Error('帳號需為 3–20 個英文字母、數字或底線');
    const { data, error } = await sb.auth.signInWithPassword({ email: u + '@mbti16.invalid', password });
    if (error) throw new Error('帳號或密碼錯誤');
    const r = await this.role();
    if (r.role !== 'admin') { await sb.auth.signOut(); throw new Error('此帳號不是管理員'); }
    return r;
  },
  async changePassword(newPassword) {                                  // 管理員自己改密碼
    if (String(newPassword).length < 8) throw new Error('密碼至少 8 個字元');
    ok(await sb.auth.updateUser({ password: newPassword }));
  },
  async logout() {
    const r = await this.role();
    if (r.role === 'guest') ok(await sb.from('guests').delete().eq('user_id', await uid()));
    else await sb.auth.signOut();
  },

  // ---- 公開內容 ----
  async posts() {
    return ok(await sb.from('posts').select('*').order('published_at', { ascending: false }))
      .map(p => ({ id: p.id, title: p.title, category: p.category, summary: p.summary, content: p.content, date: p.published_at, kind: p.kind, tags: p.tags || [], author: p.author || '' }));
  },
  async comments(postId) {
    return ok(await sb.from('items').select('*').eq('kind', 'comment').eq('post_id', postId).eq('status', 'approved').order('created_at'))
      .map(c => ({ id: c.id, postId: c.post_id, parentId: c.parent_id, author: c.author, content: c.content, date: day(c.created_at) }));
  },
  async questions() {
    const rows = ok(await sb.from('items').select('*').in('kind', ['question', 'answer']).eq('status', 'approved').order('created_at', { ascending: false }));
    const ans = rows.filter(x => x.kind === 'answer');
    return rows.filter(x => x.kind === 'question').map(q => ({ id: q.id, title: q.title, content: q.content, author: q.author, date: day(q.created_at), tags: q.tags || [], category: q.category || '',
      answers: ans.filter(a => a.parent_id === q.id).map(a => ({ id: a.id, author: a.author, content: a.content, date: day(a.created_at) })) }));
  },
  async edges() { return ok(await sb.from('graph_edges').select('*')); },

  // ---- 人物設定（登入後才讀得到，伺服器端把關）----
  async characters() {
    const map = {}; ok(await sb.from('characters').select('*')).forEach(c => map[c.type] = { name: c.name, bio: c.bio, relations: c.relations }); return map;
  },

  // ---- 投稿 / 修改自己的投稿 ----
  submit: async (kind, v, ref) => ok(await sb.rpc('submit_item', { p_kind: kind,
    p_post_id: kind === 'comment' && typeof ref === 'number' ? ref : null,
    p_parent_id: (kind === 'answer' || kind === 'comment') && typeof ref === 'string' ? ref : null,
    p_title: v.title || null, p_content: v.content, p_tags: v.tags || [], p_category: v.category || '' })),
  editOwn: async (id, v) => ok(await sb.rpc('edit_item', { p_id: id, p_title: v.title || null, p_content: v.content,
    p_tags: v.tags ?? null, p_category: v.category ?? null })),
  async mine() {                                                       // 我的投稿：每筆含 status，以及待審的修改版 pendingEdit
    const me = await uid();
    const items = ok(await sb.from('items').select('*').eq('owner', me).order('created_at', { ascending: false }));
    const revs = ok(await sb.from('revisions').select('*').eq('status', 'pending'));
    return items.map(i => ({ ...i, pendingEdit: revs.find(r => r.item_id === i.id) || null }));
  },

  // ---- 管理員 ----
  async pending() {
    return { items: ok(await sb.from('items').select('*').eq('status', 'pending').order('created_at')),
             edits: ok(await sb.from('revisions').select('*, items(kind,author,title,content,tags,category)').eq('status', 'pending').order('created_at')) };
  },
  review: async (id, approve) => ok(await sb.rpc('review_item', { p_id: id, p_approve: approve })),
  reviewEdit: async (id, approve) => ok(await sb.rpc('review_revision', { p_id: id, p_approve: approve })),
  async history(itemId) { return ok(await sb.from('revisions').select('*').eq('item_id', itemId).order('created_at')); },
  async codes() { return ok(await sb.from('daily_codes').select('*').order('created_at', { ascending: false }).limit(10)); },
  rotateCode: async () => ok(await sb.rpc('rotate_code')),
  revokeCode: async id => ok(await sb.from('daily_codes').update({ revoked: true }).eq('id', id)),
  async savePost(p) {
    const row = { title: p.title, category: p.category || '', summary: p.summary || '', content: p.content, kind: p.kind ?? 0, tags: p.tags ?? [] };
    return ok(p.id ? await sb.from('posts').update(row).eq('id', p.id) : await sb.from('posts').insert(row));
  },
  deletePost: async id => ok(await sb.from('posts').delete().eq('id', id)),
  saveCharacter: async (type, c) => ok(await sb.from('characters').upsert({ type, name: c.name, bio: c.bio, relations: c.relations, updated_at: new Date().toISOString() })),
  saveEdge: async e => ok(await sb.from('graph_edges').upsert(e)),
  removeEdge: async (a, b) => ok(await sb.from('graph_edges').delete().eq('a', a).eq('b', b)),
  async publications() { return ok(await sb.from('items').select('*').eq('kind', 'publication').eq('status', 'approved').order('created_at', { ascending: false })); },
  async topics() {
    const r = ok(await sb.from('topic_categories').select('*').order('sort').order('name'));
    return { names: r.map(x => x.name), roles: Object.fromEntries(r.map(x => [x.name, x.role])) };
  },
  async tagNames() { return ok(await sb.from('tag_names').select('name')).map(x => x.name); },
  async archiveFiles() { return ok(await sb.from('archive_files').select('*').order('number')); },
  async storyClues() { const m = {}; ok(await sb.from('story_clues').select('*')).forEach(r => { (m[String(r.post_id)] = m[String(r.post_id)] || []).push(r.file_id); }); return m; },
  saveTag: async n => ok(await sb.from('tag_names').insert({ name: n })),
  async saveTopic(name) {
    const r = ok(await sb.from('topic_categories').select('sort').order('sort', { ascending: false }).limit(1));
    return ok(await sb.from('topic_categories').insert({ name, sort: (r[0]?.sort || 0) + 1 }));
  },
  renameTopic: async (a, b) => ok(await sb.rpc('rename_topic', { p_old: a, p_new: b })),
  removeTopic: async n => ok(await sb.rpc('remove_topic', { p_name: n })),
  async saveArchive(f) {
    const row = { number: f.number, title: f.title, category: f.category, content: f.content };
    return ok(f.id ? await sb.from('archive_files').update(row).eq('id', f.id) : await sb.from('archive_files').insert(row));
  },
  deleteArchive: async id => ok(await sb.from('archive_files').delete().eq('id', id)),
  async saveClues(postId, fileIds) {
    ok(await sb.from('story_clues').delete().eq('post_id', postId));
    if (fileIds.length) ok(await sb.from('story_clues').insert(fileIds.map(file_id => ({ post_id: postId, file_id }))));
  },
  updateItem: async (id, v) => ok(await sb.from('items').update({ title: v.title ?? null, content: v.content, tags: v.tags ?? [], category: v.category ?? '' }).eq('id', id)),
  setAdminNickname: async n => ok(await sb.rpc('set_admin_nickname', { p_nick: n })),
  async avatars() { const m = {}; ok(await sb.from('character_avatars').select('*')).forEach(r => { m[r.type] = r.url; }); return m; },
  async saveAvatar(type, url) {
    return ok(url ? await sb.from('character_avatars').upsert({ type, url }) : await sb.from('character_avatars').delete().eq('type', type));
  },
  async uploadImage(blob) {                                            // 只有管理員能上傳（儲存空間權限規則把關）
    const d = new Date(), ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + '/' + crypto.randomUUID() + '.' + ext;
    ok(await sb.storage.from('images').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' }));
    return sb.storage.from('images').getPublicUrl(path).data.publicUrl;
  },
  async adminAdd(kind, v) {                                            // 管理員的留言、問題、回答不用審核
    return ok(await sb.from('items').insert({ kind, post_id: v.post_id ?? null, parent_id: v.parent_id ?? null, title: v.title ?? null, tags: v.tags ?? [], category: v.category ?? '',
      content: v.content, author: v.author || '檔案員', owner: await uid(), status: 'approved', approved_at: new Date().toISOString() }));
  },
  deleteItem: async id => ok(await sb.from('items').delete().eq('id', id)),
  async allComments() {
    return ok(await sb.from('items').select('*').eq('kind', 'comment').eq('status', 'approved').order('created_at'))
      .map(c => ({ id: c.id, postId: c.post_id, parentId: c.parent_id, author: c.author, content: c.content, date: day(c.created_at) }));
  },
};
})();
