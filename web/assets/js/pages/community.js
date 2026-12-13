// ============================================================
// 校园社区：版块、帖子、发帖、点赞、分页
// 游客可阅读；发帖/点赞/评论需要登录。所有数据按当前学校隔离。
// ============================================================

import { api } from '../api.js';
import {
  mountSiteNav, currentSchoolId, getCachedMe, showLoginRequired, getQuery,
} from '../auth.js';
import {
  el, mount, timeAgo, toast, emptyState, errorText, openDialog,
} from '../ui.js';

const boardClass = {
  secondhand: 't-2nd',
  lost: 't-lost',
  study: 't-study',
  club: 't-club',
  carpool: 't-carpool',
  treehole: 't-hole',
};

const boardDescriptions = {
  secondhand: '闲置交易、毕业出清',
  lost: '失物招领、寻物启事',
  carpool: '拼车、跑腿、顺路互助',
  club: '社团活动、招新组队',
  study: '课程交流、复习搭子',
  treehole: '匿名表达、校园日常',
};

const state = {
  boards: [],
  boardId: null,
  sort: getQuery('sort') === 'hot' ? 'hot' : 'latest',
  q: getQuery('q') || '',
  posts: [],
  page: 1,
  totalPages: 1,
  total: 0,
};
let requestedBoardCode = getQuery('board') || '';

function boardIcon(code) {
  return {
    secondhand: '🛒',
    lost: '🔍',
    carpool: '🚗',
    club: '🎪',
    study: '📖',
    treehole: '🌳',
  }[code] || '🏷️';
}

function selectBoard(boardId) {
  state.boardId = boardId;
  renderBoards();
  renderBoardDirectory();
  loadPosts(true);
}

function renderBoards() {
  const container = document.querySelector('#board-filters');
  const allCount = state.boards.reduce((sum, board) => sum + board.postCount, 0);
  const items = [
    el('a', {
      href: '#',
      class: state.boardId === null ? 'on' : '',
      onclick: (event) => {
        event.preventDefault();
        selectBoard(null);
      },
    }, '🏷️ 全部 ', el('span', { class: 'cnt' }, String(allCount))),
  ];

  for (const board of state.boards) {
    items.push(el('a', {
      href: '#',
      class: state.boardId === board.id ? 'on' : '',
      onclick: (event) => {
        event.preventDefault();
        selectBoard(board.id);
      },
    }, boardIcon(board.code), ` ${board.name} `, el('span', { class: 'cnt' }, String(board.postCount))));
  }
  container.replaceChildren(...items);
}

function renderBoardDirectory() {
  const container = document.querySelector('#board-directory');
  if (!container) return;

  const allCount = state.boards.reduce((sum, board) => sum + board.postCount, 0);
  const cards = [{
    id: null,
    name: '全部版块',
    code: '',
    desc: '看看全校最新动态',
    count: allCount,
  }, ...state.boards.map((board) => ({
    ...board,
    desc: boardDescriptions[board.code] || '校园互助',
    count: board.postCount,
  }))];

  mount(container, cards.map((board) => el(
    'button',
    {
      type: 'button',
      class: `board-card${state.boardId === board.id ? ' on' : ''}`,
      onclick: () => selectBoard(board.id),
    },
    el('b', {}, board.id === null ? '🏷️ 全部版块' : `${boardIcon(board.code)} ${board.name}`),
    el('div', { class: 'desc' }, board.desc),
    el('span', { class: 'cnt' }, `${board.count} 条`),
  )));
}

function likeButton(post) {
  return el('span', {
    role: 'button',
    tabindex: 0,
    class: post.likedByMe ? 'hot' : '',
    onclick: async () => {
      if (!getCachedMe()) return showLoginRequired('点赞需要先登录');
      try {
        const data = await api.post(`/api/posts/${post.id}/like`);
        post.likedByMe = data.liked;
        post.likeCount = data.likeCount;
        renderPosts();
        toast(data.liked ? '已点赞' : '已取消点赞', 'success');
      } catch (error) {
        toast(errorText(error), 'error');
      }
    },
  }, `👍 ${post.likeCount}`);
}

