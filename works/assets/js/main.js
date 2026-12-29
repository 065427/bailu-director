/* ==========================================================================
   065427 · 作品集 — main.js
   --------------------------------------------------------------------------
   Everything here is plain browser JavaScript. No build step, no framework.
   The gallery is generated from the files inside the GitHub repo folders:
     原画/   设定/   模型/
   Upload a file → the page finds it on its next load.

   File-name convention (optional, but recommended):
     2026-12-29-作品名.png   → displayed as 「作品名」, dated 2026.12.29
   Without a date the file name itself becomes the title and it sorts after
   dated works. See the README for the full upload guide.
   ========================================================================== */
(function () {
  "use strict";

  var CFG = window.WORKS_CONFIG || {};
  var CATS = Array.isArray(CFG.categories) ? CFG.categories : [];
  var CAT = new Map(CATS.map(function (c) { return [c.id, c]; }));
  var OWNER = CFG.owner || "065427";
  var REPO = CFG.repo || "bailu-director";
  var BRANCH = CFG.branch || "main";
  var API = "https://api.github.com/repos/" + encodeURIComponent(OWNER) + "/" + encodeURIComponent(REPO);
  var GITHUB_BASE = CFG.githubBase || ("https://github.com/" + OWNER + "/" + REPO);
  var CONTENT_BASE = CFG.contentBase || "../";
  var README_URL = GITHUB_BASE + "#作品上传说明";

  var IMAGE_EXT = new Set(["jpg", "jpeg", "png", "webp", "avif", "gif", "svg", "bmp"]);
  var VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v"]);
  var MODEL_EXT = new Set(["glb"]);
  var IGNORED_EXT = /\.(md|markdown|txt|json)$/i;
  var IGNORED_NAME = /^(readme|license|changelog|thumbs\.db|desktop\.ini)(\.|$)/i;
  var IGNORED_PATH = /(^|\/)(\.|~)/;

  var state = {
    works: [],
    latest: {},
    filter: "全部",
    visible: [],
    loaded: false,
    loading: false,
    error: null,
    lbList: [],
    lbIndex: -1,
    lbTrigger: null,
    lbToken: 0,
    mvPromise: null
  };

  var els = {};

  /* ---------------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }
  function $$(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function formatBytes(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n <= 0) return "";
    if (n < 1024) return n + " B";
    var units = ["KB", "MB", "GB"];
    var value = n / 1024;
    var index = 0;
    while (value >= 1024 && index < units.length - 1) { value /= 1024; index += 1; }
    var decimals = value >= 100 ? 0 : 1;
    return value.toFixed(decimals).replace(/\.0$/, "") + " " + units[index];
  }

  function extOf(name) {
    var m = /\.([^.]+)$/.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }

  function mediaKind(ext) {
    if (IMAGE_EXT.has(ext)) return "image";
    if (VIDEO_EXT.has(ext)) return "video";
    if (MODEL_EXT.has(ext)) return "model";
    return "file";
  }

  /* Paths are encoded segment-by-segment so Chinese folder / file names work. */
  function encodePath(path) {
    return String(path).split("/").filter(Boolean).map(encodeURIComponent).join("/");
  }

  function contentUrl(path) {
    try {
      return new URL(CONTENT_BASE + encodePath(path), document.baseURI).href;
    } catch (err) {
      return CONTENT_BASE + encodePath(path);
    }
  }

  function blobUrl(path) {
    return GITHUB_BASE + "/blob/" + encodeURIComponent(BRANCH) + "/" + encodePath(path);
  }

  function shanghaiParts(value) {
    var date;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      date = new Date(value + "T12:00:00+08:00");
    } else {
      date = value instanceof Date ? value : new Date(value);
    }
    if (!date || isNaN(date.getTime())) return null;
    try {
      var fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
      });
      var parts = fmt.formatToParts(date);
      var pick = function (type) {
        for (var i = 0; i < parts.length; i += 1) if (parts[i].type === type) return parts[i].value;
        return "";
      };
      var y = pick("year"), m = pick("month"), d = pick("day");
      if (!y || !m || !d) return null;
      return { y: y, m: m, d: d, ym: y + "." + m, label: y + "." + m + "." + d };
    } catch (err) {
      return null;
    }
  }

  function formatStamp(value) {
    var p = shanghaiParts(value);
    return p ? p.label : "—";
  }

  function isThisMonth(value) {
    var p = shanghaiParts(value), now = shanghaiParts(new Date());
    return !!(p && now && p.ym === now.ym);
  }

  function validDate(y, m, d) {
    var dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (dt.getUTCFullYear() !== Number(y) || dt.getUTCMonth() !== Number(m) - 1 || dt.getUTCDate() !== Number(d)) return null;
    return y + "-" + pad2(m) + "-" + pad2(d);
  }

  /* 2026-12-29-作品名 / 2026.12.29 作品名 / 2026年12月29日-作品名 / 2026-12-作品名 */
  function parseWorkName(name) {
    var stem = String(name || "").replace(/\.[^.]+$/, "").trim();
    var date = null;
    var kind = "day";
    var rest = "";
    var matched = false;
    var m;

    m = stem.match(/^(\d{4})[-._年](\d{1,2})[-._月](\d{1,2})日?[\s._-]*(.*)$/);
    if (m) {
      var full = validDate(m[1], m[2], m[3]);
      if (full) { date = full; rest = m[4] || ""; matched = true; }
    }

    if (!matched) {
      m = stem.match(/^(\d{4})(\d{2})(\d{2})[\s._-]*(.*)$/);
      if (m) {
        var compact = validDate(m[1], m[2], m[3]);
        if (compact) { date = compact; rest = m[4] || ""; matched = true; }
      }
    }

    if (!matched) {
      m = stem.match(/^(\d{4})[-._年](\d{1,2})月?[\s._-]*(.*)$/);
      if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
        date = m[1] + "-" + pad2(m[2]) + "-01";
        kind = "month";
        rest = m[3] || "";
        matched = true;
      }
    }

    function clean(value) {
      return String(value || "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
    }

    var title = matched ? clean(rest) : clean(stem);
    if (!title) title = matched ? "未命名作品" : (clean(stem) || "未命名作品");

    var dateLabel = "";
    if (date) dateLabel = kind === "month" ? date.slice(0, 7).replace("-", ".") : date.replace(/-/g, ".");

    return { title: title, date: date, dateLabel: dateLabel };
  }

  function sortWorks(works) {
    works.sort(function (a, b) {
      if (a.date && b.date && a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.date && !b.date) return -1;
      if (!a.date && b.date) return 1;
      var ai = CATS.findIndex(function (c) { return c.id === a.cat; });
      var bi = CATS.findIndex(function (c) { return c.id === b.cat; });
      if (ai !== bi) return ai - bi;
      return b.name.localeCompare(a.name, "zh-CN", { numeric: true, sensitivity: "base" });
    });
  }

  function collectWorks(tree) {
    var out = [];
    (tree || []).forEach(function (entry) {
      if (!entry || entry.type !== "blob" || typeof entry.path !== "string") return;
      var parts = entry.path.split("/").filter(Boolean);
      if (parts.length < 2) return;
      var catId = parts[0];
      var catCfg = CAT.get(catId);
      if (!catCfg) return;

      var rel = parts.slice(1);
      var fileName = rel[rel.length - 1];
      if (!fileName) return;
      if (rel.some(function (part) { return part.charAt(0) === "." || IGNORED_PATH.test(part); })) return;
      if (IGNORED_NAME.test(fileName) || IGNORED_EXT.test(fileName)) return;

      var ext = extOf(fileName);
      var type = mediaKind(ext);
      var parsed = parseWorkName(fileName);

      out.push({
        id: entry.path,
        path: entry.path,
        cat: catId,
        catCfg: catCfg,
        name: fileName,
        ext: ext,
        type: type,
        size: Number(entry.size) || 0,
        title: parsed.title,
        date: parsed.date,
        dateLabel: parsed.dateLabel,
        url: contentUrl(entry.path),
        blobUrl: blobUrl(entry.path)
      });
    });
    return out;
  }

  function latestWorkDateISO(items) {
    var newest = null;
    items.forEach(function (w) { if (w.date && (!newest || w.date > newest)) newest = w.date; });
    if (!newest) return null;
    var d = new Date(newest + "T12:00:00+08:00");
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  function fetchJSON(url) {
    return fetch(url, {
      headers: {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      cache: "no-store"
    }).then(function (res) {
      if (!res.ok) {
        var err = new Error("GitHub API " + res.status);
        err.status = res.status;
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (body && body.message) err.message = err.message + " · " + body.message;
          throw err;
        });
      }
      return res.json();
    });
  }

  function maxLatestISO() {
    var best = null;
    CATS.forEach(function (c) {
      var iso = state.latest[c.id];
      if (!iso) return;
      var t = Date.parse(iso);
      if (isNaN(t)) return;
      if (!best || t > Date.parse(best)) best = iso;
    });
    return best;
  }

  /* --------------------------------------------------------------- UI copy */

  var ICON = {
    arrowRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
    arrowUpRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12Z" fill="currentColor"/></svg>',
    cube: '<svg viewBox="0 0 200 200" fill="none" aria-hidden="true"><circle cx="100" cy="96" r="76" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="2 7"/><path d="M100 22 170 58v76l-70 36-70-36V58Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M100 22v74L30 58m70 38 70-38m-70 38v74" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" opacity=".8"/><path d="M100 96 30 58v76l70 36V96Z" fill="currentColor" fill-opacity=".055"/><path d="M100 96 170 58v76l-70 36V96Z" fill="#c14028" fill-opacity=".3"/><circle cx="100" cy="96" r="3.1" fill="#ed8b72"/><circle cx="170" cy="58" r="2.1" fill="currentColor" opacity=".7"/><circle cx="30" cy="58" r="2.1" fill="currentColor" opacity=".45"/><circle cx="100" cy="170" r="2.1" fill="currentColor" opacity=".45"/></svg>'
  };

  function skeletonHTML() {
    return '<div class="gallery-skeleton" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>';
  }

  function errorHTML() {
    return '<div class="empty empty--error" role="alert">' +
      '<p class="empty-kicker">OFFLINE · 读取失败</p>' +
      '<h3 class="empty-title">作品档案，<br>暂时没能取回来<span class="red">。</span></h3>' +
      '<p class="empty-desc">可能是 GitHub API 刚好繁忙，或访客额度暂时用完了。稍等片刻再试一次；作品本身仍可在仓库的「原画 / 设定 / 模型」文件夹中查看。</p>' +
      '<div class="empty-actions">' +
        '<button type="button" class="btn-line" id="archive-retry">重新读取 <span aria-hidden="true">↻</span></button>' +
        '<a class="link-arrow" href="' + escapeHTML(GITHUB_BASE) + '" target="_blank" rel="noopener">去 GitHub 查看 <span aria-hidden="true">↗</span></a>' +
      '</div>' +
    '</div>';
  }

  function emptyHTML() {
    var cat = state.filter !== "全部" ? CAT.get(state.filter) : null;
    var total = state.works.length;

    if (cat && total > 0) {
      return '<div class="empty empty--single">' +
        '<p class="empty-kicker">AWAITING WORKS · ' + escapeHTML(cat.en) + '</p>' +
        '<h3 class="empty-title">「' + escapeHTML(cat.id) + '」这一格，<br>还空着<span class="red">。</span></h3>' +
        '<p class="empty-desc">' + escapeHTML(cat.empty || "作品还在路上。") + '</p>' +
        '<div class="empty-actions"><button type="button" class="btn-line" data-empty-all>先看看全部作品 <span aria-hidden="true">→</span></button></div>' +
      '</div>';
    }

    var frames = CATS.map(function (c) {
      return '<div class="empty-frame' + (state.filter === c.id ? " is-current" : "") + '">' +
        '<span class="ef-top"><span>NO. ' + escapeHTML(c.no || "") + '</span><span>' + escapeHTML(c.short || "") + '</span></span>' +
        '<span class="ef-char" aria-hidden="true">' + escapeHTML(String(c.id).slice(0, 1)) + '</span>' +
        '<span class="ef-inner"><span class="ef-en">' + escapeHTML(c.en || "") + '</span><span class="ef-note">' + (c.monthly ? "每月更新" : "即将入档") + '</span></span>' +
      '</div>';
    }).join("");

    return '<div class="empty empty--all">' +
      '<p class="empty-kicker">STUDIO IN PROGRESS · 布展中</p>' +
      '<h3 class="empty-title">展厅正在布展<span class="red">。</span></h3>' +
      '<p class="empty-desc">首批作品正在整理中。它们会被分放在三个抽屉里——</p>' +
      '<div class="empty-frames">' + frames + '</div>' +
      '<p class="empty-foot">作品上传到 GitHub 仓库的对应文件夹后，会自动出现在这里。<a href="' + escapeHTML(README_URL) + '" target="_blank" rel="noopener">查看上传说明 <span aria-hidden="true">↗</span></a></p>' +
    '</div>';
  }

  function modelPosterHTML() {
    return '<span class="work-model-poster" aria-hidden="true">' + ICON.cube + '<em>3D / GLB</em><small>点击进入 · 可旋转查看</small></span>';
  }

  function filePosterHTML(w) {
    return '<span class="work-file-poster" aria-hidden="true"><span class="ext">' + escapeHTML(w.ext || "file") + '</span><small>文件 · 点击查看</small></span>';
  }

  function cardHTML(w, index) {
    var media = "";
    if (w.type === "image") {
      media = '<img src="' + escapeHTML(w.url) + '" alt="' + escapeHTML(w.title + " · " + w.cat) + '" loading="lazy" decoding="async" draggable="false">';
    } else if (w.type === "video") {
      media = '<video src="' + escapeHTML(w.url + "#t=0.1") + '" muted loop playsinline preload="metadata" aria-hidden="true" tabindex="-1"></video>' +
        '<span class="work-play" aria-hidden="true">' + ICON.play + '</span>';
    } else if (w.type === "model") {
      media = modelPosterHTML();
    } else {
      media = filePosterHTML(w);
    }

    var viewLabel = w.type === "model" ? "旋转查看" : (w.type === "file" ? "查看文件" : "查看作品");
    var dateHTML = w.dateLabel ? '<span class="work-dot" aria-hidden="true">·</span><span class="work-date">' + escapeHTML(w.dateLabel) + '</span>' : "";

    return '<article class="work-card" style="--i:' + Math.min(index, 14) + '">' +
      '<button class="work-btn" type="button" data-work-id="' + escapeHTML(w.id) + '" aria-label="' + escapeHTML("查看作品：" + w.title + "（" + w.cat + "）") + '">' +
        '<span class="work-media work-media--' + w.type + '">' +
          media +
          '<span class="work-flag">' + escapeHTML(w.cat) + '</span>' +
          '<span class="work-view">' + viewLabel + ' ' + ICON.arrowUpRight + '</span>' +
        '</span>' +
        '<span class="work-info">' +
          '<span class="work-topline">' +
            '<span class="work-no">N° ' + pad2(index + 1) + '</span>' +
            '<span class="work-dot" aria-hidden="true">/</span>' +
            '<span class="work-cat">' + escapeHTML(w.catCfg.en || w.cat) + '</span>' +
            dateHTML +
          '</span>' +
          '<span class="work-title">' + escapeHTML(w.title) + '</span>' +
          '<span class="work-file">' + escapeHTML(w.name) + (w.size ? " · " + escapeHTML(formatBytes(w.size)) : "") + '</span>' +
        '</span>' +
      '</button>' +
    '</article>';
  }

  /* ------------------------------------------------------ status / metadata */

  function updateFilterButtons() {
    $$(".filter").forEach(function (btn) {
      var on = btn.getAttribute("data-filter") === state.filter;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function updateCounts() {
    if (state.error) {
      $$("[data-count]").forEach(function (el) { el.textContent = "—"; });
      $$("[data-filter-count]").forEach(function (el) { el.textContent = "—"; });
      return;
    }
    var counts = {};
    CATS.forEach(function (c) { counts[c.id] = 0; });
    state.works.forEach(function (w) { counts[w.cat] = (counts[w.cat] || 0) + 1; });

    $$("[data-count]").forEach(function (el) {
      el.textContent = pad2(counts[el.getAttribute("data-count")] || 0);
    });
    $$("[data-filter-count]").forEach(function (el) {
      var f = el.getAttribute("data-filter-count");
      el.textContent = f === "全部" ? String(state.works.length) : String(counts[f] || 0);
    });
  }

  function updateChapterUpdates() {
    $$("[data-updated]").forEach(function (el) {
      var id = el.getAttribute("data-updated");
      var cat = CAT.get(id);
      var items = state.works.filter(function (w) { return w.cat === id; });

      if (state.error) { el.textContent = "暂时未知"; return; }
      if (!items.length) { el.textContent = cat && cat.monthly ? "等待首期" : "等待首件"; return; }

      var iso = state.latest[id];
      if (!iso) { el.textContent = cat && cat.monthly ? "每月更新" : "持续更新中"; return; }

      var label = formatStamp(iso);
      if (cat && cat.monthly) {
        el.textContent = (isThisMonth(iso) ? "本月已更新" : "本月待更新") + " · 最近 " + label;
      } else {
        el.textContent = "最近更新 " + label;
      }
    });
  }

  function updateArchiveTexts() {
    if (state.error) return;
    var count = state.works.length;

    if (state.filter === "全部") {
      state.visible = state.works.slice();
      els.desc.textContent = CFG.allDescription || "原画、设定与模型，都收在这里。";
      els.issue.hidden = true;
      var isoAll = maxLatestISO();
      els.meta.textContent = count === 0
        ? "共 0 件 · 等待第一件作品入档"
        : "共 " + count + " 件 · 最近入档 " + formatStamp(isoAll);
      return;
    }

    var cat = CAT.get(state.filter);
    if (!cat) return;
    var items = state.works.filter(function (w) { return w.cat === cat.id; });
    state.visible = items;
    els.desc.textContent = cat.description || "";

    var iso = state.latest[cat.id];
    els.meta.textContent = cat.id + " · 共 " + items.length + " 件" + (items.length && iso ? " · 最近入档 " + formatStamp(iso) : "");

    if (cat.monthly) {
      var now = shanghaiParts(new Date());
      var statusText;
      if (!items.length) statusText = "首期准备中";
      else if (iso) statusText = isThisMonth(iso) ? "本月已更新" : "本月待更新";
      else statusText = "每月更新";
      els.issueText.textContent = "MONTHLY ISSUE · " + (now ? now.ym : "") + " · " + statusText;
      els.issue.hidden = false;
    } else {
      els.issue.hidden = true;
    }
  }

  /* ------------------------------------------------------------- render */

  function renderGallery() {
    if (state.error) { renderErrorState(); return; }

    var visible = state.filter === "全部"
      ? state.works.slice()
      : state.works.filter(function (w) { return w.cat === state.filter; });
    state.visible = visible;

    els.gallery.classList.remove("is-loading", "is-empty");
    els.gallery.setAttribute("aria-busy", "false");

    if (!visible.length) {
      els.gallery.classList.add("is-empty");
      els.gallery.innerHTML = emptyHTML();
    } else {
      els.gallery.innerHTML = visible.map(function (w, i) { return cardHTML(w, i); }).join("");
    }
    updateArchiveTexts();
  }

  function renderErrorState() {
    state.visible = [];
    updateCounts();
    updateChapterUpdates();

    els.gallery.classList.remove("is-loading");
    els.gallery.classList.add("is-empty");
    els.gallery.setAttribute("aria-busy", "false");
    els.gallery.innerHTML = errorHTML();

    els.meta.textContent = "读取失败 · 可以重新读取";
    els.desc.textContent = CFG.allDescription || "原画、设定与模型，都收在这里。";
    els.issue.hidden = true;
  }

  function setFilter(name, options) {
    if (name !== "全部" && !CAT.has(name)) return;
    state.filter = name;
    updateFilterButtons();

    if (state.loaded && !state.loading) {
      if (state.error) renderErrorState();
      else renderGallery();
    }

    if (!options || options.syncUrl !== false) {
      try {
        var url = new URL(location.href);
        url.searchParams.delete("filter");
        if (name === "全部") {
          url.searchParams.delete("cat");
        } else {
          var currentCat = CAT.get(name);
          url.searchParams.set("cat", (currentCat && currentCat.slug) || name);
        }
        history.replaceState(null, "", url);
      } catch (err) {
        if (window.console && console.error) console.error("[WORKS] filter URL sync failed:", err);
      }
    }
  }

  /* --------------------------------------------------------------- loader */

  function loadArchive() {
    if (state.loading) return;
    state.loading = true;
    state.error = null;
    state.loaded = false;

    els.gallery.className = "gallery is-loading";
    els.gallery.setAttribute("aria-busy", "true");
    els.gallery.innerHTML = skeletonHTML();
    els.meta.textContent = "正在读取作品…";
    els.desc.textContent = CFG.allDescription || "原画、设定与模型，都收在这里。";
    els.issue.hidden = true;

    var fixture = window.__WORKS_FIXTURE__;
    var treePromise;
    var fixtureCommits = {};

    if (fixture && Array.isArray(fixture.tree)) {
      fixtureCommits = fixture.commits || {};
      treePromise = Promise.resolve(fixture.tree);
    } else {
      treePromise = fetchJSON(API + "/git/trees/" + encodeURIComponent(BRANCH) + "?recursive=1")
        .then(function (data) { return Array.isArray(data.tree) ? data.tree : []; });
    }

    treePromise.then(function (tree) {
      var works = collectWorks(tree);
      sortWorks(works);
      state.works = works;

      var latest = {};
      var jobs = CATS.map(function (cat) {
        var items = works.filter(function (w) { return w.cat === cat.id; });
        if (!items.length) { latest[cat.id] = null; return Promise.resolve(); }

        if (fixture && Array.isArray(fixture.tree)) {
          latest[cat.id] = fixtureCommits[cat.id] || latestWorkDateISO(items);
          return Promise.resolve();
        }

        return fetchJSON(API + "/commits?path=" + encodeURIComponent(cat.id) + "&sha=" + encodeURIComponent(BRANCH) + "&per_page=1")
          .then(function (commits) {
            var c = Array.isArray(commits) && commits[0];
            var date = c && c.commit ? (c.commit.committer && c.commit.committer.date) || (c.commit.author && c.commit.author.date) : null;
            latest[cat.id] = date || latestWorkDateISO(items);
          })
          .catch(function () { latest[cat.id] = latestWorkDateISO(items); });
      });

      return Promise.all(jobs).then(function () {
        state.latest = latest;
        state.loaded = true;
        updateCounts();
        updateChapterUpdates();
        renderGallery();
      });
    }).catch(function (err) {
      if (window.console && console.error) console.error("[WORKS] load failed:", err);
      state.error = err || new Error("load failed");
      state.loaded = true;
      state.works = [];
      state.latest = {};
      renderErrorState();
    }).then(function () {
      state.loading = false;
    });
  }

  /* ------------------------------------------------------------- reveal */

  function initReveal() {
    var items = $$("[data-reveal]");
    if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-in"); });
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -6% 0px" });
    items.forEach(function (el) { observer.observe(el); });
  }

  /* ------------------------------------------------------------- lightbox */

  function lbErrorHTML(w, message) {
    return '<div class="lb-error-msg" role="status"><span>' + escapeHTML(message) + '</span>' +
      '<a href="' + escapeHTML(w.blobUrl) + '" target="_blank" rel="noopener">在 GitHub 查看原文件 ↗</a></div>';
  }

  function ensureModelViewer() {
    if (window.customElements && window.customElements.get("model-viewer")) return Promise.resolve();
    if (state.mvPromise) return state.mvPromise;

    state.mvPromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.type = "module";
      script.src = CFG.modelViewerUrl || "assets/vendor/model-viewer.min.js";
      script.onload = function () {
        if (window.customElements && window.customElements.whenDefined) {
          window.customElements.whenDefined("model-viewer").then(resolve, reject);
        } else {
          resolve();
        }
      };
      script.onerror = function () {
        state.mvPromise = null;
        if (script.parentNode) script.parentNode.removeChild(script);
        reject(new Error("model-viewer failed to load"));
      };
      document.head.appendChild(script);
    });
    return state.mvPromise;
  }

  function stageLoading(text) {
    els.lbStage.innerHTML = '<div class="lb-loading">' + escapeHTML(text) + '</div>';
  }

  function renderLightbox() {
    var w = state.lbList[state.lbIndex];
    if (!w) return;
    var token = ++state.lbToken;
    var total = state.lbList.length;

    els.lbCat.textContent = w.cat + " · " + (w.catCfg.en || "");
    els.lbCount.textContent = pad2(state.lbIndex + 1) + " / " + pad2(total);
    els.lbTitle.textContent = w.title;
    els.lbMeta.textContent = [w.name, formatBytes(w.size), w.dateLabel, w.type === "model" ? "拖动旋转查看" : ""].filter(Boolean).join(" · ");
    els.lbSource.href = w.blobUrl;
    els.lbSource.innerHTML = (w.type === "file" ? "在 GitHub 下载原文件" : "在 GitHub 查看原文件") + ' <span aria-hidden="true">↗</span>';
    els.lbPrev.hidden = total < 2;
    els.lbNext.hidden = total < 2;

    var stage = els.lbStage;
    stage.className = "lb-stage lb-stage--" + w.type;
    stage.innerHTML = "";

    if (w.type === "image") {
      stageLoading("正在载入作品…");
      var img = new Image();
      img.alt = w.title + " · " + w.cat;
      img.decoding = "async";
      img.addEventListener("load", function () {
        if (token !== state.lbToken) return;
        stage.innerHTML = "";
        stage.appendChild(img);
      });
      img.addEventListener("error", function () {
        if (token !== state.lbToken) return;
        stage.innerHTML = lbErrorHTML(w, "图片没能载入。可以前往 GitHub 查看原文件。");
      });
      img.src = w.url;
      return;
    }

    if (w.type === "video") {
      var video = document.createElement("video");
      video.controls = true;
      video.autoplay = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.src = w.url;
      video.setAttribute("playsinline", "");
      video.addEventListener("error", function () {
        if (token !== state.lbToken) return;
        stage.innerHTML = lbErrorHTML(w, "浏览器无法播放这个视频格式。可以前往 GitHub 查看或下载原文件。");
      });
      stage.appendChild(video);
      var playAttempt = video.play();
      if (playAttempt && typeof playAttempt.catch === "function") playAttempt.catch(function () { /* autoplay may be blocked; controls remain */ });
      return;
    }

    if (w.type === "model") {
      stageLoading("正在载入 3D 预览…");
      ensureModelViewer().then(function () {
        if (token !== state.lbToken) return;
        var viewer = document.createElement("model-viewer");
        viewer.setAttribute("src", w.url);
        viewer.setAttribute("alt", w.title + " · 3D 模型");
        viewer.setAttribute("camera-controls", "");
        viewer.setAttribute("auto-rotate", "");
        viewer.setAttribute("auto-rotate-delay", "1800");
        viewer.setAttribute("rotation-per-second", "18deg");
        viewer.setAttribute("shadow-intensity", "0.8");
        viewer.setAttribute("shadow-softness", "0.85");
        viewer.setAttribute("exposure", "1.05");
        viewer.setAttribute("environment-image", "neutral");
        viewer.setAttribute("interaction-prompt", "none");
        viewer.setAttribute("touch-action", "pan-y");
        viewer.setAttribute("camera-orbit", "35deg 68deg 112%");
        viewer.setAttribute("min-camera-orbit", "auto auto 45%");
        viewer.setAttribute("max-camera-orbit", "auto auto 260%");
        viewer.setAttribute("field-of-view", "32deg");
        viewer.addEventListener("load", function () {
          if (token !== state.lbToken) return;
          if (stage.firstChild && stage.firstChild.classList && stage.firstChild.classList.contains("lb-loading")) stage.innerHTML = "";
          if (!viewer.parentNode) stage.appendChild(viewer);
        });
        viewer.addEventListener("error", function () {
          if (token !== state.lbToken) return;
          stage.innerHTML = lbErrorHTML(w, "3D 预览没能载入。可以前往 GitHub 查看或下载原文件。");
        });
        stage.appendChild(viewer);
      }).catch(function () {
        if (token !== state.lbToken) return;
        stage.innerHTML = lbErrorHTML(w, "3D 预览组件没有加载成功。可以前往 GitHub 查看或下载原文件。");
      });
      return;
    }

    stage.innerHTML = '<div class="lb-file">' +
      '<span class="lb-file-ext">' + escapeHTML(w.ext || "file") + '</span>' +
      '<span class="lb-file-name">' + escapeHTML(w.name) + '</span>' +
      '<p class="lb-file-note">这种格式不支持网页内直接预览。<br>可以前往 GitHub 下载原文件。</p>' +
      '<a class="link-arrow" href="' + escapeHTML(w.blobUrl) + '" target="_blank" rel="noopener">在 GitHub 打开原文件 <span aria-hidden="true">↗</span></a>' +
    '</div>';
  }

  function openLightbox(id, trigger) {
    var list = state.visible.length ? state.visible : state.works;
    var index = -1;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) { index = i; break; }
    }
    if (index < 0) return;

    state.lbList = list;
    state.lbIndex = index;
    state.lbTrigger = trigger || document.activeElement;
    document.documentElement.classList.add("lb-open");
    renderLightbox();
    if (typeof els.lightbox.showModal === "function") {
      if (!els.lightbox.open) els.lightbox.showModal();
    } else {
      els.lightbox.setAttribute("open", "");
    }
  }

  function closeLightbox() {
    if (els.lightbox.open) els.lightbox.close();
    else {
      els.lightbox.removeAttribute("open");
      handleLightboxClosed();
    }
  }

  function handleLightboxClosed() {
    state.lbToken += 1;
    state.lbList = [];
    state.lbIndex = -1;
    els.lbStage.className = "lb-stage";
    els.lbStage.innerHTML = "";
    document.documentElement.classList.remove("lb-open");
    var trigger = state.lbTrigger;
    state.lbTrigger = null;
    if (trigger && trigger.isConnected && typeof trigger.focus === "function") {
      try { trigger.focus({ preventScroll: true }); } catch (err) { trigger.focus(); }
    }
  }

  function stepLightbox(delta) {
    if (state.lbList.length < 2) return;
    state.lbIndex = (state.lbIndex + delta + state.lbList.length) % state.lbList.length;
    renderLightbox();
  }

  function initLightbox() {
    els.lbClose.addEventListener("click", closeLightbox);
    els.lbPrev.addEventListener("click", function () { stepLightbox(-1); });
    els.lbNext.addEventListener("click", function () { stepLightbox(1); });
    els.lightbox.addEventListener("click", function (event) {
      if (event.target === els.lightbox) closeLightbox();
    });
    els.lightbox.addEventListener("close", handleLightboxClosed);
    els.lightbox.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      var target = event.target;
      if (target && target.closest && target.closest("video, model-viewer, input, textarea")) return;
      event.preventDefault();
      stepLightbox(event.key === "ArrowRight" ? 1 : -1);
    });
  }

  /* ---------------------------------------------------------------- events */

  function initEvents() {
    document.addEventListener("click", function (event) {
      var target = event.target;
      if (!target || !target.closest) return;

      var filterLink = target.closest("[data-filter-link]");
      if (filterLink) {
        event.preventDefault();
        var filterName = filterLink.getAttribute("data-filter-link");
        setFilter(filterName);
        var archive = $("archive");
        if (archive) {
          archive.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
          try { archive.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
        }
        return;
      }

      var emptyAll = target.closest("[data-empty-all]");
      if (emptyAll) {
        setFilter("全部");
        var allBtn = document.querySelector('.filter[data-filter="全部"]');
        if (allBtn) allBtn.focus();
        return;
      }

      var filterBtn = target.closest(".filter[data-filter]");
      if (filterBtn) {
        setFilter(filterBtn.getAttribute("data-filter"));
        return;
      }

      if (target.closest("#archive-retry")) {
        loadArchive();
        return;
      }

      var workBtn = target.closest(".work-btn[data-work-id]");
      if (workBtn && els.gallery.contains(workBtn)) {
        openLightbox(workBtn.getAttribute("data-work-id"), workBtn);
      }
    });

    /* images / videos inside the gallery tell us when they are ready */
    els.gallery.addEventListener("load", function (event) {
      var el = event.target;
      if (!el || !el.closest) return;
      var media = el.closest(".work-media");
      if (!media) return;
      if (el.tagName === "IMG" || el.tagName === "VIDEO") media.classList.add("is-loaded");
      if (el.tagName === "IMG") media.classList.remove("is-error");
    }, true);

    els.gallery.addEventListener("loadeddata", function (event) {
      var el = event.target;
      if (!el || !el.closest) return;
      if (el.tagName === "VIDEO") {
        var media = el.closest(".work-media");
        if (media) media.classList.add("is-loaded");
      }
    }, true);

    els.gallery.addEventListener("error", function (event) {
      var el = event.target;
      if (!el || !el.closest) return;
      if (el.tagName !== "IMG" && el.tagName !== "VIDEO") return;
      var media = el.closest(".work-media");
      if (!media) return;
      media.classList.add("is-error");
      media.classList.remove("is-loaded");
      media.setAttribute("data-error", el.tagName === "VIDEO" ? "视频未能载入，可在 GitHub 查看原文件" : "图片未能载入，可在 GitHub 查看原文件");
    }, true);

    /* video cards preview on hover (desktop / pointer devices only) */
    els.gallery.addEventListener("pointerover", function (event) {
      if (event.pointerType === "touch") return;
      var btn = event.target && event.target.closest ? event.target.closest(".work-btn") : null;
      if (!btn) return;
      var video = btn.querySelector("video");
      if (!video || video.error) return;
      try {
        video.muted = true;
        var p = video.play();
        if (p && typeof p.catch === "function") p.catch(function () {});
      } catch (err) { /* ignore */ }
    });

    els.gallery.addEventListener("pointerout", function (event) {
      var btn = event.target && event.target.closest ? event.target.closest(".work-btn") : null;
      if (!btn) return;
      if (event.relatedTarget && btn.contains(event.relatedTarget)) return;
      var video = btn.querySelector("video");
      if (!video) return;
      try { video.pause(); video.currentTime = 0.05; } catch (err) { /* ignore */ }
    });

    /* topbar gets a little stronger once the page has moved */
    var topbar = $("topbar");
    if (topbar) {
      var updateBar = function () { topbar.classList.toggle("is-scrolled", window.scrollY > 16); };
      window.addEventListener("scroll", updateBar, { passive: true });
      updateBar();
    }
  }

  /* ------------------------------------------------------------------ init */

  function init() {
    els = {
      topbar: $("topbar"),
      gallery: $("gallery"),
      archive: $("archive"),
      meta: $("archive-meta"),
      desc: $("archive-desc"),
      issue: $("issue-line"),
      issueText: $("issue-text"),
      lightbox: $("lightbox"),
      lbStage: $("lb-stage"),
      lbCat: $("lb-cat"),
      lbCount: $("lb-count"),
      lbTitle: $("lightbox-title"),
      lbMeta: $("lb-meta"),
      lbSource: $("lb-source"),
      lbClose: $("lb-close"),
      lbPrev: $("lb-prev"),
      lbNext: $("lb-next")
    };

    var year = $("year");
    if (year) year.textContent = String((shanghaiParts(new Date()) || {}).y || new Date().getFullYear());

    var initialFilter = null;
    try {
      var params = new URLSearchParams(location.search);
      var wantedSlug = params.get("cat");
      var wantedName = params.get("filter");
      if (wantedSlug) {
        CATS.forEach(function (c) { if (c.slug === wantedSlug) initialFilter = c.id; });
      }
      if (!initialFilter && wantedName && CAT.has(wantedName)) initialFilter = wantedName;
    } catch (err) { /* ignore */ }
    if (initialFilter) state.filter = initialFilter;

    updateFilterButtons();
    initReveal();
    initLightbox();
    initEvents();
    loadArchive();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
