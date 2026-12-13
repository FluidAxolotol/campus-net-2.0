// 集成测试：公告管理、帖子详情/评论、评论审核、真题筛选、管理员应用新增编辑
// 覆盖学校隔离、作者权限、评论计数事务和 CSRF。

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import supertest from 'supertest';
import { app } from '../../src/app.js';
import { hashPassword } from '../../src/utils/crypto.js';
import {
  agent, resetDatabase, seedBase, getCsrf, loginUser, loginAdmin,
  createExamWithFile, closePool, query, queryOne,
} from './helpers.js';

let ctx;
let boardId;

async function loginFreshAdmin() {
  // 同一时间步内的 TOTP 会被防重放逻辑拒绝；测试里先清空 last_totp_step
  await query('UPDATE admins SET last_totp_step = NULL WHERE id = 1');
  const admin = agent();
  await loginAdmin(admin, { secret: ctx.totpSecret });
  return admin;
}

before(async () => {
  await resetDatabase();
  ctx = await seedBase();
  boardId = (await queryOne('SELECT id FROM boards WHERE school_id = 1 LIMIT 1')).id;

  // 同校第二个正常用户，用于测试“非作者不能删帖/删评论”
  await query(
    `INSERT INTO users
       (school_id, student_no, email, display_name, password_hash,
        degree, enroll_year, college, status)
     VALUES (1, '23331002', 'bob@mail.sysu.edu.cn', '同学乙', ?,
             '本科', 2023, '计算机学院', 'active')`,
    [await hashPassword('Student@2026')],
  );
});

after(async () => {
  await closePool();
});

test('公告：管理员 CRUD、草稿不公开、跨校 404', async () => {
  const admin = await loginFreshAdmin();

  let token = await getCsrf(admin);
  const created = await admin
    .post('/api/admin/announcements')
    .set('X-CSRF-Token', token)
    .send({
      title: '测试公告：选课通知',
      content: '第一行\n第二行',
      pinned: true,
      status: 'published',
    })
    .expect(201);
  const announcementId = created.body.data.id;

  const publicList = await supertest(app).get('/api/announcements?schoolId=1').expect(200);
  assert.equal(publicList.body.data.length, 1);
  assert.equal(publicList.body.data[0].pinned, true);
  assert.equal(publicList.body.data[0].status, 'published');

  // 草稿不进入公开列表
  token = await getCsrf(admin);
  const draft = await admin
    .post('/api/admin/announcements')
    .set('X-CSRF-Token', token)
    .send({ title: '草稿公告', content: '草稿内容', status: 'draft' })
    .expect(201);
  const afterDraft = await supertest(app).get('/api/announcements?schoolId=1').expect(200);
  assert.ok(afterDraft.body.data.every((item) => item.id !== draft.body.data.id));

  // 跨校访问 404
  await supertest(app).get(`/api/announcements/${announcementId}?schoolId=2`).expect(404);

  // 编辑 + 下线
  token = await getCsrf(admin);
  await admin
    .patch(`/api/admin/announcements/${announcementId}`)
    .set('X-CSRF-Token', token)
    .send({ title: '测试公告（已编辑）', status: 'hidden' })
    .expect(200);
  await supertest(app).get(`/api/announcements/${announcementId}?schoolId=1`).expect(404);

  // 重新发布
  token = await getCsrf(admin);
  await admin
    .patch(`/api/admin/announcements/${announcementId}`)
    .set('X-CSRF-Token', token)
    .send({ status: 'published' })
    .expect(200);
  const detail = await supertest(app)
    .get(`/api/announcements/${announcementId}?schoolId=1`)
    .expect(200);
  assert.equal(detail.body.data.announcement.title, '测试公告（已编辑）');

  // 删除后公开端 404
  token = await getCsrf(admin);
  await admin
    .delete(`/api/admin/announcements/${announcementId}`)
    .set('X-CSRF-Token', token)
    .expect(200);
  await supertest(app).get(`/api/announcements/${announcementId}?schoolId=1`).expect(404);
});

