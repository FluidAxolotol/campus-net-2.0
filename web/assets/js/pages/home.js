// ============================================================
// 首页：一次请求拿三块数据，再分别渲染
// 分类标签、公告、搜索、帖子/版块跳转都是真实可用的。
// ============================================================

import { api } from '../api.js';
import {
  mountSiteNav, currentSchoolId, getCachedMe, showLoginRequired,
} from '../auth.js';
import {
  el, mount, timeAgo, toast, emptyState, errorText,
} from '../ui.js';

const boardClass = {
  secondhand: 't-2nd',
  lost: 't-lost',
  study: 't-study',
  club: 't-club',
  carpool: 't-carpool',
  treehole: 't-hole',
};

const state = {
  category: 'hot',
  schoolName: '',
};

function renderApps(container, apps, schoolName) {
  if (!apps.length) {
    mount(container, emptyState('这个分类下还没有上架小工具'));
    return;
  }
  mount(container, apps.map((app) => el(
    'a',
    { class: 'path', href: `app-detail.html?id=${app.id}` },
    el('div', {},
      el('b', {}, app.title),
      el('span', { class: 'views' }, `👁 ${app.views} · ${app.summary}`)),
    el('span', { class: 'badge' }, app.category || schoolName),
  )));
}

function renderExams(container, exams, me) {
  if (!exams.length) {
    mount(container, emptyState('还没有审核通过的真题，欢迎上传第一份'));
    return;
  }
  mount(container, exams.map((exam) => {
    const download = el('span', {
      class: 'dl',
      role: 'button',
      tabindex: 0,
      title: me ? '下载真题' : '登录后下载',
      onclick: async () => {
        if (!me) return showLoginRequired('下载真题需要先登录');
        try {
          await api.download(exam.downloadUrl, `${exam.title}.pdf`);
          toast('已开始下载', 'success');
        } catch (error) {
          if (error.status === 401) return showLoginRequired('登录已过期，请重新登录');
          toast(errorText(error), 'error');
        }
      },
    }, me ? '⬇' : '🔒');

    return el('div', { class: 'exam' },
      el('div', {},
        el('b', {}, exam.title),
        el('span', { class: 'meta' },
          `${exam.semester} · ${exam.examType} · ${exam.file?.fileType || '文件'} · ${exam.downloadCount} 次下载`)),
      download);
  }));
}

function renderPosts(container, posts) {
  if (!posts.length) {
    mount(container, emptyState('社区还没有帖子，登录后发第一条吧'));
    return;
  }
  mount(container, posts.map((post) => el(
    'div',
    { class: 'post' },
    el('a', {
      class: `tag ${boardClass[post.board.code] || 't-hole'}`,
      href: `community.html?board=${encodeURIComponent(post.board.code)}`,
    }, post.board.name),
    el('a', { class: 'post-main', href: `post.html?id=${post.id}` },
      el('b', {}, post.title),
      el('span', { class: 'meta' },
        `${post.author.displayName} · ${timeAgo(post.createdAt)} · 💬 ${post.commentCount} · 👍 ${post.likeCount}`)))));
}

function renderAnnouncement(data) {
  const notice = document.querySelector('#home-notice');
  const announcement = data.announcements?.[0];

  if (announcement) {
    mount(notice,
      '📢 ',
      el('a', { href: `announcements.html?id=${announcement.id}` }, announcement.title),
      el('span', { class: 'notice-more' },
        ' · ',
        el('a', { href: 'announcements.html' }, '全部公告 ›')));
  } else {
    notice.textContent = `📢 ${data.school.name} 已有 ${data.stats.apps} 个工具、`
      + `${data.stats.exams} 份真题、${data.stats.posts} 条社区内容；登录后可上传、下载与发帖。`;
  }
  notice.hidden = false;
}

async function loadHomeApps() {
  const container = document.querySelector('#home-apps');
  const schoolId = await currentSchoolId();
  if (!schoolId) {
    mount(container, emptyState('学校信息加载失败，请刷新重试'));
    return;
  }

  const params = new URLSearchParams({
    schoolId: String(schoolId),
    pageSize: '6',
  });
  if (state.category !== 'hot') params.set('category', state.category);

  mount(container, emptyState('正在加载工具…'));
  try {
    const result = await api.getRaw(`/api/apps?${params.toString()}`);
    renderApps(container, result.data, state.schoolName);
  } catch (error) {
    mount(container, emptyState(errorText(error)));
  }
}

function setCategory(category) {
  state.category = category;
  document.querySelectorAll('#home-app-cats .cat').forEach((button) => {
    button.classList.toggle('on', button.dataset.category === category);
  });
  loadHomeApps();
}

async function loadHome() {
  const me = getCachedMe();
  const schoolId = await currentSchoolId();
  const query = schoolId ? `?schoolId=${schoolId}` : '';

  try {
    const data = await api.get(`/api/home${query}`);
    state.schoolName = data.school.name;

    document.querySelector('#hero-sub').textContent =
      `小工具、真题、同学圈——都在校内网 2.0 · 🏫 ${data.school.name}`;
    document.querySelector('#home-app-sub').textContent = `学生自制小工具集散地 · 当前：${data.school.name}`;
    document.querySelector('#home-exam-sub').textContent =
      `一届帮一届 · 本校 ${data.stats.exams} 份真题已通过审核`;
    document.querySelector('#home-post-sub').textContent =
      `二手 · 失物 · 学习 · 拼车 · ${data.stats.posts} 条帖子`;

    renderApps(document.querySelector('#home-apps'), data.apps, data.school.name);
    renderExams(document.querySelector('#home-exams'), data.exams, me);
    renderPosts(document.querySelector('#home-posts'), data.posts);
    renderAnnouncement(data);

    // 已切换过分类时，用户的选择优先于首页默认的 4 条
    if (state.category !== 'hot') await loadHomeApps();
  } catch (error) {
    const message = errorText(error);
    for (const selector of ['#home-apps', '#home-exams', '#home-posts']) {
      mount(document.querySelector(selector), emptyState(message));
    }
  }
}

async function main() {
  await mountSiteNav();
  await loadHome();

  document.querySelector('#hero-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const keyword = document.querySelector('#hero-search-input').value.trim();
    if (!keyword) return toast('请输入要搜索的内容', 'info');
    location.href = `search.html?q=${encodeURIComponent(keyword)}`;
  });

  document.querySelectorAll('#home-app-cats .cat').forEach((button) => {
    button.addEventListener('click', () => setCategory(button.dataset.category));
  });
}

main();
