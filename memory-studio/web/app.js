(() => {
  'use strict';

  const TOKEN = window.__APP_TOKEN__ || '';
  const BOOT = window.__APP_BOOT__ || {};
  const STATUS_LABEL = { completed: '已完成', active: '进行中', paused: '已暂停' };
  const STATUS_HINT = { completed: '功能与结果已验证', active: '已形成阶段交付，尚未收尾', paused: '暂缓，保留上下文' };
  const PREF_STRENGTH_LABEL = { must: '硬约束', prefer: '默认倾向' };
  const PREF_SCOPE_LABEL = { global: '全局', domain: '领域', project: '项目' };
  const PREF_SOURCE_LABEL = { user: '用户添加', agent: 'Agent 记录', import: '导入' };
  const PREF_CATEGORY_PRESETS = ['沟通与表达', '审美与设计', '技术与工具', '工作方式', '质量与验证', '边界与隐私', '其他'];
  const DSH_EVENT_LABEL = {
    'turn-start': '轮次', 'turn-end': '结束', user: '用户', assistant: '助手', tool: '工具',
    'tool-result': '返回', command: '指令', 'command-result': '指令', error: '错误', status: '状态',
  };
  const AGENT_PHASE_LABEL = {
    planning: '规划', researching: '调研', implementing: '实现', testing: '验证',
    waiting: '等待', blocked: '阻塞', done: '完成',
  };
  const LEADER_ZOOM_MIN = 0.6;
  const LEADER_ZOOM_MAX = 2.4;
  const LEADER_ZOOM_STEP = 0.15;
  const LEADER_ZOOM_WHEEL_RATE = 0.0014;

  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.3-3.3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
    database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/><path d="M4 11.5v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/>',
    book: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H20v15.5H6.5A2.5 2.5 0 0 0 4 22V6.5Z"/><path d="M4 6.5v13"/><path d="M8 8.5h7"/><path d="M8 12.5h5"/>',
    sparkles: '<path d="m12 3 2.3 5.3L20 10.5l-5.7 2.2L12 18l-2.3-5.3L4 10.5l5.7-2.2L12 3Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    tag: '<path d="M20.6 13.4 11 3.8H3.8V11l9.6 9.6a2 2 0 0 0 2.8 0l4.4-4.4a2 2 0 0 0 0-2.8Z"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
    chevronRight: '<path d="m9 5 7 7-7 7"/>',
    alert: '<path d="M12 3 2.8 19a1.5 1.5 0 0 0 1.3 2.2h15.8a1.5 1.5 0 0 0 1.3-2.2L12 3Z"/><path d="M12 9v5"/><circle cx="12" cy="17.3" r=".8" fill="currentColor" stroke="none"/>',
    check: '<path d="m4.5 12.5 5 5 10-11"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3 7.8 7.5 9.5 4.5-1.7 7.5-5 7.5-9.5V6L12 3Z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
    lightbulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M8.2 15.2A6.5 6.5 0 1 1 15.8 15.2c-.8.6-1.3 1.3-1.3 2.3h-5c0-1-.5-1.7-1.3-2.3Z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    code: '<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m13.5 5-3 14"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.6" r=".9" fill="currentColor" stroke="none"/>',
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
    trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7Z"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
  };

  function icon(name, size = 18, stroke = 1.8) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  const state = {
    view: 'dashboard',
    stats: null,
    techStack: null,
    projects: [],
    projectTotal: 0,
    skills: [],
    preferences: [],
    selectedProjectId: null,
    selectedProject: null,
    projectQuery: '',
    projectStatus: '',
    projectDomain: '',
    projectSkill: '',
    projectSort: 'updated',
    techFilter: '',
    techLevel: '',
    techSort: 'score',
    prefQuery: '',
    prefCategory: '',
    prefScope: '',
    prefStrength: '',
    prefStatus: '',
    initialLoading: true,
    error: null,
    detailLoading: false,
    dshState: null,
    dshLastError: null,
    dshRefreshing: false,
    dshSelectedSessionId: null,
    dshPendingSessionId: null,
    dshActionPending: false,
    dshDraft: '',
    dshMode: 'queue',
    dshFeedback: null,
    leader: null,
    leaderRefreshing: false,
    leaderZoom: { scale: 1, x: 0, y: 0 },
    leaderPan: null,
    leaderSkillPending: false,
    leaderSkillFeedback: null,
    leaderDraft: '',
    leaderSending: false,
    leaderSendFeedback: null,
    questionSendingId: null,
    dshConversation: null,
    dshConversationLoading: false,
    dshConversationSeq: 0,
  };
  let searchTimer = null;
  let techSearchTimer = null;
  let prefSearchTimer = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso);
    return date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function fmtBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / 1024 / 1024).toFixed(2)} MB`;
  }

  function statusBadge(status) {
    return `<span class="badge badge-${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;
  }

  function truncateMiddle(text, max = 56) {
    const value = String(text ?? '');
    if (value.length <= max) return value;
    const head = Math.ceil((max - 1) * 0.55);
    const tail = Math.floor((max - 1) * 0.45);
    return `${value.slice(0, head)}…${value.slice(-tail)}`;
  }

  function clipText(text, max = 80) {
    const value = String(text ?? '').replace(/\s+/g, ' ').trim();
    return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
  }

  async function api(path, options = {}) {
    const opts = { ...options, headers: { ...(options.headers || {}), 'X-App-Token': TOKEN } };
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    let response;
    try {
      response = await fetch(path, opts);
    } catch (error) {
      throw new Error(`无法连接本地服务：${error.message}`);
    }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (!response.ok) throw new Error(data?.error || `请求失败（HTTP ${response.status}）`);
    return data;
  }

  function toast(message, type = 'success') {
    const root = $('#toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const glyph = type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check';
    el.innerHTML = `<span class="toast-icon">${icon(glyph, 13, 2.2)}</span><span>${esc(message)}</span>`;
    root.appendChild(el);
    const timer = setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 230);
    }, type === 'error' ? 5200 : 3600);
    el.addEventListener('click', () => { clearTimeout(timer); el.remove(); });
  }

  /* ---------------- Markdown ---------------- */

  function inlineFormat(text) {
    return text
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }

  function renderMarkdown(source) {
    let text = String(source || '').replace(/\r\n/g, '\n');
    if (!text.trim()) return '<p style="color:var(--muted)">暂无内容。</p>';
    const blocks = [];
    const inlineCodes = [];
    text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_match, _lang, code) => {
      const index = blocks.length;
      blocks.push(`<pre><code>${esc(code.replace(/\n$/, ''))}</code></pre>`);
      return `\u0000CODE${index}\u0000`;
    });
    text = text.replace(/`([^`\n]+)`/g, (_match, code) => {
      const index = inlineCodes.length;
      inlineCodes.push(`<code>${esc(code)}</code>`);
      return `\u0000IC${index}\u0000`;
    });
    const lines = esc(text).split('\n');
    const html = [];
    let paragraph = [];
    let listType = '';
    let listItems = [];
    let quoteLines = [];

    const flushParagraph = () => {
      if (paragraph.length) {
        html.push(`<p>${paragraph.map(inlineFormat).join('<br>')}</p>`);
        paragraph = [];
      }
    };
    const flushList = () => {
      if (listType && listItems.length) {
        html.push(`<${listType}>${listItems.join('')}</${listType}>`);
      }
      listType = '';
      listItems = [];
    };
    const flushQuote = () => {
      if (quoteLines.length) {
        html.push(`<blockquote>${quoteLines.map(inlineFormat).join('<br>')}</blockquote>`);
        quoteLines = [];
      }
    };
    const flushAll = () => { flushParagraph(); flushList(); flushQuote(); };

    for (let index = 0; index < lines.length; index += 1) {
      const raw = lines[index];
      const line = raw.trim();
      const codeMatch = /^\u0000CODE(\d+)\u0000$/.exec(line);
      if (codeMatch) {
        flushAll();
        html.push(blocks[Number(codeMatch[1])] || '');
        continue;
      }
      if (!line) {
        flushAll();
        continue;
      }
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      if (heading) {
        flushAll();
        const level = Math.min(heading[1].length, 4);
        html.push(`<h${level}>${inlineFormat(heading[2])}</h${level}>`);
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
        flushAll();
        html.push('<hr>');
        continue;
      }
      if (line.startsWith('&gt;')) {
        flushParagraph();
        flushList();
        quoteLines.push(line.replace(/^&gt;\s?/, ''));
        continue;
      }
      flushQuote();
      const unordered = /^[-*+]\s+(.+)$/.exec(line);
      const ordered = /^(\d+)[.)]\s+(.+)$/.exec(line);
      if (unordered || ordered) {
        flushParagraph();
        const nextType = unordered ? 'ul' : 'ol';
        if (listType && listType !== nextType) flushList();
        listType = nextType;
        const content = unordered ? unordered[1] : ordered[2];
        const task = /^\[([ xX])\]\s+(.+)$/.exec(content);
        if (task) {
          const done = task[1].toLowerCase() === 'x';
          listItems.push(`<li class="task-item"><span class="task-box ${done ? 'done' : ''}">✓</span><span>${inlineFormat(task[2])}</span></li>`);
        } else {
          listItems.push(`<li>${inlineFormat(content)}</li>`);
        }
        continue;
      }
      flushList();
      paragraph.push(line);
    }
    flushAll();
    let output = html.join('\n');
    output = output.replace(/\u0000IC(\d+)\u0000/g, (_match, index) => inlineCodes[Number(index)] || '');
    output = output.replace(/\u0000CODE(\d+)\u0000/g, (_match, index) => blocks[Number(index)] || '');
    return output;
  }

  /* ---------------- Data loading ---------------- */

  function projectQueryString() {
    const params = new URLSearchParams();
    if (state.projectQuery.trim()) params.set('q', state.projectQuery.trim());
    if (state.projectStatus) params.set('status', state.projectStatus);
    if (state.projectDomain) params.set('domain', state.projectDomain);
    if (state.projectSkill) params.set('has_skill', state.projectSkill);
    params.set('sort', state.projectSort);
    return params.toString();
  }

  async function loadAll({ initial = false } = {}) {
    if (initial) { state.initialLoading = true; render(); }
    try {
      const [stats, projects, skillsRes, techRes, prefsRes] = await Promise.all([
        api('/api/stats'),
        api(`/api/projects?${projectQueryString()}`),
        api('/api/skills'),
        api('/api/tech-stack'),
        api('/api/preferences'),
      ]);
      state.stats = stats;
      state.techStack = techRes;
      state.projects = projects.results;
      state.projectTotal = projects.total;
      state.skills = skillsRes.skills;
      state.preferences = prefsRes.preferences || [];
      if (state.projectDomain && !stats.domains.some((item) => item.domain === state.projectDomain)) {
        state.projectDomain = '';
      }
      const categories = new Set(state.preferences.map((item) => item.category));
      if (state.prefCategory && !categories.has(state.prefCategory)) state.prefCategory = '';
      if (state.selectedProjectId) {
        try {
          state.selectedProject = await api(`/api/projects/${state.selectedProjectId}`);
        } catch {
          state.selectedProjectId = null;
          state.selectedProject = null;
        }
      } else {
        state.selectedProject = null;
      }
      state.error = null;
      state.initialLoading = false;
      updateSidebar();
      render();
    } catch (error) {
      state.initialLoading = false;
      state.error = error.message;
      render();
    }
  }

  async function loadProjectsOnly() {
    try {
      const result = await api(`/api/projects?${projectQueryString()}`);
      state.projects = result.results;
      state.projectTotal = result.total;
      const scroll = $('#project-list-scroll');
      if (scroll) scroll.innerHTML = projectCardsHtml();
      const count = $('#project-count-text');
      if (count) count.textContent = projectCountText();
      const clear = $('#clear-filters');
      if (clear) clear.style.display = hasActiveProjectFilters() ? 'inline-flex' : 'none';
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function hasActiveProjectFilters() {
    return Boolean(state.projectQuery.trim() || state.projectStatus || state.projectDomain || state.projectSkill || state.projectSort !== 'updated');
  }

  function projectCountText() {
    if (state.projectQuery.trim()) return `找到 ${state.projectTotal} 条相关记忆`;
    if (hasActiveProjectFilters()) return `筛选出 ${state.projectTotal} 条记忆`;
    return `共 ${state.projectTotal} 条项目记忆`;
  }

  function updateSidebar() {
    if (!state.stats) return;
    $('#nav-project-count').textContent = state.stats.counts.projects;
    $('#nav-skill-count').textContent = state.stats.counts.skills;
    $('#nav-tech-count').textContent = state.techStack?.summary?.total ?? 0;
    const prefCount = $('#nav-pref-count');
    if (prefCount) prefCount.textContent = state.stats.preference_summary?.enabled ?? 0;
    const pathEl = $('#sidebar-db-path');
    pathEl.textContent = state.stats.db_path;
    pathEl.title = state.stats.db_path;
  }

  /* ---------------- Topbar + sidebar rendering ---------------- */

  const PAGE_META = {
    dashboard: { eyebrow: 'AGENT DASHBOARD', title: '总览', subtitle: '统一管理项目记忆、用户偏好、Skills，并承载后续新增能力' },
    projects: { eyebrow: 'MEMORY LIBRARY', title: '项目记忆', subtitle: '检索、阅读并维护每一条经过验证的项目经历' },
    preferences: { eyebrow: 'WORKING PREFERENCES', title: '用户偏好', subtitle: '保存跨任务的工作方式，让 Agent 在动手前先读你的默认与边界' },
    tech: { eyebrow: 'SKILL PROFICIENCY', title: '技术栈', subtitle: '按项目证据汇总技术栈，用熟练度指数识别真正的强项' },
    skills: { eyebrow: 'REUSABLE PLAYBOOKS', title: 'Skills', subtitle: '管理经过质量门整理、可被 Agent 直接加载的方法' },
    dsh: { eyebrow: 'LIVE DSH BRIDGE', title: 'DSH 实时', subtitle: '查看 DSH 正在运行的会话与实时动态，并向指定会话发送指令' },
    leader: { eyebrow: 'AGENT LEADER', title: 'Agent Leader 面板', subtitle: '以 Leader 为中心的智能体协作画布，以及上下文、插件、轮次、目标与任务信息' },
  };

  function topbarHtml() {
    if (state.view === 'dashboard') {
      return `<button class="btn btn-secondary" data-action="backup">${icon('archive', 16)}备份数据库</button>
        <button class="btn btn-primary" data-action="new-project">${icon('plus', 16)}新建记忆</button>`;
    }
    if (state.view === 'projects') {
      return `<button class="btn btn-ghost btn-icon" data-action="refresh" title="刷新">${icon('refresh', 17)}</button>
        <button class="btn btn-primary" data-action="new-project">${icon('plus', 16)}新建记忆</button>`;
    }
    if (state.view === 'tech') {
      return `<button class="btn btn-secondary" data-action="go-projects">${icon('book', 16)}项目记忆</button>
        <button class="btn btn-ghost btn-icon" data-action="refresh" title="刷新">${icon('refresh', 17)}</button>`;
    }
    if (state.view === 'preferences') {
      return `<button class="btn btn-ghost btn-icon" data-action="refresh" title="刷新">${icon('refresh', 17)}</button>
        <button class="btn btn-primary" data-action="new-preference">${icon('plus', 16)}新建偏好</button>`;
    }
    if (state.view === 'dsh') {
      return `<button class="btn btn-primary" data-action="dsh-new-session">${icon('plus', 16)}新建会话</button>`;
    }
    if (state.view === 'leader') {
      return `<button class="btn btn-secondary" data-action="leader-back">${icon('back', 16)}返回 DSH 实时</button>
        ${leaderSkillButtonHtml()}`;
    }
    return `<button class="btn btn-ghost btn-icon" data-action="refresh" title="刷新">${icon('refresh', 17)}</button>
      <button class="btn btn-primary" data-action="new-skill">${icon('plus', 16)}新建 Skill</button>`;
  }

  function renderTopbar() {
    const meta = PAGE_META[state.view] || PAGE_META.dashboard;
    $('#page-eyebrow').textContent = meta.eyebrow;
    $('#page-title').textContent = meta.title;
    $('#page-subtitle').textContent = meta.subtitle;
    $('#topbar-actions').innerHTML = topbarHtml();
    const activeNav = state.view === 'leader' ? 'dsh' : state.view;
    $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.nav === activeNav));
  }

  /* ---------------- Views ---------------- */

  function render() {
    renderTopbar();
    const view = $('#view');
    if (state.view === 'dsh') {
      view.innerHTML = dshViewHtml();
      refreshDshTargetOptions();
      updateDshComposerState();
      void refreshDshConversation();
      return;
    }
    if (state.view === 'leader') {
      view.innerHTML = leaderViewHtml();
      applyLeaderZoomToDom();
      return;
    }
    if (state.initialLoading) {
      view.innerHTML = `<div class="loading-state"><span class="spinner"></span><span>正在读取数据…</span></div>`;
      return;
    }
    if (state.error) {
      view.innerHTML = `<div class="error-banner">${icon('alert', 18)}<div><b>读取记忆库失败</b><br>${esc(state.error)}</div><button data-action="refresh">重试</button></div>`;
      return;
    }
    if (state.view === 'dashboard') view.innerHTML = dashboardHtml();
    else if (state.view === 'projects') view.innerHTML = projectsViewHtml();
    else if (state.view === 'preferences') view.innerHTML = preferencesViewHtml();
    else if (state.view === 'tech') view.innerHTML = techViewHtml();
    else view.innerHTML = skillsViewHtml();
  }

  function dashboardHtml() {
    const stats = state.stats || { counts: { projects: 0, skills: 0, preferences: 0 }, preference_summary: { enabled: 0, must: 0, prefer: 0, disabled: 0 }, domains: [], statuses: {}, latest_projects: [], skills: [], database_bytes: 0, wal_bytes: 0, schema_version: 2 };
    const recent = stats.latest_projects || [];
    const skills = state.skills || [];
    const domains = stats.domains || [];
    const maxDomain = Math.max(1, ...domains.map((item) => item.count));
    const completed = stats.statuses?.completed || 0;
    const active = stats.statuses?.active || 0;
    const prefSummary = stats.preference_summary || { enabled: 0, must: 0, prefer: 0, disabled: 0, total: stats.counts.preferences || 0 };
    return `
      <section class="hero">
        <div class="hero-copy">
          <span class="hero-kicker">${icon('sparkles', 13)} LOCAL-FIRST MEMORY WORKSPACE</span>
          <h2>每一次项目经验，都让你的agent更强</h2>
          <p>当前记忆库收录 ${stats.counts.projects} 条项目记忆、${stats.counts.skills} 个经过质量门整理的 Skill 与 ${prefSummary.enabled} 条生效中的用户偏好。数据全部保存在本地 SQLite 与 Markdown 目录中，随时可读、可改、可备份。</p>
        </div>
        <div class="hero-actions">
          <button class="btn btn-secondary btn-lg" data-action="new-skill">${icon('sparkles', 16)}发布 Skill</button>
          <button class="btn btn-lg" style="background:#fff;color:#3730a3;box-shadow:0 8px 22px rgba(15,23,42,.16)" data-action="new-project">${icon('plus', 16)}记录新项目</button>
        </div>
      </section>

      <section class="stats-grid">
        ${statCard('book', 'indigo', stats.counts.projects, '项目记忆', `${completed} 已完成 · ${active} 进行中`)}
        ${statCard('sparkles', 'teal', stats.counts.skills, '已发布 Skill', stats.counts.skills ? '均已通过复用检查' : '等待第一份可迁移方法')}
        ${statCard('sliders', 'amber', prefSummary.enabled, '生效偏好', prefSummary.enabled || prefSummary.disabled ? `${prefSummary.must} 硬约束 · ${prefSummary.prefer} 默认倾向 · ${prefSummary.disabled} 已停用` : '等待记录你的工作方式')}
        ${statCard('database', 'rose', fmtBytes((stats.database_bytes || 0) + (stats.wal_bytes || 0)), '数据库占用', `Schema v${stats.schema_version || 2} · 本地 SQLite`)}
      </section>

      <section class="dashboard-grid">
        <div class="dashboard-stack">
          <div class="card">
            <div class="card-head">
              <div class="card-title-group"><h3 class="card-title">最近更新的项目记忆</h3><p class="card-sub">点击任意记录，直接进入详情</p></div>
              <button class="link-btn" data-action="go-projects">查看全部 ${icon('chevronRight', 14)}</button>
            </div>
            <div class="card-body">
              ${recent.length ? `<div class="recent-list">${recent.map((project, index) => recentItemHtml(project, index)).join('')}</div>` : emptyInlineHtml('book', '还没有项目记忆', '完成一个项目后，先把过程、结果和经验记录下来。', 'new-project', '新建第一条记忆')}
            </div>
          </div>
          <div class="card">
            <div class="card-head">
              <div class="card-title-group"><h3 class="card-title">质量门 · 防止记忆库变垃圾场</h3><p class="card-sub">这些规则同时由插件工具和本应用强制执行</p></div>
              <span class="badge badge-completed">${icon('shield', 12)}已启用</span>
            </div>
            <div class="card-body">
              <div class="quality-list">
                <div class="quality-item"><span class="quality-check">${icon('check', 12, 2.4)}</span><div><b>项目记忆</b>：只保存完成并验证的项目或明确交付的里程碑；<code>completed</code> 必须同时有分类、方法、证据或学习。</div></div>
                <div class="quality-item"><span class="quality-check">${icon('check', 12, 2.4)}</span><div><b>Skill 发布</b>：不再自动拼接项目记录；必须提供 <code>description</code>、<code>when_to_use</code>、整理后的 <code>instructions</code>（≥80 字符）与 <code>reuse_check</code>。</div></div>
                <div class="quality-item"><span class="quality-check">${icon('check', 12, 2.4)}</span><div><b>用户偏好</b>：只保存用户明确表达或确认的跨任务工作方式；按“当前指令 › 项目 › 领域 › 全局”和 <code>must / prefer</code> 参考，不记录一次性细节、猜测或密钥。</div></div>
                <div class="quality-item"><span class="quality-check">${icon('check', 12, 2.4)}</span><div><b>内容边界</b>：去敏、可迁移、按方法命名；已有同类方法时更新原 Skill，不重复建档。</div></div>
                <div class="quality-item"><span class="quality-check">${icon('check', 12, 2.4)}</span><div><b>方法论优先</b>：Skill 不复述项目流水账。产品/桌面类写功能设计、审美设计、用户偏好取舍、成熟方案比较；逆向/调试类写已实现方法、脚本与命令路径、隐藏坑点、本机工具链性能与限制、成熟路径。</div></div>
              </div>
            </div>
          </div>
        </div>

        <div class="dashboard-stack">
          <div class="card">
            <div class="card-head">
              <div class="card-title-group"><h3 class="card-title">已发布 Skills</h3><p class="card-sub">原生 Agent 可用的可复用方法</p></div>
              <button class="link-btn" data-action="go-skills">管理 ${icon('chevronRight', 14)}</button>
            </div>
            <div class="card-body">
              ${skills.length ? `<div class="mini-skill-list">${skills.slice(0, 5).map((skill) => `
                <button class="mini-skill" type="button" data-action="open-skill" data-name="${esc(skill.name)}">
                  <span class="mini-skill-icon">${icon('sparkles', 15)}</span>
                  <span class="mini-skill-main"><span class="mini-skill-name">${esc(skill.name)}</span><span class="mini-skill-desc">${esc(skill.description)}</span></span>
                  <span class="badge badge-version">v${skill.version}</span>
                </button>`).join('')}</div>` : emptyInlineHtml('sparkles', '还没有发布 Skill', '把经过验证、可迁移的方法整理成 Skill。', 'new-skill', '发布第一个 Skill')}
            </div>
          </div>
          ${dashboardPreferencesCardHtml()}
          <div class="card">
            <div class="card-head">
              <div class="card-title-group"><h3 class="card-title">领域分布</h3><p class="card-sub">按项目记忆的 domain 字段统计</p></div>
            </div>
            <div class="card-body">
              ${domains.length ? `<div class="domain-bars">${domains.map((item) => `
                <div class="domain-row">
                  <span class="domain-name" title="${esc(item.domain)}">${esc(item.domain)}</span>
                  <span class="domain-count">${item.count}</span>
                  <div class="bar-track"><div class="bar-fill" style="width:${Math.max(6, Math.round(item.count / maxDomain * 100))}%"></div></div>
                </div>`).join('')}</div>` : '<p class="card-sub" style="margin:0">暂无领域数据，为新项目填写 domain 或 tags 后即可看到分布。</p>'}
            </div>
          </div>
          ${dashboardTechCardHtml()}
          <div class="card">
            <div class="card-head">
              <div class="card-title-group"><h3 class="card-title">存储位置</h3><p class="card-sub">本地文件，无云端依赖</p></div>
            </div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:11px">
              <div><div class="section-label">${icon('database', 13)}数据库</div><div class="prose-block mono">${esc(stats.db_path)}</div></div>
              <div><div class="section-label">${icon('folder', 13)}Skills 目录</div><div class="prose-block mono">${esc(stats.skills_dir)}</div></div>
              <div><button class="btn btn-secondary btn-sm" data-action="open-data-folder">${icon('folder', 14)}打开数据目录</button></div>
            </div>
          </div>
        </div>
      </section>`;
  }

  function statCard(iconName, tone, value, label, meta) {
    return `<div class="stat-card">
      <div class="stat-icon ${tone}">${icon(iconName, 20)}</div>
      <div style="min-width:0"><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div><div class="stat-meta" title="${esc(meta)}">${esc(meta)}</div></div>
    </div>`;
  }

  function recentItemHtml(project, index) {
    const tech = (project.tech_stack || []).slice(0, 2);
    return `<button class="recent-item" type="button" data-action="open-project" data-id="${project.id}">
      <span class="recent-index">#${project.id}</span>
      <span class="recent-main">
        <span class="recent-name">${esc(project.name)}</span>
        <span class="recent-summary">${esc(project.summary)}</span>
        <span class="recent-meta">
          ${statusBadge(project.status)}
          ${project.domain ? `<span class="chip">${esc(project.domain)}</span>` : ''}
          ${tech.map((item) => `<span class="chip chip-tech">${esc(item)}</span>`).join('')}
          ${project.skill_names?.map((name) => `<span class="badge badge-skill">${esc(name)}</span>`).join('') || ''}
        </span>
      </span>
      <span style="color:var(--muted-2);flex:0 0 auto;margin-top:6px">${icon('chevronRight', 16)}</span>
    </button>`;
  }

  function emptyInlineHtml(iconName, title, text, action, actionLabel) {
    return `<div class="empty-inline">
      <div class="empty-icon">${icon(iconName, 22)}</div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      ${action ? `<button class="btn btn-secondary btn-sm" data-action="${action}">${icon('plus', 14)}${esc(actionLabel || '新建')}</button>` : ''}
    </div>`;
  }

  /* ---------------- Projects view ---------------- */

  function projectsViewHtml() {
    const domains = state.stats?.domains || [];
    return `<div class="projects-layout">
      <section class="card list-panel">
        <div class="list-toolbar">
          <div class="search-box">
            ${icon('search', 16)}
            <input id="project-search" class="input" type="search" placeholder="搜索名称、技术栈、过程、经验…" value="${esc(state.projectQuery)}" autocomplete="off">
          </div>
          <div class="filters-grid">
            <select id="filter-status" class="select" aria-label="状态筛选">
              <option value="">全部状态</option>
              ${Object.entries(STATUS_LABEL).map(([value, label]) => `<option value="${value}" ${state.projectStatus === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
            <select id="filter-domain" class="select" aria-label="领域筛选">
              <option value="">全部领域</option>
              ${domains.map((item) => `<option value="${esc(item.domain)}" ${state.projectDomain === item.domain ? 'selected' : ''}>${esc(truncateMiddle(item.domain, 22))}</option>`).join('')}
            </select>
            <select id="filter-skill" class="select" aria-label="Skill 筛选">
              <option value="">全部 Skill 状态</option>
              <option value="yes" ${state.projectSkill === 'yes' ? 'selected' : ''}>已发布 Skill</option>
              <option value="no" ${state.projectSkill === 'no' ? 'selected' : ''}>未发布 Skill</option>
            </select>
            <select id="filter-sort" class="select" aria-label="排序">
              <option value="updated" ${state.projectSort === 'updated' ? 'selected' : ''}>最近更新</option>
              <option value="name" ${state.projectSort === 'name' ? 'selected' : ''}>按名称</option>
              <option value="oldest" ${state.projectSort === 'oldest' ? 'selected' : ''}>最早更新</option>
            </select>
          </div>
        </div>
        <div class="list-meta">
          <span id="project-count-text">${esc(projectCountText())}</span>
          <button class="link-btn" id="clear-filters" data-action="clear-filters" style="display:${hasActiveProjectFilters() ? 'inline-flex' : 'none'}">清空筛选</button>
        </div>
        <div class="list-scroll" id="project-list-scroll">${projectCardsHtml()}</div>
      </section>
      <section class="card detail-panel" id="project-detail">${projectDetailHtml()}</section>
    </div>`;
  }

  function projectCardsHtml() {
    if (!state.projects.length) {
      return emptyInlineHtml('search', hasActiveProjectFilters() ? '没有匹配的记忆' : '记忆库还是空的', hasActiveProjectFilters() ? '试试更换关键词、放宽筛选条件，或清空筛选。' : '完成一个项目后，把过程、结果和经验保存到这里。', hasActiveProjectFilters() ? 'clear-filters' : 'new-project', hasActiveProjectFilters() ? '清空筛选' : '新建第一条记忆');
    }
    return state.projects.map((project) => {
      const active = project.id === state.selectedProjectId;
      const tech = project.tech_stack || [];
      return `<button type="button" class="project-card ${active ? 'active' : ''}" data-action="open-project" data-id="${project.id}">
        <div class="project-card-top">
          <div class="project-card-name">${esc(project.name)}</div>
          ${statusBadge(project.status)}
        </div>
        <div class="project-card-summary">${esc(project.summary)}</div>
        <div class="project-card-footer">
          <span class="project-card-id">#${project.id}</span>
          ${project.domain ? `<span class="chip">${esc(truncateMiddle(project.domain, 22))}</span>` : ''}
          ${tech.slice(0, 2).map((item) => `<span class="chip chip-tech">${esc(truncateMiddle(item, 18))}</span>`).join('')}
          ${tech.length > 2 ? `<span class="chip chip-soft">+${tech.length - 2}</span>` : ''}
          ${project.skill_names?.map((name) => `<span class="badge badge-skill">${esc(name)}</span>`).join('') || ''}
        </div>
      </button>`;
    }).join('');
  }

  function projectDetailHtml() {
    if (state.detailLoading) {
      return `<div class="loading-state" style="min-height:480px"><span class="spinner"></span><span>正在读取详情…</span></div>`;
    }
    const project = state.selectedProject;
    if (!project) {
      return `<div class="detail-empty">
        <div class="empty-icon">${icon('book', 28)}</div>
        <h3>选择一条项目记忆</h3>
        <p>从左侧列表点击任意记录查看完整过程、踩坑与经验；也可以直接新建一条项目记忆。</p>
        <button class="btn btn-primary" data-action="new-project">${icon('plus', 15)}新建项目记忆</button>
      </div>`;
    }
    const tech = project.tech_stack || [];
    const tags = project.tags || [];
    const sections = [];
    if (project.problem) sections.push(detailSection('target', '问题与约束', `<div class="prose-block">${esc(project.problem)}</div>`));
    if (project.outcome) sections.push(detailSection('check', '结果与验证', `<div class="prose-block">${esc(project.outcome)}</div>`, 'accent'));
    if (project.solution && project.solution !== project.process) sections.push(detailSection('lightbulb', '关键设计与解决方案', `<div class="prose-block">${esc(project.solution)}</div>`));
    if (project.pitfalls?.length) sections.push(detailSection('alert', '踩坑', `<ul class="bullet-list">${project.pitfalls.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`));
    if (project.lessons) sections.push(detailSection('sparkles', '可复用经验', `<div class="prose-block">${esc(project.lessons)}</div>`, 'accent'));
    const fullSections = [];
    if (project.process) fullSections.push(detailSection('code', '过程与架构', `<div class="prose-block">${esc(project.process)}</div>`, '', true));
    if (project.files?.length) fullSections.push(detailSection('file', '关键文件', `<div class="file-list">${project.files.map((item) => `<div class="file-item">${icon('file', 14)}<span>${esc(item)}</span></div>`).join('')}</div>`, '', true));
    const skills = project.skills || [];
    fullSections.push(detailSection('sparkles', '已发布 Skills', skills.length
      ? `<div style="display:flex;flex-direction:column;gap:8px">${skills.map((skill) => `
          <button type="button" class="skill-link-row" data-action="open-skill" data-name="${esc(skill.name)}">
            <span class="skill-link-main"><span class="skill-link-name">${esc(skill.name)}</span><span class="skill-link-desc">${esc(skill.description)}</span></span>
            <span class="badge badge-version">v${skill.version}</span>
          </button>`).join('')}</div>`
      : `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><span class="card-sub" style="margin:0">这条记忆还没有发布 Skill。只有可迁移、可复验的方法才值得发布。</span><button class="btn btn-secondary btn-sm" data-action="publish-project-skill">${icon('sparkles', 14)}发布 Skill</button></div>`, '', true));
    const metaBits = [];
    if (project.project_path) metaBits.push(`项目路径：<code>${esc(project.project_path)}</code>`);
    metaBits.push(`创建：${esc(fmtDate(project.created_at))}`);
    if (project.completed_at) metaBits.push(`完成：${esc(fmtDate(project.completed_at))}`);
    return `
      <div class="detail-head">
        <div class="detail-title-row">
          <div style="min-width:0">
            <h2 class="detail-title">${esc(project.name)}</h2>
            <div class="detail-slug">#${project.id} · ${esc(project.slug)}</div>
            <div class="detail-meta">
              ${statusBadge(project.status)}
              ${project.domain ? `<span class="chip">${icon('tag', 12)}${esc(project.domain)}</span>` : ''}
              ${tech.slice(0, 5).map((item) => `<span class="chip chip-tech">${esc(item)}</span>`).join('')}
              ${tech.length > 5 ? `<span class="chip chip-soft">+${tech.length - 5}</span>` : ''}
              ${tags.slice(0, 4).map((item) => `<span class="chip chip-soft">#${esc(item)}</span>`).join('')}
            </div>
          </div>
          <div class="detail-actions">
            <button class="btn btn-secondary btn-sm" data-action="edit-project">${icon('edit', 14)}编辑</button>
            <button class="btn btn-primary btn-sm" data-action="publish-project-skill">${icon('sparkles', 14)}发布 Skill</button>
            <button class="btn btn-danger btn-sm btn-icon" data-action="delete-project" title="删除此记忆">${icon('trash', 15)}</button>
          </div>
        </div>
      </div>
      <div class="summary-box">${esc(project.summary)}</div>
      <div class="detail-body">
        ${sections.length ? `<div class="detail-grid">${sections.join('')}</div>` : ''}
        ${fullSections.join('')}
        <div class="detail-section" style="background:transparent;border-style:dashed">
          <div class="section-label">${icon('clock', 13)}时间与位置</div>
          <div class="card-sub" style="margin:0;line-height:1.9">${metaBits.join(' · ')}<br>最后更新：${esc(fmtDate(project.updated_at))}</div>
        </div>
      </div>`;
  }

  function detailSection(iconName, label, body, extraClass = '', full = false) {
    return `<div class="detail-section ${full ? 'full' : ''} ${extraClass}">
      <div class="section-label">${icon(iconName, 13)}${esc(label)}</div>
      ${body}
    </div>`;
  }

  /* ---------------- Tech stack & proficiency ---------------- */

  function techLevelClass(level) {
    return level === '熟练' ? 'pro' : level === '熟悉' ? 'mid' : 'low';
  }

  function starsHtml(stars) {
    const filled = Math.max(0, Math.min(5, Number(stars) || 0));
    return `<span class="tech-stars" aria-label="${filled} 星">${'★'.repeat(filled)}<span class="stars-off">${'★'.repeat(5 - filled)}</span></span>`;
  }

  function dashboardTechCardHtml() {
    const report = state.techStack;
    const top = (report?.tech || []).slice(0, 5);
    return `<div class="card">
      <div class="card-head">
        <div class="card-title-group"><h3 class="card-title">技术栈熟练度</h3><p class="card-sub">按项目完成度与关联 Skill 计算的证据指数</p></div>
        <button class="link-btn" data-action="go-tech">查看全部 ${icon('chevronRight', 14)}</button>
      </div>
      <div class="card-body">
        ${top.length ? `<div class="dash-tech-list">${top.map((item) => `
          <button type="button" class="dash-tech-row" data-action="go-tech">
            <span class="dash-tech-name">${esc(item.name)}</span>
            <span class="tech-level-badge ${techLevelClass(item.level)}">${esc(item.level)}</span>
            <span class="dash-tech-score">${item.score}</span>
            <span class="dash-tech-meta">${item.project_count} 项目 · ${item.skill_count} Skill</span>
          </button>`).join('')}</div>` : '<p class="card-sub" style="margin:0">还没有可统计的技术栈数据。为项目填写 tech_stack 后即可生成熟练度画像。</p>'}
      </div>
    </div>`;
  }

  function techFilteredItems() {
    const items = state.techStack?.tech || [];
    const query = state.techFilter.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (state.techLevel && item.level !== state.techLevel) return false;
      if (!query) return true;
      return item.name.toLowerCase().includes(query)
        || (item.domains || []).some((domain) => domain.toLowerCase().includes(query))
        || (item.skills || []).some((skill) => skill.toLowerCase().includes(query));
    });
    const sorted = filtered.slice();
    if (state.techSort === 'projects') sorted.sort((a, b) => b.project_count - a.project_count || b.score - a.score || a.name.localeCompare(b.name));
    else if (state.techSort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    else sorted.sort((a, b) => b.score - a.score || b.project_count - a.project_count || a.name.localeCompare(b.name));
    return sorted;
  }

  function techCardHtml(item) {
    const levelClass = techLevelClass(item.level);
    const barWidth = Math.min(100, Math.round(item.score / 12 * 100));
    return `<article class="tech-card ${levelClass}">
      <div class="tech-card-head">
        <div style="min-width:0">
          <div class="tech-name">${esc(item.name)}</div>
          <div class="tech-domains">${(item.domains || []).slice(0, 2).map((domain) => `<span>${esc(clipText(domain, 26))}</span>`).join('')}</div>
        </div>
        <div class="tech-level-wrap">
          <span class="tech-level-badge ${levelClass}">${esc(item.level)}</span>
          ${starsHtml(item.stars)}
        </div>
      </div>
      <div class="tech-score-row">
        <span class="tech-score-label">熟练度指数</span>
        <span class="tech-score-value">${item.score}</span>
        <div class="tech-score-bar"><div class="tech-score-fill ${levelClass}" style="width:${Math.max(5, barWidth)}%"></div></div>
      </div>
      <div class="tech-kpis">
        <div><b>${item.project_count}</b><span>使用项目</span></div>
        <div><b>${item.completed_count}</b><span>已完成</span></div>
        <div><b>${item.skill_count}</b><span>关联 Skill</span></div>
        <div><b>${item.stars}.0</b><span>熟练星级</span></div>
      </div>
      <div class="tech-evidence">
        <div class="tech-evidence-label">项目证据</div>
        <div class="tech-project-list">
          ${(item.projects || []).map((project) => `<button type="button" class="project-pill" data-action="open-project" data-id="${project.id}" title="${esc(project.name)}"><span class="pill-dot ${esc(project.status)}"></span>#${project.id} ${esc(clipText(project.name, 20))}</button>`).join('')}
        </div>
      </div>
      ${item.skills?.length ? `<div class="tech-skill-row">${item.skills.map((skill) => `<button type="button" class="badge badge-skill" data-action="open-skill" data-name="${esc(skill)}">${icon('sparkles', 11)} ${esc(skill)}</button>`).join('')}</div>` : ''}
      <div class="tech-card-foot">${icon('clock', 12)} 最近使用：${esc(fmtDate(item.last_used_at))}</div>
    </article>`;
  }

  function techResultsHtml() {
    const items = techFilteredItems();
    if (!items.length) {
      return `<div class="card" style="grid-column:1/-1">${emptyInlineHtml('layers', '没有匹配的技术栈', '试试更换关键词或调整熟练度筛选；技术栈来自各项目记忆的 tech_stack 字段。', '', '')}</div>`;
    }
    return items.map(techCardHtml).join('');
  }

  function techViewHtml() {
    const report = state.techStack || { summary: { total: 0, proficient: 0, familiar: 0, practicing: 0 }, scoring: { formula: '', levels: {} }, tech: [] };
    const summary = report.summary;
    const scoring = report.scoring || {};
    const filtered = techFilteredItems();
    return `
      <div class="card tech-intro-card">
        <div class="tech-intro-body">
          <div class="tech-intro-copy">
            <div class="stat-icon rose">${icon('trend', 21)}</div>
            <div>
              <div class="card-title">技术栈熟练度画像</div>
              <div class="card-sub">从全部项目记忆的 <code>tech_stack</code> 规范化汇总：拆解组合项、去掉版本号后按证据合并；熟练度不靠自评，而由完成项目与可复用 Skill 共同证明。</div>
            </div>
          </div>
          <div class="tech-formula">${icon('info', 14)} 评分：${esc(scoring.formula || '完成项目×2 + 进行中×1 + 已暂停×0.5 + 关联已发布 Skill×2')}<br><span>熟练 ≥8 · 熟悉 4–7.5 · 实践中 1–3.5；5 星需 ≥12</span></div>
        </div>
      </div>
      <div class="tech-summary-grid">
        <div class="tech-summary-card"><span class="tech-summary-icon indigo">${icon('layers', 19)}</span><div><b>${summary.total}</b><span>纳入统计的技术</span></div></div>
        <div class="tech-summary-card"><span class="tech-summary-icon pro">${icon('trend', 19)}</span><div><b>${summary.proficient}</b><span>熟练（指数 ≥8）</span></div></div>
        <div class="tech-summary-card"><span class="tech-summary-icon mid">${icon('target', 19)}</span><div><b>${summary.familiar}</b><span>熟悉（指数 4–7.5）</span></div></div>
        <div class="tech-summary-card"><span class="tech-summary-icon low">${icon('lightbulb', 19)}</span><div><b>${summary.practicing}</b><span>实践中（指数 1–3.5）</span></div></div>
      </div>
      <div class="card tech-toolbar-card">
        <div class="tech-toolbar">
          <div class="search-box tech-search">
            ${icon('search', 16)}
            <input id="tech-search" class="input" type="search" placeholder="搜索技术、领域或关联 Skill…" value="${esc(state.techFilter)}" autocomplete="off">
          </div>
          <select id="tech-level" class="select tech-select" aria-label="熟练度筛选">
            <option value="">全部熟练度</option>
            ${['熟练', '熟悉', '实践中'].map((level) => `<option value="${level}" ${state.techLevel === level ? 'selected' : ''}>${level}</option>`).join('')}
          </select>
          <select id="tech-sort" class="select tech-select" aria-label="排序">
            <option value="score" ${state.techSort === 'score' ? 'selected' : ''}>按熟练度指数</option>
            <option value="projects" ${state.techSort === 'projects' ? 'selected' : ''}>按使用项目数</option>
            <option value="name" ${state.techSort === 'name' ? 'selected' : ''}>按名称</option>
          </select>
          <span class="tech-count" id="tech-count-text">${state.techFilter || state.techLevel ? `筛选出 ${filtered.length} 项技术` : `共 ${summary.total} 项技术`}</span>
        </div>
      </div>
      <div class="tech-grid" id="tech-results">${techResultsHtml()}</div>`;
  }

  function updateTechResults() {
    const container = $('#tech-results');
    if (container) container.innerHTML = techResultsHtml();
    const count = $('#tech-count-text');
    if (count) {
      const items = techFilteredItems();
      count.textContent = state.techFilter || state.techLevel ? `筛选出 ${items.length} 项技术` : `共 ${state.techStack?.summary?.total ?? items.length} 项技术`;
    }
  }

  /* ---------------- User preferences ---------------- */

  function prefScopeText(pref) {
    if (pref.scope_type === 'global') return '全局';
    return `${PREF_SCOPE_LABEL[pref.scope_type] || pref.scope_type} · ${pref.scope_value}`;
  }

  function sortedPreferences(items) {
    const scopeRank = { project: 0, domain: 1, global: 2 };
    return items.slice().sort((a, b) => (
      Number(b.enabled) - Number(a.enabled)
      || (a.strength === 'must' ? 0 : 1) - (b.strength === 'must' ? 0 : 1)
      || (scopeRank[a.scope_type] ?? 9) - (scopeRank[b.scope_type] ?? 9)
      || String(a.category).localeCompare(String(b.category), 'zh-CN')
      || String(b.updated_at).localeCompare(String(a.updated_at))
      || b.id - a.id
    ));
  }

  function hasActivePrefFilters() {
    return Boolean(state.prefQuery.trim() || state.prefCategory || state.prefScope || state.prefStrength || state.prefStatus);
  }

  function prefFilteredItems() {
    const query = state.prefQuery.trim().toLowerCase();
    const items = state.preferences.filter((pref) => {
      if (state.prefCategory && pref.category !== state.prefCategory) return false;
      if (state.prefScope && pref.scope_type !== state.prefScope) return false;
      if (state.prefStrength && pref.strength !== state.prefStrength) return false;
      if (state.prefStatus === 'active' && !pref.enabled) return false;
      if (state.prefStatus === 'disabled' && pref.enabled) return false;
      if (!query) return true;
      return [pref.key, pref.title, pref.category, pref.content, pref.rationale, pref.scope_value, pref.evidence]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
    return sortedPreferences(items);
  }

  function prefCountText(count) {
    const summary = state.stats?.preference_summary || { enabled: 0 };
    if (hasActivePrefFilters()) return `筛选出 ${count} 条偏好`;
    return `共 ${state.preferences.length} 条偏好 · ${summary.enabled ?? 0} 条生效`;
  }

  function preferenceCardHtml(pref) {
    const strengthLabel = PREF_STRENGTH_LABEL[pref.strength] || pref.strength;
    return `<article class="pref-card ${pref.enabled ? '' : 'disabled'} ${pref.strength === 'must' ? 'is-must' : ''}">
      <div class="pref-card-head">
        <div class="pref-badge-row">
          <span class="badge pref-badge ${esc(pref.strength)}">${esc(strengthLabel)}</span>
          <span class="badge ${pref.enabled ? 'badge-completed' : 'badge-paused'}">${pref.enabled ? '生效中' : '已停用'}</span>
          <span class="chip">${esc(pref.category)}</span>
        </div>
        <span class="pref-id">#${pref.id}</span>
      </div>
      <h3 class="pref-title">${esc(pref.title)}</h3>
      <div class="pref-key mono">${esc(pref.key)}<span class="pref-scope-label">${esc(prefScopeText(pref))}</span></div>
      <div class="pref-content">${esc(pref.content)}</div>
      ${pref.rationale ? `<div class="pref-rationale">${icon('lightbulb', 13)}<span>${esc(pref.rationale)}</span></div>` : ''}
      ${pref.evidence ? `<div class="pref-evidence">来源备注：${esc(pref.evidence)}</div>` : ''}
      <div class="pref-card-foot">
        <div class="pref-meta">${icon(pref.source === 'agent' ? 'sparkles' : 'target', 12)} ${esc(PREF_SOURCE_LABEL[pref.source] || pref.source)} · 更新 ${esc(fmtDate(pref.updated_at))}</div>
        <div class="pref-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-action="toggle-preference" data-id="${pref.id}">${pref.enabled ? '停用' : '启用'}</button>
          <button class="btn btn-secondary btn-sm" type="button" data-action="edit-preference" data-id="${pref.id}">${icon('edit', 13)}编辑</button>
          <button class="btn btn-danger btn-sm btn-icon" type="button" data-action="delete-preference" data-id="${pref.id}" title="删除偏好">${icon('trash', 14)}</button>
        </div>
      </div>
    </article>`;
  }

  function prefResultsHtml() {
    const items = prefFilteredItems();
    if (!items.length) {
      return `<div class="card" style="grid-column:1/-1">${emptyInlineHtml('search', '没有匹配的偏好', '试试更换关键词，或放宽分类、作用域与状态筛选。', hasActivePrefFilters() ? 'clear-pref-filters' : 'new-preference', hasActivePrefFilters() ? '清空筛选' : '新建偏好')}</div>`;
    }
    return items.map(preferenceCardHtml).join('');
  }

  function updatePreferenceResults() {
    const container = $('#pref-results');
    if (container) container.innerHTML = prefResultsHtml();
    const count = $('#pref-count-text');
    if (count) count.textContent = prefCountText(prefFilteredItems().length);
  }

  function dashboardPreferencesCardHtml() {
    const enabled = sortedPreferences(state.preferences.filter((item) => item.enabled)).slice(0, 4);
    const summary = state.stats?.preference_summary || { enabled: 0, must: 0, prefer: 0, disabled: 0 };
    return `<div class="card">
      <div class="card-head">
        <div class="card-title-group"><h3 class="card-title">用户偏好</h3><p class="card-sub">Agent 动手前先读、项目交谈中动态补充 · ${summary.must} 硬约束 / ${summary.prefer} 默认倾向</p></div>
        <button class="link-btn" data-action="go-preferences">管理 ${icon('chevronRight', 14)}</button>
      </div>
      <div class="card-body">
        ${enabled.length ? `<div class="pref-dash-list">${enabled.map((pref) => `
          <button type="button" class="pref-dash-item" data-action="edit-preference" data-id="${pref.id}">
            <span class="badge pref-badge ${esc(pref.strength)}">${esc(PREF_STRENGTH_LABEL[pref.strength] || pref.strength)}</span>
            <span class="pref-dash-main"><span class="pref-dash-title">${esc(pref.title)}</span><span class="pref-dash-text">${esc(clipText(pref.content, 96))}</span></span>
            <span class="pref-dash-arrow">${icon('chevronRight', 14)}</span>
          </button>`).join('')}</div>` : emptyInlineHtml('sliders', summary.disabled ? '当前没有生效的偏好' : '还没有用户偏好', summary.disabled ? '已有偏好被停用；启用后 Agent 才会参考。' : '把回复语言、审美取向、技术默认或协作方式记下来，Agent 下次会先读。', 'new-preference', '新建偏好')}
      </div>
    </div>`;
  }

  function preferencesViewHtml() {
    const all = state.preferences || [];
    const summary = state.stats?.preference_summary || { enabled: 0, must: 0, prefer: 0, disabled: 0 };
    const categories = Array.from(new Set(all.map((item) => item.category))).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const filtered = prefFilteredItems();
    const toolbar = all.length ? `
      <div class="card pref-toolbar-card">
        <div class="pref-toolbar">
          <div class="search-box pref-search">
            ${icon('search', 16)}
            <input id="pref-search" class="input" type="search" placeholder="搜索名称、内容、理由或 key…" value="${esc(state.prefQuery)}" autocomplete="off">
          </div>
          <select id="filter-pref-category" class="select pref-select" aria-label="分类筛选">
            <option value="">全部分类</option>
            ${categories.map((category) => `<option value="${esc(category)}" ${state.prefCategory === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}
          </select>
          <select id="filter-pref-scope" class="select pref-select" aria-label="作用域筛选">
            <option value="">全部作用域</option>
            ${Object.entries(PREF_SCOPE_LABEL).map(([value, label]) => `<option value="${value}" ${state.prefScope === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
          <select id="filter-pref-strength" class="select pref-select" aria-label="约束强度筛选">
            <option value="">全部强度</option>
            ${Object.entries(PREF_STRENGTH_LABEL).map(([value, label]) => `<option value="${value}" ${state.prefStrength === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
          <select id="filter-pref-status" class="select pref-select" aria-label="状态筛选">
            <option value="">全部状态</option>
            <option value="active" ${state.prefStatus === 'active' ? 'selected' : ''}>生效中</option>
            <option value="disabled" ${state.prefStatus === 'disabled' ? 'selected' : ''}>已停用</option>
          </select>
          <span class="pref-count" id="pref-count-text">${esc(prefCountText(filtered.length))}</span>
        </div>
      </div>` : '';
    return `
      <div class="card pref-intro-card">
        <div class="pref-intro-body">
          <div class="pref-intro-copy">
            <div class="stat-icon indigo">${icon('sliders', 21)}</div>
            <div>
              <div class="card-title">用户偏好 · 让 Agent 先读，也在交谈中学会你的工作方式</div>
              <div class="card-sub">保存在本地 SQLite 的 <code>preferences</code> 表，不混入项目记忆。Agent 在每个项目开始前通过 <code>preference_list</code> 读取启用项，并在项目交谈中主动发现新偏好：明确的规则直接记录，纠正或推测出的偏好先用一句话向你确认，同意后才保存。</div>
            </div>
          </div>
          <div class="pref-rule-pills">
            <span class="pref-rule-pill"><b>优先级</b> 当前明确指令 › 项目 › 领域 › 全局</span>
            <span class="pref-rule-pill"><b>强度</b> must 硬约束 › prefer 默认倾向</span>
            <span class="pref-rule-pill"><b>收集</b> 交谈中主动发现 · 确认后写入</span>
          </div>
        </div>
      </div>
      ${all.length ? toolbar : ''}
      ${all.length ? `<div class="pref-grid" id="pref-results">${prefResultsHtml()}</div>` : `<div class="card">${emptyInlineHtml('sliders', '还没有用户偏好', '直接记下你的工作方式，或者在与 Agent 做项目时告诉它你的偏好。Agent 会在交谈中主动询问并补录：回复语言、审美取向、技术默认、输出格式或协作边界。', 'new-preference', '新建第一条偏好')}</div>`}`;
  }

  /* ---------------- Skills view ---------------- */

  function skillsViewHtml() {
    const skills = state.skills || [];
    return `
      <div class="card" style="margin-bottom:16px;background:linear-gradient(120deg,var(--surface) 0%,var(--surface-soft) 100%)">
        <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;padding:16px 20px">
          <div style="display:flex;align-items:center;gap:12px;min-width:0">
            <div class="stat-icon teal">${icon('shield', 20)}</div>
            <div><div class="card-title">可复用方法库 · 共 ${skills.length} 个 Skill</div><div class="card-sub" style="margin-top:2px">每个 Skill 都通过“整理方法 + 去敏 + 可迁移 + 显式复用检查”才被允许发布；项目详情只保留在各自的 <code>reference.md</code>。</div></div>
          </div>
          <div class="chips"><span class="badge badge-completed">${icon('check', 12)}结构化发布</span><span class="badge badge-version">原生 skill 工具可加载</span></div>
        </div>
      </div>
      ${skills.length ? `<div class="skills-grid">${skills.map(skillCardHtml).join('')}</div>` : `<div class="card">${emptyInlineHtml('sparkles', '还没有 Skill', '把经过验证、可迁移的方法整理成 Skill，之后所有 Agent 都能按需加载。', 'new-skill', '发布第一个 Skill')}</div>`}`;
  }

  function skillCardHtml(skill) {
    return `<button type="button" class="skill-card" data-action="open-skill" data-name="${esc(skill.name)}">
      <div class="skill-card-top">
        <div class="skill-icon">${icon('sparkles', 19)}</div>
        <div style="min-width:0;flex:1"><div class="skill-name">${esc(skill.name)}</div></div>
        <span class="badge badge-version">v${skill.version}</span>
      </div>
      <div class="skill-desc">${esc(skill.description)}</div>
      ${skill.when_to_use ? `<div class="skill-when">${esc(clipText(skill.when_to_use, 84))}</div>` : ''}
      <div class="skill-foot">
        <span class="skill-project">${icon('book', 13)}${skill.project_id ? `来自 #${skill.project_id} · ${esc(truncateMiddle(skill.project_name || '未知项目', 24))}` : '未关联项目'}</span>
        <span class="skill-open">查看 ${icon('chevronRight', 13)}</span>
      </div>
    </button>`;
  }

  /* ---------------- DSH live bridge ---------------- */

  function dshConnectionInfo() {
    const payload = state.dshState;
    const connected = Boolean(payload?.connected && payload?.snapshot);
    return {
      loaded: Boolean(payload) || Boolean(state.dshLastError),
      connected,
      error: state.dshLastError || payload?.error || '',
      snapshot: connected ? payload.snapshot : null,
      bridge: payload?.bridge || (connected ? payload.snapshot.bridge : null) || null,
      receivedAt: payload?.received_at || null,
    };
  }

  function fmtClock(value) {
    if (!value) return '—';
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    const date = new Date(number > 1e12 ? number : number * 1000);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  }

  function dshCounts(info) {
    return info.snapshot?.counts || { total: 0, running: 0, idle: 0, cold: 0, live: 0 };
  }

  function dshStatusLabel(status) {
    if (status === 'running') return '运行中';
    if (status === 'idle') return '空闲在线';
    return '未激活';
  }

  function dshStatusClass(status) {
    if (status === 'running') return 'running';
    if (status === 'idle') return 'idle';
    return 'cold';
  }

  function agentPhaseLabel(phase) {
    return AGENT_PHASE_LABEL[phase] || phase || '';
  }

  function agentDeclaredStatusHtml(declared) {
    if (!declared || !declared.status) return '';
    const phase = agentPhaseLabel(declared.phase);
    return `<div class="agent-declared-status ${declared.phase ? `phase-${esc(declared.phase)}` : ''}">
      <span class="agent-declared-pulse" aria-hidden="true"></span>
      <div class="agent-declared-copy">
        <div class="agent-declared-head"><b>Agent 当前状态${phase ? ` · ${esc(phase)}` : ''}</b><span>${esc(fmtClock(declared.updatedAt))}</span></div>
        <p>${esc(declared.status)}</p>
        ${declared.detail ? `<small>${esc(clipText(declared.detail, 240))}</small>` : ''}
      </div>
    </div>`;
  }

  function pendingQuestionsHtml(questions) {
    const list = Array.isArray(questions) ? questions : [];
    if (!list.length) return '';
    return `<div class="question-stack">${list.map(questionCardHtml).join('')}</div>`;
  }

  function questionItemHtml(item, batch, index) {
    const itemId = String(item?.id ?? '');
    const multi = item?.multiSelect === true;
    const inputType = multi ? 'checkbox' : 'radio';
    const groupName = `question-${batch.id}-${index}`;
    const options = Array.isArray(item?.options) ? item.options : [];
    const optionsHtml = options.length
      ? `<div class="question-options">${options.map((option) => `<label class="question-option">
          <input type="${inputType}" name="${esc(groupName)}" value="${esc(option.label)}" data-option-label="${esc(option.label)}">
          <span class="question-option-copy"><b>${esc(option.label)}</b>${option.description ? `<small>${esc(option.description)}</small>` : ''}</span>
        </label>`).join('')}</div>`
      : '';
    return `<div class="question-item" data-question-item="${esc(itemId)}" data-multi="${multi ? 'true' : 'false'}">
      <div class="question-item-head">
        <span class="question-item-index">${index + 1}</span>
        <div>
          ${item?.header ? `<span class="question-item-header">${esc(item.header)}</span>` : ''}
          <p class="question-item-text">${esc(item?.question || '')}</p>
          ${item?.detail ? `<p class="question-item-detail">${esc(item.detail)}</p>` : ''}
        </div>
      </div>
      ${optionsHtml}
      <input class="input question-custom-input" type="text" maxlength="4000" data-question-custom
        placeholder="${options.length ? (multi ? '可选：补充其他回答' : '可选：其他回答（填写后覆盖上面的选择）') : '输入你的回答'}"
        aria-label="${esc(item?.question || '回答')}">
    </div>`;
  }

  function questionCardHtml(batch) {
    const id = String(batch?.id || '');
    const items = Array.isArray(batch?.questions) ? batch.questions : [];
    const sending = state.questionSendingId === id;
    const stateLabel = batch?.state === 'continued' ? '等待继续' : '等待回答';
    return `<section class="question-card" data-question-card="${esc(id)}">
      <div class="question-card-head">
        <div class="question-card-title">
          <span class="question-kicker">${icon('chat', 13)}${esc(stateLabel)}</span>
          <h3>${esc(batch?.sessionTitle || batch?.sessionId || '当前会话')}</h3>
        </div>
        <span class="question-state-pill ${batch?.state === 'continued' ? 'continued' : 'pending'}">${esc(stateLabel)}</span>
      </div>
      <div class="question-items">${items.map((item, index) => questionItemHtml(item, batch, index)).join('')}</div>
      <div class="question-card-foot">
        <span class="question-hint">${items.some((item) => item.options?.length) ? '可选择选项或填写自定义回答；不选且不填即跳过该问题。' : '直接填写回答；留空即跳过该问题。'}</span>
        <button class="btn btn-primary btn-sm" type="button" data-action="answer-question" data-id="${esc(id)}" ${sending ? 'disabled' : ''}>${sending ? '提交中…' : '提交回答'}</button>
      </div>
    </section>`;
  }

  function updateQuestionViews() {
    if (state.view === 'dsh') updateDshDom();
    else if (state.view === 'leader') updateLeaderDom();
  }

  async function submitQuestionAnswer(button) {
    const id = button?.dataset?.id;
    if (!id) return;
    const card = Array.from(document.querySelectorAll('[data-question-card]')).find((item) => item.dataset.questionCard === id);
    if (!card) return;
    const answers = Array.from(card.querySelectorAll('[data-question-item]')).map((item) => {
      const qid = item.dataset.questionItem;
      const selected = Array.from(item.querySelectorAll('[data-option-label]:checked')).map((input) => input.dataset.optionLabel);
      const customInput = item.querySelector('[data-question-custom]');
      const custom = customInput ? customInput.value.trim() : '';
      if (item.dataset.multi === 'true') return { id: qid, selected, ...(custom ? { custom } : {}) };
      if (custom) return { id: qid, selected: [], custom };
      return { id: qid, selected };
    });
    state.questionSendingId = id;
    updateQuestionViews();
    try {
      await api('/api/dsh/actions', {
        method: 'POST',
        body: { action: 'answer_question', question_id: id, answers },
      });
      toast('回答已提交到 DSH', 'success');
      await refreshDshState();
      if (state.view === 'leader') await refreshLeaderPanel();
    } catch (error) {
      toast(`提交回答失败：${error.message}`, 'error');
    } finally {
      state.questionSendingId = null;
      updateQuestionViews();
    }
  }

  function conversationRoundStatusLabel(status) {
    if (status === 'running') return '进行中';
    if (!status || status === 'unknown') return '—';
    return turnReasonLabel(status);
  }

  function conversationRoundsHtml(rounds, emptyText = '暂无对话输出。') {
    const list = Array.isArray(rounds) ? rounds : [];
    if (!list.length) return `<div class="conversation-empty">${esc(emptyText)}</div>`;
    return `<div class="conversation-rounds">${list.map((round) => {
      const user = Array.isArray(round?.user) ? round.user : [];
      const assistant = Array.isArray(round?.assistant) ? round.assistant : [];
      const status = round?.status || 'unknown';
      return `<article class="conversation-round">
        <div class="conversation-round-head">
          <span class="conversation-round-title">第 ${esc(round?.turn ?? '—')} 轮</span>
          <span class="conversation-round-status status-${esc(status)}">${esc(conversationRoundStatusLabel(status))}</span>
          <span class="conversation-round-time">${esc(fmtClock(round?.endedAt || round?.startedAt))}</span>
        </div>
        ${user.map((item) => `<div class="conversation-message user">
          <span class="conversation-speaker">你</span>
          <div class="conversation-bubble">${esc(item.text)}</div>
        </div>`).join('')}
        ${assistant.map((item) => `<div class="conversation-message assistant">
          <span class="conversation-speaker">Agent</span>
          <div class="conversation-bubble">${esc(item.text)}</div>
        </div>`).join('')}
        ${!user.length && !assistant.length ? '<div class="conversation-round-empty">本轮没有可显示的文本输出。</div>' : ''}
      </article>`;
    }).join('')}</div>`;
  }

  function conversationCardHtml(rounds, options = {}) {
    const list = Array.isArray(rounds) ? rounds : [];
    const extra = options.extra || '';
    return `<section class="card conversation-card ${options.className || ''}">
      <div class="card-head bordered">
        <div class="card-title-group">
          <h3 class="card-title">${esc(options.title || '每轮对话输出')}</h3>
          <p class="card-sub">${esc(options.subtitle || '按对话轮次显示你发送的内容与 Agent 每轮回复')}</p>
        </div>
        <span class="badge badge-version">${list.length} 轮</span>
      </div>
      <div class="card-body conversation-body">
        ${extra}
        ${conversationRoundsHtml(list, options.emptyText || '暂无对话输出。')}
      </div>
    </section>`;
  }

  function dshEventTone(kind) {
    if (kind === 'error') return 'error';
    if (kind === 'assistant') return 'assistant';
    if (kind === 'user') return 'user';
    if (kind === 'tool' || kind === 'tool-result') return 'tool';
    if (kind === 'command' || kind === 'command-result') return 'command';
    if (kind === 'turn-start' || kind === 'turn-end') return 'turn';
    return 'neutral';
  }

  function dshSessionsFor(info) {
    return info.snapshot?.sessions || [];
  }

  function dshSelectedSession(info = dshConnectionInfo()) {
    if (!state.dshSelectedSessionId) return null;
    return dshSessionsFor(info).find((item) => item.id === state.dshSelectedSessionId) || null;
  }

  function syncDshSelection() {
    const info = dshConnectionInfo();
    if (!info.connected) return;
    const sessions = dshSessionsFor(info);
    if (state.dshPendingSessionId && sessions.some((item) => item.id === state.dshPendingSessionId)) {
      state.dshPendingSessionId = null;
    }
    if (state.dshSelectedSessionId && sessions.some((item) => item.id === state.dshSelectedSessionId)) return;
    // A newly created session may not be in the SSE snapshot for a moment; keep the selection.
    if (state.dshSelectedSessionId && state.dshPendingSessionId === state.dshSelectedSessionId) return;
    const running = sessions.find((item) => item.running);
    const next = running || sessions[0];
    state.dshSelectedSessionId = next ? next.id : null;
  }

  async function refreshDshState() {
    if (state.dshRefreshing) return;
    state.dshRefreshing = true;
    try {
      const data = await api('/api/dsh/state');
      state.dshState = data;
      state.dshLastError = null;
      syncDshSelection();
    } catch (error) {
      state.dshLastError = error.message;
    } finally {
      state.dshRefreshing = false;
      updateSidebarDsh();
      if (state.view === 'dsh') {
        updateDshDom();
        void refreshDshConversation();
      }
    }
  }

  function updateSidebarDsh() {
    const info = dshConnectionInfo();
    const label = $('#sidebar-dsh-label');
    const dot = $('#sidebar-dsh-dot');
    const navCount = $('#nav-dsh-count');
    if (!label || !dot) return;
    if (info.connected) {
      const counts = dshCounts(info);
      label.textContent = `DSH 已连接 · ${counts.running} 运行中`;
      dot.className = 'status-dot';
      if (navCount) navCount.textContent = counts.running;
    } else {
      label.textContent = info.loaded ? 'DSH 等待连接' : 'DSH 检测中…';
      dot.className = 'status-dot wait';
      if (navCount) navCount.textContent = '—';
    }
  }

  function dshBannerHtml(info) {
    if (!info.loaded) {
      return `<div class="dsh-banner loading">
        <div class="dsh-banner-icon">${icon('activity', 21)}</div>
        <div><h3>正在读取 DSH 状态…</h3><p>正在连接本地桥接服务，实时状态会在这里自动出现。</p></div>
      </div>`;
    }
    if (!info.connected) {
      return `<div class="dsh-banner offline">
        <div class="dsh-banner-icon">${icon('activity', 21)}</div>
        <div>
          <h3>等待 DSH 连接</h3>
          <p>${esc(info.error || '未检测到 DSH 桥接，请确认 DSH 正在运行且已启用 agent-bridge 插件。')}</p>
          <p class="dsh-banner-note">确认 DSH 正在运行，并在插件中启用 “Agent 实时桥接”。连接恢复后此列表会自动同步，无需操作本应用。</p>
        </div>
      </div>`;
    }
    const bridge = info.snapshot?.bridge || info.bridge || {};
    const dsh = info.snapshot?.dsh || {};
    const versions = [dsh.version ? `DSH ${dsh.version}` : null, bridge.version ? `桥接 v${bridge.version}` : null].filter(Boolean).join(' · ');
    return `<div class="dsh-banner online">
      <div class="dsh-banner-icon">${icon('activity', 21)}</div>
      <div>
        <h3>DSH 已连接 <span class="dsh-online-dot"></span></h3>
        <p>${esc(versions || '运行中')}${bridge.pid ? ` · 进程 ${bridge.pid}` : ''} · 本地回环通道 · 令牌鉴权</p>
      </div>
      <div class="dsh-banner-meta">
        <span class="dsh-sync">最后同步 ${esc(fmtClock(info.receivedAt))}</span>
      </div>
    </div>`;
  }

  function dshMetricsHtml(info) {
    if (!info.connected) return '';
    const counts = dshCounts(info);
    const events = info.snapshot?.events?.length || 0;
    return `<section class="stats-grid dsh-metrics-grid">
      ${statCard('activity', 'indigo', counts.running || 0, '正在运行', counts.running ? '有活动轮次进行中' : '当前没有运行中的轮次')}
      ${statCard('chat', 'teal', counts.idle || 0, '空闲在线', '已激活、可立即接收指令')}
      ${statCard('layers', 'amber', counts.total || 0, '全部会话', `${counts.cold || 0} 个冷会话仅在需要时恢复`)}
      ${statCard('clock', 'rose', events, '最近动态', 'SSE 实时推送，最多保留 80 条')}
    </section>`;
  }

  function dshSessionCardHtml(session) {
    const active = session.id === state.dshSelectedSessionId;
    const statusClass = dshStatusClass(session.status);
    const title = session.title || `未命名会话 · ${session.id.slice(-6)}`;
    const metaParts = [];
    if (session.cwd) metaParts.push(truncateMiddle(session.cwd, 46));
    if (session.turn) metaParts.push(`第 ${session.turn} 轮`);
    const declared = session.declaredStatus;
    const activity = declared?.status
      ? declared.status
      : (session.currentTool
        ? `正在调用 ${session.currentTool}`
        : (session.lastActivity?.text || (session.status === 'running' ? '正在处理…' : session.status === 'idle' ? '等待下一条指令' : '未激活，发送指令时自动恢复')));
    return `<button class="dsh-session-card ${statusClass} ${active ? 'active' : ''}" type="button" data-action="dsh-select-session" data-id="${esc(session.id)}" title="单击选择，双击进入 Agent Leader 面板">
      <span class="dsh-session-top">
        <span class="dsh-session-title">${esc(title)}</span>
        <span class="dsh-status-pill ${statusClass}"><span class="dsh-status-dot"></span>${esc(dshStatusLabel(session.status))}</span>
      </span>
      <span class="dsh-session-id mono">${esc(session.id)}</span>
      <span class="dsh-session-activity ${declared?.status ? 'declared' : ''}">${declared?.phase ? `${esc(agentPhaseLabel(declared.phase))} · ` : ''}${esc(clipText(activity, 88))}</span>
      <span class="dsh-session-meta">
        <span>${esc(metaParts.join(' · ') || '—')}</span>
        <span>${esc(fmtClock(session.updatedAt || session.lastEventAt))}</span>
      </span>
    </button>`;
  }

  function dshSessionsHtml(info) {
    if (!info.connected) {
      return `<div class="empty-inline">
        <div class="empty-icon">${icon('activity', 22)}</div>
        <h3>等待 DSH 连接</h3>
        <p>连接建立后，这里会自动显示 DSH 的实时会话列表与运行状态。</p>
      </div>`;
    }
    const sessions = dshSessionsFor(info);
    if (!sessions.length) {
      return emptyInlineHtml('chat', '还没有可见会话', '可以先新建一个会话，或在 DSH 中开始对话后回到这里。', 'dsh-new-session', '新建会话');
    }
    return sessions.map(dshSessionCardHtml).join('');
  }

  function dshSessionDetailHtml(info) {
    if (!info.connected) {
      return `<div class="card-body"><p class="dsh-detail-placeholder">连接 DSH 后，选择一个会话即可查看详情并发送指令。</p></div>`;
    }
    const session = dshSelectedSession(info);
    if (!session) {
      return `<div class="card-body">${emptyInlineHtml('target', '还没有选择会话', '从左侧选择一个会话，或新建会话后发送第一条指令。', 'dsh-new-session', '新建会话')}</div>`;
    }
    const statusClass = dshStatusClass(session.status);
    const turnText = session.turn != null
      ? `第 ${session.turn} 轮${session.step != null ? ` · 步骤 ${session.step}` : ''}`
      : '—';
    return `<div class="dsh-detail-head">
        <div class="dsh-detail-title-row">
          <div style="min-width:0">
            <div class="section-label">${icon('target', 13)}指令目标</div>
            <h3 class="dsh-detail-title">${esc(session.title || '未命名会话')}</h3>
            <div class="dsh-detail-id mono">${esc(session.id)}</div>
          </div>
          <div class="dsh-detail-actions">
            <span class="dsh-status-pill ${statusClass}"><span class="dsh-status-dot"></span>${esc(dshStatusLabel(session.status))}</span>
            ${session.currentTool ? `<span class="chip chip-tech">${icon('code', 12)}${esc(session.currentTool)}</span>` : ''}
            <button class="btn btn-secondary btn-sm" type="button" data-action="dsh-open-leader">${icon('layers', 13)}Leader 面板</button>
          </div>
        </div>
      </div>
      <div class="dsh-detail-body">
        <div class="dsh-detail-facts">
          <div><span>工作目录</span><b class="mono" title="${esc(session.cwd || '')}">${esc(session.cwd || '—')}</b></div>
          <div><span>轮次 / 步骤</span><b>${esc(turnText)}</b></div>
          <div><span>最近事件</span><b>${esc(fmtClock(session.lastEventAt || session.updatedAt))}</b></div>
        </div>
        ${agentDeclaredStatusHtml(session.declaredStatus)}
        ${session.lastAssistantText ? `<div class="dsh-snippet"><span>最近助手输出</span><p>${esc(clipText(session.lastAssistantText, 280))}</p></div>` : ''}
        ${session.lastUserText ? `<div class="dsh-snippet user"><span>最近用户输入</span><p>${esc(clipText(session.lastUserText, 200))}</p></div>` : ''}
        ${session.lastError ? `<div class="dsh-snippet error"><span>最近错误</span><p>${esc(session.lastError)}</p></div>` : ''}
        ${!session.lastAssistantText && !session.lastUserText && !session.lastError ? '<p class="dsh-detail-placeholder">尚未捕获该会话的实时事件。发送指令或 DSH 中出现新活动后，这里会显示最近的输入、输出与错误。</p>' : ''}
      </div>`;
  }

  function dshTargetOptionsHtml(info) {
    const sessions = dshSessionsFor(info);
    const selected = state.dshSelectedSessionId;
    let html = `<option value="">${sessions.length ? '请选择会话…' : '暂无会话'}</option>`;
    const seen = new Set();
    for (const session of sessions) {
      seen.add(session.id);
      html += `<option value="${esc(session.id)}" ${session.id === selected ? 'selected' : ''}>${esc(session.title || session.id)} · ${esc(dshStatusLabel(session.status))}</option>`;
    }
    if (selected && !seen.has(selected)) {
      html += `<option value="${esc(selected)}" selected>新会话 · ${esc(selected)}</option>`;
    }
    return html;
  }

  function refreshDshTargetOptions(info = dshConnectionInfo()) {
    const select = $('#dsh-target');
    if (!select) return;
    const sessions = dshSessionsFor(info);
    const signature = JSON.stringify([state.dshSelectedSessionId, ...sessions.map((item) => [item.id, item.title, item.status])]);
    if (select.dataset.sig !== signature) {
      select.innerHTML = dshTargetOptionsHtml(info);
      select.dataset.sig = signature;
    }
    const wanted = state.dshSelectedSessionId || '';
    if (select.value !== wanted) select.value = wanted;
  }

  function dshTargetChipHtml(info) {
    if (!info.connected) return `${icon('activity', 12)}未连接`;
    const session = dshSelectedSession(info);
    if (!session) return `${icon('target', 12)}未选择`;
    return `${icon('target', 12)}${esc(truncateMiddle(session.title || session.id, 30))}`;
  }

  function updateDshCharCount() {
    const input = $('#dsh-command-input');
    const counter = $('#dsh-char-count');
    if (!input || !counter) return;
    counter.textContent = `${input.value.length} / 20000`;
  }

  function updateDshComposerState(info = dshConnectionInfo()) {
    const pending = state.dshActionPending;
    const session = dshSelectedSession(info);
    const sendBtn = $('#dsh-send-btn');
    if (sendBtn) {
      sendBtn.disabled = !info.connected || !state.dshSelectedSessionId || pending;
      sendBtn.innerHTML = `${icon('send', 15)}${pending ? '发送中…' : '发送指令'}`;
    }
    const cancelBtn = $('[data-action="dsh-cancel"]');
    const canCancel = info.connected && session && (session.status === 'running' || session.status === 'idle') && !pending;
    if (cancelBtn) cancelBtn.disabled = !canCancel;
    const chip = $('#dsh-target-chip');
    if (chip) chip.innerHTML = dshTargetChipHtml(info);
    const feedback = $('#dsh-action-feedback');
    if (feedback) {
      const item = state.dshFeedback;
      feedback.className = `dsh-feedback ${item?.type || ''}`;
      feedback.textContent = item?.message || '';
    }
    const sendHint = $('#dsh-target-hint');
    if (sendHint) {
      sendHint.textContent = !info.connected ? 'DSH 未连接' : session ? `将发送到「${session.title || session.id}」` : '请选择目标会话';
    }
  }

  function dshActivityHtml(info) {
    if (!info.connected) {
      return '<div class="dsh-activity-empty">连接 DSH 后，这里会实时出现会话开始、工具调用、助手输出等事件。</div>';
    }
    const events = info.snapshot?.events || [];
    if (!events.length) {
      return '<div class="dsh-activity-empty">还没有事件。DSH 中有新活动时会自动出现，无需刷新。</div>';
    }
    return `<div class="dsh-event-list">${events.map((event) => {
      const tone = dshEventTone(event.kind);
      const label = DSH_EVENT_LABEL[event.kind] || event.kind || '事件';
      return `<button class="dsh-event-row" type="button" data-action="dsh-select-session" data-id="${esc(event.sessionId)}">
        <span class="dsh-event-time mono">${esc(fmtClock(event.time))}</span>
        <span class="dsh-event-chip tone-${tone}">${esc(label)}</span>
        <span class="dsh-event-main">
          <span class="dsh-event-session">${esc(event.sessionTitle || event.sessionId)}</span>
          <span class="dsh-event-text">${esc(event.text)}</span>
        </span>
      </button>`;
    }).join('')}</div>`;
  }

  async function refreshDshConversation(force = false) {
    if (state.view !== 'dsh') return;
    const info = dshConnectionInfo();
    const session = dshSelectedSession(info);
    if (!session) return;
    const sig = [session.id, session.lastEventAt || '', session.status || '', info.snapshot?.revision || 0].join('|');
    if (!force && state.dshConversation?.sessionId === session.id && state.dshConversation.sig === sig) return;
    const seq = ++state.dshConversationSeq;
    state.dshConversationLoading = true;
    try {
      const data = await api(`/api/dsh/conversation?session_id=${encodeURIComponent(session.id)}`);
      if (seq !== state.dshConversationSeq) return;
      state.dshConversation = {
        sessionId: session.id,
        sig,
        rounds: Array.isArray(data.rounds) ? data.rounds : [],
        error: null,
      };
    } catch (error) {
      if (seq !== state.dshConversationSeq) return;
      state.dshConversation = {
        sessionId: session.id,
        sig,
        rounds: state.dshConversation?.sessionId === session.id ? state.dshConversation.rounds : [],
        error: error.message,
      };
    } finally {
      if (seq === state.dshConversationSeq) {
        state.dshConversationLoading = false;
        if (state.view === 'dsh') updateDshDom();
      }
    }
  }

  function dshConversationHtml(info) {
    if (!info.connected) return '';
    const session = dshSelectedSession(info);
    if (!session) {
      return conversationCardHtml([], {
        title: '每轮对话输出',
        subtitle: '选择会话后显示每轮用户输入与 Agent 输出',
        emptyText: '请先选择一个会话。',
        className: 'dsh-conversation-card',
      });
    }
    const conversation = state.dshConversation?.sessionId === session.id ? state.dshConversation : null;
    const rounds = conversation?.rounds || [];
    const extra = conversation?.error
      ? `<div class="conversation-error">${icon('alert', 14)}<span>${esc(conversation.error)}</span></div>`
      : '';
    const emptyText = conversation
      ? '该会话还没有可显示的文本轮次。'
      : (state.dshConversationLoading ? '正在读取对话输出…' : '该会话还没有可显示的文本轮次。');
    return conversationCardHtml(rounds, {
      title: `每轮对话输出 · ${session.title || session.id}`,
      subtitle: '按对话轮次显示你发送给 Agent 的内容与 Agent 每轮回复',
      emptyText,
      className: 'dsh-conversation-card',
      extra,
    });
  }

  function dshViewHtml() {
    const info = dshConnectionInfo();
    const session = dshSelectedSession(info);
    const events = info.snapshot?.events || [];
    return `
      <div id="dsh-bridge-banner">${dshBannerHtml(info)}</div>
      <div id="dsh-metrics">${dshMetricsHtml(info)}</div>
      <div id="dsh-questions">${pendingQuestionsHtml(info.snapshot?.questions || [])}</div>
      <section class="dsh-layout">
        <div class="card dsh-sessions-card">
          <div class="card-head bordered">
            <div class="card-title-group">
              <h3 class="card-title">DSH 会话</h3>
              <p class="card-sub">单击选择指令目标 · 双击进入 Agent Leader 面板</p>
            </div>
            <span class="badge badge-version" id="dsh-total-badge">${info.snapshot ? `${dshCounts(info).total} 个` : '—'}</span>
          </div>
          <div class="dsh-sessions-scroll" id="dsh-sessions">${dshSessionsHtml(info)}</div>
        </div>
        <div class="dsh-main-col">
          <div class="card dsh-detail-card" id="dsh-session-detail">${dshSessionDetailHtml(info)}</div>
          <div class="card dsh-composer-card">
            <div class="card-head">
              <div class="card-title-group">
                <h3 class="card-title">发送指令</h3>
                <p class="card-sub">普通文本发给模型；以 / 开头则作为 DSH 斜杠指令执行</p>
              </div>
              <span class="dsh-hint-chip" id="dsh-target-chip">${dshTargetChipHtml(info)}</span>
            </div>
            <div class="card-body">
              <div class="dsh-composer-grid">
                <div class="field">
                  <label for="dsh-target">目标会话</label>
                  <select id="dsh-target" class="select">${dshTargetOptionsHtml(info)}</select>
                  <span class="field-hint" id="dsh-target-hint">${!info.connected ? 'DSH 未连接' : session ? `将发送到「${esc(session.title || session.id)}」` : '请选择目标会话'}</span>
                </div>
                <div class="field">
                  <label for="dsh-mode">发送方式</label>
                  <select id="dsh-mode" class="select">
                    <option value="queue" ${state.dshMode === 'queue' ? 'selected' : ''}>排队（下一轮）</option>
                    <option value="steer" ${state.dshMode === 'steer' ? 'selected' : ''}>引导（最近步骤边界）</option>
                  </select>
                  <span class="field-hint">排队不打断当前轮次；引导在最近的步骤边界插入。</span>
                </div>
              </div>
              <div class="field" style="margin-top:12px">
                <label for="dsh-command-input">指令内容 <span class="char-count" id="dsh-char-count">${state.dshDraft.length} / 20000</span></label>
                <textarea id="dsh-command-input" class="textarea dsh-textarea" rows="4" maxlength="20000" placeholder="例如：把刚才的测试结果整理成变更说明…&#10;以 / 开头可执行斜杠指令，例如 /compact">${esc(state.dshDraft)}</textarea>
                <span class="field-hint">Ctrl + Enter 快速发送。目标会话未激活时，DSH 会自动恢复后再接收指令。</span>
              </div>
              <div id="dsh-action-feedback" class="dsh-feedback ${state.dshFeedback?.type || ''}">${esc(state.dshFeedback?.message || '')}</div>
              <div class="dsh-composer-foot">
                <button class="btn btn-danger btn-sm" type="button" data-action="dsh-cancel" ${!info.connected || !session || !['running', 'idle'].includes(session.status) || state.dshActionPending ? 'disabled' : ''}>${icon('stop', 14)}停止当前轮次</button>
                <span class="dsh-composer-spacer"></span>
                <span class="dsh-send-hint">${icon('shield', 13)}经本地桥接令牌转发</span>
                <button class="btn btn-primary" type="button" data-action="dsh-send" id="dsh-send-btn" ${!info.connected || !state.dshSelectedSessionId || state.dshActionPending ? 'disabled' : ''}>${icon('send', 15)}发送指令</button>
              </div>
            </div>
          </div>
          <div class="card dsh-activity-card">
            <div class="card-head">
              <div class="card-title-group">
                <h3 class="card-title">实时动态</h3>
                <p class="card-sub">由 DSH 事件流实时推送，保留最近 ${events.length} 条</p>
              </div>
              <span class="dsh-live-tag ${info.connected ? 'on' : ''}">${info.connected ? '<span class="dsh-pulse"></span>LIVE' : 'OFFLINE'}</span>
            </div>
            <div class="card-body dsh-activity-body" id="dsh-activity">${dshActivityHtml(info)}</div>
          </div>
          <div id="dsh-conversation">${dshConversationHtml(info)}</div>
        </div>
      </section>`;
  }

  function updateDshSection(selector, signature, html, preserveScroll = false) {
    const element = $(selector);
    if (!element) return;
    if (element.dataset.sig === signature) return;
    const scrollTop = preserveScroll ? element.scrollTop : 0;
    element.innerHTML = html;
    element.dataset.sig = signature;
    if (preserveScroll) element.scrollTop = scrollTop;
  }

  function updateDshDom() {
    if (state.view !== 'dsh') return;
    const info = dshConnectionInfo();
    const sessions = dshSessionsFor(info);
    const events = info.snapshot?.events || [];
    updateDshSection(
      '#dsh-bridge-banner',
      JSON.stringify([info.loaded, info.connected, info.error, info.receivedAt, info.snapshot?.revision]),
      dshBannerHtml(info),
    );
    updateDshSection('#dsh-metrics', JSON.stringify([info.connected, dshCounts(info), events.length]), dshMetricsHtml(info));
    updateDshSection(
      '#dsh-questions',
      JSON.stringify([info.connected, state.questionSendingId, info.snapshot?.questions || []]),
      pendingQuestionsHtml(info.snapshot?.questions || []),
    );
    updateDshSection(
      '#dsh-sessions',
      JSON.stringify([info.connected, state.dshSelectedSessionId, sessions]),
      dshSessionsHtml(info),
      true,
    );
    updateDshSection(
      '#dsh-session-detail',
      JSON.stringify([info.connected, dshSelectedSession(info)]),
      dshSessionDetailHtml(info),
    );
    updateDshSection(
      '#dsh-activity',
      JSON.stringify([info.connected, events]),
      dshActivityHtml(info),
      true,
    );
    const currentSession = dshSelectedSession(info);
    updateDshSection(
      '#dsh-conversation',
      JSON.stringify([
        info.connected,
        currentSession?.id || '',
        currentSession?.title || '',
        state.dshConversation?.sessionId === currentSession?.id ? state.dshConversation?.rounds || [] : null,
        state.dshConversation?.sessionId === currentSession?.id ? state.dshConversation?.error || '' : '',
        state.dshConversationLoading,
      ]),
      dshConversationHtml(info),
    );
    const totalBadge = $('#dsh-total-badge');
    if (totalBadge) totalBadge.textContent = info.snapshot ? `${dshCounts(info).total} 个` : '—';
    const liveTag = $('.dsh-live-tag');
    if (liveTag) {
      liveTag.className = `dsh-live-tag ${info.connected ? 'on' : ''}`;
      liveTag.innerHTML = info.connected ? '<span class="dsh-pulse"></span>LIVE' : 'OFFLINE';
    }
    const activitySub = $('.dsh-activity-card .card-sub');
    if (activitySub) activitySub.textContent = `由 DSH 事件流实时推送，保留最近 ${events.length} 条`;
    refreshDshTargetOptions(info);
    updateDshComposerState(info);
    updateDshCharCount();
  }

  /* ---------------- Agent Leader panel ---------------- */

  function clampLeaderValue(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function resetLeaderZoom(applyToDom = true) {
    state.leaderZoom = { scale: 1, x: 0, y: 0 };
    state.leaderPan = null;
    if (applyToDom) applyLeaderZoomToDom();
  }

  function leaderCanvasRect() {
    const viewport = $('#leader-canvas-viewport');
    return viewport ? viewport.getBoundingClientRect() : null;
  }

  function clampLeaderPan(x, y, scale) {
    const rect = leaderCanvasRect();
    const width = rect?.width || 720;
    const height = rect?.height || 520;
    const maxX = Math.max(0, ((scale - 1) * width) / 2);
    const maxY = Math.max(0, ((scale - 1) * height) / 2);
    return { x: clampLeaderValue(x, -maxX, maxX), y: clampLeaderValue(y, -maxY, maxY) };
  }

  function setLeaderZoom(nextScale, clientX = null, clientY = null) {
    const zoom = state.leaderZoom;
    const oldScale = Number(zoom.scale) || 1;
    const scale = clampLeaderValue(Number(nextScale) || 1, LEADER_ZOOM_MIN, LEADER_ZOOM_MAX);
    if (Math.abs(scale - oldScale) < 0.0005) return;
    const rect = leaderCanvasRect();
    if (rect && clientX != null && clientY != null) {
      const focusX = clientX - (rect.left + rect.width / 2);
      const focusY = clientY - (rect.top + rect.height / 2);
      zoom.x = focusX - (focusX - zoom.x) * (scale / oldScale);
      zoom.y = focusY - (focusY - zoom.y) * (scale / oldScale);
    } else {
      zoom.x *= scale / oldScale;
      zoom.y *= scale / oldScale;
    }
    zoom.scale = scale;
    if (scale <= 1) {
      zoom.x = 0;
      zoom.y = 0;
    } else {
      const clamped = clampLeaderPan(zoom.x, zoom.y, scale);
      zoom.x = clamped.x;
      zoom.y = clamped.y;
    }
    applyLeaderZoomToDom();
  }

  function stepLeaderZoom(direction) {
    const rect = leaderCanvasRect();
    const nextScale = state.leaderZoom.scale + direction * LEADER_ZOOM_STEP;
    setLeaderZoom(
      nextScale,
      rect ? rect.left + rect.width / 2 : null,
      rect ? rect.top + rect.height / 2 : null,
    );
  }

  function applyLeaderZoomToDom() {
    const zoom = state.leaderZoom || { scale: 1, x: 0, y: 0 };
    const scale = clampLeaderValue(Number(zoom.scale) || 1, LEADER_ZOOM_MIN, LEADER_ZOOM_MAX);
    const stage = $('#leader-canvas-stage');
    const viewport = $('#leader-canvas-viewport');
    if (stage) {
      stage.style.transform = `translate(${Number(zoom.x || 0).toFixed(2)}px, ${Number(zoom.y || 0).toFixed(2)}px) scale(${scale.toFixed(4)})`;
    }
    if (viewport) {
      if (viewport.scrollLeft || viewport.scrollTop) {
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      }
      viewport.classList.toggle('is-zoomed', scale > 1.0001);
      viewport.classList.toggle('is-panning', Boolean(state.leaderPan));
    }
    const value = $('#leader-zoom-value');
    if (value) {
      const text = `${Math.round(scale * 100)}%`;
      if (value.textContent !== text) value.textContent = text;
      value.title = `当前缩放 ${text}，点击恢复 100%`;
      value.setAttribute('aria-label', `当前缩放 ${text}，点击恢复 100%`);
    }
    const zoomOut = $('#leader-zoom-out-btn');
    if (zoomOut) zoomOut.disabled = scale <= LEADER_ZOOM_MIN + 0.0001;
    const zoomIn = $('#leader-zoom-in-btn');
    if (zoomIn) zoomIn.disabled = scale >= LEADER_ZOOM_MAX - 0.0001;
  }

  function currentLeaderSkill() {
    return state.leader?.data?.leaderSkill || null;
  }

  function leaderSkillButtonModel() {
    const data = state.leader?.data;
    const skill = data?.leaderSkill || null;
    const pending = state.leaderSkillPending;
    const loaded = Boolean(skill?.loaded);
    const unavailable = Boolean(skill && skill.available === false);
    const disabled = pending || !state.leader?.sessionId || !data || unavailable;
    const label = pending ? '装载中…' : loaded ? '重新装载' : '装载 Leader Skill';
    const file = skill?.file || '';
    let title;
    if (unavailable) {
      title = skill?.error || 'Leader Skill 文件不可用';
    } else if (loaded) {
      title = `重新读取工作区 Leader Skill 并再次注入当前会话${file ? `：${file}` : ''}`;
    } else {
      title = `从工作区动态装载 Leader Skill 并注入当前会话${file ? `：${file}` : ''}`;
    }
    const key = [
      pending ? 'pending' : loaded ? 'loaded' : 'idle',
      disabled ? 'disabled' : 'enabled',
      unavailable ? 'unavailable' : 'available',
      state.leader?.sessionId || '',
    ].join('|');
    const html = `<button class="btn btn-primary leader-skill-btn" id="leader-skill-btn" type="button" data-action="leader-load-skill" data-skill-key="${esc(key)}" title="${esc(title)}" aria-label="${esc(title)}" ${disabled ? 'disabled' : ''}>${icon('sparkles', 14)}${esc(label)}</button>`;
    return { key, html };
  }

  function leaderSkillButtonHtml() {
    return leaderSkillButtonModel().html;
  }

  function syncLeaderSkillButton() {
    if (state.view !== 'leader') return;
    const existing = $('#leader-skill-btn');
    if (!existing) return;
    const model = leaderSkillButtonModel();
    if (existing.dataset.skillKey !== model.key) existing.outerHTML = model.html;
  }

  function leaderSkillBannerHtml() {
    const feedback = state.leaderSkillFeedback;
    if (feedback) {
      const error = feedback.type === 'error';
      return `<div class="leader-skill-banner ${error ? 'error' : 'success'}" role="${error ? 'alert' : 'status'}">
        ${icon(error ? 'alert' : 'sparkles', 15)}
        <div><b>${esc(feedback.message)}</b>${feedback.detail ? `<span>${esc(feedback.detail)}</span>` : ''}</div>
      </div>`;
    }
    const skill = currentLeaderSkill();
    if (skill && skill.available === false) {
      return `<div class="leader-skill-banner error" role="alert">${icon('alert', 15)}<div><b>Leader Skill 文件不可用</b><span>${esc(skill.error || '请检查工作区中的 Leader Skill 文件')}</span></div></div>`;
    }
    return '';
  }

  async function loadLeaderSkill() {
    const current = state.leader;
    const sessionId = current?.sessionId;
    if (!sessionId || state.leaderSkillPending) return;
    const skill = current?.data?.leaderSkill;
    if (skill && skill.available === false) {
      toast(skill.error || 'Leader Skill 文件不可用', 'error');
      return;
    }
    state.leaderSkillPending = true;
    state.leaderSkillFeedback = null;
    updateLeaderDom();
    try {
      const result = await api('/api/dsh/actions', {
        method: 'POST',
        body: { action: 'load_leader_skill', session_id: sessionId },
      });
      if (state.leader?.sessionId === sessionId) {
        const modeText = result.mode === 'steer' ? '引导模式' : '排队模式';
        const file = result.skill?.file || result.leaderSkill?.file || skill?.file || '';
        const effect = result.mode === 'steer' ? '将在最近步骤边界按该 skill 执行' : '将在下一轮按该 skill 执行';
        state.leaderSkillFeedback = {
          type: 'success',
          message: `Leader Skill 已装载并注入当前会话（${modeText}）`,
          detail: [file, effect].filter(Boolean).join(' · '),
        };
        if (state.leader.data && result.leaderSkill) {
          state.leader.data = {
            ...state.leader.data,
            leaderSkill: { ...(state.leader.data.leaderSkill || {}), ...result.leaderSkill },
          };
        }
        toast('Leader Skill 已装载，并已注入当前会话', 'success');
      }
    } catch (error) {
      if (state.leader?.sessionId === sessionId) {
        const message = error?.message || String(error);
        state.leaderSkillFeedback = { type: 'error', message: `装载 Leader Skill 失败：${message}` };
        toast(`装载 Leader Skill 失败：${message}`, 'error');
      }
    } finally {
      state.leaderSkillPending = false;
      if (state.view === 'leader') updateLeaderDom();
    }
  }

  async function openLeaderPanel(sessionId) {
    if (!sessionId) return;
    const same = state.leader?.sessionId === sessionId;
    if (state.view !== 'leader' || !same) resetLeaderZoom(false);
    state.leaderSkillPending = false;
    state.leaderSkillFeedback = null;
    state.leaderDraft = '';
    state.leaderSending = false;
    state.leaderSendFeedback = null;
    state.leader = {
      sessionId,
      data: same ? state.leader?.data || null : null,
      error: null,
      loading: !same || !state.leader?.data,
      lastRefreshAt: same ? state.leader?.lastRefreshAt || null : null,
    };
    state.leaderRefreshing = false;
    state.view = 'leader';
    render();
    await refreshLeaderPanel();
  }

  async function backToDshLive() {
    state.leaderPan = null;
    state.view = 'dsh';
    render();
    await refreshDshState();
  }

  async function refreshLeaderPanel() {
    if (state.leaderRefreshing) return;
    const current = state.leader;
    if (!current?.sessionId) return;
    state.leaderRefreshing = true;
    try {
      const data = await api(`/api/dsh/leader?session_id=${encodeURIComponent(current.sessionId)}`);
      if (state.leader?.sessionId === current.sessionId) {
        state.leader.data = data;
        state.leader.error = null;
        state.leader.loading = false;
        state.leader.lastRefreshAt = Date.now();
      }
    } catch (error) {
      if (state.leader?.sessionId === current.sessionId) {
        state.leader.error = error.message;
        state.leader.loading = false;
      }
    } finally {
      state.leaderRefreshing = false;
      if (state.view === 'leader') updateLeaderDom();
    }
  }

  function leaderViewHtml() {
    return `<div id="leader-root" data-sig="">${leaderContentHtml(state.leader)}</div>`;
  }

  function updateLeaderDom() {
    if (state.view !== 'leader') return;
    const root = $('#leader-root');
    if (!root) return;
    const current = state.leader;
    const data = current?.data;
    const uiState = [state.leaderSkillPending, state.leaderSkillFeedback, state.leaderSending, state.leaderSendFeedback, state.questionSendingId];
    let signature;
    if (!data) {
      signature = JSON.stringify([current?.sessionId || '', current?.error || '', Boolean(current?.loading), ...uiState]);
    } else {
      const stable = { ...data };
      delete stable.generatedAt;
      signature = JSON.stringify([stable, current?.error || '', ...uiState]);
    }
    if (root.dataset.sig === signature) return;
    const main = $('.main');
    const scrollTop = main ? main.scrollTop : 0;
    const active = document.activeElement;
    const activeId = active && root.contains(active) ? active.id || '' : '';
    const selectionStart = activeId && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    const selectionEnd = activeId && typeof active.selectionEnd === 'number' ? active.selectionEnd : null;
    root.innerHTML = leaderContentHtml(current);
    root.dataset.sig = signature;
    if (main) main.scrollTop = scrollTop;
    if (activeId) {
      const focused = root.querySelector(`#${activeId}`);
      if (focused) {
        try {
          focused.focus({ preventScroll: true });
          if (selectionStart != null && typeof focused.setSelectionRange === 'function') {
            focused.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
          }
        } catch {}
      }
    }
    applyLeaderZoomToDom();
    syncLeaderSkillButton();
  }

  function leaderContentHtml(current) {
    const lead = current || {};
    if (!lead.sessionId) {
      return `<div class="card leader-state-card"><div class="empty-inline">
        <div class="empty-icon">${icon('target', 22)}</div>
        <h3>还没有选择 Leader</h3>
        <p>从 DSH 实时列表双击一个会话，即可查看以 Leader 为中心的智能体协作画布。</p>
        <button class="btn btn-secondary btn-sm" type="button" data-action="leader-back">${icon('back', 14)}返回 DSH 实时</button>
      </div></div>`;
    }
    if (!lead.data) {
      if (lead.error) {
        return `<div class="card leader-state-card"><div class="empty-inline">
          <div class="empty-icon">${icon('alert', 22)}</div>
          <h3>无法打开 Agent Leader 面板</h3>
          <p>${esc(lead.error)}。页面会自动重试，无需手动刷新。</p>
          <div class="leader-state-actions">
            <button class="btn btn-secondary btn-sm" type="button" data-action="leader-back">${icon('back', 14)}返回 DSH 实时</button>
          </div>
        </div></div>`;
      }
      return `<div class="card leader-state-card"><div class="loading-state" style="min-height:380px"><span class="spinner"></span><span>正在读取 Agent Leader 面板数据…</span></div></div>`;
    }
    const data = lead.data;
    const stale = lead.error
      ? `<div class="leader-stale-banner">${icon('alert', 14)}最近一次刷新失败：${esc(lead.error)}。当前展示上次成功获取的数据。</div>`
      : '';
    return `${leaderSummaryHtml(data)}${stale}${pendingQuestionsHtml(data.questions || [])}${leaderSkillBannerHtml()}
      <div class="leader-layout" id="leader-layout">
        <section class="card leader-canvas-card">
          <div class="card-head bordered">
            <div class="card-title-group">
              <h3 class="card-title">智能体协作画布</h3>
              <p class="card-sub">一个节点代表一个智能体；Leader 固定在画布中心，子智能体环绕并由连线表示委派关系</p>
            </div>
            <div class="leader-canvas-head-meta">
              <span class="leader-pin-chip">${icon('target', 12)}中心固定 Leader</span>
              <span class="badge badge-version">${data.graph?.nodes?.length || 1} 节点</span>
            </div>
          </div>
          <div class="leader-canvas-wrap">
            <div class="leader-canvas-viewport" id="leader-canvas-viewport">
              <div class="leader-canvas-stage" id="leader-canvas-stage">${leaderCanvasHtml(data)}</div>
              <div class="leader-canvas-toolbar" role="group" aria-label="画布缩放">
                <button class="leader-zoom-btn" id="leader-zoom-out-btn" type="button" data-action="leader-zoom-out" title="缩小画布" aria-label="缩小画布">${icon('minus', 14, 2.2)}</button>
                <button class="leader-zoom-value" id="leader-zoom-value" type="button" data-action="leader-zoom-reset" title="当前缩放 100%，点击恢复 100%" aria-label="当前缩放 100%，点击恢复 100%">100%</button>
                <button class="leader-zoom-btn" id="leader-zoom-in-btn" type="button" data-action="leader-zoom-in" title="放大画布" aria-label="放大画布">${icon('plus', 14, 2.2)}</button>
              </div>
            </div>
          </div>
          <div class="leader-canvas-foot">
            <span>${icon('info', 13)}画布自动实时同步；<b>Ctrl + 滚轮</b>缩放，放大后可拖动画布平移</span>
            <span class="leader-canvas-legend"><i class="dot-leader"></i>Leader <i class="dot-sub"></i>子智能体 <i class="dash-edge"></i>委派关系</span>
          </div>
        </section>
        <aside class="leader-right" id="leader-right">${leaderRightHtml(data)}</aside>
      </div>
      ${conversationCardHtml(data.rounds || [], {
        title: '每轮对话输出',
        subtitle: '按对话轮次显示你发送的内容与 Agent 每轮回复',
        emptyText: '该会话还没有可显示的文本轮次。发送第一条需求后，每轮输入与输出会显示在这里。',
        className: 'leader-conversation-card',
      })}`;
  }

  function leaderSummaryHtml(data) {
    const leader = data.leader || {};
    const nodes = data.graph?.nodes || [];
    const subagents = nodes.filter((node) => node.kind !== 'leader' && node.id !== leader.id);
    const plugins = data.plugins || {};
    const skill = data.leaderSkill || {};
    const modelText = leader.model?.model
      ? `${leader.model.provider ? `${leader.model.provider} / ` : ''}${leader.model.model}`
      : '模型未记录';
    const presetText = plugins.presetName || plugins.presetId || '未记录';
    const ratio = Number(data.context?.ratio);
    const ratioText = Number.isFinite(ratio) ? `${Math.round(ratio * 100)}%` : '—';
    const declaredHtml = agentDeclaredStatusHtml(leader.declaredStatus);
    return `<section class="leader-hero">
      <div class="leader-hero-copy">
        <div class="leader-hero-kicker">${icon('activity', 13)}AGENT LEADER · 固定中心画布</div>
        <h2>${esc(leader.title || '未命名会话')}</h2>
        <div class="leader-hero-meta">
          <span class="dsh-status-pill ${dshStatusClass(leader.status)}"><span class="dsh-status-dot"></span>${esc(dshStatusLabel(leader.status))}</span>
          <span class="leader-meta-chip">${icon('chat', 13)}${esc(modelText)}</span>
          ${plugins.presetId ? `<span class="leader-meta-chip">${icon('layers', 13)}预设 ${esc(presetText)}</span>` : ''}
          ${skill.loaded ? `<span class="leader-meta-chip leader-skill-chip" title="${esc(skill.file ? `文件：${skill.file}` : '通过 agent仪表盘 动态装载')}">${icon('sparkles', 13)}Leader Skill 已装载</span>` : ''}
          ${leader.cwd ? `<span class="leader-meta-chip" title="${esc(leader.cwd)}">${icon('folder', 13)}${esc(truncateMiddle(leader.cwd, 36))}</span>` : ''}
        </div>
        <div class="leader-hero-id"><span class="mono">${esc(leader.id || data.sessionId)}</span><span>更新于 ${esc(fmtClock(data.generatedAt))}</span></div>
      </div>
      <div class="leader-hero-stats">
        <div class="leader-hero-stat"><b>${nodes.length}</b><span>智能体节点</span></div>
        <div class="leader-hero-stat"><b>${subagents.length}</b><span>子智能体</span></div>
        <div class="leader-hero-stat"><b>${leader.turn ?? data.turns?.current ?? '—'}</b><span>当前轮次</span></div>
        <div class="leader-hero-stat"><b>${esc(ratioText)}</b><span>上下文占用</span></div>
      </div>
    </section>${declaredHtml}`;
  }

  function fmtTokens(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    if (number === 0) return '0';
    const abs = Math.abs(number);
    if (abs >= 1e9) return `${(number / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${(number / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${(number / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}k`;
    return String(Math.round(number));
  }

  function exactTokens(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return `${Math.round(number).toLocaleString('zh-CN')} tokens`;
  }

  function dshSubagentStatus(node) {
    if (node.status === 'running' || node.activity === 'running') return '运行中';
    if (node.status === 'idle') return '空闲在线';
    return '未激活';
  }

  function buildLeaderCanvas(data) {
    const W = 900;
    const H = 650;
    const cx = 450;
    const cy = 320;
    const nodes = data.graph?.nodes || [];
    const leaderNode = nodes.find((node) => node.kind === 'leader')
      || nodes.find((node) => node.id === data.sessionId)
      || { id: data.sessionId, kind: 'leader', label: data.leader?.title || 'Leader', status: data.leader?.status || 'idle' };
    const children = nodes.filter((node) => node.id !== leaderNode.id);
    const byId = new Map();
    const leaderPos = { ...leaderNode, depth: 0, x: cx, y: cy, r: 58 };
    byId.set(leaderPos.id, leaderPos);
    const groups = new Map();
    for (const child of children) {
      const depth = Math.max(1, Number(child.depth) || 1);
      if (!groups.has(depth)) groups.set(depth, []);
      groups.get(depth).push(child);
    }
    const rings = [];
    const positioned = [leaderPos];
    const depths = Array.from(groups.keys()).sort((left, right) => left - right);
    for (const depth of depths) {
      const group = groups.get(depth);
      const rx = Math.min(338, 225 + (depth - 1) * 86 + Math.max(0, group.length - 5) * 10);
      const ry = Math.min(232, 178 + (depth - 1) * 58 + Math.max(0, group.length - 5) * 5);
      rings.push({ depth, rx, ry });
      group.forEach((node, index) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * index) / group.length + (depth - 1) * 0.42;
        const x = Math.max(86, Math.min(W - 86, cx + rx * Math.cos(angle)));
        const y = Math.max(64, Math.min(H - 96, cy + ry * Math.sin(angle)));
        const pos = { ...node, depth, x, y, r: depth === 1 ? 34 : 26 };
        positioned.push(pos);
        byId.set(pos.id, pos);
      });
    }
    const edges = positioned.filter((node) => node.id !== leaderPos.id).map((child) => {
      let parent = byId.get(child.parentId) || leaderPos;
      if (!parent) parent = leaderPos;
      const dx = child.x - parent.x;
      const dy = child.y - parent.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const sx = parent.x + ux * (parent.r + 8);
      const sy = parent.y + uy * (parent.r + 8);
      const ex = child.x - ux * (child.r + 6);
      const ey = child.y - uy * (child.r + 6);
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2;
      const qx = mx + (cx - mx) * 0.1;
      const qy = my + (cy - my) * 0.1;
      return {
        child,
        parent,
        d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
      };
    });
    return { W, H, cx, cy, leaderPos, positioned, edges, rings, children };
  }

  function leaderCanvasHtml(data) {
    const model = buildLeaderCanvas(data);
    const { W, H, cx, cy, leaderPos } = model;
    const leaderStatusClass = leaderPos.status === 'running' || leaderPos.activity === 'running' ? 'running' : 'idle';
    const leaderTitle = clipText(data.leader?.title || leaderPos.label || 'Leader', 20);
    const leaderStatusText = leaderStatusClass === 'running' ? '运行中' : '空闲在线';
    const orbits = [
      `<ellipse cx="${cx}" cy="${cy}" rx="112" ry="104" class="leader-orbit leader-orbit-fixed"/>`,
      ...model.rings.map((ring) => `<ellipse cx="${cx}" cy="${cy}" rx="${ring.rx}" ry="${ring.ry}" class="leader-orbit"/>`),
    ].join('');
    const edges = model.edges.map((edge) => {
      const active = edge.child.status === 'running' || edge.child.activity === 'running';
      return `<path d="${edge.d}" class="leader-edge ${active ? 'active' : ''}"/>`;
    }).join('');
    const leaderMarkup = `<g class="leader-node leader-node-center ${leaderStatusClass}" transform="translate(${cx} ${cy})">
      <title>${esc([data.leader?.title || 'Leader', `Leader · ${leaderStatusText}`, data.leader?.declaredStatus?.status ? `当前：${data.leader.declaredStatus.status}` : '', data.leader?.model?.model ? `模型：${data.leader.model.model}` : '', leaderPos.id].filter(Boolean).join('\n'))}</title>
      <circle cx="0" cy="0" r="84" class="leader-halo"/>
      <circle cx="0" cy="0" r="68" class="leader-ring"/>
      <circle cx="0" cy="0" r="56" class="leader-core"/>
      <path d="M -15 -9 L -18 -24 L -6 -16 L 0 -28 L 6 -16 L 18 -24 L 15 -9 Z" class="leader-crown"/>
      <text x="0" y="4" text-anchor="middle" class="leader-core-label">LEADER</text>
      <circle cx="40" cy="40" r="7" class="leader-status-dot"/>
      <text x="0" y="98" text-anchor="middle" class="leader-node-label leader-center-label">${esc(leaderTitle)}</text>
      <text x="0" y="116" text-anchor="middle" class="leader-node-sub">中心智能体 · ${esc(leaderStatusText)}</text>
    </g>`;
    const subMarkup = model.positioned.filter((node) => node.id !== leaderPos.id).map((node) => {
      const statusClass = node.status === 'running' || node.activity === 'running' ? 'running' : node.status === 'idle' ? 'idle' : 'inactive';
      const raw = String(node.name || node.label || 'A').replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '');
      const initials = raw.slice(0, 2).toUpperCase() || 'A';
      const label = clipText(node.name || node.label || `子智能体 ${String(node.id).slice(-4)}`, 14);
      const modeLabel = node.mode === 'continuable' ? '持续' : node.mode === 'one-shot' ? '一次性' : node.mode === 'external' ? '外部' : (node.mode || '子智能体');
      const tooltip = [node.label || node.name || node.id, `状态：${dshSubagentStatus(node)}`, node.declaredStatus?.status ? `当前：${node.declaredStatus.status}` : '', `模式：${modeLabel}`, node.path ? `路径：${node.path}` : '', node.id].filter(Boolean).join('\n');
      return `<g class="leader-sub-node ${statusClass}" transform="translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})" data-agent-id="${esc(node.id)}">
        <title>${esc(tooltip)}</title>
        <circle cx="0" cy="0" r="${node.r + 8}" class="leader-sub-halo"/>
        <circle cx="0" cy="0" r="${node.r}" class="leader-sub-core"/>
        <text x="0" y="4" text-anchor="middle" class="leader-sub-initials">${esc(initials)}</text>
        <circle cx="${(node.r * 0.72).toFixed(1)}" cy="${(node.r * 0.72).toFixed(1)}" r="6" class="leader-sub-status-dot"/>
        <text x="0" y="${node.r + 22}" text-anchor="middle" class="leader-node-label">${esc(label)}</text>
        <text x="0" y="${node.r + 37}" text-anchor="middle" class="leader-node-sub">${esc(modeLabel)} · ${esc(dshSubagentStatus(node))}</text>
      </g>`;
    }).join('');
    const emptyNote = model.children.length === 0
      ? `<text x="${cx}" y="${H - 26}" text-anchor="middle" class="leader-empty-canvas-note">当前没有子智能体 · Leader 独立处理本次对话</text>`
      : '';
    return `<svg class="leader-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="智能体协作画布：中心为 Leader，周围为子智能体">
      <defs>
        <linearGradient id="leaderCoreGradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#6366f1"/>
          <stop offset="0.55" stop-color="#4f46e5"/>
          <stop offset="1" stop-color="#0f766e"/>
        </linearGradient>
      </defs>
      <g class="leader-orbits">${orbits}</g>
      <g class="leader-edges">${edges}</g>
      <g class="leader-nodes">${leaderMarkup}${subMarkup}</g>
      ${emptyNote}
    </svg>`;
  }

  function leaderRightHtml(data) {
    return `${leaderComposerCardHtml(data)}${leaderContextCardHtml(data)}${leaderDetailsCardHtml(data)}`;
  }

  function leaderComposerCardHtml(data) {
    const leader = data.leader || {};
    const running = leader.status === 'running';
    const sending = state.leaderSending;
    const draft = state.leaderDraft || '';
    const feedback = state.leaderSendFeedback;
    const feedbackHtml = feedback
      ? `<div class="leader-send-feedback ${feedback.type === 'error' ? 'error' : 'success'}" role="${feedback.type === 'error' ? 'alert' : 'status'}">${icon(feedback.type === 'error' ? 'alert' : 'check', 13)}<span>${esc(feedback.message)}</span></div>`
      : '';
    return `<div class="card leader-composer-card">
      <div class="card-head">
        <div class="card-title-group">
          <h3 class="card-title">向 Leader 提需求</h3>
          <p class="card-sub">${running ? 'Leader 正在运行，需求将按引导模式在最近步骤边界送达' : 'Leader 当前空闲，需求将排队并在下一轮送达'}</p>
        </div>
        <span class="leader-pin-chip">${icon(running ? 'activity' : 'send', 12)}${running ? '引导模式' : '排队模式'}</span>
      </div>
      <div class="card-body">
        <textarea id="leader-draft" class="textarea leader-composer-input" rows="3" maxlength="20000" aria-label="给 Leader 的需求" placeholder="描述你的需求、范围、验收标准，或希望 Leader 协调的事项…" ${sending ? 'disabled' : ''}>${esc(draft)}</textarea>
        <div class="leader-composer-foot">
          <span class="leader-composer-hint">Ctrl + Enter 发送 · 发送到「${esc(truncateMiddle(leader.title || '当前 Leader', 22))}」</span>
          <span class="leader-composer-count" id="leader-draft-count">${draft.length} / 20000</span>
          <button class="btn btn-primary btn-sm" id="leader-send-btn" type="button" data-action="leader-send" ${sending || !draft.trim() ? 'disabled' : ''}>${icon('send', 14)}${sending ? '发送中…' : '发送需求'}</button>
        </div>
        ${feedbackHtml}
      </div>
    </div>`;
  }

  function updateLeaderDraftUi() {
    const draft = state.leaderDraft || '';
    const count = $('#leader-draft-count');
    if (count) count.textContent = `${draft.length} / 20000`;
    const button = $('#leader-send-btn');
    if (button && !state.leaderSending) button.disabled = !draft.trim();
  }

  async function sendLeaderRequirement() {
    if (state.leaderSending) return;
    const sessionId = state.leader?.sessionId;
    const text = String(state.leaderDraft || '').trim();
    if (!sessionId) return;
    if (!text) {
      toast('请先输入要发送给 Leader 的需求', 'info');
      return;
    }
    if (text.length > 20000) {
      toast('需求内容不能超过 20000 个字符', 'error');
      return;
    }
    const running = state.leader?.data?.leader?.status === 'running';
    const mode = running ? 'steer' : 'queue';
    state.leaderSending = true;
    state.leaderSendFeedback = null;
    updateLeaderDom();
    try {
      const result = await api('/api/dsh/actions', {
        method: 'POST',
        body: { action: 'prompt', session_id: sessionId, text, mode },
      });
      if (result?.accepted === false) throw new Error('DSH 未接受该需求');
      if (state.leader?.sessionId === sessionId) {
        state.leaderDraft = '';
        state.leaderSendFeedback = {
          type: 'success',
          message: running
            ? '需求已按引导模式发送，将在最近步骤边界送达 Leader。'
            : '需求已进入排队，Leader 将在下一轮处理。',
        };
        toast('需求已发送给 Leader', 'success');
        void refreshLeaderPanel();
      }
    } catch (error) {
      if (state.leader?.sessionId === sessionId) {
        const message = error?.message || String(error);
        state.leaderSendFeedback = { type: 'error', message: `发送失败：${message}` };
        toast(`发送需求失败：${message}`, 'error');
      }
    } finally {
      state.leaderSending = false;
      if (state.view === 'leader') updateLeaderDom();
    }
  }

  function leaderContextCardHtml(data) {
    const context = data.context || {};
    const turns = data.turns || {};
    const ratioValue = Number(context.ratio);
    const hasRatio = Number.isFinite(ratioValue) && ratioValue >= 0;
    const gaugeRatio = hasRatio ? Math.max(0, Math.min(1, ratioValue)) : 0;
    const ratioPct = hasRatio ? `${Math.round(ratioValue * 100)}%` : '—';
    const actualNum = hasRatio ? ratioValue : null;
    const tone = actualNum == null ? 'none' : actualNum >= 0.85 ? 'danger' : actualNum >= 0.65 ? 'warn' : 'ok';
    const circumference = 2 * Math.PI * 52;
    const dash = circumference * gaugeRatio;
    const gap = circumference - dash;
    const sourceLabel = context.source === 'projection' ? 'DSH 投影' : context.source === 'estimate' ? '表面估算' : '暂无计量';
    const aggregate = context.aggregate || {};
    const usage = context.latestUsage || context.measurement?.usage || aggregate;
    const usageLabel = context.latestUsage ? '最近一次调用 Token 构成' : '会话累计 Token 构成';
    const series = Array.isArray(turns.series) ? turns.series.slice(-12) : [];
    const fact = (label, value, titleText) => `<div class="leader-context-fact" title="${esc(titleText || '')}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
    let sourceNote = 'DSH 暂未返回上下文计量数据；发送消息或模型调用后会自动出现。';
    if (context.source === 'projection') sourceNote = '占用取自 DSH 最近一次请求的上下文投影';
    else if (context.source === 'estimate') sourceNote = 'DSH 尚无请求投影，使用当前会话表面估算';
    if (context.source === 'projection' && context.projectedTokens != null) sourceNote += `；下一次请求预计 ${fmtTokens(context.projectedTokens)} tokens`;
    sourceNote += '。';
    return `<div class="card leader-context-card">
      <div class="card-head">
        <div class="card-title-group">
          <h3 class="card-title">上下文使用情况</h3>
          <p class="card-sub">Leader 上下文窗口占用、Token 构成与每轮输入趋势</p>
        </div>
        <span class="leader-source-pill">${esc(sourceLabel)}</span>
      </div>
      <div class="card-body">
        <div class="leader-context-top">
          <svg class="leader-donut ${tone}" viewBox="0 0 128 128" role="img" aria-label="上下文窗口占用 ${esc(ratioPct)}">
            <circle cx="64" cy="64" r="52" class="leader-donut-track"/>
            <circle cx="64" cy="64" r="52" class="leader-donut-value" stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}" transform="rotate(-90 64 64)"/>
            <text x="64" y="61" text-anchor="middle" class="leader-donut-pct">${esc(ratioPct)}</text>
            <text x="64" y="79" text-anchor="middle" class="leader-donut-sub">上下文占用</text>
          </svg>
          <div class="leader-context-facts">
            ${fact('已使用上下文', fmtTokens(context.usedTokens), exactTokens(context.usedTokens))}
            ${fact('上下文窗口', fmtTokens(context.contextWindow), exactTokens(context.contextWindow))}
            ${fact('剩余空间', fmtTokens(context.remainingTokens), exactTokens(context.remainingTokens))}
            ${fact('会话累计', fmtTokens(aggregate.totalTokens), `${exactTokens(aggregate.totalTokens)}（含缓存读取）`)}
          </div>
        </div>
        ${leaderBreakdownHtml(usage, usageLabel)}
        <div class="leader-chart-block">
          <div class="leader-chart-head">
            <div><b>每轮上下文输入</b><span>含缓存读取 · 最近 ${series.length} 轮</span></div>
            <span class="leader-chart-legend"><i class="dot-prompt"></i>输入（含缓存）</span>
          </div>
          ${leaderUsageChartHtml(turns.series)}
        </div>
        <div class="leader-context-note">${icon('info', 13)}${esc(sourceNote)}</div>
      </div>
    </div>`;
  }

  function leaderBreakdownHtml(usage, label) {
    if (!usage) return '<div class="leader-usage-empty">暂无 Token 构成明细。</div>';
    const items = [
      { key: 'prompt', label: '输入', value: Number(usage.inputTokens) || 0 },
      { key: 'cache', label: '缓存', value: (Number(usage.cacheReadTokens) || 0) + (Number(usage.cacheWriteTokens) || 0) },
      { key: 'completion', label: '输出', value: Number(usage.outputTokens) || 0 },
      { key: 'reasoning', label: '推理', value: Number(usage.reasoningTokens) || 0 },
    ];
    const total = items.reduce((sum, item) => sum + item.value, 0);
    if (!total) return '<div class="leader-usage-empty">暂无 Token 构成明细。</div>';
    const bars = items.filter((item) => item.value > 0).map((item) => `<span class="leader-usage-seg seg-${item.key}" style="width:${((item.value / total) * 100).toFixed(2)}%" title="${esc(item.label)} ${esc(fmtTokens(item.value))}"></span>`).join('');
    const legend = items.map((item) => `<span class="leader-usage-legend-item"><i class="dot-${item.key}"></i>${esc(item.label)} <b>${esc(fmtTokens(item.value))}</b></span>`).join('');
    return `<div class="leader-usage-block">
      <div class="leader-usage-head"><span>${esc(label)}</span><span class="mono">${esc(fmtTokens(usage.totalTokens || total))} tokens</span></div>
      <div class="leader-usage-bar">${bars}</div>
      <div class="leader-usage-legend">${legend}</div>
    </div>`;
  }

  function leaderUsageChartHtml(series) {
    const points = (Array.isArray(series) ? series : []).slice(-12);
    if (!points.length) return '<div class="leader-chart-empty">该会话还没有可绘制的每轮 Token 用量数据。</div>';
    const W = 420;
    const H = 170;
    const left = 46;
    const right = 14;
    const top = 14;
    const bottom = 30;
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const baseY = top + plotH;
    const values = points.map((point) => {
      const promptTokens = Number(point.promptTokens);
      if (Number.isFinite(promptTokens)) return Math.max(0, promptTokens);
      return Math.max(0, (Number(point.inputTokens) || 0) + (Number(point.cacheReadTokens) || 0) + (Number(point.cacheWriteTokens) || 0));
    });
    const max = Math.max(1, ...values);
    const xFor = (index) => left + (points.length === 1 ? plotW / 2 : (index / (points.length - 1)) * plotW);
    const yFor = (value) => top + plotH - (value / max) * plotH;
    const coords = points.map((point, index) => ({
      ...point,
      prompt: values[index],
      completion: Number(point.completionTokens) || ((Number(point.outputTokens) || 0) + (Number(point.reasoningTokens) || 0)),
      x: xFor(index),
      y: yFor(values[index]),
    }));
    const linePath = coords.length > 1
      ? coords.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
      : '';
    const areaPath = coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`
      : '';
    const grid = [
      { y: top, label: fmtTokens(max) },
      { y: top + plotH / 2, label: fmtTokens(max / 2) },
      { y: baseY, label: '0' },
    ].map((row) => `<line x1="${left}" y1="${row.y.toFixed(1)}" x2="${W - right}" y2="${row.y.toFixed(1)}" class="leader-chart-grid"/><text x="${left - 7}" y="${(row.y + 3).toFixed(1)}" text-anchor="end" class="leader-chart-axis">${esc(row.label)}</text>`).join('');
    const dots = coords.map((point, index) => {
      const showLabel = coords.length <= 8 || index % 2 === 0 || index === coords.length - 1;
      return `<g class="leader-chart-point">
        <title>第 ${esc(point.turn)} 轮：上下文输入 ${esc(fmtTokens(point.prompt))} tokens，输出 ${esc(fmtTokens(point.completion))} tokens</title>
        <circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.4"/>
        ${showLabel ? `<text x="${point.x.toFixed(1)}" y="${H - 10}" text-anchor="middle" class="leader-chart-axis">T${esc(point.turn)}</text>` : ''}
      </g>`;
    }).join('');
    return `<svg class="leader-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="每轮上下文输入 Token 折线图">
      <defs>
        <linearGradient id="leaderAreaGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#6366f1" stop-opacity="0.3"/>
          <stop offset="1" stop-color="#6366f1" stop-opacity="0"/>
        </linearGradient>
      </defs>
      ${grid}
      ${areaPath ? `<path d="${areaPath}" fill="url(#leaderAreaGradient)"/>` : ''}
      ${linePath ? `<path d="${linePath}" class="leader-chart-line"/>` : ''}
      ${dots}
    </svg>`;
  }

  function leaderDetailsCardHtml(data) {
    return `<div class="card leader-details-card">
      <div class="card-head">
        <div class="card-title-group">
          <h3 class="card-title">会话执行信息</h3>
          <p class="card-sub">启用插件、轮次、目标、任务与后台作业来自 DSH 实时服务</p>
        </div>
      </div>
      <div class="card-body leader-sections">
        ${leaderAgentStatusesSectionHtml(data)}
        ${leaderPluginsSectionHtml(data)}
        ${leaderTurnsSectionHtml(data)}
        ${leaderGoalSectionHtml(data)}
        ${leaderTasksSectionHtml(data)}
        ${leaderJobsSectionHtml(data)}
        ${leaderWarningsHtml(data)}
      </div>
    </div>`;
  }

  function leaderSectionHead(iconName, label, badge) {
    return `<div class="leader-section-head"><div class="section-label">${icon(iconName, 13)}${esc(label)}</div>${badge ? `<span class="leader-count-badge">${esc(badge)}</span>` : ''}</div>`;
  }

  function leaderPluginsSectionHtml(data) {
    const plugins = data.plugins || {};
    const list = plugins.items || [];
    const presetText = plugins.presetName || plugins.presetId || '未记录';
    return `<div class="leader-section">
      ${leaderSectionHead('layers', '会话启用的插件', `${plugins.count ?? list.length} 个`)}
      <div class="leader-preset-row"><span>预设</span><code>${esc(presetText)}</code>${plugins.presetName && plugins.presetId && plugins.presetName !== plugins.presetId ? `<span class="leader-muted">${esc(plugins.presetId)}</span>` : ''}</div>
      ${list.length
        ? `<div class="leader-plugin-list">${list.map((item) => `<span class="leader-plugin-chip" title="${esc(item.moduleName || item.name || '')}">${esc(item.name || item.moduleName || '')}</span>`).join('')}</div>`
        : '<p class="leader-empty-line">DSH 未返回该会话的插件清单。</p>'}
    </div>`;
  }

  function leaderTurnsSectionHtml(data) {
    const turns = data.turns || {};
    const fact = (value, label) => `<div class="leader-mini-fact"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
    return `<div class="leader-section">
      ${leaderSectionHead('refresh', '轮次与消息', `第 ${turns.current ?? '—'} 轮`)}
      <div class="leader-mini-grid">
        ${fact(`${turns.completed ?? 0} / ${turns.started ?? 0}`, '已完成 / 已开始')}
        ${fact(`${turns.toolCalls ?? 0}`, '工具调用')}
        ${fact(`${turns.userMessages ?? 0}`, '用户消息')}
        ${fact(`${turns.assistantMessages ?? 0}`, '助手消息')}
      </div>
      ${turns.lastReason ? `<div class="leader-inline-note">最近轮次结束原因：${esc(turnReasonLabel(turns.lastReason))}</div>` : ''}
    </div>`;
  }

  function leaderAgentStatusesSectionHtml(data) {
    const nodes = Array.isArray(data.graph?.nodes) ? data.graph.nodes : [];
    const rows = nodes
      .filter((node) => node.declaredStatus?.status)
      .map((node) => ({
        id: node.id,
        label: node.kind === 'leader' ? (data.leader?.title || 'Leader') : (node.name || node.label || String(node.id).slice(-8)),
        kind: node.kind === 'leader' ? 'Leader' : '子智能体',
        declared: node.declaredStatus,
      }));
    const body = rows.length
      ? `<div class="leader-status-list">${rows.map((row) => `<div class="leader-agent-status-row">
          <div class="leader-list-top">
            <span class="leader-list-title">${esc(row.label)}</span>
            <span class="leader-agent-status-phase">${esc(row.kind)}${row.declared.phase ? ` · ${esc(agentPhaseLabel(row.declared.phase))}` : ''}</span>
          </div>
          <div class="leader-list-desc">${esc(row.declared.status)}</div>
          ${row.declared.detail ? `<div class="leader-list-meta">${esc(clipText(row.declared.detail, 160))}</div>` : ''}
        </div>`).join('')}</div>`
      : '<p class="leader-empty-line">Agent 尚未声明当前状态；状态会在 Agent 调用 report_agent_status 后实时显示。</p>';
    return `<div class="leader-section">
      ${leaderSectionHead('activity', 'Agent 当前状态', rows.length ? `${rows.length} 个` : null)}
      ${body}
    </div>`;
  }

  function leaderGoalSectionHtml(data) {
    const goal = data.goal;
    let body = '<p class="leader-empty-line">该会话当前没有设置目标。</p>';
    if (goal) {
      const maxRounds = Number(goal.maxGoalRounds) || 0;
      const startedRounds = Number(goal.roundsStarted) || 0;
      const progress = maxRounds > 0 ? Math.min(100, Math.round((startedRounds / maxRounds) * 100)) : null;
      body = `<div class="leader-goal-card">
        <p class="leader-goal-objective">${esc(goal.objective || '（未填写目标描述）')}</p>
        <div class="leader-goal-meta">
          <span>${esc(goalPhaseLabel(goal.phase))}</span>
          <span>${startedRounds} / ${maxRounds || '∞'} 轮</span>
          <span>${goal.activation === 'armed' ? '自动推进中' : '未自动推进'}</span>
        </div>
        ${progress != null ? `<div class="leader-progress"><i style="width:${progress}%"></i></div>` : ''}
        ${goal.blockedReason ? `<div class="leader-goal-block">受阻原因：${esc(goal.blockedReason)}</div>` : ''}
      </div>`;
    }
    return `<div class="leader-section">
      ${leaderSectionHead('target', '目标', goal ? goalPhaseLabel(goal.phase) : null)}
      ${body}
    </div>`;
  }

  function leaderTasksSectionHtml(data) {
    const tasks = data.tasks || {};
    const items = tasks.items || [];
    let body;
    if (tasks.teamEnabled === false) {
      body = '<p class="leader-empty-line">Agent Teams 未在此会话中启用，当前没有团队任务板。</p>';
    } else if (items.length) {
      body = `<div class="leader-list">${items.map((task) => `<div class="leader-list-item">
        <div class="leader-list-top">
          <span class="leader-list-title">${esc(task.subject || '（无标题）')}</span>
          <span class="leader-task-status status-${esc(task.status || 'pending')}">${esc(taskStatusLabel(task.status))}</span>
        </div>
        ${task.ownerName || task.ownerId ? `<div class="leader-list-meta">负责人：${esc(task.ownerName || String(task.ownerId).slice(-8))}${task.ready ? ' · 已就绪' : ''}</div>` : ''}
        ${task.description ? `<div class="leader-list-desc">${esc(clipText(task.description, 120))}</div>` : ''}
      </div>`).join('')}</div>`;
    } else if (tasks.available) {
      body = '<p class="leader-empty-line">团队已启用，但当前没有任务。</p>';
    } else {
      body = '<p class="leader-empty-line">团队任务板暂不可用。</p>';
    }
    return `<div class="leader-section">
      ${leaderSectionHead('shield', '团队任务', items.length ? `${items.length} 个` : null)}
      ${body}
    </div>`;
  }

  function leaderJobsSectionHtml(data) {
    const jobs = data.jobs || {};
    const items = jobs.items || [];
    let body;
    if (items.length) {
      body = `<div class="leader-list">${items.map((job) => `<div class="leader-list-item">
        <div class="leader-list-top">
          <span class="leader-list-title mono">${esc(clipText(job.label || job.id || '后台任务', 88))}</span>
          <span class="leader-job-status status-${esc(job.status || 'running')}">${esc(jobStatusLabel(job.status))}</span>
        </div>
        <div class="leader-list-meta">${esc(job.kind || 'job')}${job.progress ? ` · ${esc(clipText(job.progress, 70))}` : ''}${job.exitCode != null ? ` · exit ${esc(job.exitCode)}` : ''}${job.startedAt ? ` · ${esc(fmtClock(job.startedAt))}` : ''}</div>
        ${job.detail ? `<div class="leader-list-desc">${esc(clipText(job.detail, 110))}</div>` : ''}
      </div>`).join('')}</div>`;
    } else if (jobs.available) {
      body = '<p class="leader-empty-line">当前没有后台任务记录。</p>';
    } else {
      body = '<p class="leader-empty-line">后台任务服务暂不可用。</p>';
    }
    return `<div class="leader-section">
      ${leaderSectionHead('activity', '后台任务', items.length ? `${items.length} 个` : null)}
      ${body}
    </div>`;
  }

  function leaderWarningsHtml(data) {
    const warnings = Array.isArray(data.warnings) ? data.warnings.slice(0, 4) : [];
    if (!warnings.length) return '';
    return `<div class="leader-warning-box">${icon('alert', 14)}<div><b>部分信息暂不可用</b>${warnings.map((item) => `<div>${esc(item)}</div>`).join('')}</div></div>`;
  }

  function turnReasonLabel(reason) {
    const labels = { completed: '完成', aborted: '已中止', blocked: '被拦截', error: '出错', 'max-tokens': '达到输出上限', interrupted: '被中断', forked: '已分叉' };
    return labels[reason] || reason || '未知';
  }

  function goalPhaseLabel(phase) {
    const labels = { active: '进行中', paused: '已暂停', blocked: '受阻', complete: '已完成' };
    return labels[phase] || phase || '未知';
  }

  function taskStatusLabel(status) {
    const labels = { pending: '待处理', in_progress: '进行中', completed: '已完成', deleted: '已删除' };
    return labels[status] || status || '未知';
  }

  function jobStatusLabel(status) {
    const labels = { running: '运行中', stopping: '停止中', completed: '已完成', killed: '已终止', failed: '失败' };
    return labels[status] || status || '未知';
  }

  /* ---------------- Modal helpers ---------------- */

  function openModal(html) {
    const root = $('#modal-root');
    root.innerHTML = html;
    const autofocus = root.querySelector('[autofocus]');
    if (autofocus) setTimeout(() => { try { autofocus.focus(); autofocus.select?.(); } catch {} }, 30);
  }

  function closeModal() {
    $('#modal-root').innerHTML = '';
  }

  function loadingModal(text) {
    openModal(`<div class="modal-overlay open"><div class="modal modal-sm"><div class="modal-body" style="padding:36px 24px"><div class="loading-state" style="min-height:90px"><span class="spinner"></span><span>${esc(text)}</span></div></div></div></div>`);
  }

  function setModalError(message) {
    const el = $('#modal-form-error');
    if (!el) { toast(message, 'error'); return; }
    el.textContent = message;
    el.classList.add('show');
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function openConfirm({ title, message, warning = '', confirmLabel = '确认删除', onConfirm }) {
    openModal(`
      <div class="modal-overlay open">
        <div class="modal modal-sm" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal-head">
            <div><h3 class="modal-title">${esc(title)}</h3></div>
            <button class="modal-close" type="button" data-modal-close title="关闭">${icon('x', 16)}</button>
          </div>
          <form id="confirm-form" novalidate>
            <div class="modal-body">
              <div id="modal-form-error" class="form-error"></div>
              <div class="confirm-body">${message}</div>
              ${warning ? `<div class="confirm-warning">${icon('alert', 14)} ${warning}</div>` : ''}
            </div>
            <div class="modal-foot">
              <button class="btn btn-secondary" type="button" data-modal-close>取消</button>
              <button class="btn btn-danger" id="confirm-submit" type="submit">${esc(confirmLabel)}</button>
            </div>
          </form>
        </div>
      </div>`);
    const form = $('#confirm-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('#confirm-submit');
      button.disabled = true;
      button.textContent = '处理中…';
      try {
        await onConfirm();
        closeModal();
      } catch (error) {
        setModalError(error.message);
        button.disabled = false;
        button.textContent = confirmLabel;
      }
    });
  }

  document.addEventListener('click', (event) => {
    const close = event.target.closest('[data-modal-close]');
    if (close) { closeModal(); return; }
    const overlay = event.target.closest('.modal-overlay');
    if (overlay && event.target === overlay) { closeModal(); return; }
    const tab = event.target.closest('[data-skill-tab]');
    if (tab) { switchSkillTab(tab.dataset.skillTab); return; }
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    handleAction(actionEl.dataset.action, actionEl, event).catch((error) => {
      toast(error?.message || String(error), 'error');
    });
  });

  document.addEventListener('dblclick', (event) => {
    const card = event.target.closest?.('.dsh-session-card[data-id]');
    if (card && state.view === 'dsh') {
      openLeaderPanel(card.dataset.id).catch((error) => toast(error?.message || String(error), 'error'));
    }
  });

  document.addEventListener('wheel', (event) => {
    if (state.view !== 'leader' || !event.ctrlKey) return;
    if (!event.target.closest?.('.leader-canvas-viewport')) return;
    event.preventDefault();
    if (state.leaderPan) state.leaderPan = null;
    const modeScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 600 : 1;
    const delta = clampLeaderValue(event.deltaY * modeScale, -240, 240);
    if (!delta) return;
    setLeaderZoom(
      state.leaderZoom.scale * Math.exp(-delta * LEADER_ZOOM_WHEEL_RATE),
      event.clientX,
      event.clientY,
    );
  }, { passive: false });

  document.addEventListener('pointerdown', (event) => {
    if (state.view !== 'leader' || event.button !== 0 || event.ctrlKey) return;
    const viewport = event.target.closest?.('.leader-canvas-viewport');
    if (!viewport || event.target.closest?.('.leader-canvas-toolbar')) return;
    const zoom = state.leaderZoom;
    if (!zoom || zoom.scale <= 1.0001) return;
    state.leaderPan = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: zoom.x,
      originY: zoom.y,
    };
    viewport.classList.add('is-panning');
    if (viewport.setPointerCapture) {
      try { viewport.setPointerCapture(event.pointerId); } catch {}
    }
    event.preventDefault();
  });

  document.addEventListener('pointermove', (event) => {
    const pan = state.leaderPan;
    if (!pan || event.pointerId !== pan.pointerId) return;
    const zoom = state.leaderZoom;
    if (!zoom || zoom.scale <= 1.0001) {
      state.leaderPan = null;
      applyLeaderZoomToDom();
      return;
    }
    const next = clampLeaderPan(
      pan.originX + (event.clientX - pan.startX),
      pan.originY + (event.clientY - pan.startY),
      zoom.scale,
    );
    zoom.x = next.x;
    zoom.y = next.y;
    applyLeaderZoomToDom();
  });

  function endLeaderPan(event) {
    if (!state.leaderPan) return;
    if (event?.pointerId != null && event.pointerId !== state.leaderPan.pointerId) return;
    state.leaderPan = null;
    applyLeaderZoomToDom();
  }

  document.addEventListener('pointerup', endLeaderPan);
  document.addEventListener('pointercancel', endLeaderPan);
  window.addEventListener('blur', () => endLeaderPan());

  document.addEventListener('input', (event) => {
    if (event.target?.id === 'leader-draft') {
      state.leaderDraft = event.target.value;
      updateLeaderDraftUi();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && $('#modal-root .modal-overlay')) closeModal();
    if (event.target?.id === 'dsh-command-input' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      handleAction('dsh-send', event.target, event).catch((error) => toast(error?.message || String(error), 'error'));
    }
    if (event.target?.id === 'leader-draft' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sendLeaderRequirement().catch((error) => toast(error?.message || String(error), 'error'));
    }
  });

  async function handleAction(action, element, event) {
    if (action === 'new-project') { openProjectModal(null); return; }
    if (action === 'new-skill') { await openSkillEditor(null); return; }
    if (action === 'new-preference') { openPreferenceModal(null); return; }
    if (action === 'refresh') { await loadAll(); toast('已刷新记忆库', 'info'); return; }
    if (action === 'go-projects') { await switchView('projects'); return; }
    if (action === 'go-preferences') { await switchView('preferences'); return; }
    if (action === 'go-tech') { await switchView('tech'); return; }
    if (action === 'go-skills') { await switchView('skills'); return; }
    if (action === 'dsh-new-session') { await openDshNewSessionModal(); return; }
    if (action === 'answer-question') { await submitQuestionAnswer(element); return; }
    if (action === 'dsh-select-session') {
      state.dshSelectedSessionId = element.dataset.id || null;
      updateDshDom();
      void refreshDshConversation(true);
      return;
    }
    if (action === 'dsh-send') { await sendDshInstruction(); return; }
    if (action === 'dsh-cancel') { confirmDshCancel(); return; }
    if (action === 'dsh-open-leader') {
      if (state.dshSelectedSessionId) await openLeaderPanel(state.dshSelectedSessionId);
      return;
    }
    if (action === 'leader-back') { await backToDshLive(); return; }
    if (action === 'leader-zoom-in') { stepLeaderZoom(1); return; }
    if (action === 'leader-zoom-out') { stepLeaderZoom(-1); return; }
    if (action === 'leader-zoom-reset') { resetLeaderZoom(); return; }
    if (action === 'leader-load-skill') { await loadLeaderSkill(); return; }
    if (action === 'leader-send') { await sendLeaderRequirement(); return; }
    if (action === 'open-project') {
      const id = Number(element.dataset.id);
      if ($('#modal-root .modal-overlay')) closeModal();
      if (state.view !== 'projects') {
        state.selectedProjectId = id;
        state.view = 'projects';
        render();
        await refreshSelectedProject();
      } else {
        await selectProject(id);
      }
      return;
    }
    if (action === 'open-skill') { await openSkillViewer(element.dataset.name); return; }
    if (action === 'edit-project') { if (state.selectedProject) openProjectModal(state.selectedProject); return; }
    if (action === 'publish-project-skill') { await openSkillEditor(null, { projectId: state.selectedProjectId }); return; }
    if (action === 'delete-project') { if (state.selectedProject) confirmDeleteProject(state.selectedProject); return; }
    if (action === 'edit-preference') {
      const pref = state.preferences.find((item) => item.id === Number(element.dataset.id));
      if (pref) openPreferenceModal(pref);
      return;
    }
    if (action === 'toggle-preference') { await togglePreference(Number(element.dataset.id)); return; }
    if (action === 'delete-preference') {
      const pref = state.preferences.find((item) => item.id === Number(element.dataset.id));
      if (pref) confirmDeletePreference(pref);
      return;
    }
    if (action === 'clear-pref-filters') {
      state.prefQuery = '';
      state.prefCategory = '';
      state.prefScope = '';
      state.prefStrength = '';
      state.prefStatus = '';
      render();
      return;
    }
    if (action === 'edit-skill') { await openSkillEditor(state.currentSkillName); return; }
    if (action === 'delete-skill') { confirmDeleteSkill(state.currentSkillName); return; }
    if (action === 'open-skill-folder') { await openSkillFolder(state.currentSkillName); return; }
    if (action === 'backup') { await backupDatabase(element); return; }
    if (action === 'open-data-folder') { await openDataFolder(); return; }
    if (action === 'clear-filters') {
      state.projectQuery = '';
      state.projectStatus = '';
      state.projectDomain = '';
      state.projectSkill = '';
      state.projectSort = 'updated';
      render();
      loadProjectsOnly();
      return;
    }
  }

  async function switchView(view) {
    if (state.view === view) return;
    state.view = view;
    render();
    if (view === 'dsh') {
      await refreshDshState();
      return;
    }
    await loadAll();
  }

  async function sendDshInstruction() {
    if (state.dshActionPending) return;
    const info = dshConnectionInfo();
    if (!info.connected) {
      state.dshFeedback = { type: 'error', message: 'DSH 暂未连接，无法发送指令。' };
      updateDshComposerState(info);
      return;
    }
    const input = $('#dsh-command-input');
    const raw = input ? input.value : state.dshDraft;
    const text = String(raw || '').trim();
    const sessionId = state.dshSelectedSessionId;
    if (!sessionId) {
      state.dshFeedback = { type: 'error', message: '请先选择目标会话。' };
      updateDshComposerState(info);
      return;
    }
    if (!text) {
      state.dshFeedback = { type: 'error', message: '请输入要发送的指令。' };
      updateDshComposerState(info);
      return;
    }
    if (text.length > 20000) {
      state.dshFeedback = { type: 'error', message: '指令内容不能超过 20000 个字符。' };
      updateDshComposerState(info);
      return;
    }
    const modeSelect = $('#dsh-mode');
    const mode = modeSelect?.value === 'steer' ? 'steer' : state.dshMode;
    const isCommand = text.startsWith('/');
    state.dshActionPending = true;
    state.dshFeedback = { type: 'info', message: isCommand ? '正在通过 DSH 执行斜杠指令…' : '正在把指令发送到 DSH…' };
    updateDshComposerState(info);
    try {
      const payload = { action: isCommand ? 'command' : 'prompt', session_id: sessionId, text };
      if (!isCommand) payload.mode = mode;
      const result = await api('/api/dsh/actions', { method: 'POST', body: payload });
      if (isCommand && result?.result?.kind === 'error') {
        state.dshFeedback = { type: 'error', message: `DSH 指令返回错误：${result.result.text || '未知错误'}` };
      } else if (isCommand) {
        const textOut = result?.result?.text ? `：${clipText(result.result.text, 160)}` : '';
        state.dshFeedback = { type: 'success', message: `斜杠指令已执行${textOut}` };
        toast('DSH 斜杠指令已执行', 'success');
      } else {
        state.dshFeedback = { type: 'success', message: '指令已发送到 DSH，状态会自动刷新。' };
        toast('指令已发送到 DSH', 'success');
      }
      state.dshDraft = '';
      if (input) input.value = '';
      state.dshActionPending = false;
      updateDshComposerState(dshConnectionInfo());
      updateDshCharCount();
      await refreshDshState();
    } catch (error) {
      state.dshActionPending = false;
      state.dshFeedback = { type: 'error', message: error.message };
      updateDshComposerState(dshConnectionInfo());
    }
  }

  async function openDshNewSessionModal() {
    const info = dshConnectionInfo();
    if (!info.connected) {
      state.dshFeedback = { type: 'error', message: 'DSH 暂未连接，无法新建会话。' };
      updateDshComposerState(info);
      toast('DSH 暂未连接，无法新建会话', 'error');
      return;
    }
    loadingModal('正在读取 DSH 工作区与模式…');
    let options;
    try {
      options = await api('/api/dsh/session-options');
    } catch (error) {
      closeModal();
      toast(`无法读取工作区与模式：${error?.message || error}`, 'error');
      return;
    }
    const workspaces = Array.isArray(options?.workspaces) ? options.workspaces : [];
    const presets = Array.isArray(options?.presets) ? options.presets : [];
    const usableWorkspaces = workspaces.filter((item) => item && item.id && item.status !== 'missing-dir');
    const usablePresets = presets.filter((item) => item && item.id && !item.broken);
    const defaultWorkspace = usableWorkspaces.find((item) => item.id === options.defaultWorkspaceId) || usableWorkspaces[0] || null;
    const defaultPreset = usablePresets.find((item) => item.id === options.defaultPresetId) || usablePresets[0] || null;
    const canCreate = Boolean(usableWorkspaces.length && usablePresets.length);
    const workspaceOptions = workspaces.length
      ? workspaces.map((item) => {
        const unavailable = item.status === 'missing-dir';
        const label = item.title || item.path || item.id;
        return `<option value="${esc(item.id)}" ${defaultWorkspace && item.id === defaultWorkspace.id ? 'selected' : ''} ${unavailable ? 'disabled' : ''}>${esc(label)}${unavailable ? '（目录不存在）' : ''}</option>`;
      }).join('')
      : '<option value="">没有已保存的工作区</option>';
    const presetOptions = presets.length
      ? presets.map((item) => {
        const name = item.name || item.id;
        const suffix = [
          name !== item.id ? item.id : null,
          item.id === options.defaultPresetId ? '默认' : null,
          item.broken ? `不可用：${item.broken}` : null,
        ].filter(Boolean).join(' · ');
        return `<option value="${esc(item.id)}" ${defaultPreset && item.id === defaultPreset.id ? 'selected' : ''} ${item.broken ? 'disabled' : ''}>${esc(name)}${suffix ? ` · ${esc(suffix)}` : ''}</option>`;
      }).join('')
      : '<option value="">没有已保存的模式</option>';
    const noteHtml = canCreate
      ? `<div class="dsh-new-session-note">${icon('info', 14)}<span>模式来自 DSH 的 Agent 预设列表（包含内置与用户自定义）。创建后会自动打开该会话的 Agent Leader 页面，你可以直接向 Leader 提需求。</span></div>`
      : `<div class="dsh-new-session-note warn">${icon('alert', 14)}<span>${!usableWorkspaces.length ? '没有可用的工作区，请先在 DSH 中创建或修复工作区。' : '没有可用的模式，请先在 DSH 中检查 Agent 预设。'}</span></div>`;
    openModal(`
      <div class="modal-overlay open">
        <div class="modal modal-md" role="dialog" aria-modal="true" aria-label="新建 DSH 会话">
          <div class="modal-head">
            <div>
              <h3 class="modal-title">新建 DSH 会话</h3>
              <p class="modal-subtitle">选择工作区与运行模式，创建后自动打开 Agent Leader 面板</p>
            </div>
            <button class="modal-close" type="button" data-modal-close title="关闭">${icon('x', 16)}</button>
          </div>
          <form id="dsh-new-session-form" novalidate>
            <div class="modal-body">
              <div id="modal-form-error" class="form-error"></div>
              <div class="dsh-new-session-fields">
                <div class="field">
                  <label for="dsh-new-workspace">工作区 <span class="required-dot">*</span></label>
                  <select id="dsh-new-workspace" class="select" ${usableWorkspaces.length ? '' : 'disabled'}>${workspaceOptions}</select>
                  <span class="field-hint" id="dsh-new-workspace-hint"></span>
                </div>
                <div class="field">
                  <label for="dsh-new-preset">模式 <span class="required-dot">*</span><span class="optional">DSH 已保存的全部模式</span></label>
                  <select id="dsh-new-preset" class="select" ${usablePresets.length ? '' : 'disabled'}>${presetOptions}</select>
                  <span class="field-hint" id="dsh-new-preset-hint"></span>
                </div>
              </div>
              ${noteHtml}
            </div>
            <div class="modal-foot">
              <button class="btn btn-secondary" type="button" data-modal-close>取消</button>
              <button class="btn btn-primary" id="dsh-new-session-submit" type="submit" ${canCreate ? '' : 'disabled'}>${icon('plus', 15)}创建并打开 Leader</button>
            </div>
          </form>
        </div>
      </div>`);
    const form = $('#dsh-new-session-form');
    const workspaceSelect = $('#dsh-new-workspace');
    const presetSelect = $('#dsh-new-preset');
    const syncHints = () => {
      const workspace = workspaces.find((item) => item.id === workspaceSelect?.value);
      const workspaceHint = $('#dsh-new-workspace-hint');
      if (workspaceHint) {
        workspaceHint.textContent = workspace
          ? (workspace.status === 'missing-dir' ? `${workspace.path || ''}（目录不存在，不能创建）` : `工作目录：${workspace.path || '—'}`)
          : '请选择一个工作区';
      }
      const preset = presets.find((item) => item.id === presetSelect?.value);
      const presetHint = $('#dsh-new-preset-hint');
      if (presetHint) {
        presetHint.textContent = preset
          ? (preset.broken ? `该模式不可用：${preset.broken}` : (preset.description || '使用该模式创建新会话'))
          : '请选择一个模式';
      }
    };
    workspaceSelect?.addEventListener('change', syncHints);
    presetSelect?.addEventListener('change', syncHints);
    syncHints();
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorBox = $('#modal-form-error');
      if (errorBox) errorBox.classList.remove('show');
      const workspaceId = workspaceSelect?.value || '';
      const agentPreset = presetSelect?.value || '';
      if (!workspaceId) { setModalError('请选择工作区'); return; }
      if (!agentPreset) { setModalError('请选择模式'); return; }
      const submit = $('#dsh-new-session-submit');
      if (submit) {
        submit.disabled = true;
        submit.textContent = '创建中…';
      }
      try {
        const result = await api('/api/dsh/actions', {
          method: 'POST',
          body: { action: 'create_session', workspace_id: workspaceId, agent_preset: agentPreset },
        });
        if (!result?.sessionId) throw new Error('DSH 未返回新会话 ID');
        closeModal();
        state.dshSelectedSessionId = result.sessionId;
        state.dshPendingSessionId = result.sessionId;
        state.dshFeedback = { type: 'success', message: '已新建会话，正在打开 Agent Leader 面板…' };
        toast('会话已创建，正在打开 Agent Leader 面板', 'success');
        await openLeaderPanel(result.sessionId);
        void refreshDshState();
      } catch (error) {
        setModalError(error?.message || String(error));
        if (submit) {
          submit.disabled = false;
          submit.innerHTML = `${icon('plus', 15)}创建并打开 Leader`;
        }
      }
    });
  }

  function confirmDshCancel() {
    const session = dshSelectedSession();
    if (!session || !['running', 'idle'].includes(session.status) || state.dshActionPending) return;
    openConfirm({
      title: '停止当前轮次',
      message: `确定让 DSH 停止 <b>${esc(session.title || session.id)}</b> 当前正在执行的轮次吗？`,
      warning: '只会中止当前活动的轮次，不会清空已排队的输入，也不会删除会话历史。',
      confirmLabel: '停止本轮',
      async onConfirm() {
        state.dshActionPending = true;
        updateDshComposerState(dshConnectionInfo());
        try {
          await api('/api/dsh/actions', { method: 'POST', body: { action: 'cancel', session_id: session.id } });
          state.dshActionPending = false;
          state.dshFeedback = { type: 'success', message: '已请求 DSH 停止当前轮次。' };
          updateDshComposerState(dshConnectionInfo());
          toast('已请求停止当前轮次', 'success');
          await refreshDshState();
          updateDshComposerState(dshConnectionInfo());
        } catch (error) {
          state.dshActionPending = false;
          updateDshComposerState(dshConnectionInfo());
          throw error;
        }
      },
    });
  }

  /* ---------------- Search + filters ---------------- */

  document.addEventListener('input', (event) => {
    if (event.target.id === 'project-search') {
      state.projectQuery = event.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadProjectsOnly, 220);
    }
    if (event.target.id === 'summary-input') updateCounter(event.target, '#summary-count', 600);
    if (event.target.id === 'skill-instructions') updateCounter(event.target, '#instructions-count', 0);
    if (event.target.id === 'pref-content') updateCounter(event.target, '#pref-content-count', 5000);
    if (event.target.id === 'pref-search') {
      state.prefQuery = event.target.value;
      clearTimeout(prefSearchTimer);
      prefSearchTimer = setTimeout(updatePreferenceResults, 160);
    }
    if (event.target.id === 'tech-search') {
      state.techFilter = event.target.value;
      clearTimeout(techSearchTimer);
      techSearchTimer = setTimeout(updateTechResults, 160);
    }
    if (event.target.id === 'dsh-command-input') {
      state.dshDraft = event.target.value;
      updateDshCharCount();
    }
  });

  document.addEventListener('change', (event) => {
    const id = event.target.id;
    if (id === 'filter-status') { state.projectStatus = event.target.value; loadProjectsOnly(); }
    if (id === 'filter-domain') { state.projectDomain = event.target.value; loadProjectsOnly(); }
    if (id === 'filter-skill') { state.projectSkill = event.target.value; loadProjectsOnly(); }
    if (id === 'filter-sort') { state.projectSort = event.target.value; loadProjectsOnly(); }
    if (id === 'tech-level') { state.techLevel = event.target.value; updateTechResults(); }
    if (id === 'tech-sort') { state.techSort = event.target.value; updateTechResults(); }
    if (id === 'filter-pref-category') { state.prefCategory = event.target.value; updatePreferenceResults(); }
    if (id === 'filter-pref-scope') { state.prefScope = event.target.value; updatePreferenceResults(); }
    if (id === 'filter-pref-strength') { state.prefStrength = event.target.value; updatePreferenceResults(); }
    if (id === 'filter-pref-status') { state.prefStatus = event.target.value; updatePreferenceResults(); }
    if (id === 'dsh-target') {
      state.dshSelectedSessionId = event.target.value || null;
      updateDshDom();
    }
    if (id === 'dsh-mode') {
      state.dshMode = event.target.value === 'steer' ? 'steer' : 'queue';
    }
  });

  function updateCounter(input, selector, max) {
    const el = $(selector);
    if (!el) return;
    const length = input.value.length;
    el.textContent = max ? `${length} / ${max}` : `${length} 字符`;
    el.style.color = max && length > max ? 'var(--danger)' : '';
  }

  async function selectProject(id) {
    state.selectedProjectId = id;
    state.detailLoading = true;
    state.selectedProject = null;
    const detailEl = $('#project-detail');
    if (detailEl) detailEl.innerHTML = projectDetailHtml();
    $$('.project-card').forEach((card) => card.classList.toggle('active', Number(card.dataset.id) === id));
    try {
      const project = await api(`/api/projects/${id}`);
      if (state.selectedProjectId !== id) return;
      state.selectedProject = project;
      state.detailLoading = false;
      const el = $('#project-detail');
      if (el) el.innerHTML = projectDetailHtml();
    } catch (error) {
      state.detailLoading = false;
      state.selectedProjectId = null;
      toast(error.message, 'error');
      render();
    }
  }

  async function refreshSelectedProject() {
    if (!state.selectedProjectId) return;
    await selectProject(state.selectedProjectId);
  }

  /* ---------------- User preference editor ---------------- */

  function derivePrefKey(title) {
    return String(title || '').trim().toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}_.-]/gu, '')
      .replace(/^[^\p{L}\p{N}_]+/u, '')
      .replace(/[-.]+$/g, '')
      .slice(0, 64);
  }

  async function openPreferenceModal(pref) {
    const editing = Boolean(pref && pref.id);
    const p = pref || {
      title: '', key: '', category: '其他', content: '', rationale: '', evidence: '',
      strength: 'prefer', scope_type: 'global', scope_value: '', enabled: true,
    };
    let allProjects = [];
    try {
      allProjects = (await api('/api/projects?sort=updated')).results || [];
    } catch {
      allProjects = state.stats?.latest_projects || [];
    }
    const projectSuggestions = Array.from(new Set([
      ...allProjects.map((item) => item.name),
      ...allProjects.map((item) => item.slug),
    ].filter(Boolean)));
    const domainSuggestions = Array.from(new Set((state.stats?.domains || []).map((item) => item.domain).filter(Boolean)));
    const categories = Array.from(new Set([...PREF_CATEGORY_PRESETS, ...state.preferences.map((item) => item.category), p.category].filter(Boolean)));
    openModal(`
      <div class="modal-overlay open">
        <div class="modal modal-lg" role="dialog" aria-modal="true" aria-label="${editing ? '编辑用户偏好' : '新建用户偏好'}">
          <div class="modal-head">
            <div>
              <h3 class="modal-title">${editing ? '编辑用户偏好' : '新建用户偏好'}</h3>
              <p class="modal-subtitle">${editing ? `#${p.id} · ${esc(PREF_SOURCE_LABEL[p.source] || p.source)}录入 · 只保存你提交的字段` : '记录一条可被未来 Agent 读取并执行的工作约定'}</p>
            </div>
            <button class="modal-close" type="button" data-modal-close title="关闭">${icon('x', 16)}</button>
          </div>
          <form id="preference-form" novalidate>
            <div class="modal-body">
              <div id="modal-form-error" class="form-error"></div>
              <div class="gate-box" style="margin-bottom:15px">
                <div class="gate-box-title">${icon('shield', 14)}保存原则</div>
                <ul class="gate-list">
                  <li>只记录用户明确表达或确认的<b>跨任务工作偏好</b>；Agent 会在项目交谈中主动询问并补录，一次性任务细节、临时决定和猜测不要保存。</li>
                  <li>Agent 在交谈中记录前会先得到你的确认（工具要求 <code>user_confirmed: true</code>）；你在桌面端手动保存等同于本人确认。</li>
                  <li>写成 Agent 能直接执行的行为约定；不要把密码、token、密钥、账号隐私或敏感个人特征写进偏好。</li>
                  <li><code>must</code> 只用于用户明确的持久硬约束，其余用 <code>prefer</code>；更具体的项目 / 领域偏好会覆盖全局偏好。</li>
                </ul>
              </div>
              <div class="form-grid">
                <div class="field span-2">
                  <label for="pref-title">偏好名称<span class="required-dot">*</span></label>
                  <input id="pref-title" name="title" class="input" value="${inputValue(p.title)}" placeholder="例如：默认回复语言 / 桌面端视觉风格" maxlength="120" autofocus>
                </div>
                <div class="field">
                  <label for="pref-key">稳定标识 key<span class="required-dot">*</span></label>
                  <input id="pref-key" name="key" class="input mono" value="${inputValue(p.key)}" placeholder="例如：reply-language 或 回复语言" maxlength="64" autocomplete="off" spellcheck="false">
                  <span class="field-hint">同一作用域内唯一；新建时会按偏好名称自动生成，你也可以手动修改。</span>
                </div>
                <div class="field">
                  <label for="pref-category">分类</label>
                  <input id="pref-category" name="category" class="input" value="${inputValue(p.category)}" list="pref-category-list" placeholder="选择或输入分类" maxlength="40">
                  <datalist id="pref-category-list">${categories.map((category) => `<option value="${esc(category)}"></option>`).join('')}</datalist>
                </div>
                <div class="field">
                  <label for="pref-strength">约束强度</label>
                  <select id="pref-strength" name="strength" class="select">
                    <option value="prefer" ${p.strength === 'prefer' ? 'selected' : ''}>默认倾向（prefer）— 默认采用，可随场景调整</option>
                    <option value="must" ${p.strength === 'must' ? 'selected' : ''}>硬约束（must）— 用户明确的持久硬约束</option>
                  </select>
                </div>
                <div class="field">
                  <label for="pref-scope-type">作用域</label>
                  <select id="pref-scope-type" name="scope_type" class="select">
                    <option value="global" ${p.scope_type === 'global' ? 'selected' : ''}>全局 — 适用于所有任务</option>
                    <option value="domain" ${p.scope_type === 'domain' ? 'selected' : ''}>领域 — 仅适用于某个任务领域</option>
                    <option value="project" ${p.scope_type === 'project' ? 'selected' : ''}>项目 — 仅适用于某个项目</option>
                  </select>
                </div>
                <div class="field span-2 ${p.scope_type === 'global' ? 'is-hidden' : ''}" id="pref-scope-value-field">
                  <label for="pref-scope-value">作用域取值<span class="required-dot">*</span></label>
                  <input id="pref-scope-value" name="scope_value" class="input" value="${inputValue(p.scope_value)}" list="pref-scope-suggestions" maxlength="120" autocomplete="off">
                  <datalist id="pref-scope-suggestions"></datalist>
                  <span class="field-hint" id="pref-scope-hint"></span>
                </div>
                <div class="field span-2">
                  <label for="pref-content">偏好内容<span class="required-dot">*</span> <span class="char-count" id="pref-content-count">0 / 5000</span></label>
                  <textarea id="pref-content" name="content" class="textarea" rows="5" maxlength="5000" placeholder="写成给未来 Agent 的明确行为约定，例如：所有回复使用简体中文；先给结论，再给必要细节；不要主动引入新的前端构建工具。">${esc(p.content)}</textarea>
                  <span class="field-hint">Agent 会把它当作工作约定执行。写清楚“做什么 / 怎么做 / 不做什么”，避免模糊形容词。</span>
                </div>
                <div class="field span-2">
                  <label for="pref-rationale">理由与适用边界 <span class="optional">可选</span></label>
                  <textarea id="pref-rationale" name="rationale" class="textarea" rows="2" maxlength="1000" placeholder="为什么有这样的偏好？在什么情况下应优先遵守，什么情况下可调整？">${esc(p.rationale)}</textarea>
                </div>
                <div class="field span-2">
                  <label for="pref-evidence">来源备注 <span class="optional">可选</span></label>
                  <input id="pref-evidence" name="evidence" class="input" value="${inputValue(p.evidence)}" placeholder="用户原话、出现场景或依据；不要填写敏感信息" maxlength="500">
                </div>
                <div class="field span-2">
                  <label class="switch-check">
                    <input type="checkbox" id="pref-enabled" name="enabled" ${p.enabled ? 'checked' : ''}>
                    <span class="switch-check-text"><b>启用这条偏好</b>：启用后 Agent 调用 <code>preference_list</code> 会读取并参考；取消勾选只会停用，不会删除，可随时重新启用。</span>
                  </label>
                </div>
              </div>
            </div>
            <div class="modal-foot">
              <button class="btn btn-secondary" type="button" data-modal-close>取消</button>
              <button class="btn btn-primary" id="pref-submit" type="submit">${editing ? '保存修改' : '保存偏好'}</button>
            </div>
          </form>
        </div>
      </div>`);
    updateCounter($('#pref-content'), '#pref-content-count', 5000);
    const form = $('#preference-form');
    const titleInput = $('#pref-title');
    const keyInput = $('#pref-key');
    const scopeTypeSelect = $('#pref-scope-type');
    const scopeField = $('#pref-scope-value-field');
    const scopeInput = $('#pref-scope-value');
    const suggestions = $('#pref-scope-suggestions');
    const scopeHint = $('#pref-scope-hint');
    const updateScopeUI = (clearValue = false) => {
      const type = scopeTypeSelect.value;
      const isGlobal = type === 'global';
      scopeField.classList.toggle('is-hidden', isGlobal);
      if (clearValue || isGlobal) scopeInput.value = '';
      const list = type === 'project' ? projectSuggestions : type === 'domain' ? domainSuggestions : [];
      suggestions.innerHTML = list.map((value) => `<option value="${esc(value)}"></option>`).join('');
      scopeInput.placeholder = type === 'project'
        ? '项目名、slug 或路径关键词，例如 agent仪表盘 或 agent-dashboard'
        : '领域标签，例如 桌面应用 或 逆向调试';
      scopeHint.textContent = type === 'project'
        ? 'Agent 会用当前项目名、slug 或路径作为 context 匹配；同一 key 的项目偏好会覆盖全局偏好。'
        : 'Agent 会用当前任务领域作为 context 匹配；同一 key 的领域偏好会覆盖全局偏好。';
    };
    updateScopeUI(false);
    scopeTypeSelect.addEventListener('change', () => updateScopeUI(true));
    let keyTouched = editing;
    keyInput.addEventListener('input', () => { keyTouched = true; });
    titleInput.addEventListener('input', () => {
      if (editing || keyTouched) return;
      keyInput.value = derivePrefKey(titleInput.value);
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#modal-form-error');
      errorEl.classList.remove('show');
      const title = titleInput.value.trim();
      const content = $('#pref-content').value.trim();
      let key = keyInput.value.trim().toLowerCase();
      if (!key) key = derivePrefKey(title) || `pref-${Date.now().toString(36)}`;
      const scopeType = scopeTypeSelect.value;
      const scopeValue = scopeType === 'global' ? '' : scopeInput.value.trim();
      if (!title) { setModalError('请填写偏好名称'); return; }
      if (!content) { setModalError('请填写偏好内容'); return; }
      if (scopeType !== 'global' && !scopeValue) { setModalError('非全局偏好必须填写作用域取值'); return; }
      const payload = {
        title,
        key,
        category: $('#pref-category').value.trim() || '其他',
        content,
        rationale: $('#pref-rationale').value,
        strength: $('#pref-strength').value,
        scope_type: scopeType,
        scope_value: scopeValue,
        evidence: $('#pref-evidence').value,
        enabled: $('#pref-enabled').checked,
      };
      if (!editing) payload.source = 'user';
      const button = $('#pref-submit');
      const originalLabel = button.textContent;
      button.disabled = true;
      button.textContent = '保存中…';
      try {
        const result = editing
          ? await api(`/api/preferences/${p.id}`, { method: 'PUT', body: payload })
          : await api('/api/preferences', { method: 'POST', body: payload });
        closeModal();
        toast(result.created ? '用户偏好已创建' : '用户偏好已更新', 'success');
        state.view = 'preferences';
        await loadAll();
      } catch (error) {
        setModalError(error.message);
        button.disabled = false;
        button.textContent = originalLabel;
      }
    });
  }

  async function togglePreference(id) {
    const pref = state.preferences.find((item) => item.id === id);
    if (!pref) return;
    try {
      const result = await api(`/api/preferences/${id}`, { method: 'PUT', body: { enabled: !pref.enabled } });
      toast(result.preference.enabled ? `已启用偏好：${result.preference.title}` : `已停用偏好：${result.preference.title}`, 'success');
      await loadAll();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function confirmDeletePreference(pref) {
    openConfirm({
      title: '删除用户偏好',
      message: `确定永久删除偏好 <b>${esc(pref.title)}</b>（<code>${esc(pref.key)}</code>，作用域：${esc(prefScopeText(pref))}）吗？`,
      warning: '删除后无法恢复，后续 Agent 调用 preference_list 不会再读到它。如果只是暂时不想用，建议选择“停用”。',
      confirmLabel: '删除偏好',
      async onConfirm() {
        await api(`/api/preferences/${pref.id}`, { method: 'DELETE' });
        await loadAll();
        toast(`已删除用户偏好：${pref.title}`, 'success');
      },
    });
  }

  /* ---------------- Project editor modal ---------------- */

  function inputValue(value) { return esc(value ?? ''); }

  function openProjectModal(project) {
    const editing = Boolean(project && project.id);
    const p = project || { status: 'completed', name: '', summary: '', domain: '', tech_stack: [], tags: [], problem: '', process: '', solution: '', outcome: '', pitfalls: [], lessons: '', files: [], project_path: '' };
    const listText = (value) => Array.isArray(value) ? value.join(', ') : (value || '');
    const lineText = (value) => Array.isArray(value) ? value.join('\n') : (value || '');
    openModal(`
      <div class="modal-overlay open">
        <div class="modal modal-lg" role="dialog" aria-modal="true" aria-label="${editing ? '编辑项目记忆' : '新建项目记忆'}">
          <div class="modal-head">
            <div>
              <h3 class="modal-title">${editing ? '编辑项目记忆' : '新建项目记忆'}</h3>
              <p class="modal-subtitle">${editing ? `更新 #${p.id} · 只保存你提交的字段，其余字段保持不变` : '记录经过验证的项目经历、方法与经验，让下一次任务直接复用'}</p>
            </div>
            <button class="modal-close" type="button" data-modal-close title="关闭">${icon('x', 16)}</button>
          </div>
          <form id="project-form" novalidate>
            <div class="modal-body">
              <div id="modal-form-error" class="form-error"></div>
              <div class="form-grid">
                <div class="field">
                  <label for="project-name">项目名称<span class="required-dot">*</span></label>
                  <input id="project-name" name="name" class="input" value="${inputValue(p.name)}" placeholder="例如：销售数据仪表盘" maxlength="200" autofocus>
                  <span class="field-hint">清晰的名称，方便记忆搜索命中。</span>
                </div>
                <div class="field">
                  <label for="project-domain">领域 / 分类 <span class="optional">或由 tags 补充</span></label>
                  <input id="project-domain" name="domain" class="input" value="${inputValue(p.domain)}" placeholder="例如：DSH 插件 / 数据分析" maxlength="120">
                </div>
                <div class="field span-2">
                  <label for="summary-input">一句话总结 <span class="char-count" id="summary-count">0 / 600</span></label>
                  <textarea id="summary-input" name="summary" class="textarea" rows="3" maxlength="600" placeholder="用 1–2 句话说明做了什么、结果如何。">${esc(p.summary)}</textarea>
                </div>
                <div class="field">
                  <label for="project-status">状态</label>
                  <select id="project-status" name="status" class="select">
                    ${Object.entries(STATUS_LABEL).map(([value, label]) => `<option value="${value}" ${p.status === value ? 'selected' : ''}>${label} — ${STATUS_HINT[value]}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="project-tech">技术栈 <span class="optional">逗号分隔</span></label>
                  <input id="project-tech" name="tech_stack" class="input" value="${inputValue(listText(p.tech_stack))}" placeholder="DSH、SQLite、Node.js">
                  <span class="field-hint">使用稳定技术名（如 SQLite、Python、Frida），版本可写在括号里；保存后会自动汇总到“技术栈”熟练度视图。</span>
                </div>
                <div class="field span-2">
                  <label for="project-tags">标签 <span class="optional">逗号分隔，辅助检索</span></label>
                  <input id="project-tags" name="tags" class="input" value="${inputValue(listText(p.tags))}" placeholder="插件、项目记忆、工作流">
                </div>

                <div class="form-divider">问题、过程与结果</div>
                <div class="field span-2">
                  <label for="project-problem">问题与约束</label>
                  <textarea id="project-problem" name="problem" class="textarea" rows="3" placeholder="要解决什么问题？有哪些约束和成功标准？">${esc(p.problem)}</textarea>
                </div>
                <div class="field span-2">
                  <label for="project-process">过程与架构 <span class="optional">可与 solution 二选一满足方法要求</span></label>
                  <textarea id="project-process" name="process" class="textarea" rows="6" placeholder="实际做了哪些步骤？架构如何组织？遇到什么关键转折？">${esc(p.process)}</textarea>
                </div>
                <div class="field span-2">
                  <label for="project-solution">关键设计与解决方案</label>
                  <textarea id="project-solution" name="solution" class="textarea" rows="3" placeholder="做了哪些关键决策？为什么这样选？">${esc(p.solution)}</textarea>
                </div>
                <div class="field span-2">
                  <label for="project-outcome">结果与验证证据 <span class="optional">可与 lessons 二选一满足证据要求</span></label>
                  <textarea id="project-outcome" name="outcome" class="textarea" rows="3" placeholder="交付了什么？用了哪些测试、命令或观察来证明？">${esc(p.outcome)}</textarea>
                </div>

                <div class="form-divider">经验沉淀与附件</div>
                <div class="field span-2">
                  <label for="project-pitfalls">踩坑记录 <span class="optional">每行一条</span></label>
                  <textarea id="project-pitfalls" name="pitfalls" class="textarea" rows="3" placeholder="具体的失败模式、根因与修复方式">${esc(lineText(p.pitfalls))}</textarea>
                </div>
                <div class="field span-2">
                  <label for="project-lessons">可复用经验</label>
                  <textarea id="project-lessons" name="lessons" class="textarea" rows="3" placeholder="下次遇到类似任务时，应遵守哪些经验法则？">${esc(p.lessons)}</textarea>
                </div>
                <div class="field">
                  <label for="project-files">关键文件 <span class="optional">每行一个</span></label>
                  <textarea id="project-files" name="files" class="textarea" rows="3" placeholder="plugins/foo/index.js">${esc(lineText(p.files))}</textarea>
                </div>
                <div class="field">
                  <label for="project-path">项目路径</label>
                  <input id="project-path" name="project_path" class="input" value="${inputValue(p.project_path)}" placeholder="D:\My_agent">
                  <div class="gate-box" style="margin-top:8px">
                    <div class="gate-box-title">${icon('shield', 13)}质量门提示</div>
                    <ul class="gate-list">
                      <li><b>已完成</b>的记录必须同时满足：有 domain 或 tags；有 process 或 solution；有 outcome 或 lessons。</li>
                      <li>不要写入草稿、原始日志、一次性问答、未验证猜测、密码/token/密钥。</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
            <div class="modal-foot">
              <button class="btn btn-secondary" type="button" data-modal-close>取消</button>
              <button class="btn btn-primary" id="project-submit" type="submit">${editing ? '保存修改' : '保存记忆'}</button>
            </div>
          </form>
        </div>
      </div>`);
    updateCounter($('#summary-input'), '#summary-count', 600);
    const form = $('#project-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#modal-form-error');
      errorEl.classList.remove('show');
      const formData = new FormData(form);
      const payload = {
        name: formData.get('name') || '',
        summary: formData.get('summary') || '',
        domain: formData.get('domain') || '',
        status: formData.get('status') || 'completed',
        tech_stack: String(formData.get('tech_stack') || ''),
        tags: String(formData.get('tags') || ''),
        problem: formData.get('problem') || '',
        process: formData.get('process') || '',
        solution: formData.get('solution') || '',
        outcome: formData.get('outcome') || '',
        pitfalls: String(formData.get('pitfalls') || ''),
        lessons: formData.get('lessons') || '',
        files: String(formData.get('files') || ''),
        project_path: formData.get('project_path') || '',
      };
      if (!String(payload.name).trim()) { setModalError('请填写项目名称'); return; }
      if (!String(payload.summary).trim()) { setModalError('请填写一句话总结'); return; }
      const button = $('#project-submit');
      const originalLabel = button.textContent;
      button.disabled = true;
      button.textContent = '保存中…';
      try {
        const result = editing
          ? await api(`/api/projects/${p.id}`, { method: 'PUT', body: payload })
          : await api('/api/projects', { method: 'POST', body: payload });
        state.selectedProjectId = result.project.id;
        closeModal();
        toast(result.created ? '项目记忆已创建' : '项目记忆已更新', 'success');
        await loadAll();
        if (state.view !== 'projects') await switchView('projects');
      } catch (error) {
        setModalError(error.message);
        button.disabled = false;
        button.textContent = originalLabel;
      }
    });
  }

  function confirmDeleteProject(project) {
    const linked = (project.skills || []).map((skill) => skill.name);
    openConfirm({
      title: '删除项目记忆',
      message: `确定删除记忆 <b>#${project.id} ${esc(project.name)}</b> 吗？`,
      warning: linked.length
        ? `该项目关联了 ${linked.length} 个 Skill：${linked.map((name) => `<code>${esc(name)}</code>`).join('、')}。删除记忆不会删除 Skill 文件，它们会变成“未关联项目”，需要你之后在 Skills 中单独处理。`
        : '删除后无法恢复；如果只是想修正内容，建议使用“编辑”。',
      confirmLabel: '删除记忆',
      async onConfirm() {
        const result = await api(`/api/projects/${project.id}`, { method: 'DELETE' });
        state.selectedProjectId = null;
        state.selectedProject = null;
        await loadAll();
        toast(result.unlinked_skills?.length ? `已删除项目记忆，${result.unlinked_skills.length} 个 Skill 变为未关联` : '已删除项目记忆', 'success');
      },
    });
  }

  /* ---------------- Skill editor modal ---------------- */

  async function openSkillEditor(skillName = null, options = {}) {
    let detail = null;
    if (skillName) {
      loadingModal('正在读取 Skill…');
      try {
        detail = await api(`/api/skills/${encodeURIComponent(skillName)}`);
      } catch (error) {
        closeModal();
        toast(error.message, 'error');
        return;
      }
    }
    let allProjects = [];
    try {
      allProjects = (await api('/api/projects?sort=updated')).results;
    } catch (error) {
      toast(error.message, 'error');
      allProjects = state.stats?.latest_projects || [];
    }
    const editing = Boolean(skillName && detail);
    const linkedProjectId = detail?.project_id ?? null;
    const lockProject = editing && linkedProjectId !== null;
    const chosenProjectId = lockProject ? linkedProjectId : (options.projectId ?? linkedProjectId ?? '');
    if (!editing && !allProjects.length) {
      openModal(`
        <div class="modal-overlay open"><div class="modal modal-sm">
          <div class="modal-head"><div><h3 class="modal-title">还缺少来源项目</h3><p class="modal-subtitle">Skill 必须从一条项目记忆中提炼。</p></div><button class="modal-close" data-modal-close>${icon('x', 16)}</button></div>
          <div class="modal-body">${emptyInlineHtml('book', '还没有项目记忆', '请先创建一条通过质量门的项目记忆，再来发布可迁移的方法。', 'new-project', '新建项目记忆')}</div>
        </div></div>`);
      return;
    }
    const projectOptions = allProjects.map((project) => `<option value="${project.id}" ${String(project.id) === String(chosenProjectId) ? 'selected' : ''}>#${project.id} · ${esc(truncateMiddle(project.name, 38))}</option>`).join('');
    const skill = detail || {
      name: options.name || '',
      description: '',
      when_to_use: '',
      instructions: '',
      reuse_check: false,
      overwrite: false,
      version: 0,
    };
    openModal(`
      <div class="modal-overlay open">
        <div class="modal modal-lg" role="dialog" aria-modal="true" aria-label="${editing ? '编辑并重新发布 Skill' : '发布新 Skill'}">
          <div class="modal-head">
            <div>
              <h3 class="modal-title">${editing ? '编辑并重新发布 Skill' : '发布新 Skill'}</h3>
              <p class="modal-subtitle">${editing ? `当前 v${skill.version} · 保存后升级版本、重写 SKILL.md 与 reference.md，并刷新技能目录` : '从项目记忆中提炼一份可迁移、可复验、已去敏的方法'}</p>
            </div>
            <button class="modal-close" type="button" data-modal-close title="关闭">${icon('x', 16)}</button>
          </div>
          <form id="skill-form" novalidate>
            <div class="modal-body">
              <div id="modal-form-error" class="form-error"></div>
              <div class="gate-box" style="margin-bottom:15px">
                <div class="gate-box-title">${icon('shield', 14)}发布前必须通过的质量门</div>
                <ul class="gate-list">
                  <li><b>自主判断</b>：是否沉淀由 agent 收尾复盘后决定，质量门是底线不是任务 KPI；用户明确要求不保存/不发布，或只是一次性操作时，不发布 Skill。</li>
                  <li><b>方法论优先</b>：写判断依据、取舍标准、成熟方案比较、可复用路径、隐藏坑点与验收方法；不要写项目流水账、过程复述或单次结果。</li>
                  <li><b>产品 / 桌面类</b>重点写：功能设计、审美设计、用户偏好取舍、成熟技术方案比较。</li>
                  <li><b>逆向 / 调试类</b>重点写：已实现的 Frida/调试方法、脚本与命令路径、隐藏坑点、本机工具链性能与限制、同领域成熟路径。</li>
                  <li>删除密码、token、账号、设备、订单号等敏感或一次性标识；旧项目细节留在 <code>reference.md</code>。</li>
                  <li>至少适用于两个不同的未来任务；厂商/设备限定方法要在描述和适用场景中写明边界。</li>
                  <li>名称描述方法而不是项目；已有同类方法时直接编辑原 Skill，不要重复创建。</li>
                </ul>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="skill-project">来源项目<span class="required-dot">*</span></label>
                  <select id="skill-project" name="project_id" class="select" ${lockProject ? 'disabled' : ''}>
                    <option value="" ${chosenProjectId ? '' : 'selected'}>请选择来源项目</option>
                    ${projectOptions}
                  </select>
                  <span class="field-hint">${lockProject ? '当前 Skill 已关联来源项目，不能更改。' : '项目完整经历会写入 reference.md，不会直接塞进 SKILL.md 方法正文。'}</span>
                </div>
                <div class="field">
                  <label for="skill-name">Skill 名称<span class="required-dot">*</span></label>
                  <input id="skill-name" name="name" class="input mono" value="${inputValue(skill.name)}" placeholder="例如：ble-water-control-auth-audit" ${editing ? 'readonly' : ''} maxlength="64" autocomplete="off" spellcheck="false">
                  <span class="field-hint">kebab-case，2–64 字符，按方法命名。${editing ? '编辑时名称不可修改。' : ''}</span>
                </div>
                <div class="field span-2">
                  <label for="skill-description">路由描述 <span class="char-count" id="skill-desc-count">0 / 500</span></label>
                  <textarea id="skill-description" name="description" class="textarea" rows="2" maxlength="500" placeholder="这个 Skill 解决什么问题、适用于什么范围？会显示在 Agent 的 skill 目录里。">${esc(skill.description)}</textarea>
                </div>
                <div class="field span-2">
                  <label for="skill-when">何时使用（when_to_use）</label>
                  <textarea id="skill-when" name="when_to_use" class="textarea" rows="2" maxlength="1000" placeholder="说明任务条件；厂商/设备限定方法请在这里写明边界。">${esc(skill.when_to_use || '')}</textarea>
                </div>
                <div class="field span-2">
                  <label for="skill-instructions">可复用方法正文 <span class="char-count" id="instructions-count">0 字符</span></label>
                  <textarea id="skill-instructions" name="instructions" class="textarea" rows="12" placeholder="整理后的 Markdown 方法论：适用范围、设计原则/取舍标准、成熟方案比较、可复用路径、隐藏坑点、验收标准。不要写项目流水账。至少 80 字符。">${esc(skill.instructions || '')}</textarea>
                  <span class="field-hint">保存时会在正文顶部自动加入 <code>## Agent 执行指令（必须遵守）</code>，末尾追加来源标注；你只需写方法本身。</span>
                </div>
                <div class="field span-2">
                  <label class="switch-check">
                    <input type="checkbox" id="skill-reuse" name="reuse_check" ${skill.reuse_check ? 'checked' : ''}>
                    <span class="switch-check-text"><b>复用检查（reuse_check）</b>：我确认这份 instructions 是指导性方法论而非项目流水账，覆盖对应类型的关键设计维度（产品类：功能/审美/用户偏好/成熟方案；逆向类：已实现方法/路径/坑点/工具链性能/成熟路径），已去除密码/token/账号/设备/订单等敏感或一次性标识，可适用于至少两个未来任务，且没有重复创建同类 Skill。</span>
                  </label>
                </div>
                <div class="field span-2">
                  <label class="switch-check">
                    <input type="checkbox" id="skill-overwrite" name="overwrite" ${skill.overwrite ? 'checked' : ''}>
                    <span class="switch-check-text"><b>允许覆盖 / 改归属</b>：仅当同名 Skill 已被其他项目占用，或磁盘上存在受管同名目录但索引缺失时需要。编辑同一项目的 Skill 不需要勾选。</span>
                  </label>
                </div>
              </div>
            </div>
            <div class="modal-foot">
              <button class="btn btn-secondary" type="button" data-modal-close>取消</button>
              <button class="btn btn-primary" id="skill-submit" type="submit">${icon('sparkles', 15)}${editing ? '保存并重新发布' : '通过质量门并发布'}</button>
            </div>
          </form>
        </div>
      </div>`);
    updateCounter($('#skill-instructions'), '#instructions-count', 0);
    updateCounter($('#skill-description'), '#skill-desc-count', 500);
    const form = $('#skill-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#modal-form-error');
      errorEl.classList.remove('show');
      const projectSelect = $('#skill-project');
      const projectId = projectSelect.value;
      const payload = {
        name: $('#skill-name').value.trim(),
        description: $('#skill-description').value,
        when_to_use: $('#skill-when').value,
        instructions: $('#skill-instructions').value,
        reuse_check: $('#skill-reuse').checked,
        overwrite: $('#skill-overwrite').checked,
      };
      if (!projectId) { setModalError('请选择来源项目'); return; }
      payload.project_id = Number(projectId);
      if (!payload.name) { setModalError('请填写 Skill 名称'); return; }
      if (!payload.description.trim()) { setModalError('请填写路由描述 description'); return; }
      if (!payload.when_to_use.trim()) { setModalError('请填写何时使用 when_to_use'); return; }
      if (payload.instructions.trim().length < 80) { setModalError('可复用方法正文至少需要 80 个字符的整理后内容'); return; }
      if (!payload.reuse_check) { setModalError('必须勾选“复用检查（reuse_check）”后才能发布'); return; }
      const button = $('#skill-submit');
      const originalHtml = button.innerHTML;
      button.disabled = true;
      button.textContent = '发布中…';
      try {
        const result = await api('/api/skills', { method: 'POST', body: payload });
        closeModal();
        toast(`Skill ${result.name} 已${result.created ? '发布' : '更新'}到 v${result.version}`, 'success');
        await loadAll();
        await openSkillViewer(result.name);
      } catch (error) {
        setModalError(error.message);
        button.disabled = false;
        button.innerHTML = originalHtml;
      }
    });
    syncSkillOverwriteVisibility();
  }

  function syncSkillOverwriteVisibility() {
    const select = $('#skill-project');
    if (!select) return;
    // Keep the checkbox visible for explicitness; no dynamic hiding needed.
  }

  /* ---------------- Skill viewer ---------------- */

  let currentSkillDetail = null;
  let currentSkillTab = 'instructions';

  async function openSkillViewer(name) {
    if (!name) return;
    loadingModal('正在读取 Skill…');
    try {
      currentSkillDetail = await api(`/api/skills/${encodeURIComponent(name)}`);
    } catch (error) {
      closeModal();
      toast(error.message, 'error');
      return;
    }
    state.currentSkillName = name;
    currentSkillTab = 'instructions';
    openModal(skillViewerHtml(currentSkillDetail));
  }

  function skillViewerHtml(skill) {
    const projectLabel = skill.project_id ? `来自项目 #${skill.project_id} · ${esc(skill.project_name || '未知项目')}` : '未关联项目';
    return `
      <div class="modal-overlay open">
        <div class="modal modal-lg" role="dialog" aria-modal="true" aria-label="${esc(skill.name)}">
          <div class="modal-head">
            <div style="min-width:0">
              <div class="viewer-meta" style="margin-bottom:6px">
                <span class="badge badge-version">v${skill.version}</span>
                <span class="badge badge-skill">${esc(skill.name)}</span>
                ${skill.project_id ? `<button class="badge" style="cursor:pointer" data-action="open-project" data-id="${skill.project_id}">${icon('book', 12)} ${projectLabel}</button>` : `<span class="badge">${projectLabel}</span>`}
              </div>
              <h3 class="modal-title">${esc(skill.name)}</h3>
            </div>
            <button class="modal-close" type="button" data-modal-close title="关闭">${icon('x', 16)}</button>
          </div>
          <div class="modal-body">
            <div id="modal-form-error" class="form-error"></div>
            <p class="viewer-desc">${esc(skill.description)}</p>
            ${skill.when_to_use ? `<div class="viewer-when"><b>何时使用：</b>${esc(skill.when_to_use)}</div>` : ''}
            <div class="viewer-tabs" role="tablist">
              <button type="button" class="tab-btn ${currentSkillTab === 'instructions' ? 'active' : ''}" data-skill-tab="instructions">可复用方法</button>
              <button type="button" class="tab-btn ${currentSkillTab === 'reference' ? 'active' : ''}" data-skill-tab="reference">完整项目案例</button>
              <button type="button" class="tab-btn ${currentSkillTab === 'raw' ? 'active' : ''}" data-skill-tab="raw">SKILL.md 正文</button>
            </div>
            <div class="viewer-content md" id="skill-viewer-content">${skillTabHtml(currentSkillTab)}</div>
            <div class="viewer-note">${icon('info', 13)} 顶部 Agent 执行指令与末尾来源标注由应用自动生成；项目完整经历保留在 <code>reference.md</code>，不会进入方法正文。更新于 ${esc(fmtDate(skill.updated_at || ''))}${skill.file_missing ? ' · 磁盘文件缺失（仅数据库中有索引）' : ''}</div>
          </div>
          <div class="modal-foot">
            <span class="viewer-foot-left" title="${esc(skill.path)}">${esc(truncateMiddle(skill.path, 68))}</span>
            <button class="btn btn-ghost btn-sm" type="button" data-action="open-skill-folder">${icon('folder', 14)}打开目录</button>
            <button class="btn btn-danger btn-sm" type="button" data-action="delete-skill">${icon('trash', 14)}删除</button>
            <button class="btn btn-secondary btn-sm" type="button" data-action="edit-skill">${icon('edit', 14)}编辑并发布</button>
            <button class="btn btn-primary btn-sm" type="button" data-modal-close>完成</button>
          </div>
        </div>
      </div>`;
  }

  function skillTabHtml(tab) {
    const skill = currentSkillDetail;
    if (!skill) return '';
    if (tab === 'reference') return skill.reference_md ? renderMarkdown(skill.reference_md) : '<p style="color:var(--muted)">没有找到 reference.md。</p>';
    if (tab === 'raw') return `<pre class="raw-markdown">${esc(skill.content || '')}</pre>`;
    return renderMarkdown(skill.instructions || skill.content || '');
  }

  function switchSkillTab(tab) {
    currentSkillTab = tab;
    $$('[data-skill-tab]').forEach((button) => button.classList.toggle('active', button.dataset.skillTab === tab));
    const container = $('#skill-viewer-content');
    if (container) container.innerHTML = skillTabHtml(tab);
  }

  function confirmDeleteSkill(name) {
    if (!name) return;
    openConfirm({
      title: '删除 Skill',
      message: `确定删除 Skill <b><code>${esc(name)}</code></b> 吗？`,
      warning: '这会同时删除数据库中的 skill 记录，以及受管 skills 目录下的 SKILL.md、reference.md 和整个 Skill 文件夹，删除后无法恢复。来源项目记忆会保留。',
      confirmLabel: '删除 Skill 与文件',
      async onConfirm() {
        await api(`/api/skills/${encodeURIComponent(name)}`, { method: 'DELETE' });
        if (state.currentSkillName === name) state.currentSkillName = null;
        await loadAll();
        toast(`已删除 Skill ${name}`, 'success');
      },
    });
  }

  async function openSkillFolder(name) {
    if (!name) return;
    try {
      const result = await api(`/api/skills/${encodeURIComponent(name)}/open-folder`, { method: 'POST' });
      toast(`已打开目录：${result.path}`, 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  /* ---------------- Data folder + backup ---------------- */

  async function openDataFolder() {
    try {
      const result = await api('/api/data/open-folder', { method: 'POST' });
      toast(`已打开数据目录：${result.path}`, 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function backupDatabase(button) {
    if (button) button.disabled = true;
    try {
      const result = await api('/api/backup', { method: 'POST' });
      toast(`数据库已备份：${result.path}`, 'success');
      await loadAll();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ---------------- Sidebar + theme ---------------- */

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const iconEl = $('#theme-icon');
    const labelEl = $('#theme-label');
    if (theme === 'dark') {
      if (iconEl) iconEl.innerHTML = icon('sun', 15);
      if (labelEl) labelEl.textContent = '浅色模式';
    } else {
      if (iconEl) iconEl.textContent = '☾';
      if (labelEl) labelEl.textContent = '深色模式';
    }
    try { localStorage.setItem('memory-studio-theme', theme); } catch {}
  }

  function initTheme() {
    let theme = 'light';
    try {
      const saved = localStorage.getItem('memory-studio-theme');
      if (saved === 'dark' || saved === 'light') theme = saved;
      else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
    } catch {}
    applyTheme(theme);
  }

  $$('.nav-item').forEach((button) => {
    button.addEventListener('click', async () => {
      if (button.dataset.nav) await switchView(button.dataset.nav);
    });
  });
  $('#theme-toggle').addEventListener('click', () => {
    const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  if (BOOT.db_path) {
    const pathEl = $('#sidebar-db-path');
    if (pathEl) { pathEl.textContent = BOOT.db_path; pathEl.title = BOOT.db_path; }
  }

  initTheme();
  loadAll({ initial: true });
  refreshDshState();
  state.dshPollTimer = setInterval(() => {
    if (document.hidden) return;
    void refreshDshState();
    if (state.view === 'leader') void refreshLeaderPanel();
  }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    void refreshDshState();
    if (state.view === 'leader') void refreshLeaderPanel();
  });
})();
