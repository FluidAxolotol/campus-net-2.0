// ============================================================
// 登录态与站点导航
// 不在 localStorage 里存用户信息或 token；
// 每次加载页面都问后端 /api/auth/me，后端才是唯一事实来源。
// ============================================================

import { api } from './api.js';
import { el, toast } from './ui.js';

let meCache = null;
let meLoaded = false;
let schoolsCache = null;

export function getQuery(name) {
  return new URLSearchParams(location.search).get(name);
}

export function safeNext(fallback = 'index.html') {
  const next = getQuery('next');
  if (!next) return fallback;
  // 只允许站内相对路径，防止开放重定向
  if (!/^[A-Za-z0-9._/?=&%-]+$/.test(next)) return fallback;
  if (next.startsWith('http') || next.startsWith('//')) return fallback;
  return next;
}

export async function loadSchools() {
  if (schoolsCache) return schoolsCache;
  const data = await api.get('/api/schools');
  schoolsCache = Array.isArray(data) ? data : [];
  return schoolsCache;
}

export async function getMe(force = false) {
  // 游客也要缓存“未登录”这个结果，否则每次 currentSchool() 都会再打一次 /me
  if (meLoaded && !force) return meCache;
  try {
    const data = await api.get('/api/auth/me');
    meCache = data.user;
    meLoaded = true;
    return meCache;
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      meCache = null;
      meLoaded = true;
      return null;
    }
    throw error;
  }
}

export function getCachedMe() {
  return meCache;
}

/**
 * 当前学校：
 *   登录用户 → 账号绑定的学校（服务器会话决定，前端不能改）；
 *   游客     → 学校列表里的第一所（只读浏览，不提供切换）。
 */
export async function currentSchool() {
  const me = await getMe();
  if (me?.school) return me.school;
  const schools = await loadSchools();
  return schools[0] || null;
}

export async function currentSchoolId() {
  const school = await currentSchool();
  return school?.id ?? null;
}

export async function requireLogin(next = location.pathname + location.search) {
  const me = await getMe();
  if (!me) {
    location.replace(`login.html?next=${encodeURIComponent(next)}`);
    return null;
  }
  return me;
}

export async function logout() {
  try {
    await api.post('/api/auth/logout');
  } catch {
    // 即使请求失败也回首页，Cookie 清理由服务端下次覆盖
  }
  meCache = null;
  meLoaded = false;
  location.href = 'index.html';
}

/**
 * 学校只读展示：登录用户显示账号绑定的学校，游客显示默认学校。
 * 不再提供下拉菜单或切换按钮；学校在注册时决定。
 */
function ensureSchoolWidget(nav, me) {
  let pill = nav.querySelector('.school');
  if (!pill) {
    pill = el('span', { class: 'school site-school-pill' });
    nav.append(pill);
  } else if (pill.tagName !== 'SPAN') {
    // 兼容旧页面里的 <button class="school"> 或含菜单的容器
    const span = el('span', { class: 'school site-school-pill' });
    pill.replaceWith(span);
    pill = span;
  }
  pill.classList.add('site-school-pill');

  const school = me?.school || schoolsCache?.[0] || null;
  if (!school) {
    pill.textContent = '🏫 暂无可用学校';
    pill.title = '学校列表加载失败，请刷新重试';
    return;
  }

  pill.textContent = me
    ? `🏫 ${school.name}`
    : `🏫 ${school.name}（游客浏览）`;
  pill.title = me
    ? '学校与注册账号绑定，不能切换'
    : '游客默认浏览第一所学校；注册时可绑定自己的学校';
}

/**
 * 统一绑定导航搜索框：默认跳全站搜索。
 * 页面自己的局部搜索框（社区、真题库）加 data-local-search="true" 跳过。
 */
function bindGlobalSearch(nav) {
  const input = nav.querySelector('.search input');
  if (!input || input.dataset.localSearch === 'true') return;

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const keyword = input.value.trim();
    if (keyword) {
      location.href = `search.html?q=${encodeURIComponent(keyword)}`;
    }
  });
}

function ensureAuthLinks(nav) {
  let container = nav.querySelector('#auth-links');
  if (!container) {
    container = el('div', { class: 'auth-links', id: 'auth-links' });
    nav.append(container);
  }
  return container;
}

function renderAuthLinks(container, me) {
  if (me) {
    const name = el('a', {
      class: 'auth-me',
      href: 'profile.html',
      title: `个人中心：${me.displayName}`,
    }, '👤 个人中心');
    const button = el('button', {
      type: 'button',
      class: 'auth-link-btn',
      onclick: () => logout(),
    }, '退出');
    container.replaceChildren(name, button);
  } else {
    container.replaceChildren(
      el('a', { class: 'auth-register', href: 'register.html' }, '注册'),
      el('a', { class: 'auth-login', href: 'login.html' }, '登录'),
    );
  }
}

/**
 * 给普通前台页面挂上学校切换与登录入口。
 * 页面只需要在导航里放一个 .school（按钮或容器）即可。
 */
export async function mountSiteNav() {
  const nav = document.querySelector('.nav');
  if (!nav) return null;

  let me = null;
  try {
    me = await getMe();
  } catch {
    me = null;
  }
  try {
    await loadSchools();
  } catch {
    // 学校列表失败时页面仍可显示，具体页面会提示错误
  }

  ensureSchoolWidget(nav, me);
  const authLinks = ensureAuthLinks(nav);
  renderAuthLinks(authLinks, me);
  bindGlobalSearch(nav);

  return { me, school: await currentSchool() };
}

export function showLoginRequired(message = '这项操作需要登录') {
  toast(message, 'info');
  setTimeout(() => {
    location.href = `login.html?next=${encodeURIComponent(location.pathname + location.search)}`;
  }, 600);
}
