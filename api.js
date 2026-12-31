// 界面文字修改：按 Ctrl+F 搜寻「【文案：」可找到所有会显示给用户看的讯息（共 7 处）。只改中文字，引号、括号、逗号请原样保留。
// MBTI_16 前端资料层：用来取代 midnight-archive.html 里的 localStorage。
// 先载入：<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"></script>
// 再载入本档。anon key 本来就是公开的，安全靠 schema.sql 的 RLS；绝对不要放 service_role key。
(() => {
const SUPABASE_URL = 'https://inofbreplhycibpmmokz.supabase.co', SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imlub2ZicmVwbGh5Y2licG1tb2t6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4Mzc3MTYsImV4cCI6MjExMzQxMzcxNn0.hqwYfq8DJlOXza5oec7k_swGEmh42q2meaqtrafPI1M';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
// ▼【文案：错误讯息（登录或操作失败时显示给用户）】
const ERR = { invalid_code: '验证码错误或已失效', bad_nick: '昵称需为 1–24 字', login_required: '请先登录', too_many_pending: '待审投稿过多，请稍后再试',
  // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
  bad_content: '内容不可空白或超过 2000 字', bad_title: '标题需为 1–80 字', forbidden: '没有权限', bad_category: '分类不存在', duplicate: '名称已存在', bad_name: '名称需为 1–30 字', reserved_nick: '昵称不可包含「档案员」或「管理员」', nick_too_long: '昵称最多 20 个字', not_found: '找不到内容',
  images_not_allowed: '留言、提问与回答不能包含图片', bad_image: '图片只能使用自己上传的图片', too_many_images: '一篇刊物最多放 5 张图片', category_not_allowed: '该分类不开放投稿', tag_not_allowed: '该标签不开放投稿，请换一个' };
const ok = ({ data, error }) => { if (error) throw new Error(ERR[error.message] || error.message); return data; };
const day = t => (t || '').slice(0, 10);
const uid = async () => (await sb.auth.getUser()).data.user?.id;

window.MBTI = {
  // ---- 登录 ----
  role: async () => ok(await sb.rpc('my_role')),                       // {role:'admin'|'guest'|'visitor', nickname?, expires_at?}
  async guestLogin(code, nick) {
    const ses = (await sb.auth.getSession()).data.session;
    if (ses && !ses.user.is_anonymous) { await sb.auth.signOut(); }
    if (!(await sb.auth.getSession()).data.session) ok(await sb.auth.signInAnonymously());
    return ok(await sb.rpc('guest_login', { p_code: code, p_nick: nick }));
  },
  async adminLogin(username, password) {                              // 用自订帐号登录，不需要真的 email
    const u = String(username).trim().toLowerCase();
    // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
    if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new Error('帐号需为 3–20 个英文字母、数字或底线');
    const { data, error } = await sb.auth.signInWithPassword({ email: u + '@mbti16.invalid', password });
    // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
    if (error) throw new Error('帐号或密码错误');
    const r = await this.role();
    // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
    if (r.role !== 'admin') { await sb.auth.signOut(); throw new Error('此帐号不是管理员'); }
    return r;
  },
  async changePassword(newPassword) {                                  // 管理员自己改密码
    // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
    if (String(newPassword).length < 8) throw new Error('密码至少 8 个字元');
    ok(await sb.auth.updateUser({ password: newPassword }));
  },
  async logout() {
    const r = await this.role();
    if (r.role === 'guest') ok(await sb.from('guests').delete().eq('user_id', await uid()));
    else await sb.auth.signOut();
  },

  // ---- 公开内容 ----
  async posts() {
    return ok(await sb.from('posts').select('*').order('published_at', { ascending: false }))
      .map(p => ({ id: p.id, title: p.title, category: p.category, summary: p.summary, content: p.content, date: p.published_at, kind: p.kind, tags: p.tags || [], author: p.author || '', admin_only: !!p.admin_only }));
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

  // ---- 人物设定（登录后才读得到，伺服器端把关）----
  async characters() {                                                 // 人物背景与关系（登录后才读得到）
    const map = {}; ok(await sb.from('character_profiles').select('*')).forEach(c => { map[c.id] = { bio: c.bio, relations: c.relations, faction: c.faction || '', faction_description: c.faction_description || '' }; }); return map;
  },
  async roster() { return ok(await sb.from('characters').select('*').order('sort').order('id')); },   // 人物名单（名称与人格，公开）
  async saveCharacter(c) {
    ok(await sb.from('characters').upsert({ id: c.id, name: c.name, mbti: c.mbti, sort: c.sort, admin_only: !!c.admin_only }));
    ok(await sb.from('character_profiles').upsert({ id: c.id, bio: c.bio || '', relations: c.relations || '', faction: c.faction || '', faction_description: c.factionDescription || '', updated_at: new Date().toISOString() }));
  },
  saveFaction: async (original, name, description) => ok(await sb.from('character_profiles')
    .update({ faction: name, faction_description: description }).eq('faction', original)),
  deleteCharacter: async id => ok(await sb.from('characters').delete().eq('id', id)),


  // ---- 投稿 / 修改自己的投稿 ----
  submit: async (kind, v, ref) => ok(await sb.rpc('submit_item', { p_kind: kind,
    p_post_id: kind === 'comment' && typeof ref === 'number' ? ref : null,
    p_parent_id: (kind === 'answer' || kind === 'comment') && typeof ref === 'string' ? ref : null,
    p_title: v.title || null, p_content: v.content, p_tags: v.tags || [], p_category: v.category || '', p_admin_only: !!v.admin_only })),
  editOwn: async (id, v) => ok(await sb.rpc('edit_item', { p_id: id, p_title: v.title || null, p_content: v.content,
    p_tags: v.tags ?? null, p_category: v.category ?? null, p_admin_only: v.admin_only ?? null })),
  async mine() {                                                       // 我的投稿：每笔含 status，以及待审的修改版 pendingEdit
    const me = await uid();
    const items = ok(await sb.from('items').select('*').eq('owner', me).order('created_at', { ascending: false }));
    const revs = ok(await sb.from('revisions').select('*').eq('status', 'pending'));
    return items.map(i => ({ ...i, pendingEdit: revs.find(r => r.item_id === i.id) || null }));
  },

  // ---- 管理员 ----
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
  async homeTips() { return ok(await sb.from('home_tips').select('*').order('created_at', { ascending: false })); },
  async saveHomeTip(p) {
    const row = { title: p.title, content: p.content, updated_at: new Date().toISOString() };
    return ok(p.id ? await sb.from('home_tips').update(row).eq('id', p.id) : await sb.from('home_tips').insert(row));
  },
  deleteHomeTip: async id => ok(await sb.from('home_tips').delete().eq('id', id)),
  async savePost(p) {
    const row = { title: p.title, category: p.category || '', summary: p.summary || '', content: p.content, kind: p.kind ?? 0, tags: p.tags ?? [], admin_only: !!p.admin_only };
    return ok(p.id ? await sb.from('posts').update(row).eq('id', p.id) : await sb.from('posts').insert(row));
  },
  deletePost: async id => ok(await sb.from('posts').delete().eq('id', id)),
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
  async saveTopic(name, role) {
    const r = ok(await sb.from('topic_categories').select('sort').order('sort', { ascending: false }).limit(1));
    return ok(await sb.from('topic_categories').insert({ name, role: role || 'article', sort: (r[0]?.sort || 0) + 1 }));
  },
  setTopicRole: async (name, role) => ok(await sb.from('topic_categories').update({ role }).eq('name', name)),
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
  updateItem: async (id, v) => ok(await sb.from('items').update({ title: v.title ?? null, content: v.content, tags: v.tags ?? [], category: v.category ?? '', admin_only: !!v.admin_only }).eq('id', id)),
  setAdminNickname: async n => ok(await sb.rpc('set_admin_nickname', { p_nick: n })),
  async avatars() { const m = {}; ok(await sb.from('character_avatars').select('*')).forEach(r => { m[r.character_id] = r.url; }); return m; },
  async saveAvatar(type, url) {
    return ok(url ? await sb.from('character_avatars').upsert({ character_id: type, url }) : await sb.from('character_avatars').delete().eq('character_id', type));
  },
  async uploadImage(blob, forPublication) {                            // 管理员：任意位置；一般用户：只能传到自己的 pub 资料夹（刊物投稿用，每天上限 8 张）
    const d = new Date(), ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = forPublication ? 'pub/' + (await uid()) + '/' + crypto.randomUUID() + '.' + ext
      : d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + '/' + crypto.randomUUID() + '.' + ext;
    try { ok(await sb.storage.from('images').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })); }
    catch (e) {
      // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
      if (/row-level security|violates/i.test(e.message)) throw new Error('图片上传失败：今天的上传次数已达上限（每天 8 张），或登录已失效');
      throw e;
    }
    return sb.storage.from('images').getPublicUrl(path).data.publicUrl;
  },
  async unusedImages() { return ok(await sb.rpc('unused_images')); },                                  // 没有任何内容在用的图片（仅管理员）
  async deleteImages(names) {
    const { data, error } = await sb.storage.from('images').remove(names);
    if (error) throw new Error(error.message);
    // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
    if ((data || []).length < names.length) throw new Error('部分图片没有删除成功，请重新检查');
  },
  async unusedImages() { return ok(await sb.rpc('unused_images')); },                                  // 没有任何内容在用的图片（仅管理员）
  async deleteImages(names) {
    const { data, error } = await sb.storage.from('images').remove(names);
    if (error) throw new Error(error.message);
    // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
    if ((data || []).length < names.length) throw new Error('部分图片没有删除成功，请重新检查');
  },
  async adminAdd(kind, v) {                                            // 管理员的留言、问题、回答不用审核
    return ok(await sb.from('items').insert({ kind, post_id: v.post_id ?? null, parent_id: v.parent_id ?? null, title: v.title ?? null, tags: v.tags ?? [], category: v.category ?? '', admin_only: !!v.admin_only,
      // ▼【文案：错误讯息（登录或操作失败时显示给用户）】
      content: v.content, author: v.author || '档案员', owner: await uid(), status: 'approved', approved_at: new Date().toISOString() }));
  },
  deleteItem: async id => ok(await sb.from('items').delete().eq('id', id)),
  async allComments() {
    return ok(await sb.from('items').select('*').eq('kind', 'comment').eq('status', 'approved').order('created_at'))
      .map(c => ({ id: c.id, postId: c.post_id, parentId: c.parent_id, author: c.author, content: c.content, date: day(c.created_at) }));
  },
};
})();
