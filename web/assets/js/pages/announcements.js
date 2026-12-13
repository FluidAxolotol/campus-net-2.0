// ============================================================
// 校园公告：左侧列表 + 右侧详情
// 只请求已发布公告；?id= 可深链到某一条。
// ============================================================

import { api } from '../api.js';
import { mountSiteNav, currentSchoolId, getQuery } from '../auth.js';
import {
  el, mount, emptyState, formatDate, errorText,
} from '../ui.js';

const listEl = document.querySelector('#announcement-list');
const detailEl = document.querySelector('#announcement-detail');
const state = { items: [], selectedId: null };

function renderList() {
  mount(listEl, state.items.map((item) => el(
    'button',
    {
      type: 'button',
      class: `announce-item${item.id === state.selectedId ? ' on' : ''}`,
      onclick: () => select(item.id, true),
    },
    el('b', {},
      item.pinned ? el('span', { class: 'pin' }, '置顶') : null,
      item.title),
    el('span', { class: 'meta' },
      formatDate(item.publishedAt || item.createdAt)),
  )));
}

function renderDetail(item) {
  mount(detailEl,
    el('h1', {}, item.title),
    el('div', { class: 'meta' },
      `${item.pinned ? '📌 置顶 · ' : ''}发布于 ${formatDate(item.publishedAt || item.createdAt)}`),
    el('div', { class: 'content' }, item.content));
}

function select(id, updateUrl = false) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  state.selectedId = id;
  renderList();
  renderDetail(item);
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set('id', String(id));
    history.replaceState(null, '', url);
  }
}

async function load() {
  const schoolId = await currentSchoolId();
  if (!schoolId) {
    mount(listEl, emptyState('学校信息加载失败，请刷新重试'));
    return;
  }

  try {
    state.items = await api.get(`/api/announcements?schoolId=${schoolId}&limit=50`);
    if (!state.items.length) {
      mount(listEl, emptyState('暂无公告'));
      mount(detailEl, el('div', { class: 'empty-detail' }, '管理员发布公告后会显示在这里'));
      return;
    }

    const requestedId = Number(getQuery('id'));
    const requested = state.items.find((item) => item.id === requestedId);
    select((requested || state.items[0]).id, Boolean(requested));
  } catch (error) {
    mount(listEl, emptyState(errorText(error)));
    mount(detailEl, el('div', { class: 'empty-detail' }, errorText(error)));
  }
}

async function main() {
  await mountSiteNav();
  await load();
}

main();
