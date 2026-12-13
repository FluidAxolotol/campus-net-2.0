// ============================================================
// 一次性清理旧版 seed 预置的“假指标”
// 只匹配 seed-lib.js 里已知的演示应用 / 真题 / 帖子标题，
// 不会遍历全表，也不会清真实用户产生的内容。
//
// 用法（先备份数据库）：
//   node scripts/clean-demo-metrics.js --yes
// 生产环境还要显式设置 ALLOW_DEMO_CLEANUP=1。
// ============================================================

import { config } from '../src/config/env.js';
import { pool, query } from '../src/db/pool.js';

const APP_TITLES = [
  '竞赛寻搭子',
  '空教室查询',
  '失物招领智能匹配',
  '绩点计算器',
];

const EXAM_TITLES = [
  '高等数学 A（一）· 2025 秋期末',
  '数据结构 · 2025 春期末',
  '线性代数 · 2025 秋期中',
  '操作系统 · 2024 秋期末',
];

const POST_TITLES = [
  '9 成新台灯 ¥30，毕业出',
  '捡到一张校园卡，已交保卫处',
  '高数期中复习小组招人（剩 2 席）',
];

function placeholders(items) {
  return items.map(() => '?').join(', ');
}

async function main() {
  if (!process.argv.includes('--yes')) {
    console.log('这会清理已知演示数据的浏览/下载/点赞数字。确认请加 --yes。');
    process.exit(0);
  }
  if (config.isProd && process.env.ALLOW_DEMO_CLEANUP !== '1') {
    throw new Error('生产环境请先备份，并显式设置 ALLOW_DEMO_CLEANUP=1');
  }

  // 含学校名称的“企微办事导航（学校名）”也一并匹配
  const appResult = await query(
    `UPDATE apps
        SET views = 0
      WHERE title IN (${placeholders(APP_TITLES)})
         OR title LIKE '企微办事导航（%'
         OR title LIKE '企微办事导航(%'`,
    APP_TITLES,
  );

  const examResult = await query(
    `UPDATE exams
        SET download_count = 0
      WHERE title IN (${placeholders(EXAM_TITLES)})`,
    EXAM_TITLES,
  );

  const postRows = await query(
    `SELECT id, school_id FROM posts
      WHERE title IN (${placeholders(POST_TITLES)})`,
    POST_TITLES,
  );

  let likeRows = 0;
  let postRowsUpdated = 0;
  for (const post of postRows) {
    const result = await query(
      'DELETE FROM post_likes WHERE post_id = ? AND school_id = ?',
      [post.id, post.school_id],
    );
    likeRows += result.affectedRows || 0;
    const update = await query(
      `UPDATE posts
          SET like_count = 0,
              comment_count = (
                SELECT COUNT(*) FROM post_comments
                 WHERE post_id = ? AND school_id = ? AND status = 'published'
              )
        WHERE id = ? AND school_id = ?`,
      [post.id, post.school_id, post.id, post.school_id],
    );
    postRowsUpdated += update.affectedRows || 0;
  }

  console.log('演示指标清理完成：');
  console.log(`  应用 views 重置：${appResult.affectedRows || 0} 行`);
  console.log(`  真题 download_count 重置：${examResult.affectedRows || 0} 行`);
  console.log(`  演示帖子点赞删除：${likeRows} 行；帖子计数重算：${postRowsUpdated} 行`);
  console.log('提示：真实用户后续产生的浏览/下载/点赞会重新累加。');

  await pool.end();
}

main().catch(async (error) => {
  console.error('[clean-demo-metrics] 失败：', error.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