async function copyPostLink(post) {
  const url = `${location.origin}/post.html?id=${post.id}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('帖子链接已复制', 'success');
  } catch {
    await openDialog({
      title: '手动复制链接',
      message: '浏览器不允许自动复制，请选中下面的内容复制。',
      fields: [{ name: 'url', label: '帖子链接', type: 'text', value: url }],
      confirmText: '知道了',
    });
  }
}

function renderPosts() {
  const feed = document.querySelector('#community-feed');
  if (!state.posts.length) {
    mount(feed, emptyState('这个版块还没有帖子，登录后发第一条吧'));
    return;
  }

  mount(feed, state.posts.map((post) => el(
    'article',
    { class: 'postcard' },
    el('header', { class: 'ph' },
      el('div', { class: 'avatar', 'aria-hidden': 'true' }, '🧑‍🎓'),
      el('div', {},
        el('div', { class: 'who' },
          post.author.displayName,
          ' ',
          el('span', { class: `tag ${boardClass[post.board.code] || 't-hole'}` }, post.board.name)),
        el('div', { class: 'when' }, `${timeAgo(post.createdAt)} · 本校`))),
    el('div', { class: 'title' },
      el('a', { href: `post.html?id=${post.id}` }, post.title)),
    el('div', { class: 'body' }, post.content),
    el('footer', { class: 'foot' },
      el('a', { href: `post.html?id=${post.id}` }, `💬 ${post.commentCount} 条评论`),
      likeButton(post),
      el('span', { onclick: () => copyPostLink(post) }, '🔗 复制链接')),
  )));
}

async function loadBoards() {
  const schoolId = await currentSchoolId();
  if (!schoolId) {
    mount(document.querySelector('#board-filters'), emptyState('学校信息加载失败'));
    mount(document.querySelector('#board-directory'), emptyState('学校信息加载失败'));
    return;
  }

  try {
    state.boards = await api.get(`/api/boards?schoolId=${schoolId}`);

    if (requestedBoardCode) {
      const requested = state.boards.find((board) => board.code === requestedBoardCode);
      if (requested && state.boardId === null) state.boardId = requested.id;
      // 只应用一次，之后用户点“全部”或其它版块不会被 URL 参数拉回去
      requestedBoardCode = '';
    }

    renderBoards();
    renderBoardDirectory();
  } catch (error) {
    toast(errorText(error), 'error');
    mount(document.querySelector('#board-filters'), emptyState('版块加载失败'));
    mount(document.querySelector('#board-directory'), emptyState('版块加载失败'));
  }
}

async function loadPosts(reset = true) {
  const schoolId = await currentSchoolId();
  if (!schoolId) {
    mount(document.querySelector('#community-feed'), emptyState('学校信息加载失败'));
    return;
  }

  if (reset) {
    state.page = 1;
    state.posts = [];
    mount(document.querySelector('#community-feed'), emptyState('正在加载帖子…'));
    document.querySelector('#load-more').hidden = true;
  }

  const params = new URLSearchParams({
    schoolId: String(schoolId),
    sort: state.sort,
    page: String(state.page),
    pageSize: '10',
  });
  if (state.boardId) params.set('boardId', String(state.boardId));
  if (state.q) params.set('q', state.q);

  try {
    const result = await api.getRaw(`/api/posts?${params.toString()}`);
    state.posts = reset ? result.data : state.posts.concat(result.data);
    state.total = result.meta.total;
    state.totalPages = result.meta.totalPages;

    document.querySelector('#post-count').textContent =
      `${state.total} 条 · ${state.sort === 'hot' ? '按点赞和评论' : '按最新'}`;
    renderPosts();

    const loadMore = document.querySelector('#load-more');
    loadMore.hidden = state.page >= state.totalPages;
    loadMore.textContent = `加载更多（${state.posts.length} / ${state.total}）`;
  } catch (error) {
    mount(document.querySelector('#community-feed'), emptyState(errorText(error)));
    document.querySelector('#load-more').hidden = true;
  }
}

async function createPost() {
  const me = getCachedMe();
  if (!me) return showLoginRequired('发帖需要先登录');
  if (!state.boards.length) return toast('版块还没加载好，请稍后再试', 'error');

  const value = await openDialog({
    title: '发布新帖子',
    message: '内容会显示给本校同学；请勿发布个人隐私或侵权内容。',
    fields: [
      {
        name: 'boardId',
        label: '版块',
        type: 'select',
        options: state.boards.map((board) => [board.id, board.name]),
        value: String(state.boardId || state.boards[0].id),
      },
      { name: 'title', label: '标题', type: 'text', placeholder: '一句话说清楚（至少 4 个字）' },
      { name: 'content', label: '正文', type: 'textarea', placeholder: '补充细节，方便同学回复' },
    ],
    confirmText: '发布',
    danger: false,
  });
  if (!value) return;
  if (!value.title || value.title.length < 4) return toast('标题至少 4 个字', 'error');
  if (!value.content) return toast('请填写正文', 'error');

  try {
    await api.post('/api/posts', {
      boardId: Number(value.boardId),
      title: value.title,
      content: value.content,
    });
    toast('帖子已发布', 'success');
    await Promise.all([loadBoards(), loadPosts(true)]);
  } catch (error) {
    toast(errorText(error), 'error');
  }
}

async function main() {
  await mountSiteNav();

  const search = document.querySelector('#community-search');
  search.value = state.q;
  let timer = null;
  search.addEventListener('input', (event) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = event.target.value.trim();
      loadPosts(true);
    }, 300);
  });

  document.querySelector('#new-post-btn').addEventListener('click', createPost);

  document.querySelectorAll('.topbar .tab').forEach((tab) => {
    tab.classList.toggle('on', tab.dataset.sort === state.sort);
    tab.addEventListener('click', () => {
      state.sort = tab.dataset.sort;
      document.querySelectorAll('.topbar .tab').forEach((node) => node.classList.toggle('on', node === tab));
      loadPosts(true);
    });
  });

  document.querySelector('#load-more').addEventListener('click', () => {
    if (state.page >= state.totalPages) return;
    state.page += 1;
    loadPosts(false);
  });

  await loadBoards();
  await loadPosts(true);
}

main();
