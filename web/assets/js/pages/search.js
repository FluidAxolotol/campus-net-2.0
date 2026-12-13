// ============================================================
// 全站搜索：一次请求四类公开内容，分组展示
// 应用 / 真题 / 帖子 / 公告；某一组失败不影响其它组。
// ============================================================

import { api } from '../api.js';
import { mountSiteNav, currentSchoolId, getQuery } from '../auth.js';
import {
  el, mount, emptyState, errorText, formatDate,
} from '../ui.js';

const state = { q: '', requestId: 0 };

function excerpt(text, length = 90) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

function resultRow({ icon, title, desc, meta, href }) {
  return el('a', { class: 'result', href },
    el('div', { class: 'ico', 'aria-hidden': 'true' }, icon),
    el('div', { class: 't' },
      el('b', {}, title),
      desc ? el('p', {}, desc) : null,
      meta ? el('div', { class: 'meta' }, meta) : null));
}

function group(title, icon, rows, moreHref, total) {
  if (!rows.length) return null;
  return el('section', { class: 'group' },
    el('h2', {},
      `${icon} ${title}`,
      el('span', { class: 'n' }, `共 ${total ?? rows.length} 条`),
      moreHref ? el('a', { class: 'more', href: moreHref }, '查看更多 ›') : null),
    el('div', { class: 'results' }, rows));
}

function renderApps(result) {
  const rows = result.data.map((app) => resultRow({
    icon: app.icon || '🧭',
    title: app.title,
    desc: app.summary,
    meta: `${app.category} · ${app.views} 次查看`,
    href: `app-detail.html?id=${app.id}`,
  }));
  return group('应用中心', '🧭', rows, `app-center.html?q=${encodeURIComponent(state.q)}`, result.meta?.total);
}

function renderExams(result) {
  const rows = result.data.map((exam) => resultRow({
    icon: '📚',
    title: exam.title,
    desc: `${exam.subject} · ${exam.semester} · ${exam.examType}${exam.hasAnswer ? ' · 含答案' : ''}`,
    meta: `上传：${exam.uploader.displayName} · 下载 ${exam.downloadCount} 次`,
    href: `exam-lib.html?q=${encodeURIComponent(exam.subject)}`,
  }));
  return group('真题库', '📚', rows, `exam-lib.html?q=${encodeURIComponent(state.q)}`, result.meta?.total);
}

function renderPosts(result) {
  const rows = result.data.map((post) => resultRow({
    icon: '💬',
    title: post.title,
    desc: excerpt(post.content),
    meta: `${post.board.name} · ${post.author.displayName} · 💬 ${post.commentCount} · 👍 ${post.likeCount}`,
    href: `post.html?id=${post.id}`,
  }));
  return group('校园社区', '💬', rows, `community.html?q=${encodeURIComponent(state.q)}`, result.meta?.total);
}

function renderAnnouncements(result) {
  const rows = result.data.map((item) => resultRow({
    icon: '📢',
    title: item.title,
    desc: excerpt(item.content),
    meta: formatDate(item.publishedAt || item.createdAt),
    href: `announcements.html?id=${item.id}`,
  }));
  return group('校园公告', '📢', rows, 'announcements.html', result.data.length);
}

async function load(keyword) {
  const q = String(keyword || '').trim();
  state.q = q;
  const requestId = ++state.requestId;
  const results = document.querySelector('#search-results');
  const summary = document.querySelector('#search-summary');

  if (!q) {
    summary.textContent = '输入关键词开始搜索。';
    mount(results, emptyState('可以搜工具名、科目、帖子标题或公告关键词'));
    return;
  }

  const schoolId = await currentSchoolId();
  if (!schoolId) {
    summary.textContent = '';
    mount(results, emptyState('学校信息加载失败，请刷新重试'));
    return;
  }

  summary.textContent = `正在搜索「${q}」…`;
  mount(results, emptyState('正在搜索…'));

  const base = new URLSearchParams({
    schoolId: String(schoolId),
    q,
  });
  const listParams = new URLSearchParams(base);
  listParams.set('pageSize', '8');
  const announcementParams = new URLSearchParams(base);
  announcementParams.set('limit', '8');

  const settled = await Promise.allSettled([
    api.getRaw(`/api/apps?${listParams.toString()}`),
    api.getRaw(`/api/exams?${listParams.toString()}`),
    api.getRaw(`/api/posts?${listParams.toString()}`),
    api.getRaw(`/api/announcements?${announcementParams.toString()}`),
  ]);

  // 用户快速改关键词时，只渲染最后一次请求
  if (requestId !== state.requestId) return;

  const [apps, exams, posts, announcements] = settled;
  const groups = [
    apps.status === 'fulfilled' ? renderApps(apps.value) : null,
    exams.status === 'fulfilled' ? renderExams(exams.value) : null,
    posts.status === 'fulfilled' ? renderPosts(posts.value) : null,
    announcements.status === 'fulfilled' ? renderAnnouncements(announcements.value) : null,
  ].filter(Boolean);

  const total = groups.reduce((sum, node) => {
    const text = node.querySelector('.n')?.textContent || '';
    const number = Number(text.replace(/\D/g, ''));
    return sum + (Number.isFinite(number) ? number : 0);
  }, 0);

  const failed = settled.filter((item) => item.status === 'rejected');
  if (!groups.length) {
    if (failed.length === 4) {
      summary.textContent = '';
      mount(results, emptyState(errorText(failed[0].reason)));
    } else {
      summary.textContent = `没有找到与「${q}」相关的内容。`;
      mount(results, emptyState('换个关键词试试：工具名、科目、帖子标题或公告关键词'));
    }
    return;
  }

  summary.textContent = `找到 ${total} 条与「${q}」相关的内容`
    + (failed.length ? `（${failed.length} 组加载失败）` : '');
  mount(results, groups);
}

async function main() {
  await mountSiteNav();

  const input = document.querySelector('#search-input');
  const navInput = document.querySelector('.nav .search input');
  const initial = getQuery('q') || '';
  input.value = initial;
  if (navInput) navInput.value = initial;

  document.querySelector('#search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    const url = new URL(location.href);
    url.searchParams.set('q', q);
    history.replaceState(null, '', url);
    if (navInput) navInput.value = q;
    load(q);
  });

  await load(initial);
}

main();
