-- ============================================================
-- v1.1 新增：校园公告 + 帖子评论
-- 设计原则和 001 一致：
--   1. 业务表必须带 school_id；
--   2. 能组合外键的地方用组合外键，阻止跨校关联；
--   3. 先建表，不修改旧表，已有库可以直接 migrate。
-- ============================================================

-- 校园公告：管理员起草、发布、置顶、下线；前台只读 published
CREATE TABLE IF NOT EXISTS announcements (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id    INT UNSIGNED NOT NULL,
  title        VARCHAR(160) NOT NULL,
  content      TEXT NOT NULL,
  pinned       TINYINT(1) NOT NULL DEFAULT 0,
  status       ENUM('draft','published','hidden') NOT NULL DEFAULT 'draft',
  published_at DATETIME(3) NULL,
  created_by   BIGINT UNSIGNED NULL,
  updated_by   BIGINT UNSIGNED NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_announcements_id_school (id, school_id),
  KEY idx_announcements_school_feed (school_id, status, pinned, published_at, id),
  CONSTRAINT fk_announcements_school FOREIGN KEY (school_id) REFERENCES schools(id),
  CONSTRAINT fk_announcements_creator FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL,
  CONSTRAINT fk_announcements_updater FOREIGN KEY (updated_by) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 帖子评论：软删除；comment_count 由事务维护
CREATE TABLE IF NOT EXISTS post_comments (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  post_id    BIGINT UNSIGNED NOT NULL,
  author_id  BIGINT UNSIGNED NOT NULL,
  content    VARCHAR(1000) NOT NULL,
  status     ENUM('published','hidden','deleted') NOT NULL DEFAULT 'published',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_post_comments_id_school (id, school_id),
  KEY idx_post_comments_post (school_id, post_id, status, created_at, id),
  KEY idx_post_comments_school_status (school_id, status, created_at, id),
  KEY idx_post_comments_post_fk (post_id, school_id),
  KEY idx_post_comments_author (school_id, author_id, created_at),
  CONSTRAINT fk_post_comments_school FOREIGN KEY (school_id) REFERENCES schools(id),
  CONSTRAINT fk_post_comments_post FOREIGN KEY (post_id, school_id)
    REFERENCES posts(id, school_id) ON DELETE CASCADE,
  CONSTRAINT fk_post_comments_author FOREIGN KEY (author_id, school_id)
    REFERENCES users(id, school_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
