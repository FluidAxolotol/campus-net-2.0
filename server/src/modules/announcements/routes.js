// ============================================================
// 校园公告：游客和登录用户都只读已发布内容
// 学校隔离与其它模块一致：登录用户来自会话，游客必须带 schoolId。
// 管理端的新增/编辑/删除在 modules/admin/routes.js。
// ============================================================

import { Router } from 'express';
import { query, queryOne } from '../../db/pool.js';
import { resolveSchool } from '../../utils/school.js';
import { formatAnnouncement } from '../../utils/serializers.js';
import { parse, numericId } from '../../utils/validate.js';
import { AppError } from '../../utils/errors.js';

export const announcementsRouter = Router();

const ANNOUNCEMENT_FIELDS = `
  id, school_id, title, content, pinned, status,
  published_at, created_at, updated_at
`;

announcementsRouter.get('/', async (req, res) => {
  const school = await resolveSchool(req);
  const rawLimit = Number.parseInt(req.query.limit ?? '20', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 20;
  const keyword = String(req.query.q || '').trim().slice(0, 80);

  const where = ["school_id = ?", "status = 'published'"];
  const params = [school.id];
  if (keyword) {
    where.push('(title LIKE ? OR content LIKE ?)');
    params.push(`%${keyword}%`, `%${keyword}%`);
  }

  const rows = await query(
    `SELECT ${ANNOUNCEMENT_FIELDS}
       FROM announcements
      WHERE ${where.join(' AND ')}
      ORDER BY pinned DESC,
               COALESCE(published_at, created_at) DESC,
               id DESC
      LIMIT ${limit}`,
    params,
  );

  res.json({ data: rows.map(formatAnnouncement) });
});

announcementsRouter.get('/:id', async (req, res) => {
  const school = await resolveSchool(req);
  const id = parse(numericId, req.params.id);

  const row = await queryOne(
    `SELECT ${ANNOUNCEMENT_FIELDS}
       FROM announcements
      WHERE id = ? AND school_id = ? AND status = 'published'
      LIMIT 1`,
    [id, school.id],
  );
  if (!row) throw new AppError(404, 'ANNOUNCEMENT_NOT_FOUND', '公告不存在或已下线');

  res.json({ data: { announcement: formatAnnouncement(row) } });
});
