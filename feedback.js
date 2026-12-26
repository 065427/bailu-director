/* 白鹭导演台官网 · 留言与反馈区（GitHub Issues 作为公开存储，不需要自建后端） */
(function () {
  'use strict';
  var REPO = '065427/bailu-director';
  var API = 'https://api.github.com/repos/' + REPO;
  var ISSUES_PAGE = 'https://github.com/' + REPO + '/issues';
  var NEW_ISSUE = 'https://github.com/' + REPO + '/issues/new';
  var CACHE_KEY = 'bailu.feedback.cache.v2';
  var CACHE_TTL = 180000;
  var AUTO_REFRESH = 300000;

  var state = { issues: [], loading: false, fetchedAt: 0, error: '', expanded: {} };

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDate(iso, withTime) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var o = { year: 'numeric', month: 'short', day: 'numeric' };
    if (withTime) { o.hour = '2-digit'; o.minute = '2-digit'; o.hour12 = false; }
    try { return new Intl.DateTimeFormat('zh-CN', o).format(d); } catch (e) { return d.toLocaleString(); }
  }
  function readCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (!c || !Array.isArray(c.issues)) return null;
      return c;
    } catch (e) { return null; }
  }
  function writeCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: state.fetchedAt, issues: state.issues.slice(0, 15) }));
    } catch (e) { /* 缓存写不进去也不影响 */ }
  }

  function kindOf(issue) {
    var title = String(issue.title || '');
    var m = title.match(/^\[(问题|建议|体验|工作流需求|其他)\]\s*/);
    if (m) return m[1];
    var labels = (issue.labels || []).map(function (l) { return (l && l.name) || ''; });
    if (labels.join(' ').match(/公告|欢迎|置顶/)) return '公告';
    return '留言';
  }
  function cleanTitle(issue) {
    var t = String(issue.title || '（无标题）');
    return t.replace(/^\[(问题|建议|体验|工作流需求|其他)\]\s*/, '');
  }
  function parseBody(issue) {
    var raw = String(issue.body || '').replace(/\r\n/g, '\n').trim();
    var c = raw.match(/(?:^|\n)###\s*反馈内容\s*\n([\s\S]*?)(?=\n###\s|\n---\s*\n|$)/);
    if (c) {
      var name = raw.match(/(?:^|\n)###\s*称呼\s*\n([^\n]*)/);
      var contact = raw.match(/(?:^|\n)###\s*联系方式[^\n]*\n([^\n]*)/);
      return {
        content: c[1].trim(),
        name: name ? name[1].trim() : '',
        contact: contact ? contact[1].trim() : ''
      };
    }
    return { content: raw, name: '', contact: '' };
  }
  function avatar(user) {
    var login = (user && user.login) || 'ghost';
    var src = (user && user.avatar_url) || '';
    if (!src) return '<span class="fb-avatar" aria-hidden="true"></span>';
    return '<img class="fb-avatar" src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">';
  }
  function isMaintainer(obj) {
    var assoc = obj && obj.author_association;
    return (obj && obj.user && obj.user.login === '065427') || assoc === 'OWNER' || assoc === 'MEMBER' || assoc === 'COLLABORATOR';
  }
  function bodyHTML(text, cls, expandedKey) {
    var t = String(text || '（没有填写正文）');
    var long = t.length > 480 && !state.expanded[expandedKey];
    var cls2 = (cls || 'fb-body') + (long ? ' is-long' : '');
    var html = '<p class="' + cls2 + '" data-fb-body="' + esc(expandedKey) + '">' + esc(t) + '</p>';
    if (t.length > 480) {
      html += '<button type="button" class="fb-more" data-fb-expand="' + esc(expandedKey) + '">' +
        (state.expanded[expandedKey] ? '收起' : '展开全文') + '</button>';
    }
    return html;
  }

  function renderIssue(issue, idx) {
    var kind = kindOf(issue);
    var parsed = parseBody(issue);
    var user = issue.user || {};
    var stateName = issue.state === 'closed' ? '已关闭' : '待处理';
    var isClosed = issue.state === 'closed';
    var key = 'issue-' + issue.id;
    var html = '<article class="fb-card' + (isClosed ? '' : ' is-issue') + '" data-fb-card="' + idx + '">';
    html += '<div class="fb-card__top">' +
      avatar(user) + '<span class="fb-user">' + esc(user.login || '访客') + '</span>' +
      (isMaintainer(issue) ? '<span class="fb-chip fb-chip--maintainer">维护者</span>' : '') +
      '<span class="fb-chip fb-chip--kind">' + esc(kind) + '</span>' +
      '<span class="fb-chip' + (isClosed ? ' fb-chip--closed' : '') + '">' + stateName + '</span>' +
      '<span class="fb-when">' + esc(fmtDate(issue.created_at, true)) + '</span></div>';
    html += '<a class="fb-title" href="' + esc(issue.html_url || ISSUES_PAGE) + '" target="_blank" rel="noopener noreferrer">' + esc(cleanTitle(issue)) + '</a>';
    if (parsed.name) html += '<div class="fb-when" style="margin-bottom:5px">称呼：' + esc(parsed.name) + '</div>';
    html += bodyHTML(parsed.content, 'fb-body', key);
    var comments = issue._comments || [];
    if (comments.length) {
      html += '<div class="fb-comments">';
      comments.slice(0, 6).forEach(function (c, ci) {
        var cu = c.user || {};
        html += '<div class="fb-comment">' + avatar(cu) + '<div class="fb-comment__body"><div class="fb-comment__meta"><span class="fb-user">' + esc(cu.login || '访客') + '</span>' +
          (isMaintainer(c) ? '<span class="fb-chip fb-chip--maintainer">维护者</span>' : '') +
          '<span class="fb-when">' + esc(fmtDate(c.created_at, true)) + '</span></div>' +
          bodyHTML(c.body || '', 'fb-body', key + '-c' + c.id) + '</div></div>';
      });
      if (comments.length > 6) html += '<div class="fb-hint">还有 ' + (comments.length - 6) + ' 条回复，请到 GitHub 查看完整讨论。</div>';
      html += '</div>';
    }
    html += '<div class="fb-card__foot"><span class="fb-hint">' + (issue.comments ? (issue.comments + ' 条回复') : '还没有回复') + '</span>' +
      '<a class="fb-link" href="' + esc(issue.html_url || ISSUES_PAGE) + '" target="_blank" rel="noopener noreferrer">在 GitHub 回复 / 查看 →</a></div>';
    html += '</article>';
    return html;
  }

  function renderList() {
    var el = $('fb-list'); if (!el) return;
    if (state.loading && !state.issues.length) {
      el.innerHTML = '<div class="fb-empty">正在读取反馈…</div>';
      return;
    }
    if (state.error && !state.issues.length) {
      el.innerHTML = '<div class="fb-error">暂时读不到反馈列表（' + esc(state.error) + '）。<br>可以直接到 <a href="' + ISSUES_PAGE + '" target="_blank" rel="noopener noreferrer">GitHub Issues</a> 查看与留言。</div>';
      return;
    }
    if (!state.issues.length) {
      el.innerHTML = '<div class="fb-empty">还没有留言。第一条反馈，就从您开始吧。<br>请在左侧填写并提交，或直接到 <a href="' + ISSUES_PAGE + '" target="_blank" rel="noopener noreferrer">GitHub Issues</a> 发言。</div>';
      return;
    }
    var html = state.issues.map(renderIssue).join('');
    if (state.error) html += '<div class="fb-error">刷新时遇到问题：' + esc(state.error) + '（以上为缓存内容）</div>';
    el.innerHTML = html;
  }
  function renderMeta() {
    var count = $('fb-count'), refresh = $('fb-refresh'), last = $('fb-last');
    if (count) count.textContent = state.issues.length ? (state.issues.length + ' 条留言') : '';
    if (refresh) { refresh.disabled = state.loading; refresh.textContent = state.loading ? '读取中…' : '刷新反馈'; }
    if (last) last.textContent = state.fetchedAt ? ('更新于 ' + fmtDate(new Date(state.fetchedAt).toISOString(), true)) : '';
  }
  function render() { renderMeta(); renderList(); }

  function fetchJson(url) {
    return fetch(url, { headers: { 'Accept': 'application/vnd.github+json' }, cache: 'no-store' }).then(function (r) {
      if (!r.ok) {
        var msg = 'HTTP ' + r.status;
        if (r.status === 403) msg = 'GitHub API 暂时限流（HTTP 403）';
        if (r.status === 404) msg = '反馈仓库暂时不可访问（HTTP 404）';
        throw new Error(msg);
      }
      return r.json();
    });
  }

  function loadFeedback(force) {
    if (state.loading) return;
    var cached = readCache();
    if (!force && cached && (!state.fetchedAt || Date.now() - cached.fetchedAt < CACHE_TTL)) {
      state.issues = cached.issues || []; state.fetchedAt = cached.fetchedAt || 0;
      render();
      if (Date.now() - state.fetchedAt < CACHE_TTL) return;
    }
    state.loading = true; state.error = '';
    if (cached && !state.issues.length) { state.issues = cached.issues || []; state.fetchedAt = cached.fetchedAt || 0; }
    render();
    fetchJson(API + '/issues?state=all&labels=feedback&per_page=20&sort=created&direction=desc&ts=' + Date.now())
      .then(function (issues) {
        issues = (Array.isArray(issues) ? issues : []).filter(function (x) { return !x.pull_request; }).slice(0, 12);
        return Promise.all(issues.map(function (it) {
          if (!it.comments) { it._comments = []; return it; }
          return fetchJson(it.comments_url + '?per_page=100')
            .then(function (cs) { it._comments = Array.isArray(cs) ? cs.filter(function (c) { return !c.pull_request; }) : []; })
            .catch(function () { it._comments = []; })
            .then(function () { return it; });
        }));
      })
      .then(function (issues) {
        state.issues = issues; state.fetchedAt = Date.now(); state.loading = false; state.error = '';
        writeCache(); render();
      })
      .catch(function (e) {
        state.loading = false; state.error = (e && e.message) ? e.message : '网络不可用';
        if (cached && !state.issues.length) state.issues = cached.issues || [];
        render();
      });
  }

  function openIssuePage(url) {
    try {
      var a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { /* 下面的可见链接兜底 */ }
  }

  function initForm() {
    var form = $('fb-form'); if (!form) return;
    var msg = $('fb-msg');
    function show(kind, html) { if (!msg) return; msg.className = 'fb-msg ' + (kind === 'err' ? 'is-err' : 'is-ok'); msg.innerHTML = html; }
    function hide() { if (msg) { msg.className = 'fb-msg'; msg.innerHTML = ''; } }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      hide();
      var name = String(($('fb-name') || {}).value || '').trim().slice(0, 40);
      var kind = String(($('fb-kind') || {}).value || '问题');
      var content = String(($('fb-content') || {}).value || '').trim();
      var contact = String(($('fb-contact') || {}).value || '').trim().slice(0, 120);
      if (content.length < 5) { show('err', '请至少写 5 个字，把问题或建议说清楚一点。'); try { $('fb-content').focus(); } catch (e2) { /* noop */ } return; }
      if (content.length > 1500) { content = content.slice(0, 1500); }
      var first = content.replace(/\s+/g, ' ').slice(0, 34);
      var title = '[' + kind + '] ' + first + (content.length > 34 ? '…' : '');
      var stamp = new Date();
      var stampText = stamp.getFullYear() + '-' + String(stamp.getMonth() + 1).padStart(2, '0') + '-' + String(stamp.getDate()).padStart(2, '0') + ' ' + String(stamp.getHours()).padStart(2, '0') + ':' + String(stamp.getMinutes()).padStart(2, '0');
      var md = '### 反馈类型\n' + kind + '\n\n### 反馈内容\n' + content + '\n\n### 称呼\n' + (name || '匿名') +
        '\n\n### 联系方式（可选，公开）\n' + (contact || '未填写') + '\n\n---\n来源：官网反馈区 · ' + stampText + '\n';
      var url = NEW_ISSUE + '?title=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(md) + '&labels=feedback';
      openIssuePage(url);
      show('ok', '已在新标签页打开 GitHub 发布页（标题和内容已帮您填好）。<br>请点页面底部的绿色 <b>Submit new issue</b> 完成发布；发布后回到本页点「刷新反馈」即可看到。<br>如果没有自动打开，<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">请点这里打开</a>。');
      try { $('fb-content').value = ''; } catch (e3) { /* noop */ }
    });
    if ($('fb-clear')) {
      $('fb-clear').addEventListener('click', function () {
        form.reset(); hide(); try { $('fb-name').focus(); } catch (e) { /* noop */ }
      });
    }
  }

  function init() {
    if (!$('feedback')) return;
    initForm();
    var list = $('fb-list');
    if (list) {
      list.addEventListener('click', function (e) {
        var t = e.target;
        var ex = t.closest ? t.closest('[data-fb-expand]') : null;
        if (ex) {
          var k = ex.getAttribute('data-fb-expand'); state.expanded[k] = !state.expanded[k]; renderList(); return;
        }
      });
    }
    if ($('fb-refresh')) $('fb-refresh').addEventListener('click', function () { loadFeedback(true); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.fetchedAt && Date.now() - state.fetchedAt > 15000) loadFeedback(true);
    });
    setInterval(function () { if (!document.hidden) loadFeedback(false); }, AUTO_REFRESH);
    loadFeedback(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
