// ============================================================
// 帖子详情：正文、点赞、评论、删除自己的帖子/评论
// 游客可读；写操作必须登录。所有内容用 textContent 渲染。
// ============================================================

import { api } from '../api.js';
import {
  mountSiteNav, currentSchoolId, getCachedMe, getQuery, showLoginRequired,
} from '../auth.js';
import {
  el, mount, formatDate, timeAgo, toast, errorText, emptyState,
  confirmDialog, openDialog, setBusy,
} from '../ui.js';

const boardClass = {
  secondhand: 't-2nd',
  lost: 't-lost',
  study: 't-study',
  club: 't-club',
  carpool: 't-carpool',
  treehole: 't-hole',
};

const postId = Number(getQuery('id'));
const state = {
  post: null,
  me: null,
  schoolId: null,
  comments: [],
};

function commentsUrl() {
  const params = new URLSearchParams({ pageSize: '50' });
  if (state.schoolId) params.set('schoolId', String(state.schoolId));
  return `/api/posts/${postId}/comments?${params.toString()}`;
}

async function copyLink() {
  const url = `${location.origin}/post.html?id=${postId}`;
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

function renderCommentForm() {
  const wrap = document.querySelector('#comment-form-wrap');

  if (!state.me) {
    mount(wrap, el('div', { class: 'login-hint' },
      '登录后可以参与评论。',
      el('a', { href: `login.html?next=${encodeURIComponent(`post.html?id=${postId}`)}` }, ' 去登录 ›')));
    return;
  }

  if (state.post.status !== 'published') {
    mount(wrap, el('div', { class: 'login-hint' }, '该帖子已被管理员隐藏，暂时不能评论。'));
    return;
  }

  const textarea = el('textarea', {
    maxLength: 1000,
    placeholder: '写下你的评论，最多 1000 字…',
    'aria-label': '评论内容',
  });
  const button = el('button', { type: 'submit', class: 'btn' }, '发表评论');
  const form = el('form', { class: 'comment-form' }, textarea, el('div', { class: 'row' }, button));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = textarea.value.trim();
    if (!content) return toast('评论不能为空', 'error');

    const restore = setBusy(button, true, '发送中…');
    try {
      await api.post(`/api/posts/${postId}/comments`, { content });
      textarea.value = '';
      toast('评论已发布', 'success');
      await loadComments();
    } catch (error) {
      toast(errorText(error), 'error');
    } finally {
      restore();
    }
  });

  mount(wrap, form);
}

function renderComments(meta) {
  const list = document.querySelector('#comment-list');
  const count = meta?.total ?? state.comments.length;
  document.querySelector('#comment-count').textContent = `${count} 条`;
  const actionCount = document.querySelector('#post-comment-count');
  if (actionCount) actionCount.textContent = `💬 ${count} 条评论`;

  if (!state.comments.length) {
    mount(list, emptyState('还没有评论，来坐第一排吧'));
    return;
  }

  mount(list, state.comments.map((comment) => el(
    'article',
    { class: 'comment' },
    el('div', { class: 'avatar', 'aria-hidden': 'true' }, '🧑‍🎓'),
    el('div', { class: 'body' },
      el('div', {},
        el('span', { class: 'who' }, comment.author.displayName),
        el('span', { class: 'when' }, timeAgo(comment.createdAt))),
      el('div', { class: 'text' }, comment.content),
      state.me && state.me.id === comment.author.id
        ? el('button', {
          type: 'button',
          class: 'del',
          onclick: () => deleteComment(comment.id),
        }, '删除')
        : null),
  )));
}

async function loadComments() {
  try {
    const result = await api.getRaw(commentsUrl());
    state.comments = result.data;
    renderComments(result.meta);
  } catch (error) {
    state.comments = [];
    mount(document.querySelector('#comment-list'), emptyState(errorText(error)));
  }
}

async function deleteComment(commentId) {
  const ok = await confirmDialog({
    title: '删除评论',
    message: '删除后其他同学将看不到这条评论，确认继续？',
    confirmText: '删除',
  });
  if (!ok) return;

  try {
    await api.delete(`/api/posts/${postId}/comments/${commentId}`);
    toast('评论已删除', 'success');
    await loadComments();
  } catch (error) {
    toast(errorText(error), 'error');
  }
}