test('帖子详情、评论事务、作者权限与被隐藏帖子的可见性', async () => {
  const user = agent();
  await loginUser(user, 'alice@mail.sysu.edu.cn');
  let token = await getCsrf(user);

  const created = await user
    .post('/api/posts')
    .set('X-CSRF-Token', token)
    .send({ boardId, title: '评论集成测试帖子', content: '正文内容' })
    .expect(201);
  const postId = created.body.data.post.id;

  await supertest(app).get(`/api/posts/${postId}?schoolId=1`).expect(200);

  // 发评论 → comment_count 真实加一
  token = await getCsrf(user);
  const commented = await user
    .post(`/api/posts/${postId}/comments`)
    .set('X-CSRF-Token', token)
    .send({ content: '第一条评论' })
    .expect(201);
  assert.equal(commented.body.data.commentCount, 1);
  const commentId = commented.body.data.comment.id;

  const comments = await supertest(app)
    .get(`/api/posts/${postId}/comments?schoolId=1`)
    .expect(200);
  assert.equal(comments.body.data.length, 1);
  assert.equal(comments.body.meta.total, 1);

  // 跨校访问帖子/评论全部 404
  await supertest(app).get(`/api/posts/${postId}?schoolId=2`).expect(404);
  await supertest(app).get(`/api/posts/${postId}/comments?schoolId=2`).expect(404);

  // 同校非作者不能删帖 / 删评论
  const other = agent();
  await loginUser(other, 'bob@mail.sysu.edu.cn');
  let otherToken = await getCsrf(other);
  await other
    .delete(`/api/posts/${postId}`)
    .set('X-CSRF-Token', otherToken)
    .expect(403);
  otherToken = await getCsrf(other);
  await other
    .delete(`/api/posts/${postId}/comments/${commentId}`)
    .set('X-CSRF-Token', otherToken)
    .expect(403);

  // 管理员隐藏帖子：游客 404，作者仍可看
  const admin = await loginFreshAdmin();
  let adminToken = await getCsrf(admin);
  await admin
    .post(`/api/admin/posts/${postId}/status`)
    .set('X-CSRF-Token', adminToken)
    .send({ status: 'hidden' })
    .expect(200);

  await supertest(app).get(`/api/posts/${postId}?schoolId=1`).expect(404);
  const hiddenForAuthor = await user.get(`/api/posts/${postId}?schoolId=1`).expect(200);
  assert.equal(hiddenForAuthor.body.data.post.status, 'hidden');

  // 作者删除自己的评论 → 计数减一
  token = await getCsrf(user);
  const deletedComment = await user
    .delete(`/api/posts/${postId}/comments/${commentId}`)
    .set('X-CSRF-Token', token)
    .expect(200);
  assert.equal(deletedComment.body.data.commentCount, 0);

  // 作者删除帖子后，连作者本人也不能再打开
  token = await getCsrf(user);
  await user.delete(`/api/posts/${postId}`).set('X-CSRF-Token', token).expect(204);
  await user.get(`/api/posts/${postId}?schoolId=1`).expect(404);
});

test('管理员评论管理：隐藏/恢复与 comment_count 一致', async () => {
  const user = agent();
  await loginUser(user, 'alice@mail.sysu.edu.cn');
  let token = await getCsrf(user);

  const post = await user
    .post('/api/posts')
    .set('X-CSRF-Token', token)
    .send({ boardId, title: '评论审核测试', content: '正文' })
    .expect(201);
  const postId = post.body.data.post.id;

  token = await getCsrf(user);
  const comment = await user
    .post(`/api/posts/${postId}/comments`)
    .set('X-CSRF-Token', token)
    .send({ content: '待审核的评论' })
    .expect(201);
  const commentId = comment.body.data.comment.id;

  const admin = await loginFreshAdmin();
  const listed = await admin.get('/api/admin/comments?status=published&pageSize=50').expect(200);
  assert.ok(listed.body.data.some((item) => item.id === commentId));

  let adminToken = await getCsrf(admin);
  const hidden = await admin
    .post(`/api/admin/comments/${commentId}/status`)
    .set('X-CSRF-Token', adminToken)
    .send({ status: 'hidden' })
    .expect(200);
  assert.equal(hidden.body.data.commentCount, 0);

  const publicComments = await supertest(app)
    .get(`/api/posts/${postId}/comments?schoolId=1`)
    .expect(200);
  assert.equal(publicComments.body.meta.total, 0);

  adminToken = await getCsrf(admin);
  const restored = await admin
    .post(`/api/admin/comments/${commentId}/status`)
    .set('X-CSRF-Token', adminToken)
    .send({ status: 'published' })
    .expect(200);
  assert.equal(restored.body.data.commentCount, 1);
});

test('真题筛选来自本校已通过审核的数据；管理员可新增/编辑应用', async () => {
  await createExamWithFile({
    schoolId: 1, uploaderId: ctx.alice, title: '筛选测试真题', status: 'approved',
  });

  const exams = await supertest(app).get('/api/exams?schoolId=1').expect(200);
  assert.ok(exams.body.meta.filters.colleges.includes('计算机学院'));
  assert.ok(exams.body.meta.filters.semesters.includes('2025 春'));

  const admin = await loginFreshAdmin();
  let token = await getCsrf(admin);
  const created = await admin
    .post('/api/admin/apps')
    .set('X-CSRF-Token', token)
    .send({
      title: '测试应用：空教室',
      category: '学习',
      summary: '查找空闲教室',
      icon: '🏫',
      steps: [{ title: '打开应用', hint: '从应用中心进入' }],
      status: 'active',
    })
    .expect(201);
  const appId = created.body.data.id;

  const publicApps = await supertest(app).get('/api/apps?schoolId=1&pageSize=50').expect(200);
  assert.ok(publicApps.body.data.some((item) => item.id === appId));

  token = await getCsrf(admin);
  await admin
    .patch(`/api/admin/apps/${appId}`)
    .set('X-CSRF-Token', token)
    .send({ summary: '查找空闲教室（已更新）' })
    .expect(200);

  const detail = await admin.get('/api/admin/apps?pageSize=50').expect(200);
  const updated = detail.body.data.find((item) => item.id === appId);
  assert.equal(updated.summary, '查找空闲教室（已更新）');
});