async function deletePost() {
  const ok = await confirmDialog({
    title: '删除帖子',
    message: '删除后帖子会从社区消失，前面的评论也不再展示，确认继续？',
    confirmText: '删除帖子',
  });
  if (!ok) return;

  try {
    await api.delete(`/api/posts/${postId}`);
    toast('帖子已删除', 'success');
    setTimeout(() => {
      location.href = 'community.html';
    }, 350);
  } catch (error) {
    toast(errorText(error), 'error');
  }
}

function renderPost() {
  const post = state.post;
  const body = document.querySelector('#post-body');
  document.querySelector('#post-loading').hidden = true;
  body.hidden = false;

  const statusBanner = post.status !== 'published'
    ? el('div', { class: 'status-banner' }, '这条帖子已被管理员隐藏，目前只有你自己能看到。')
    : null;

  let likeButton = null;
  if (post.status === 'published') {
    likeButton = el('button', {
      type: 'button',
      class: `action-btn${post.likedByMe ? ' liked' : ''}`,
      onclick: async () => {
        if (!state.me) return showLoginRequired('点赞需要先登录');
        try {
          const data = await api.post(`/api/posts/${postId}/like`);
          post.likedByMe = data.liked;
          post.likeCount = data.likeCount;
          likeButton.textContent = `👍 ${post.likeCount}`;
          likeButton.classList.toggle('liked', data.liked);
          toast(data.liked ? '已点赞' : '已取消点赞', 'success');
        } catch (error) {
          toast(errorText(error), 'error');
        }
      },
    }, `👍 ${post.likeCount}`);
  }

  const actions = el('footer', { class: 'post-actions' },
    likeButton,
    el('button', {
      type: 'button',
      class: 'action-btn',
      id: 'post-comment-count',
      onclick: () => document.querySelector('#comments-panel').scrollIntoView({ behavior: 'smooth' }),
    }, `💬 ${post.commentCount} 条评论`),
    el('button', { type: 'button', class: 'action-btn', onclick: copyLink }, '🔗 复制链接'),
    state.me && state.me.id === post.author.id
      ? el('button', { type: 'button', class: 'action-btn danger', onclick: deletePost }, '删除帖子')
      : null);

  mount(body,
    statusBanner,
    el('header', { class: 'post-head' },
      el('div', { class: 'post-avatar', 'aria-hidden': 'true' }, '🧑‍🎓'),
      el('div', {},
        el('div', { class: 'who' }, post.author.displayName),
        el('div', { class: 'when' },
          `${formatDate(post.createdAt)} · `,
          el('span', { class: `tag ${boardClass[post.board.code] || 't-hole'}` }, post.board.name)))),
    el('h1', { class: 'post-title', id: 'post-title' }, post.title),
    el('div', { class: 'post-content' }, post.content),
    actions);

  document.querySelector('#comments-panel').hidden = false;
  document.querySelector('#post-panel').hidden = false;
  renderCommentForm();
}

async function load() {
  if (!postId) {
    location.replace('community.html');
    return;
  }

  await mountSiteNav();
  state.me = getCachedMe();
  state.schoolId = await currentSchoolId();

  const params = new URLSearchParams();
  if (state.schoolId) params.set('schoolId', String(state.schoolId));
  const suffix = params.toString() ? `?${params.toString()}` : '';

  const [postResult, commentsResult] = await Promise.allSettled([
    api.get(`/api/posts/${postId}${suffix}`),
    api.getRaw(commentsUrl()),
  ]);

  if (postResult.status === 'rejected') {
    mount(document.querySelector('#post-loading'), emptyState(errorText(postResult.reason)));
    return;
  }

  state.post = postResult.value.post;
  document.title = `${state.post.title} · 校内网 2.0`;
  renderPost();

  if (commentsResult.status === 'fulfilled') {
    state.comments = commentsResult.value.data;
    renderComments(commentsResult.value.meta);
  } else {
    mount(document.querySelector('#comment-list'), emptyState(errorText(commentsResult.reason)));
  }
}

async function main() {
  await load();
}

main();
