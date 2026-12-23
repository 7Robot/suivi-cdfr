// =============================================================================
// Application principale — 7robot Suivi CDFR
// =============================================================================
import { APP_CONFIG } from './config.js';
import { BUREAU_THEMES, POLES, STATUSES, TECH_THEMES } from './initial-data.js';
import { Storage } from './storage.js?v=20261223a';

const MY_NAME_STORAGE_KEY = '7robot_my_name';

const nowInit = new Date();
const state = {
  role: null, // null (non connecté) | 'membre' | 'bureau'
  previewAsMember: false,
  myName: localStorage.getItem(MY_NAME_STORAGE_KEY) || '',
  tasks: [],
  events: [],
  members: [],
  settings: {
    competitionDate: APP_CONFIG.defaultCompetitionDate,
    memberStatuses: {},
  },
  activePole: 'all',
  activeView: 'people', // 'people' par défaut pour Membre et Bureau
  showDoneArchive: false,
  recentlyAddedIds: [],
  calendarMode: 'month', // 'month' | 'week'
  ganttZoom: 'months', // 'months' | 'weeks'
  calendarYear: nowInit.getFullYear(),
  calendarMonth: nowInit.getMonth(), // 0..11
  calendarWeekStart: '', // ISO du lundi courant (initialisé paresseusement)
  calendarShowEvents: true,
  calendarShowDeadlines: true,
  filters: {
    search: '',
    theme: '',
    status: '',
    priority: '',
    person: '',
  },
};

function getEffectiveRole() {
  if (state.role === 'bureau' && state.previewAsMember) return 'membre';
  return state.role;
}

function isBureauView() {
  return getEffectiveRole() === 'bureau';
}

// ==================== DOM HELPERS ====================
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message, type = 'info', undoAction = null) {
  const container = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);

  if (undoAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo-btn';
    btn.textContent = 'Annuler';
    btn.addEventListener('click', () => {
      el.remove();
      undoAction();
    });
    el.appendChild(btn);
  }

  container.appendChild(el);
  setTimeout(() => el.remove(), undoAction ? 5000 : 3200);
}

function renderTaskCheckButton(task) {
  if (!isBureauView()) return '';
  const isDone = task.status === 'Terminé';
  return `<button type="button" class="task-check-btn ${isDone ? 'is-checked' : ''}" data-toggle-done="${task.id}" title="${isDone ? 'Décocher pour repasser en cours' : 'Cocher pour marquer comme terminée'}" aria-label="${isDone ? 'Décocher la tâche' : 'Marquer comme terminée'}">✓</button>`;
}

function openModal(id) {
  $(`#${id}`).classList.remove('hidden');
}

function closeModal(id) {
  $(`#${id}`).classList.add('hidden');
}

// ==================== DATE & BADGE HELPERS ====================
function getDaysUntil(dateStr) {
  if (!dateStr) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function formatDateFr(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

function getDeadlineClass(task) {
  if (!task.deadline) return 'deadline-empty';
  if (task.status === 'Terminé') return 'deadline-ok';
  const days = getDaysUntil(task.deadline);
  if (days < 0) return 'deadline-overdue';
  if (days <= 14) return 'deadline-soon';
  return 'deadline-ok';
}

function getThemeClass(theme) {
  if (theme === 'Méca') return 'theme-meca';
  if (theme === 'Élec') return 'theme-elec';
  if (theme === 'Code') return 'theme-code';
  if (theme === 'Tréso / Sponsors') return 'theme-treso';
  if (theme === 'Achats / Logistique') return 'theme-achats';
  if (theme === 'Com / Goodies') return 'theme-com';
  return 'theme-admin';
}

function getThemesForPole(pole) {
  return pole === 'bureau' ? BUREAU_THEMES : TECH_THEMES;
}

function populateThemeFilter() {
  const select = $('#filter-theme');
  const current = state.filters.theme;
  const themes = getThemesForPole(state.activePole);
  select.innerHTML = '<option value="">Tous les thèmes</option>';
  themes.forEach((th) => {
    const opt = document.createElement('option');
    opt.value = th;
    opt.textContent = th;
    select.appendChild(opt);
  });
  if (themes.includes(current)) {
    select.value = current;
  } else {
    state.filters.theme = '';
    select.value = '';
  }
}

function populateTaskThemeOptions(pole, selectedTheme = '') {
  const select = $('#task-theme');
  const themes = getThemesForPole(pole);
  select.innerHTML = '';
  themes.forEach((th) => {
    const opt = document.createElement('option');
    opt.value = th;
    opt.textContent = th;
    select.appendChild(opt);
  });
  select.value = themes.includes(selectedTheme) ? selectedTheme : themes[0];
}

function getPriorityClass(prio) {
  if (prio === 'Urgente') return 'prio-urgente';
  if (prio === 'Haute') return 'prio-haute';
  if (prio === 'Moyenne') return 'prio-moyenne';
  return 'prio-basse';
}

function getStatusClass(status) {
  if (status === 'Terminé') return 'status-termine';
  if (status === 'En cours') return 'status-en-cours';
  if (status === 'En attente') return 'status-en-attente';
  return 'status-a-faire';
}

function getPoleInfo(poleId) {
  return POLES.find((p) => p.id === poleId) || POLES[0];
}

function extractNames(raw) {
  if (!raw) return [];
  return raw
    .split(/[,/]|\bet\b/i)
    .map((s) => s.replaceAll('?', '').trim())
    .filter((s) => s.length > 1);
}

function getKnownNames(mode = 'all') {
  const names = new Map();
  const add = (n) => {
    const key = n.toLowerCase();
    if (!names.has(key)) names.set(key, n);
  };
  state.tasks.forEach((t) => {
    if (mode === 'all' || mode === 'responsible') {
      extractNames(t.responsibles).forEach(add);
    }
    if (mode === 'all' || mode === 'referent') {
      extractNames(t.referent2A).forEach(add);
    }
  });
  if (mode === 'all' || mode === 'responsible') {
    state.members.forEach((m) => {
      if (m.firstName) add(m.firstName.trim());
    });
  }
  return Array.from(names.values()).sort((a, b) => a.localeCompare(b, 'fr'));
}

function createTagPicker(container, options = {}) {
  const {
    inputId = '',
    placeholder = 'Tapez un prénom...',
    suggestions = [],
    initialValues = [],
    disabled = false,
    showQuickPicks = false,
    onChange = null,
  } = options;

  let selected = Array.from(new Set(initialValues.filter(Boolean)));
  let activeIndex = -1;

  container.innerHTML = `
    <div class="tag-picker-box ${disabled ? 'is-disabled' : ''}">
      <div class="tag-chips-inline" style="display:contents;"></div>
      <input type="text" class="tag-picker-input" ${inputId ? `id="${inputId}"` : ''} placeholder="${escapeHtml(placeholder)}" autocomplete="off" ${disabled ? 'disabled' : ''} />
    </div>
    <div class="tag-suggestions hidden"></div>
    ${showQuickPicks && !disabled ? '<div class="tag-quick-list"></div>' : ''}
  `;

  const box = container.querySelector('.tag-picker-box');
  const chipsWrap = container.querySelector('.tag-chips-inline');
  const input = container.querySelector('.tag-picker-input');
  const dropdown = container.querySelector('.tag-suggestions');
  const quickWrap = container.querySelector('.tag-quick-list');

  const notify = () => {
    if (onChange) onChange(selected.join(', '));
  };

  const addName = (rawName) => {
    const clean = String(rawName || '').trim().replace(/,+$/, '').trim();
    if (!clean) return;
    // Utiliser la casse existante si le prénom est déjà connu
    const known = suggestions.find(
      (s) => s.toLowerCase() === clean.toLowerCase()
    );
    const finalName = known || clean;
    if (!selected.some((s) => s.toLowerCase() === finalName.toLowerCase())) {
      selected.push(finalName);
      renderChips();
      renderQuickPicks();
      notify();
    }
    input.value = '';
    hideDropdown();
  };

  const removeName = (name) => {
    selected = selected.filter((s) => s !== name);
    renderChips();
    renderQuickPicks();
    notify();
  };

  const renderChips = () => {
    chipsWrap.innerHTML = selected
      .map(
        (name) => `
        <span class="tag-chip">
          ${escapeHtml(name)}
          ${disabled ? '' : `<button type="button" class="tag-chip-remove" data-remove="${escapeHtml(name)}" aria-label="Retirer ${escapeHtml(name)}">✕</button>`}
        </span>
      `
      )
      .join('');
  };

  const renderQuickPicks = () => {
    if (!quickWrap) return;
    const remaining = suggestions.filter(
      (s) => !selected.some((sel) => sel.toLowerCase() === s.toLowerCase())
    );
    quickWrap.innerHTML = remaining
      .slice(0, 10)
      .map(
        (name) =>
          `<button type="button" class="tag-quick-btn" data-quick-add="${escapeHtml(name)}">+ ${escapeHtml(name)}</button>`
      )
      .join('');
  };

  const hideDropdown = () => {
    dropdown.classList.add('hidden');
    dropdown.innerHTML = '';
    activeIndex = -1;
  };

  const renderDropdown = () => {
    if (disabled) return;
    const q = input.value.trim().toLowerCase();
    const filtered = suggestions.filter(
      (s) =>
        !selected.some((sel) => sel.toLowerCase() === s.toLowerCase()) &&
        (!q || s.toLowerCase().includes(q))
    );

    const items = filtered.slice(0, 8).map((name) => ({
      value: name,
      label: name,
      isNew: false,
    }));

    if (
      q &&
      !suggestions.some((s) => s.toLowerCase() === q) &&
      !selected.some((s) => s.toLowerCase() === q)
    ) {
      items.push({
        value: input.value.trim(),
        label: `Ajouter « ${input.value.trim()} »`,
        isNew: true,
      });
    }

    if (items.length === 0) {
      hideDropdown();
      return;
    }

    activeIndex = 0;
    dropdown.innerHTML = items
      .map(
        (item, idx) => `
        <button type="button" class="tag-suggestion-item ${idx === 0 ? 'is-active' : ''}" data-suggest-val="${escapeHtml(item.value)}">
          <span>${escapeHtml(item.label)}</span>
          <small style="opacity:0.65;">${item.isNew ? 'Nouveau' : 'Entrée'}</small>
        </button>
      `
      )
      .join('');
    dropdown.classList.remove('hidden');
  };

  if (!disabled) {
    box.addEventListener('click', (e) => {
      const rem = e.target.closest('[data-remove]');
      if (rem) {
        removeName(rem.dataset.remove);
        return;
      }
      input.focus();
    });

    input.addEventListener('input', renderDropdown);
    input.addEventListener('focus', () => {
      if (input.value.trim() || suggestions.length > 0) renderDropdown();
    });
    input.addEventListener('blur', () => {
      setTimeout(hideDropdown, 160);
    });

    input.addEventListener('keydown', (e) => {
      const btns = Array.from(dropdown.querySelectorAll('.tag-suggestion-item'));
      if (e.key === 'ArrowDown' && btns.length > 0) {
        e.preventDefault();
        activeIndex = (activeIndex + 1) % btns.length;
        btns.forEach((b, i) => b.classList.toggle('is-active', i === activeIndex));
      } else if (e.key === 'ArrowUp' && btns.length > 0) {
        e.preventDefault();
        activeIndex = (activeIndex - 1 + btns.length) % btns.length;
        btns.forEach((b, i) => b.classList.toggle('is-active', i === activeIndex));
      } else if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        if (btns.length > 0 && activeIndex >= 0 && !dropdown.classList.contains('hidden')) {
          addName(btns[activeIndex].dataset.suggestVal);
        } else if (input.value.trim()) {
          addName(input.value);
        }
      } else if (e.key === 'Backspace' && !input.value && selected.length > 0) {
        removeName(selected[selected.length - 1]);
      } else if (e.key === 'Escape') {
        hideDropdown();
      }
    });

    dropdown.addEventListener('mousedown', (e) => {
      const btn = e.target.closest('[data-suggest-val]');
      if (btn) {
        e.preventDefault();
        addName(btn.dataset.suggestVal);
      }
    });

    if (quickWrap) {
      quickWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-quick-add]');
        if (btn) addName(btn.dataset.quickAdd);
      });
    }
  }

  renderChips();
  renderQuickPicks();
  notify();

  return {
    getValue() {
      if (input.value.trim()) {
        addName(input.value);
      }
      return selected.join(', ');
    },
    clear() {
      selected = [];
      input.value = '';
      renderChips();
      renderQuickPicks();
      hideDropdown();
      notify();
    },
  };
}

let modalRespPicker = null;
let modalRefPicker = null;

function taskMatchesPerson(task, personName, personRole = 'all') {
  const target = personName.toLowerCase();
  const inResp = extractNames(task.responsibles).some(
    (n) => n.toLowerCase() === target
  );
  const inRef = extractNames(task.referent2A).some(
    (n) => n.toLowerCase() === target
  );
  if (personRole === 'responsible') return inResp;
  if (personRole === 'referent') return inRef;
  return inResp || inRef;
}

const MEMBER_STATUS_META = {
  actif: { label: 'Actif', icon: '🟢' },
  'en-attente': { label: 'En attente', icon: '🟠' },
  inactif: { label: 'Inactif', icon: '⚫' },
};

function getMemberStatus(name) {
  if (!name) return 'actif';
  const statuses = state.settings.memberStatuses || {};
  const direct = statuses[name];
  if (direct && MEMBER_STATUS_META[direct]) return direct;
  const key = Object.keys(statuses).find(
    (k) => k.toLowerCase() === name.toLowerCase()
  );
  return key && MEMBER_STATUS_META[statuses[key]] ? statuses[key] : 'actif';
}

function renderMemberStatusControl(name) {
  const status = getMemberStatus(name);
  if (isBureauView()) {
    const opts = Object.entries(MEMBER_STATUS_META)
      .map(
        ([val, meta]) =>
          `<option value="${val}" ${status === val ? 'selected' : ''}>${meta.icon} ${meta.label}</option>`
      )
      .join('');
    return `<select class="member-status-select" data-member-status="${escapeHtml(name)}" title="Changer le statut de présence (Bureau)">${opts}</select>`;
  }
  const meta = MEMBER_STATUS_META[status];
  return `<span class="member-status-badge member-status-${status}">${meta.icon} ${meta.label}</span>`;
}

function renderPersonChips(raw) {
  const names = extractNames(raw);
  if (names.length === 0) return '<span style="opacity:0.4">—</span>';
  return names
    .map((name) => {
      const status = getMemberStatus(name);
      const prefix =
        status === 'en-attente' ? '🟠 ' : status === 'inactif' ? '⚫ ' : '';
      const statusTitle =
        status === 'en-attente'
          ? ' (En attente de confirmation)'
          : status === 'inactif'
            ? ' (Inactif)'
            : '';
      return `<button type="button" class="person-chip member-${status}" data-select-person="${escapeHtml(name)}" title="Voir toutes les tâches de ${escapeHtml(name)}${statusTitle}">${prefix}${escapeHtml(name)}</button>`;
    })
    .join('');
}

// ==================== FILTERING ====================
function getFilteredTasks(includeDone = false) {
  const q = state.filters.search.trim().toLowerCase();
  return state.tasks.filter((t) => {
    if (state.activePole === 'all') {
      if (t.pole === 'bureau') return false;
    } else if (t.pole !== state.activePole) {
      return false;
    }
    if (!includeDone && t.status === 'Terminé') return false;
    if (state.filters.theme && t.theme !== state.filters.theme) return false;
    if (state.filters.status && t.status !== state.filters.status) return false;
    if (state.filters.person) {
      const matchMode =
        state.activeView === 'referents' ? 'referent' : 'responsible';
      if (!taskMatchesPerson(t, state.filters.person, matchMode)) {
        return false;
      }
    }
    if (q) {
      const hay = [
        t.title,
        t.responsibles,
        t.referent2A,
        t.deliverable,
        t.remarks,
        t.theme,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  })
  .sort((a, b) => {
    const da = a.deadline || '9999-12-31';
    const db = b.deadline || '9999-12-31';
    if (da !== db) return da.localeCompare(db);
    return (a.title || '').localeCompare(b.title || '', 'fr');
  });
}

function populatePersonFilter() {
  const select = $('#filter-person');
  const current = state.filters.person || select.value;
  const names = new Set();

  state.tasks.forEach((t) => {
    if (state.activeView === 'referents') {
      extractNames(t.referent2A).forEach((name) => names.add(name));
    } else {
      extractNames(t.responsibles).forEach((name) => names.add(name));
    }
  });

  const sorted = Array.from(names).sort((a, b) => a.localeCompare(b, 'fr'));
  select.innerHTML =
    state.activeView === 'referents'
      ? '<option value="">Tous les référents</option>'
      : '<option value="">Tous les membres</option>';
  sorted.forEach((name) => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    select.appendChild(opt);
  });
  if (sorted.includes(current)) {
    select.value = current;
  } else if (state.filters.person) {
    state.filters.person = '';
    select.value = '';
  }
}

function renderPersonBanner(filteredTasks) {
  const banner = $('#person-banner');
  const person = state.filters.person;
  if (!person) {
    banner.classList.add('hidden');
    return;
  }

  const todoCount = filteredTasks.filter((t) => t.status === 'À commencer').length;
  const inProgressCount = filteredTasks.filter((t) => t.status === 'En cours').length;
  const initials = person.slice(0, 2).toUpperCase();
  const isRefView = state.activeView === 'referents';

  banner.classList.remove('hidden');
  const bureauBannerDetails = isBureauView()
    ? ` (${filteredTasks.length}) ${renderMemberStatusControl(person)}`
    : '';
  const bureauBannerSub = isBureauView()
    ? `<div class="person-banner-sub">En cours : <strong>${inProgressCount}</strong> · À commencer : <strong>${todoCount}</strong></div>`
    : '';

  banner.innerHTML = `
    <div class="person-banner-left">
      <div class="person-avatar">${escapeHtml(initials)}</div>
      <div>
        <div class="person-banner-title">
          ${isRefView ? `Tâches encadrées par ${escapeHtml(person)} (Référent 2A)` : escapeHtml(person)}${bureauBannerDetails}
        </div>
        ${bureauBannerSub}
      </div>
    </div>
    <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-person">✕ Afficher tout le club</button>
  `;

  const bannerSelect = banner.querySelector('[data-member-status]');
  if (bannerSelect) {
    bannerSelect.addEventListener('change', (e) => {
      handleMemberStatusChange(e.target.dataset.memberStatus, e.target.value);
    });
  }

  $('#btn-clear-person').addEventListener('click', () => {
    state.filters.person = '';
    $('#filter-person').value = '';
    renderAll();
  });
}

// ==================== RENDERING: HEADER, ROLE & KPIS ====================
function showAuthGate() {
  $('#app-shell').classList.add('hidden');
  $('#auth-gate').classList.remove('hidden');
  $('#view-container').innerHTML = '';

  const warn = $('#gate-setup-warning');
  if (!Storage.isCloudMode()) {
    warn.innerHTML =
      '⚙️ <strong>Configuration requise :</strong> renseignez <code>supabaseUrl</code> et <code>supabaseAnonKey</code> dans <code>js/config.js</code> (voir <code>README.md</code>).';
    warn.classList.remove('hidden');
  } else {
    warn.classList.add('hidden');
  }
}

function showAppShell() {
  $('#auth-gate').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
}

function renderRoleUI() {
  if (!state.role) {
    showAuthGate();
    return;
  }
  showAppShell();

  const effRole = getEffectiveRole();
  const badge = $('#role-badge');
  const previewBtn = $('#btn-preview-member');
  const previewBanner = $('#preview-banner');

  badge.className = `role-badge role-${effRole} role-menu-trigger`;

  if (effRole === 'bureau') {
    badge.textContent = '🔑 Bureau ▾';
  } else {
    badge.textContent = state.previewAsMember
      ? '👀 Membre (aperçu) ▾'
      : '🛠️ Membre ▾';
  }

  // Option Aperçu Membre dans le menu déroulant (uniquement pour le vrai Bureau)
  if (state.role === 'bureau') {
    previewBtn.classList.remove('hidden');
    previewBtn.textContent = state.previewAsMember
      ? '↩️ Revenir en Bureau'
      : '👀 Aperçu membre';
    previewBanner.classList.toggle('hidden', !state.previewAsMember);
  } else {
    previewBtn.classList.add('hidden');
    previewBanner.classList.add('hidden');
  }

  $$('.bureau-only').forEach((el) => {
    el.classList.toggle('hidden', effRole !== 'bureau');
  });
}

function renderCountdown() {
  const days = getDaysUntil(state.settings.competitionDate);
  const el = $('#countdown-text');
  const mobileEl = $('#mobile-countdown-text');
  let text = '';
  if (days === null) {
    text = 'Date CDFR non définie';
  } else if (days > 0) {
    text = `CDFR dans J-${days} (${formatDateFr(state.settings.competitionDate)})`;
  } else if (days === 0) {
    text = "C'est le jour J de la CDFR !";
  } else {
    text = `CDFR passée (${formatDateFr(state.settings.competitionDate)})`;
  }
  el.textContent = text;
  if (mobileEl) mobileEl.textContent = `🏆 ${text}`;
}

function renderKPIs(tasks) {
  const total = tasks.length;
  const inProgress = tasks.filter((t) => t.status === 'En cours').length;
  const todo = tasks.filter((t) => t.status === 'À commencer').length;
  const done = tasks.filter((t) => t.status === 'Terminé').length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const rp = tasks.filter((t) => t.pole === 'robot-principal').length;
  const pamis = tasks.filter((t) => t.pole === 'pamis').length;
  const zdc = tasks.filter((t) => t.pole === 'zone-de-calcul').length;

  let overdue = 0;
  let soon = 0;
  tasks.forEach((t) => {
    if (t.status === 'Terminé' || !t.deadline) return;
    const d = getDaysUntil(t.deadline);
    if (d < 0) overdue++;
    else if (d <= 14) soon++;
  });

  $('#kpi-total').textContent = total;
  if (state.activePole === 'bureau') {
    const treso = tasks.filter((t) => t.theme === 'Tréso / Sponsors').length;
    const achats = tasks.filter((t) => t.theme === 'Achats / Logistique').length;
    const com = tasks.filter((t) => t.theme === 'Com / Goodies').length;
    const admin = tasks.filter((t) => t.theme === 'Admin / Inscriptions').length;
    $('#kpi-breakdown').textContent = `Tréso: ${treso} · Achats: ${achats} · Com: ${com} · Admin: ${admin}`;
  } else {
    $('#kpi-breakdown').textContent = `RP: ${rp} · PAMIs: ${pamis} · ZdC: ${zdc}`;
  }
  $('#kpi-in-progress').textContent = inProgress;
  $('#kpi-todo-waiting').textContent = `${todo} à commencer`;
  $('#kpi-completion').textContent = `${pct}%`;
  $('#kpi-progress-fill').style.width = `${pct}%`;
  $('#kpi-deadlines').textContent = overdue + soon;
  $('#kpi-deadlines-sub').textContent =
    overdue > 0
      ? `${overdue} en retard · ${soon} sous 14j`
      : `${soon} échéance(s) sous 14 jours`;
}

// ==================== RENDERING: TABLE VIEW ====================
function renderDeadlineCell(task) {
  if (isBureauView()) {
    const cls = getDeadlineClass(task);
    const label = task.deadline ? formatDateFr(task.deadline) : 'Non définie';
    return `
      <span class="inline-date-wrap" title="Cliquer pour modifier la deadline (format JJ/MM/AAAA)">
        <span class="inline-date-display ${cls}">${escapeHtml(label)} 📅</span>
        <input type="date" class="inline-date-native" data-inline-deadline="${task.id}" value="${escapeHtml(task.deadline || '')}" aria-label="Modifier la deadline de ${escapeHtml(task.title)}" />
      </span>
    `;
  }
  if (!task.deadline) {
    return `<span class="deadline-empty" title="Seul le Bureau peut définir une deadline">🔒 Non définie</span>`;
  }
  const cls = getDeadlineClass(task);
  const days = getDaysUntil(task.deadline);
  let suffix = '';
  if (task.status !== 'Terminé' && days !== null) {
    if (days < 0) suffix = ` (${Math.abs(days)}j retard)`;
    else if (days <= 14) suffix = ` (J-${days})`;
  }
  return `<span class="deadline-badge ${cls}" title="Deadline verrouillée (Bureau uniquement)">🔒 ${formatDateFr(task.deadline)}${suffix}</span>`;
}

function renderStatusCell(task) {
  if (state.role === 'membre' || state.role === 'bureau') {
    const options = STATUSES.map(
      (s) =>
        `<option value="${s}" ${task.status === s ? 'selected' : ''}>${s}</option>`
    ).join('');
    return `<select class="inline-status-select" data-inline-status="${task.id}" aria-label="Statut de ${escapeHtml(task.title)}">${options}</select>`;
  }
  return `<span class="badge ${getStatusClass(task.status)}">${escapeHtml(task.status)}</span>`;
}

function renderTableView(tasks) {
  const container = $('#view-container');
  const polesToShow =
    state.activePole === 'all'
      ? POLES.filter((p) => !p.bureauOnly)
      : POLES.filter((p) => p.id === state.activePole);

  let html = '';
  let renderedCount = 0;

  polesToShow.forEach((pole) => {
    const poleTasks = tasks.filter((t) => t.pole === pole.id);
    if (poleTasks.length === 0 && state.activePole === 'all') return;
    renderedCount += poleTasks.length;

    const inProgressCount = poleTasks.filter((t) => t.status === 'En cours').length;
    const todoCount = poleTasks.filter((t) => t.status === 'À commencer').length;

    const rowsHtml = poleTasks
      .map((t) => {
        const canEditRemarks = state.role === 'membre' || state.role === 'bureau';
        const remarksContent = t.remarks
          ? escapeHtml(t.remarks)
          : '<span style="opacity:0.45">+ Ajouter une remarque</span>';

        return `
          <tr data-task-row="${t.id}" data-drag-task="${t.id}" draggable="${state.role === 'bureau'}">
            <td><span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span></td>
            <td class="task-title-cell">
              <div class="task-title-with-check">
                ${renderTaskCheckButton(t)}
                <div>
                  ${escapeHtml(t.title)}
                  ${t.deliverable ? `<span class="task-deliverable-sub">🎯 ${escapeHtml(t.deliverable)}</span>` : ''}
                </div>
              </div>
            </td>
            <td>${renderPersonChips(t.responsibles)}</td>
            <td>${escapeHtml(t.referent2A) || '<span style="opacity:0.4">—</span>'}</td>
            <td>${renderDeadlineCell(t)}</td>
            <td>${renderStatusCell(t)}</td>
            <td class="remarks-cell">
              ${
                canEditRemarks
                  ? `<button class="remarks-btn" data-open-task="${t.id}" title="Modifier la remarque / voir les détails">${remarksContent}</button>`
                  : escapeHtml(t.remarks) || '<span style="opacity:0.4">—</span>'
              }
            </td>
            <td>
              <div class="directory-row-actions">
                ${isBureauView() ? `<button type="button" class="icon-btn" data-duplicate-task="${t.id}" title="Dupliquer cette tâche">📑</button>` : ''}
                <button class="icon-btn" data-open-task="${t.id}" title="${isBureauView() ? 'Modifier la tâche' : 'Voir / éditer remarque'}">
                  ${isBureauView() ? '✏️' : '👁️'}
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    html += `
      <div class="pole-section">
        <div class="pole-section-header">
          <h2 class="pole-section-title">${pole.icon} ${escapeHtml(pole.label)}</h2>
          <div class="pole-section-stats">
            <span>${poleTasks.length} tâche(s) active(s)</span>
            <span>•</span>
            <span><strong>${inProgressCount}</strong> en cours · <strong>${todoCount}</strong> à commencer</span>
          </div>
        </div>
        ${
          poleTasks.length === 0
            ? `<div class="empty-state" style="border:none;border-radius:0;">Aucune tâche ne correspond aux filtres dans ce pôle.</div>`
            : `
          <div class="table-wrap">
            <table class="tasks-table">
              <thead>
                <tr>
                  <th>Thème</th>
                  <th>Tâche / Sous-projet</th>
                  <th>Responsable(s)</th>
                  <th>Référent 2A</th>
                  <th>Date limite</th>
                  <th>Statut</th>
                  <th>Remarques</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `
        }
      </div>
    `;
  });

  if (renderedCount === 0) {
    container.innerHTML = `<div class="empty-state">Aucune tâche ne correspond à vos filtres actuels.</div>`;
    return;
  }

  container.innerHTML = html;
}

// ==================== RENDERING: KANBAN VIEW ====================
function renderKanbanView(tasks) {
  const container = $('#view-container');
  const canDrag = state.role === 'membre' || state.role === 'bureau';
  const activeStatuses = STATUSES.filter((s) => s !== 'Terminé');

  const colsHtml = activeStatuses.map((status) => {
    const colTasks = tasks.filter((t) => t.status === status);
    const cardsHtml = colTasks
      .map((t) => {
        const pole = getPoleInfo(t.pole);
        const dlHtml = t.deadline
          ? `<span class="deadline-badge kanban-card-deadline ${getDeadlineClass(t)}">📅 ${formatDateFr(t.deadline)}</span>`
          : '';
        const poleSub =
          state.activePole === 'all'
            ? `<span class="kanban-card-pole">${pole.icon} ${escapeHtml(pole.shortLabel)}</span>`
            : '';
        return `
          <article class="kanban-card" data-open-task="${t.id}" data-task-id="${t.id}" data-drag-task="${t.id}" draggable="${canDrag}">
            <div class="kanban-card-top">
              <span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span>
            </div>
            <div class="kanban-card-title-row">
              <div class="task-title-with-check">
                ${renderTaskCheckButton(t)}
                <h3 class="kanban-card-title">${escapeHtml(t.title)}</h3>
              </div>
              ${dlHtml}
            </div>
            <div class="kanban-card-footer">
              <span class="kanban-card-person">👤 ${escapeHtml(t.responsibles || 'Non assigné')}</span>
              ${poleSub}
            </div>
            ${t.remarks ? `<div class="kanban-card-remark">💬 ${escapeHtml(t.remarks)}</div>` : ''}
          </article>
        `;
      })
      .join('');

    return `
      <div class="kanban-col" data-kanban-status="${status}">
        <div class="kanban-col-header">
          <span class="kanban-col-title">${status}</span>
          <span class="kanban-count">${colTasks.length}</span>
        </div>
        <div class="kanban-cards">
          ${cardsHtml || '<div style="font-size:0.78rem;color:var(--text-soft);text-align:center;padding:1rem 0;">Aucune tâche</div>'}
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `<div class="kanban-board">${colsHtml}</div>`;

  if (canDrag) {
    setupKanbanDragAndDrop();
  }
}

function setupKanbanDragAndDrop() {
  let draggedId = null;

  $$('.kanban-card').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      draggedId = card.dataset.taskId;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      $$('.kanban-col').forEach((c) => c.classList.remove('drag-over'));
    });
  });

  $$('.kanban-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => {
      col.classList.remove('drag-over');
    });
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const newStatus = col.dataset.kanbanStatus;
      if (!draggedId || !newStatus) return;
      await handleQuickStatusChange(draggedId, newStatus);
    });
  });
}

// ==================== RENDERING: DEADLINES VIEW ====================
function renderDeadlinesView(tasks) {
  const container = $('#view-container');
  const groups = {
    overdue: { title: '🚨 En retard', items: [] },
    soon: { title: '⏳ Échéance proche (≤ 14 jours)', items: [] },
    upcoming: { title: '📅 À venir', items: [] },
    done: { title: '✅ Terminées avec deadline', items: [] },
    none: { title: '📌 Sans deadline définie', items: [] },
  };

  tasks.forEach((t) => {
    if (!t.deadline) {
      groups.none.items.push(t);
    } else if (t.status === 'Terminé') {
      groups.done.items.push(t);
    } else {
      const days = getDaysUntil(t.deadline);
      if (days < 0) groups.overdue.items.push(t);
      else if (days <= 14) groups.soon.items.push(t);
      else groups.upcoming.items.push(t);
    }
  });

  Object.values(groups).forEach((g) => {
    g.items.sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  });

  let html = '';
  Object.values(groups).forEach((g) => {
    if (g.items.length === 0) return;
    const cards = g.items
      .map((t) => {
        const pole = getPoleInfo(t.pole);
        return `
          <article class="deadline-card" data-open-task="${t.id}" data-drag-task="${t.id}" draggable="${isBureauView()}">
            <div class="deadline-card-head">
              <span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span>
              ${
                t.deadline
                  ? `<span class="deadline-badge ${getDeadlineClass(t)}">${formatDateFr(t.deadline)}</span>`
                  : `<span class="deadline-empty">Non définie</span>`
              }
            </div>
            <div class="deadline-card-title task-title-with-check">
              ${renderTaskCheckButton(t)}
              <span>${escapeHtml(t.title)}</span>
            </div>
            <div class="deadline-card-meta">
              <span>${pole.icon} ${escapeHtml(pole.shortLabel)}</span>
              <span class="badge ${getStatusClass(t.status)}">${escapeHtml(t.status)}</span>
            </div>
            <div class="deadline-card-meta">
              <span class="kanban-card-person">👤 ${escapeHtml(t.responsibles || 'Non assigné')}</span>
            </div>
          </article>
        `;
      })
      .join('');

    html += `
      <div class="deadlines-group">
        <h3 class="deadlines-group-title">${g.title} <span class="kanban-count">${g.items.length}</span></h3>
        <div class="deadline-list">${cards}</div>
      </div>
    `;
  });

  container.innerHTML =
    html || `<div class="empty-state">Aucune tâche ne correspond à vos filtres.</div>`;
}

// ==================== RENDERING: CALENDAR VIEW ====================
const EVENT_CATEGORIES = {
  competition: { label: 'Compétition', icon: '🏆' },
  reunion: { label: 'Réunion / AG', icon: '🗓️' },
  tests: { label: 'Tests / Homologation', icon: '🧪' },
  club: { label: 'Démo / Club', icon: '🎪' },
  bureau: { label: 'Bureau (privé)', icon: '🔑' },
};

function toIsoDate(year, month, day) {
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getMondayIso(dateOrIso = new Date()) {
  const d =
    typeof dateOrIso === 'string'
      ? parseIsoDate(dateOrIso)
      : new Date(
          dateOrIso.getFullYear(),
          dateOrIso.getMonth(),
          dateOrIso.getDate()
        );
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function shiftIsoDate(iso, deltaDays) {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + deltaDays);
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function diffIsoDays(startIso, endIso) {
  return Math.round(
    (parseIsoDate(endIso) - parseIsoDate(startIso)) / (1000 * 60 * 60 * 24)
  );
}

const SEASON_MONTHS = [
  { label: 'Déc 26', year: 2026, month: 11 },
  { label: 'Jan 27', year: 2027, month: 0 },
  { label: 'Fév 27', year: 2027, month: 1 },
  { label: 'Mar 27', year: 2027, month: 2 },
  { label: 'Avr 27', year: 2027, month: 3 },
  { label: 'Mai 27', year: 2027, month: 4 },
];

function formatEventDateRange(ev) {
  if (!ev.endDate || ev.endDate === ev.startDate) {
    return formatDateFr(ev.startDate);
  }
  return `${formatDateFr(ev.startDate)} → ${formatDateFr(ev.endDate)}`;
}

function renderCalendarView(tasks) {
  const container = $('#view-container');
  const today = new Date();
  const todayIso = toIsoDate(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );
  if (!state.calendarWeekStart) {
    state.calendarWeekStart = getMondayIso(today);
  }

  const year = state.calendarYear;
  const month = state.calendarMonth;
  const cdfrIso = state.settings.competitionDate || '';
  const canDrag = isBureauView();

  // Filtrer les événements visibles
  const visibleEvents = state.events.filter((ev) => {
    if (!canDrag && (ev.bureauOnly || ev.category === 'bureau')) {
      return false;
    }
    if (state.activePole === 'bureau') {
      return ev.bureauOnly || ev.category === 'bureau';
    }
    return true;
  });

  // Prochains événements à venir (4 max)
  const upcoming = visibleEvents
    .filter((ev) => (ev.endDate || ev.startDate) >= todayIso)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 4);

  const upcomingHtml = `
    <div class="upcoming-events-strip">
      <div class="upcoming-events-head">
        <h3>🗓️ Prochains grands événements</h3>
        ${
          canDrag
            ? `<button type="button" class="btn btn-primary btn-sm" id="btn-new-event">+ Nouvel événement</button>`
            : ''
        }
      </div>
      ${
        upcoming.length === 0
          ? `<div style="font-size:0.82rem;color:var(--text-muted);">Aucun événement programmé pour le moment.${canDrag ? ' Cliquez sur <strong>+ Nouvel événement</strong> pour ajouter la Coupe de France, la Coupe Junior, vos réunions…' : ''}</div>`
          : `<div class="upcoming-events-list">
              ${upcoming
                .map((ev) => {
                  const cat =
                    EVENT_CATEGORIES[ev.category] || EVENT_CATEGORIES.club;
                  return `
                    <button type="button" class="upcoming-event-card" data-open-event="${ev.id}">
                      <span class="upcoming-event-date">${cat.icon} ${formatEventDateRange(ev)}</span>
                      <span class="upcoming-event-title">${escapeHtml(ev.title)}</span>
                      <span class="upcoming-event-meta">${escapeHtml(cat.label)}${ev.location ? ' · ' + escapeHtml(ev.location) : ''}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>`
      }
    </div>
  `;

  // Grouper les tâches par date limite ISO
  const tasksByDate = new Map();
  let undatedCount = 0;
  tasks.forEach((t) => {
    if (!t.deadline) {
      undatedCount++;
      return;
    }
    if (!tasksByDate.has(t.deadline)) tasksByDate.set(t.deadline, []);
    tasksByDate.get(t.deadline).push(t);
  });

  const weekdays = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const monthPillsHtml = `
    <div class="calendar-month-pills" role="navigation" aria-label="Accès rapide aux mois de la saison">
      ${SEASON_MONTHS.map(
        (m) => `
        <button type="button" class="calendar-month-pill ${year === m.year && month === m.month ? 'active' : ''}" data-cal-jump-year="${m.year}" data-cal-jump-month="${m.month}">
          ${m.label}
        </button>`
      ).join('')}
    </div>
  `;

  let headerTitle = '';
  let calendarBodyHtml = '';

  if (state.calendarMode === 'week') {
    const weekStart = state.calendarWeekStart;
    const weekEnd = shiftIsoDate(weekStart, 6);
    headerTitle = `Semaine du ${formatDateFr(weekStart)} au ${formatDateFr(weekEnd)}`;

    let colsHtml = '';
    for (let i = 0; i < 7; i++) {
      const iso = shiftIsoDate(weekStart, i);
      const dObj = parseIsoDate(iso);
      const isToday = iso === todayIso;
      const dayLabel = dObj.toLocaleDateString('fr-FR', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });

      const dayTasks = state.calendarShowDeadlines
        ? tasksByDate.get(iso) || []
        : [];
      const dayEvents = state.calendarShowEvents
        ? visibleEvents.filter((ev) => {
            const end = ev.endDate || ev.startDate;
            return iso >= ev.startDate && iso <= end;
          })
        : [];

      const items = [];
      dayEvents.forEach((ev) => {
        const cat = EVENT_CATEGORIES[ev.category] || EVENT_CATEGORIES.club;
        const catClass = ev.bureauOnly ? 'bureau' : ev.category;
        items.push(`
          <button type="button" class="calendar-event calendar-event-club-${catClass}" style="white-space:normal;padding:0.4rem 0.5rem;" data-open-event="${ev.id}" data-drag-event="${ev.id}" draggable="${canDrag}" title="${escapeHtml(ev.title)}${canDrag ? ' · Glisser vers un autre jour pour décaler' : ''}">
            ${cat.icon} ${escapeHtml(ev.title)}
          </button>
        `);
      });

      dayTasks.forEach((t) => {
        const pole = getPoleInfo(t.pole);
        const dlCls = getDeadlineClass(t);
        items.push(`
          <button type="button" class="calendar-week-card" data-open-task="${t.id}" data-drag-task="${t.id}" draggable="${canDrag}" title="${escapeHtml(t.title)}${canDrag ? ' · Glisser vers un autre jour pour déplacer' : ''}">
            <div class="calendar-week-card-meta">
              <span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span>
              <span class="badge ${getStatusClass(t.status)}">${escapeHtml(t.status)}</span>
            </div>
            <div>${escapeHtml(t.title)}</div>
            <div class="calendar-week-card-meta">
              <span>👤 ${escapeHtml(t.responsibles || 'Non assigné')}</span>
              <span class="${dlCls}">${pole.icon}</span>
            </div>
          </button>
        `);
      });

      const addBtn = canDrag
        ? `<button type="button" class="calendar-add-btn" data-calendar-add-event="${iso}" title="Ajouter un événement le ${formatDateFr(iso)}">+</button>`
        : '';

      colsHtml += `
        <div class="calendar-week-col ${isToday ? 'is-today' : ''}" data-calendar-date="${iso}">
          <div class="calendar-week-col-head">
            <span style="text-transform:capitalize;">${escapeHtml(dayLabel)}</span>
            ${addBtn}
          </div>
          <div class="calendar-week-items">
            ${items.join('') || '<div style="font-size:0.74rem;color:var(--text-soft);text-align:center;padding:0.75rem 0;">—</div>'}
          </div>
        </div>
      `;
    }

    calendarBodyHtml = `<div class="calendar-week-grid">${colsHtml}</div>`;
  } else {
    const firstOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    headerTitle = firstOfMonth.toLocaleDateString('fr-FR', {
      month: 'long',
      year: 'numeric',
    });

    const MAX_MONTH_PILLS = 3;
    let cellsHtml = '';

    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month, 1 - startOffset + i);
      const cy = cellDate.getFullYear();
      const cm = cellDate.getMonth();
      const cd = cellDate.getDate();
      const iso = toIsoDate(cy, cm, cd);

      const isOther = cm !== month;
      const isToday = iso === todayIso;
      const dayTasks = state.calendarShowDeadlines
        ? tasksByDate.get(iso) || []
        : [];
      const dayEvents = state.calendarShowEvents
        ? visibleEvents.filter((ev) => {
            const end = ev.endDate || ev.startDate;
            return iso >= ev.startDate && iso <= end;
          })
        : [];

      const itemsHtml = [];

      dayEvents.forEach((ev) => {
        const cat = EVENT_CATEGORIES[ev.category] || EVENT_CATEGORIES.club;
        const catClass = ev.bureauOnly ? 'bureau' : ev.category;
        itemsHtml.push(
          `<button type="button" class="calendar-event calendar-event-club-${catClass}" data-open-event="${ev.id}" data-drag-event="${ev.id}" draggable="${canDrag}" title="${escapeHtml(ev.title)} (${formatEventDateRange(ev)}${ev.location ? ' — ' + escapeHtml(ev.location) : ''})${canDrag ? ' · Glisser vers un autre jour pour décaler' : ''}">${cat.icon} ${escapeHtml(ev.title)}</button>`
        );
      });

      dayTasks.forEach((t) => {
        const pole = getPoleInfo(t.pole);
        let cls = 'calendar-event-ok';
        if (t.status === 'Terminé') cls = 'calendar-event-done';
        else {
          const dlCls = getDeadlineClass(t);
          if (dlCls === 'deadline-overdue') cls = 'calendar-event-overdue';
          else if (dlCls === 'deadline-soon') cls = 'calendar-event-soon';
        }
        itemsHtml.push(
          `<button type="button" class="calendar-event ${cls}" data-open-task="${t.id}" data-drag-task="${t.id}" draggable="${canDrag}" title="Deadline : ${escapeHtml(t.title)} (${escapeHtml(t.status)}${t.responsibles ? ' — ' + escapeHtml(t.responsibles) : ''})${canDrag ? ' · Glisser vers un autre jour pour déplacer' : ''}">📌 ${pole.icon} ${escapeHtml(t.title)}</button>`
        );
      });

      const visiblePills = itemsHtml.slice(0, MAX_MONTH_PILLS);
      const hiddenCount = Math.max(0, itemsHtml.length - MAX_MONTH_PILLS);
      const moreBtn =
        hiddenCount > 0
          ? `<button type="button" class="calendar-more-btn" data-calendar-more="${iso}">+${hiddenCount} autre${hiddenCount > 1 ? 's' : ''}</button>`
          : '';

      const addBtn = canDrag
        ? `<button type="button" class="calendar-add-btn" data-calendar-add-event="${iso}" title="Ajouter un événement le ${formatDateFr(iso)}">+</button>`
        : '';

      cellsHtml += `
        <div class="calendar-cell ${isOther ? 'is-other-month' : ''} ${isToday ? 'is-today' : ''}" data-calendar-date="${iso}">
          <div class="calendar-cell-head">
            <span class="calendar-day-num">${cd}</span>
            ${addBtn}
          </div>
          <div class="calendar-events">
            ${visiblePills.join('')}
            ${moreBtn}
          </div>
        </div>
      `;
    }

    calendarBodyHtml = `
      <div class="calendar-weekdays">
        ${weekdays.map((d) => `<div class="calendar-weekday">${d}</div>`).join('')}
      </div>
      <div class="calendar-grid">${cellsHtml}</div>
    `;
  }

  container.innerHTML = `
    ${upcomingHtml}
    <div class="calendar-shell">
      <div class="calendar-header">
        <h2 class="calendar-title">📆 ${escapeHtml(headerTitle)}</h2>
        <div class="calendar-nav">
          <div class="calendar-mode-switch" role="group" aria-label="Mode du calendrier">
            <button type="button" class="calendar-mode-btn ${state.calendarMode === 'month' ? 'active' : ''}" data-cal-mode="month">Mois</button>
            <button type="button" class="calendar-mode-btn ${state.calendarMode === 'week' ? 'active' : ''}" data-cal-mode="week">Semaine</button>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-cal-prev">◀</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-cal-today">Aujourd'hui</button>
          ${
            cdfrIso
              ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-cal-cdfr" title="Aller à la CDFR">🏆 CDFR</button>`
              : ''
          }
          <button type="button" class="btn btn-ghost btn-sm" id="btn-cal-next">▶</button>
        </div>
      </div>
      ${monthPillsHtml}
      <div class="calendar-controls-bar">
        <div class="calendar-toggles">
          <label class="checkbox-inline">
            <input type="checkbox" id="toggle-cal-events" ${state.calendarShowEvents ? 'checked' : ''} />
            <span>🏆 Événements du club (${visibleEvents.length})</span>
          </label>
          <label class="checkbox-inline">
            <input type="checkbox" id="toggle-cal-deadlines" ${state.calendarShowDeadlines ? 'checked' : ''} />
            <span>📌 Deadlines des tâches</span>
          </label>
        </div>
        <div style="font-size:0.76rem;color:var(--text-muted);">
          ${
            undatedCount > 0
              ? `<span>${undatedCount} tâche(s) sans deadline</span>`
              : '<span>Toutes les tâches ont une deadline</span>'
          }
        </div>
      </div>
      ${calendarBodyHtml}
      <div class="calendar-legend">
        <div class="calendar-legend-items">
          <span>🏆 Compétition</span>
          <span>🗓️ Réunion</span>
          <span>🧪 Tests</span>
          <span>🎪 Démo/Club</span>
          ${canDrag ? '<span>🔑 Bureau privé</span>' : ''}
          <span>📌 Deadline tâche</span>
        </div>
      </div>
    </div>
  `;

  // Switch Mois / Semaine
  container.querySelectorAll('[data-cal-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.calendarMode = btn.dataset.calMode;
      if (state.calendarMode === 'week') {
        // S'aligner sur la semaine du mois actuellement affiché (ou aujourd'hui si c'est le mois courant)
        if (year === today.getFullYear() && month === today.getMonth()) {
          state.calendarWeekStart = getMondayIso(today);
        } else {
          state.calendarWeekStart = getMondayIso(toIsoDate(year, month, 1));
        }
      }
      renderAll();
    });
  });

  // Raccourcis directs des mois de la saison
  container.querySelectorAll('[data-cal-jump-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.calendarYear = Number(btn.dataset.calJumpYear);
      state.calendarMonth = Number(btn.dataset.calJumpMonth);
      state.calendarWeekStart = getMondayIso(
        toIsoDate(state.calendarYear, state.calendarMonth, 1)
      );
      renderAll();
    });
  });

  $('#btn-cal-prev').addEventListener('click', () => {
    if (state.calendarMode === 'week') {
      state.calendarWeekStart = shiftIsoDate(state.calendarWeekStart, -7);
      const d = parseIsoDate(state.calendarWeekStart);
      state.calendarYear = d.getFullYear();
      state.calendarMonth = d.getMonth();
    } else {
      state.calendarMonth--;
      if (state.calendarMonth < 0) {
        state.calendarMonth = 11;
        state.calendarYear--;
      }
    }
    renderAll();
  });

  $('#btn-cal-next').addEventListener('click', () => {
    if (state.calendarMode === 'week') {
      state.calendarWeekStart = shiftIsoDate(state.calendarWeekStart, 7);
      const d = parseIsoDate(state.calendarWeekStart);
      state.calendarYear = d.getFullYear();
      state.calendarMonth = d.getMonth();
    } else {
      state.calendarMonth++;
      if (state.calendarMonth > 11) {
        state.calendarMonth = 0;
        state.calendarYear++;
      }
    }
    renderAll();
  });

  $('#btn-cal-today').addEventListener('click', () => {
    const n = new Date();
    state.calendarYear = n.getFullYear();
    state.calendarMonth = n.getMonth();
    state.calendarWeekStart = getMondayIso(n);
    renderAll();
  });

  const btnCdfr = $('#btn-cal-cdfr');
  if (btnCdfr && cdfrIso) {
    btnCdfr.addEventListener('click', () => {
      const [y, m] = cdfrIso.split('-').map(Number);
      if (y && m) {
        state.calendarYear = y;
        state.calendarMonth = m - 1;
        state.calendarWeekStart = getMondayIso(cdfrIso);
        renderAll();
      }
    });
  }

  const btnNewEvent = $('#btn-new-event');
  if (btnNewEvent) {
    btnNewEvent.addEventListener('click', () => openEventModal(null));
  }

  $('#toggle-cal-events').addEventListener('change', (e) => {
    state.calendarShowEvents = e.target.checked;
    renderAll();
  });
  $('#toggle-cal-deadlines').addEventListener('change', (e) => {
    state.calendarShowDeadlines = e.target.checked;
    renderAll();
  });

  if (canDrag) {
    setupCalendarDragAndDrop();
  }
}

function setupCalendarDragAndDrop() {
  let draggedType = null; // 'task' | 'event'
  let draggedId = null;

  $$('[data-drag-task]').forEach((el) => {
    if (!el.closest('.calendar-shell')) return;
    el.addEventListener('dragstart', (e) => {
      draggedType = 'task';
      draggedId = el.dataset.dragTask;
      el.classList.add('dragging');
      e.dataTransfer.setData('text/plain', `task:${draggedId}`);
      e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', () => {
      draggedType = null;
      draggedId = null;
      el.classList.remove('dragging');
      $$('[data-calendar-date]').forEach((c) =>
        c.classList.remove('is-drag-over')
      );
    });
  });

  $$('[data-drag-event]').forEach((el) => {
    el.addEventListener('dragstart', (e) => {
      draggedType = 'event';
      draggedId = el.dataset.dragEvent;
      el.classList.add('dragging');
      e.dataTransfer.setData('text/plain', `event:${draggedId}`);
      e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', () => {
      draggedType = null;
      draggedId = null;
      el.classList.remove('dragging');
      $$('[data-calendar-date]').forEach((c) =>
        c.classList.remove('is-drag-over')
      );
    });
  });

  $$('[data-calendar-date]').forEach((cell) => {
    cell.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      cell.classList.add('is-drag-over');
    });
    cell.addEventListener('dragleave', (e) => {
      if (!cell.contains(e.relatedTarget)) {
        cell.classList.remove('is-drag-over');
      }
    });
    cell.addEventListener('drop', async (e) => {
      e.preventDefault();
      cell.classList.remove('is-drag-over');
      const newDate = cell.dataset.calendarDate;
      if (!newDate) return;

      let type = draggedType;
      let id = draggedId;
      if (!id) {
        const raw = e.dataTransfer.getData('text/plain') || '';
        if (raw.startsWith('event:')) {
          type = 'event';
          id = raw.slice(6);
        } else if (raw.startsWith('task:')) {
          type = 'task';
          id = raw.slice(5);
        } else {
          type = 'task';
          id = raw;
        }
      }
      if (!id) return;

      if (type === 'event') {
        const ev = state.events.find((x) => x.id === id);
        if (!ev || ev.startDate === newDate) return;
        const durationDays = ev.endDate
          ? Math.max(0, diffIsoDays(ev.startDate, ev.endDate))
          : 0;
        const updated = {
          ...ev,
          startDate: newDate,
          endDate: shiftIsoDate(newDate, durationDays),
        };
        try {
          await Storage.updateEvent(ev.id, updated, state.role);
          const idx = state.events.findIndex((x) => x.id === ev.id);
          if (idx !== -1) state.events[idx] = updated;
          renderAll();
          showToast(
            `Événement « ${ev.title} » déplacé au ${formatEventDateRange(updated)}`,
            'success'
          );
        } catch (err) {
          showToast(err.message, 'error');
          renderAll();
        }
        return;
      }

      const task = state.tasks.find((t) => t.id === id);
      if (!task || task.deadline === newDate) return;

      try {
        await Storage.updateTask(id, { deadline: newDate }, state.role);
        task.deadline = newDate;
        renderAll();
        showToast(
          `Deadline de « ${task.title} » déplacée au ${formatDateFr(newDate)}`,
          'success'
        );
      } catch (err) {
        showToast(err.message, 'error');
        renderAll();
      }
    });
  });
}

// ==================== RENDERING: GANTT VIEW (AVEC DÉPENDANCES) ====================
function getTaskGanttSpan(task, taskMap) {
  if (!task.deadline) return null;
  const endIso = task.deadline;
  let startIso = task.startDate || '';

  if (!startIso && Array.isArray(task.dependsOn) && task.dependsOn.length > 0) {
    // Démarrer juste après la deadline du prérequis le plus tardif
    let latestDepEnd = '';
    task.dependsOn.forEach((depId) => {
      const dep = taskMap.get(depId);
      if (dep?.deadline && dep.deadline > latestDepEnd) {
        latestDepEnd = dep.deadline;
      }
    });
    if (latestDepEnd && latestDepEnd < endIso) {
      startIso = latestDepEnd;
    }
  }

  if (!startIso) {
    startIso = shiftIsoDate(endIso, -14);
  }
  if (startIso >= endIso) {
    startIso = shiftIsoDate(endIso, -3);
  }
  return { startIso, endIso };
}

function getUnfinishedDeps(task) {
  if (!Array.isArray(task.dependsOn) || task.dependsOn.length === 0) return [];
  return task.dependsOn
    .map((id) => state.tasks.find((t) => t.id === id))
    .filter((dep) => dep && dep.status !== 'Terminé');
}

function getGanttBarClass(theme) {
  if (theme === 'Méca') return 'gantt-bar-meca';
  if (theme === 'Élec') return 'gantt-bar-elec';
  if (theme === 'Code') return 'gantt-bar-code';
  return 'gantt-bar-bureau';
}

function renderGanttView(tasks) {
  const container = $('#view-container');
  const taskMap = new Map(state.tasks.map((t) => [t.id, t]));
  const datedTasks = tasks.filter((t) => Boolean(t.deadline));
  const undatedCount = tasks.length - datedTasks.length;

  if (datedTasks.length === 0) {
    container.innerHTML = `<div class="empty-state">Aucune tâche avec deadline à afficher sur le Gantt pour les filtres actuels.</div>`;
    return;
  }

  const today = new Date();
  const todayIso = toIsoDate(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );

  // Déterminer les bornes temporelles (du début du mois min jusqu'après la CDFR)
  let minIso = todayIso;
  let maxIso = state.settings.competitionDate || '2027-05-15';
  datedTasks.forEach((t) => {
    const span = getTaskGanttSpan(t, taskMap);
    if (span.startIso < minIso) minIso = span.startIso;
    if (span.endIso > maxIso) maxIso = span.endIso;
  });

  const minDateObj = parseIsoDate(minIso);
  const timelineStartIso = toIsoDate(
    minDateObj.getFullYear(),
    minDateObj.getMonth(),
    1
  );
  const maxDateObj = parseIsoDate(maxIso);
  const timelineEndDate = new Date(
    maxDateObj.getFullYear(),
    maxDateObj.getMonth() + 1,
    7
  );
  const timelineEndIso = toIsoDate(
    timelineEndDate.getFullYear(),
    timelineEndDate.getMonth(),
    timelineEndDate.getDate()
  );

  const totalDays = Math.max(30, diffIsoDays(timelineStartIso, timelineEndIso));
  const pxPerDay = state.ganttZoom === 'weeks' ? 16 : 7.5;
  const trackWidth = Math.round(totalDays * pxPerDay);
  const xForIso = (iso) =>
    Math.round(diffIsoDays(timelineStartIso, iso) * pxPerDay);

  // Ticks (Mois ou Semaines)
  const ticks = [];
  if (state.ganttZoom === 'weeks') {
    let cur = getMondayIso(timelineStartIso);
    while (cur < timelineEndIso) {
      const x = xForIso(cur);
      if (x >= 0) {
        const d = parseIsoDate(cur);
        const lbl = d.toLocaleDateString('fr-FR', {
          day: 'numeric',
          month: 'short',
        });
        ticks.push({ x, label: lbl });
      }
      cur = shiftIsoDate(cur, 7);
    }
  } else {
    let y = minDateObj.getFullYear();
    let m = minDateObj.getMonth();
    while (true) {
      const iso = toIsoDate(y, m, 1);
      if (iso >= timelineEndIso) break;
      const d = new Date(y, m, 1);
      const lbl = d.toLocaleDateString('fr-FR', {
        month: 'short',
        year: '2-digit',
      });
      ticks.push({ x: xForIso(iso), label: lbl });
      m++;
      if (m > 11) {
        m = 0;
        y++;
      }
    }
  }

  // Événements jalons (Compétitions : Coupe Junior, Coupe de France...)
  const milestones = state.events
    .filter((ev) => ev.category === 'competition' && ev.startDate)
    .filter((ev) => ev.startDate >= timelineStartIso && ev.startDate <= timelineEndIso);

  const polesToShow =
    state.activePole === 'all'
      ? POLES.filter((p) => !p.bureauOnly)
      : POLES.filter((p) => p.id === state.activePole);

  const POLE_H = 34;
  const ROW_H = 44;
  let currentY = 0;
  const barCoords = new Map(); // taskId -> { startX, endX, centerY, startIso, endIso, task }
  let rowsHtml = '';

  const gridlinesHtml = ticks
    .map((tk) => `<div class="gantt-gridline" style="left:${tk.x}px;"></div>`)
    .join('');

  polesToShow.forEach((pole) => {
    const poleTasks = datedTasks.filter((t) => t.pole === pole.id);
    if (poleTasks.length === 0) return;

    rowsHtml += `
      <div class="gantt-pole-row">
        <div class="gantt-pole-label">${pole.icon} ${escapeHtml(pole.shortLabel)} (${poleTasks.length})</div>
        <div class="gantt-track" style="width:${trackWidth}px;">${gridlinesHtml}</div>
      </div>
    `;
    currentY += POLE_H;

    poleTasks.forEach((t) => {
      const span = getTaskGanttSpan(t, taskMap);
      const startX = Math.max(0, xForIso(span.startIso));
      const endX = Math.max(startX + 18, xForIso(span.endIso));
      const barW = Math.max(18, endX - startX);
      const centerY = currentY + ROW_H / 2;

      barCoords.set(t.id, {
        startX,
        endX: startX + barW,
        centerY,
        startIso: span.startIso,
        endIso: span.endIso,
        task: t,
      });

      const unfinishedDeps = getUnfinishedDeps(t);
      const isBlocked = unfinishedDeps.length > 0;
      const isOverdue = getDeadlineClass(t) === 'deadline-overdue';
      const isTodo = t.status === 'À commencer';
      const depTooltip = isBlocked
        ? ` · Dépend de : ${unfinishedDeps.map((d) => d.title).join(', ')}`
        : '';

      rowsHtml += `
        <div class="gantt-row">
          <div class="gantt-row-label" data-open-task="${t.id}" title="${escapeHtml(t.title)}${depTooltip}">
            <span class="gantt-row-title">${isBlocked ? '🔗 ' : ''}${escapeHtml(t.title)}</span>
          </div>
          <div class="gantt-track" style="width:${trackWidth}px;">
            ${gridlinesHtml}
            <div class="gantt-bar ${getGanttBarClass(t.theme)} ${isTodo ? 'is-todo' : ''} ${isOverdue ? 'is-overdue' : ''} ${isBlocked ? 'is-blocked' : ''}"
                 style="left:${startX}px;width:${barW}px;"
                 data-open-task="${t.id}"
                 title="${escapeHtml(t.title)} (${formatDateFr(span.startIso)} → ${formatDateFr(span.endIso)})${depTooltip}">
              <span class="gantt-bar-label">${escapeHtml(t.theme)} · ${formatDateFr(span.endIso)}</span>
            </div>
            ${
              t.responsibles
                ? `<span class="gantt-bar-resp" style="left:${startX + barW + 8}px;">👤 ${escapeHtml(t.responsibles)}</span>`
                : ''
            }
          </div>
        </div>
      `;
      currentY += ROW_H;
    });
  });

  // Flèches SVG de dépendances (Tâche prérequise -> Tâche dépendante)
  const totalHeight = currentY;
  const arrows = [];
  let depLinksCount = 0;

  barCoords.forEach((targetCoord, targetId) => {
    const deps = targetCoord.task.dependsOn || [];
    deps.forEach((depId) => {
      const srcCoord = barCoords.get(depId);
      if (!srcCoord) return;
      depLinksCount++;
      const x1 = srcCoord.endX;
      const y1 = srcCoord.centerY;
      const x2 = targetCoord.startX;
      const y2 = targetCoord.centerY;

      const isConflict =
        srcCoord.task.status !== 'Terminé' &&
        srcCoord.endIso > targetCoord.startIso;
      const stroke = isConflict ? '#ef4444' : '#3b82f6';
      const marker = isConflict ? 'url(#gantt-arrow-red)' : 'url(#gantt-arrow-blue)';

      // Chemin orthogonal propre (coude)
      let pathD = '';
      if (x2 >= x1 + 14) {
        const midX = Math.round((x1 + x2) / 2);
        pathD = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2 - 2} ${y2}`;
      } else {
        const outX = x1 + 12;
        const inX = Math.max(4, x2 - 12);
        const midY = y1 < y2 ? y2 - 18 : y2 + 18;
        pathD = `M ${x1} ${y1} L ${outX} ${y1} L ${outX} ${midY} L ${inX} ${midY} L ${inX} ${y2} L ${x2 - 2} ${y2}`;
      }

      arrows.push(
        `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" marker-end="${marker}" opacity="0.88" />`
      );
    });
  });

  const todayX = xForIso(todayIso);
  const todayOverlay =
    todayX >= 0 && todayX <= trackWidth
      ? `<div class="gantt-today-line" style="left:${todayX}px;"></div>`
      : '';
  const todayTag =
    todayX >= 0 && todayX <= trackWidth
      ? `<div class="gantt-today-tag" style="left:${todayX}px;">Aujourd'hui</div>`
      : '';

  const milestonesLines = milestones
    .map(
      (ev) =>
        `<div class="gantt-milestone-line" style="left:${xForIso(ev.startDate)}px;"></div>`
    )
    .join('');
  const milestonesTags = milestones
    .map(
      (ev) =>
        `<div class="gantt-milestone-tag" style="left:${xForIso(ev.startDate)}px;" title="${escapeHtml(ev.title)} (${formatEventDateRange(ev)})">🏆 ${escapeHtml(ev.title.replace('Coupe de France de Robotique', 'CDFR').replace('Coupe de France Occitanie Junior', 'Coupe Junior'))}</div>`
    )
    .join('');

  container.innerHTML = `
    <div class="gantt-shell">
      <div class="gantt-header">
        <div>
          <h2>📊 Diagramme de Gantt &amp; Dépendances</h2>
          <div class="gantt-header-sub">
            ${datedTasks.length} tâche(s) planifiée(s) · ${depLinksCount} lien(s) de dépendance${isBureauView() ? ' · Cliquez sur une tâche pour définir sa date de début ou ses prérequis' : ''}
          </div>
        </div>
        <div class="calendar-mode-switch" role="group" aria-label="Zoom du Gantt">
          <button type="button" class="calendar-mode-btn ${state.ganttZoom === 'months' ? 'active' : ''}" data-gantt-zoom="months">Vue Mois</button>
          <button type="button" class="calendar-mode-btn ${state.ganttZoom === 'weeks' ? 'active' : ''}" data-gantt-zoom="weeks">Vue Semaines</button>
        </div>
      </div>

      <div class="gantt-scroll">
        <div class="gantt-board">
          <div class="gantt-timeline-head">
            <div class="gantt-label-col-head">Tâche / Sous-projet</div>
            <div class="gantt-scale" style="width:${trackWidth}px;">
              ${ticks.map((tk) => `<div class="gantt-tick" style="left:${tk.x}px;">${escapeHtml(tk.label)}</div>`).join('')}
              ${todayTag}
              ${milestonesTags}
            </div>
          </div>

          <div class="gantt-rows-wrap" style="min-height:${totalHeight}px;">
            ${rowsHtml}
            <div style="position:absolute;top:0;bottom:0;left:260px;width:${trackWidth}px;pointer-events:none;" class="gantt-markers-layer">
              ${todayOverlay}
              ${milestonesLines}
            </div>
            <svg class="gantt-svg-overlay" width="${trackWidth}" height="${totalHeight}" viewBox="0 0 ${trackWidth} ${totalHeight}">
              <defs>
                <marker id="gantt-arrow-blue" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M 0 1 L 7 4 L 0 7 z" fill="#3b82f6" />
                </marker>
                <marker id="gantt-arrow-red" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M 0 1 L 7 4 L 0 7 z" fill="#ef4444" />
                </marker>
              </defs>
              ${arrows.join('')}
            </svg>
          </div>
        </div>
      </div>

      <div class="gantt-legend">
        <div class="calendar-legend-items">
          <span><span class="badge theme-meca">Méca</span></span>
          <span><span class="badge theme-elec">Élec</span></span>
          <span><span class="badge theme-code">Code</span></span>
          <span>🔗 Dépend d'une tâche non terminée</span>
          <span style="color:#3b82f6;font-weight:700;">➔ Dépendance OK</span>
          <span style="color:#ef4444;font-weight:700;">➔ Conflit de dates</span>
        </div>
        <div>
          ${undatedCount > 0 ? `<span>${undatedCount} tâche(s) sans deadline non affichée(s)</span>` : ''}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-gantt-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ganttZoom = btn.dataset.ganttZoom;
      renderAll();
    });
  });
}

// ==================== RENDERING: PEOPLE VIEW ====================
function renderPeopleView(tasks) {
  const container = $('#view-container');
  const byPerson = new Map();

  const addEntry = (person, task, roleTag) => {
    if (!byPerson.has(person)) byPerson.set(person, []);
    const list = byPerson.get(person);
    const existing = list.find((item) => item.task.id === task.id);
    if (existing) {
      if (!existing.roles.includes(roleTag)) existing.roles.push(roleTag);
    } else {
      list.push({ task, roles: [roleTag] });
    }
  };

  tasks.forEach((t) => {
    const resps = extractNames(t.responsibles);
    if (resps.length === 0) {
      addEntry('Non assigné', t, 'À attribuer');
    } else {
      resps.forEach((n) => addEntry(n, t, 'Responsable'));
    }
  });

  // Si un filtre personne est actif, ne montrer que cette personne
  let entries = Array.from(byPerson.entries());
  if (state.filters.person) {
    entries = entries.filter(
      ([name]) => name.toLowerCase() === state.filters.person.toLowerCase()
    );
  }

  entries.sort((a, b) => {
    if (state.myName) {
      const aIsMe = a[0].toLowerCase() === state.myName.toLowerCase();
      const bIsMe = b[0].toLowerCase() === state.myName.toLowerCase();
      if (aIsMe && !bIsMe) return -1;
      if (bIsMe && !aIsMe) return 1;
    }
    if (a[0] === 'Non assigné') return 1;
    if (b[0] === 'Non assigné') return -1;
    return b[1].length - a[1].length || a[0].localeCompare(b[0], 'fr');
  });

  if (entries.length === 0) {
    container.innerHTML = `<div class="empty-state">Aucune tâche trouvée pour ces filtres.</div>`;
    return;
  }

  const cardsHtml = entries
    .map(([name, items]) => {
      const todo = items.filter((i) => i.task.status === 'À commencer').length;
      const inProgress = items.filter((i) => i.task.status === 'En cours').length;
      const openTasks = items.length;
      const initials = name === 'Non assigné' ? '?' : name.slice(0, 2).toUpperCase();
      const memberStatus = name === 'Non assigné' ? 'actif' : getMemberStatus(name);
      const alertHtml =
        name !== 'Non assigné' && memberStatus !== 'actif' && openTasks > 0
          ? `<div class="person-card-alert">⚠️ ${openTasks} tâche(s) non terminée(s) — ${memberStatus === 'inactif' ? 'à réattribuer' : 'présence à confirmer'}</div>`
          : '';

      const tasksHtml = items
        .map(({ task }) => {
          const pole = getPoleInfo(task.pole);
          const refInfo = task.referent2A
            ? ` · 🎓 Réf. 2A : ${escapeHtml(task.referent2A)}`
            : '';
          const dl = task.deadline
            ? `<span class="deadline-badge ${getDeadlineClass(task)}">📅 ${formatDateFr(task.deadline)}</span>`
            : '';
          return `
            <div class="person-task-row" data-open-task="${task.id}" data-drag-task="${task.id}" draggable="${isBureauView()}">
              <div class="person-task-top">
                <span class="badge ${getThemeClass(task.theme)}">${escapeHtml(task.theme)}</span>
                <span class="badge ${getStatusClass(task.status)}">${escapeHtml(task.status)}</span>
              </div>
              <div class="person-task-title task-title-with-check">
                ${renderTaskCheckButton(task)}
                <span>${escapeHtml(task.title)}</span>
              </div>
              <div class="person-task-meta">
                <span>${pole.icon} ${escapeHtml(pole.shortLabel)}${refInfo}</span>
                ${dl}
              </div>
            </div>
          `;
        })
        .join('');

      const isMe =
        Boolean(state.myName) &&
        name.toLowerCase() === state.myName.toLowerCase();
      return `
        <article class="person-card card-member-${memberStatus} ${isMe ? 'is-me-card' : ''}">
          <div class="person-card-header">
            <div class="person-card-identity">
              <div class="person-avatar">${escapeHtml(initials)}</div>
              <div>
                <h3 class="person-card-name">${isMe ? '⭐ ' : ''}${escapeHtml(name)}</h3>
                ${isBureauView() ? `<div class="person-card-stats">${items.length} active(s) · ${inProgress} en cours · ${todo} à commencer</div>` : ''}
              </div>
            </div>
            <div class="person-card-actions">
              ${name !== 'Non assigné' ? renderMemberStatusControl(name) : ''}
              ${
                name !== 'Non assigné'
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-select-person="${escapeHtml(name)}">Filtrer</button>`
                  : ''
              }
            </div>
          </div>
          ${alertHtml}
          <div class="person-card-tasks">${tasksHtml}</div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `<div class="people-grid">${cardsHtml}</div>`;
}

// ==================== RENDERING: REFERENTS VIEW (BUREAU ONLY) ====================
function renderReferentsView(tasks) {
  const container = $('#view-container');
  const byRef = new Map();

  tasks.forEach((t) => {
    const refs = extractNames(t.referent2A);
    if (refs.length === 0) {
      if (!byRef.has('Sans référent 2A')) byRef.set('Sans référent 2A', []);
      byRef.get('Sans référent 2A').push(t);
    } else {
      refs.forEach((n) => {
        if (!byRef.has(n)) byRef.set(n, []);
        if (!byRef.get(n).some((existing) => existing.id === t.id)) {
          byRef.get(n).push(t);
        }
      });
    }
  });

  let entries = Array.from(byRef.entries());
  if (state.filters.person) {
    entries = entries.filter(
      ([name]) => name.toLowerCase() === state.filters.person.toLowerCase()
    );
  }

  entries.sort((a, b) => {
    if (a[0] === 'Sans référent 2A') return 1;
    if (b[0] === 'Sans référent 2A') return -1;
    return b[1].length - a[1].length || a[0].localeCompare(b[0], 'fr');
  });

  if (entries.length === 0) {
    container.innerHTML = `<div class="empty-state">Aucune tâche trouvée pour ces filtres.</div>`;
    return;
  }

  const cardsHtml = entries
    .map(([name, refTasks]) => {
      const todo = refTasks.filter((t) => t.status === 'À commencer').length;
      const inProgress = refTasks.filter((t) => t.status === 'En cours').length;
      const initials = name === 'Sans référent 2A' ? '🎓' : name.slice(0, 2).toUpperCase();

      const tasksHtml = refTasks
        .map((task) => {
          const pole = getPoleInfo(task.pole);
          const dl = task.deadline
            ? `<span class="deadline-badge ${getDeadlineClass(task)}">📅 ${formatDateFr(task.deadline)}</span>`
            : '';
          return `
            <div class="person-task-row" data-open-task="${task.id}" data-drag-task="${task.id}" draggable="${isBureauView()}">
              <div class="person-task-top">
                <span class="badge ${getThemeClass(task.theme)}">${escapeHtml(task.theme)}</span>
                <span class="badge ${getStatusClass(task.status)}">${escapeHtml(task.status)}</span>
              </div>
              <div class="person-task-title task-title-with-check">
                ${renderTaskCheckButton(task)}
                <span>${escapeHtml(task.title)}</span>
              </div>
              <div class="person-task-meta">
                <span>${pole.icon} ${escapeHtml(pole.shortLabel)} · 👤 ${escapeHtml(task.responsibles || 'Non assigné')}</span>
                ${dl}
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <article class="person-card">
          <div class="person-card-header">
            <div class="person-card-identity">
              <div class="person-avatar">${escapeHtml(initials)}</div>
              <div>
                <h3 class="person-card-name">🎓 ${escapeHtml(name)}</h3>
                <div class="person-card-stats">${refTasks.length} encadrée(s) · ${inProgress} en cours · ${todo} à commencer</div>
              </div>
            </div>
          </div>
          <div class="person-card-tasks">${tasksHtml}</div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `<div class="people-grid">${cardsHtml}</div>`;
}

// ==================== RENDERING: DONE ARCHIVE VIEW ====================
function renderDoneArchiveView(doneTasks) {
  const container = $('#view-container');
  const headerHtml = `
    <div class="done-archive-header">
      <div>
        <h2>✅ Tâches terminées (${doneTasks.length})</h2>
        <div style="font-size:0.8rem;color:var(--text-muted);">
          Cliquez sur une tâche pour voir ses détails ou la repasser en cours si besoin.
        </div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-back-active">← Retour aux tâches actives</button>
    </div>
  `;

  if (doneTasks.length === 0) {
    container.innerHTML =
      headerHtml +
      `<div class="empty-state">Aucune tâche terminée pour les filtres actuels.</div>`;
  } else {
    const cardsHtml = doneTasks
      .map((t) => {
        const pole = getPoleInfo(t.pole);
        return `
          <article class="deadline-card" data-open-task="${t.id}" data-drag-task="${t.id}" draggable="${isBureauView()}">
            <div class="deadline-card-head">
              <span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span>
              <span class="badge status-termine">Terminé</span>
            </div>
            <div class="deadline-card-title task-title-with-check">
              ${renderTaskCheckButton(t)}
              <span>${escapeHtml(t.title)}</span>
            </div>
            <div class="deadline-card-meta">
              <span>${pole.icon} ${escapeHtml(pole.shortLabel)}</span>
              ${t.deadline ? `<span class="deadline-badge deadline-ok">📅 ${formatDateFr(t.deadline)}</span>` : ''}
            </div>
            <div class="deadline-card-meta">
              <span class="kanban-card-person">👤 ${escapeHtml(t.responsibles || 'Non assigné')}</span>
            </div>
            ${t.remarks ? `<div class="kanban-card-remark">💬 ${escapeHtml(t.remarks)}</div>` : ''}
          </article>
        `;
      })
      .join('');
    container.innerHTML =
      headerHtml + `<div class="deadline-list">${cardsHtml}</div>`;
  }

  $('#btn-back-active').addEventListener('click', () => {
    state.showDoneArchive = false;
    renderAll();
  });
}

// ==================== RENDERING: DIRECTORY VIEW (BUREAU ONLY) ====================
function formatGitLink(gitRaw) {
  const val = (gitRaw || '').trim();
  if (!val) return '<span style="opacity:0.4">—</span>';
  const isUrl = /^https?:\/\//i.test(val);
  const href = isUrl ? val : `https://github.com/${val.replace(/^@/, '')}`;
  const label = isUrl ? val.replace(/^https?:\/\/(www\.)?/i, '') : `@${val.replace(/^@/, '')}`;
  return `<a class="directory-link directory-mono" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
}

function renderDirectoryView() {
  const container = $('#view-container');
  const q = state.filters.search.trim().toLowerCase();

  const filteredMembers = state.members
    .filter((m) => {
      if (!q) return true;
      const hay = [m.firstName, m.lastName, m.discord, m.email, m.git]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) =>
      `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, 'fr')
    );

  // Détecter les prénoms présents dans les tâches mais pas encore dans l'annuaire
  const existingFirstNames = new Set(
    state.members.map((m) => (m.firstName || '').trim().toLowerCase())
  );
  const missingFromTasks = getKnownNames('all').filter(
    (name) => !existingFirstNames.has(name.toLowerCase())
  );

  const rowsHtml = filteredMembers
    .map((m) => {
      const taskCount = state.tasks.filter(
        (t) =>
          t.status !== 'Terminé' &&
          taskMatchesPerson(t, m.firstName, 'responsible')
      ).length;
      const emailHtml = m.email
        ? `<a class="directory-link" href="mailto:${escapeHtml(m.email)}">${escapeHtml(m.email)}</a>`
        : '<span style="opacity:0.4">—</span>';
      const discordHtml = m.discord
        ? `<span class="directory-mono">${escapeHtml(m.discord)}</span>`
        : '<span style="opacity:0.4">—</span>';

      const remindersOn = m.mailReminders !== false;
      const reminderBtn = `<button type="button" class="reminder-toggle-btn ${remindersOn ? 'is-on' : 'is-off'}" data-toggle-member-reminder="${m.id}" title="Cliquer pour activer / désactiver les rappels automatiques de deadline">${remindersOn ? '🔔 Actifs' : '🔕 Désactivés'}</button>`;
      const recapMailBtn =
        m.email && taskCount > 0
          ? `<button type="button" class="btn btn-ghost btn-sm" data-recap-member-mail="${m.id}" title="Envoyer le récapitulatif de ses ${taskCount} tâche(s) à ${escapeHtml(m.email)}">📨 Ses tâches</button>`
          : `<button type="button" class="btn btn-ghost btn-sm" disabled title="${!m.email ? 'Ajoutez un mail pour envoyer' : 'Aucune tâche active assignée'}">📨 Ses tâches</button>`;

      return `
        <tr>
          <td><strong>${escapeHtml(m.firstName)}</strong></td>
          <td>${escapeHtml(m.lastName) || '<span style="opacity:0.4">—</span>'}</td>
          <td>${discordHtml}</td>
          <td>${emailHtml}</td>
          <td>${formatGitLink(m.git)}</td>
          <td>${renderMemberStatusControl(m.firstName)}</td>
          <td>${reminderBtn}</td>
          <td><span class="badge prio-moyenne">${taskCount} active(s)</span></td>
          <td>
            <div class="directory-row-actions">
              ${recapMailBtn}
              <button type="button" class="icon-btn" data-open-member="${m.id}" title="Modifier ce membre">✏️</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="pole-section">
      <div class="directory-header">
        <div>
          <h2>📇 Annuaire des membres du projet (${filteredMembers.length})</h2>
          <div style="font-size:0.78rem;color:var(--text-muted);">
            Confidentiel — visible uniquement par le Bureau. Les prénoms ajoutés ici sont proposés dans l'auto-complétion des tâches.
          </div>
        </div>
        <div class="directory-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btn-send-all-recap" title="Envoyer à chaque membre (avec mail et rappels activés) la liste de ses tâches assignées">📨 Envoyer les tâches à tous</button>
          ${
            missingFromTasks.length > 0
              ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-sync-members-from-tasks" title="Pré-remplir les prénoms déjà présents dans les tâches">⚡ Pré-remplir (${missingFromTasks.length})</button>`
              : ''
          }
          <button type="button" class="btn btn-ghost btn-sm" id="btn-export-members-csv">⬇️ Export CSV</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-new-member">+ Ajouter un membre</button>
        </div>
      </div>
      ${
        filteredMembers.length === 0
          ? `<div class="empty-state" style="border:none;border-radius:0;">
              Aucun membre enregistré dans l'annuaire pour le moment.<br/>
              Cliquez sur <strong>+ Ajouter un membre</strong>${missingFromTasks.length > 0 ? ` ou sur <strong>⚡ Pré-remplir (${missingFromTasks.length})</strong> pour importer les prénoms des tâches existantes` : ''}.
            </div>`
          : `
        <div class="table-wrap">
          <table class="tasks-table">
            <thead>
              <tr>
                <th>Prénom</th>
                <th>Nom</th>
                <th>Discord</th>
                <th>Mail étudiant</th>
                <th>Git</th>
                <th>Présence</th>
                <th>Rappels mail</th>
                <th>Tâches</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `
      }
    </div>
  `;

  $('#btn-new-member').addEventListener('click', () => openMemberModal(null));
  $('#btn-export-members-csv').addEventListener('click', exportMembersCsv);

  const sendAllBtn = $('#btn-send-all-recap');
  if (sendAllBtn) {
    sendAllBtn.addEventListener('click', async () => {
      const eligible = state.members.filter((m) => {
        if (!m.email || m.mailReminders === false) return false;
        return state.tasks.some(
          (t) =>
            t.status !== 'Terminé' &&
            t.pole !== 'bureau' &&
            taskMatchesPerson(t, m.firstName, 'responsible')
        );
      });
      if (eligible.length === 0) {
        showToast(
          'Aucun membre éligible (vérifiez les mails, rappels actifs et tâches assignées).',
          'info'
        );
        return;
      }
      const namesList = eligible.map((m) => m.firstName).join(', ');
      if (
        !confirm(
          `Envoyer par mail le récapitulatif de leurs tâches à ${eligible.length} membre(s) (${namesList}) ?`
        )
      ) {
        return;
      }
      sendAllBtn.disabled = true;
      const prevText = sendAllBtn.textContent;
      sendAllBtn.textContent = 'Envoi en cours...';
      try {
        const res = await Storage.sendAllRecapEmails(state.role);
        showToast(
          `📨 ${res.sentCount} mail(s) envoyé(s) avec succès !`,
          'success'
        );
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        sendAllBtn.disabled = false;
        sendAllBtn.textContent = prevText;
      }
    });
  }

  const syncBtn = $('#btn-sync-members-from-tasks');
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      if (
        !confirm(
          `Ajouter automatiquement les ${missingFromTasks.length} prénoms déjà présents dans les tâches (${missingFromTasks.join(', ')}) à l'annuaire ? Vous pourrez ensuite compléter leurs noms, Discord et mails.`
        )
      ) {
        return;
      }
      try {
        for (const firstName of missingFromTasks) {
          const member = {
            id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            firstName,
            lastName: '',
            discord: '',
            email: '',
            git: '',
            mailReminders: true,
          };
          await Storage.createMember(member, state.role);
          state.members.push(member);
        }
        renderAll();
        showToast(`${missingFromTasks.length} membre(s) pré-rempli(s)`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }
}

function renderMyTasksButton() {
  const btn = $('#btn-my-tasks');
  const menuBtn = $('#btn-change-my-name');
  if (!btn) return;
  const isFilteredOnMe =
    Boolean(state.myName) &&
    state.filters.person.toLowerCase() === state.myName.toLowerCase();

  btn.classList.toggle('active', isFilteredOnMe);
  if (state.myName) {
    btn.textContent = isFilteredOnMe
      ? `⭐ ${state.myName} ✓`
      : `⭐ Mes tâches (${state.myName})`;
    if (menuBtn) menuBtn.textContent = `⭐ Mon prénom (${state.myName})`;
  } else {
    btn.textContent = '⭐ Mes tâches';
    if (menuBtn) menuBtn.textContent = '⭐ Choisir mon prénom';
  }
}

function openMyNameModal() {
  const grid = $('#my-name-grid');
  const forgetBtn = $('#btn-forget-my-name');
  const names = getKnownNames('all');

  forgetBtn.classList.toggle('hidden', !state.myName);

  grid.innerHTML =
    names.length === 0
      ? '<div style="font-size:0.84rem;color:var(--text-muted);">Aucun prénom trouvé dans les tâches.</div>'
      : names
          .map((name) => {
            const selected =
              state.myName &&
              state.myName.toLowerCase() === name.toLowerCase();
            return `<button type="button" class="my-name-option ${selected ? 'is-selected' : ''}" data-pick-my-name="${escapeHtml(name)}">${escapeHtml(name)}</button>`;
          })
          .join('');

  grid.querySelectorAll('[data-pick-my-name]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = btn.dataset.pickMyName;
      state.myName = picked;
      localStorage.setItem(MY_NAME_STORAGE_KEY, picked);
      state.filters.person = picked;
      $('#filter-person').value = picked;
      closeModal('modal-my-name');
      renderAll();
      showToast(`⭐ Prénom « ${picked} » mémorisé sur cet appareil`, 'success');
    });
  });

  openModal('modal-my-name');
}

function openMemberModal(memberId = null) {
  const isNew = !memberId;
  const m = isNew
    ? {
        id: '',
        firstName: '',
        lastName: '',
        discord: '',
        email: '',
        git: '',
        mailReminders: true,
      }
    : state.members.find((x) => x.id === memberId);
  if (!m) return;

  $('#modal-member-title').textContent = isNew
    ? "Ajouter un membre à l'annuaire"
    : `Modifier ${m.firstName}${m.lastName ? ' ' + m.lastName : ''}`;
  $('#member-id').value = m.id;
  $('#member-first-name').value = m.firstName;
  $('#member-last-name').value = m.lastName;
  $('#member-discord').value = m.discord;
  $('#member-email').value = m.email;
  $('#member-git').value = m.git;
  $('#member-mail-reminders').checked = m.mailReminders !== false;
  $('#btn-delete-member').classList.toggle('hidden', isNew);

  openModal('modal-member');
  setTimeout(() => $('#member-first-name').focus(), 40);
}

function exportMembersCsv() {
  const headers = ['Prénom', 'Nom', 'Discord', 'Mail étudiant', 'Git', 'Statut présence'];
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const rows = state.members.map((m) =>
    [
      m.firstName,
      m.lastName,
      m.discord,
      m.email,
      m.git,
      MEMBER_STATUS_META[getMemberStatus(m.firstName)]?.label || 'Actif',
    ]
      .map(esc)
      .join(';')
  );
  const csv = '\uFEFF' + [headers.map(esc).join(';'), ...rows].join('\r\n');
  downloadFile('7robot-annuaire-membres.csv', csv, 'text/csv;charset=utf-8');
  showToast('Annuaire CSV téléchargé', 'success');
}

// ==================== RENDERING: QUICK ADD VIEW (BUREAU) ====================
function renderQuickAddView() {
  const container = $('#view-container');
  const defaultPole =
    state.activePole === 'all' ? 'robot-principal' : state.activePole;
  const themes = getThemesForPole(defaultPole);

  const recentTasks = state.recentlyAddedIds
    .map((id) => state.tasks.find((t) => t.id === id))
    .filter(Boolean);

  const recentHtml =
    recentTasks.length > 0
      ? `
        <div class="quick-add-recent">
          <h3>🆕 Ajoutées récemment (${recentTasks.length})</h3>
          <div class="deadline-list">
            ${recentTasks
              .map((t) => {
                const pole = getPoleInfo(t.pole);
                return `
                  <article class="deadline-card" data-open-task="${t.id}">
                    <div class="deadline-card-head">
                      <span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span>
                      <span class="badge ${getStatusClass(t.status)}">${escapeHtml(t.status)}</span>
                    </div>
                    <div class="deadline-card-title task-title-with-check">
              ${renderTaskCheckButton(t)}
              <span>${escapeHtml(t.title)}</span>
            </div>
                    <div class="deadline-card-meta">
                      <span>${pole.icon} ${escapeHtml(pole.shortLabel)} · 👤 ${escapeHtml(t.responsibles || 'Non assigné')}</span>
                      ${t.referent2A ? `<span>🎓 ${escapeHtml(t.referent2A)}</span>` : ''}
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        </div>
      `
      : '';

  container.innerHTML = `
    <div class="quick-add-card">
      <div class="quick-add-header">
        <div>
          <h2>➕ Ajouter une tâche rapidement</h2>
          <p>Tapez les premières lettres d'un prénom pour l'ajouter en pastille — vous pouvez assigner plusieurs responsables et plusieurs référents 2A.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-qa-back">← Retour</button>
      </div>

      <form id="form-quick-add" class="quick-add-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="qa-pole">Pôle</label>
            <select id="qa-pole" required>
              <option value="robot-principal" ${defaultPole === 'robot-principal' ? 'selected' : ''}>🤖 Robot Principal</option>
              <option value="pamis" ${defaultPole === 'pamis' ? 'selected' : ''}>⚡ PAMIs</option>
              <option value="zone-de-calcul" ${defaultPole === 'zone-de-calcul' ? 'selected' : ''}>🧠 Zone de Calcul</option>
              <option value="bureau" ${defaultPole === 'bureau' ? 'selected' : ''}>🔑 Bureau (privé)</option>
            </select>
          </div>
          <div class="form-group">
            <label for="qa-theme">Thème</label>
            <select id="qa-theme" required>
              ${themes.map((th) => `<option value="${escapeHtml(th)}">${escapeHtml(th)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-group">
          <label for="qa-title">Tâche / Sous-projet</label>
          <input type="text" id="qa-title" required placeholder="Ex: Conception pince, Commande pulls 7robot, Test odométrie..." />
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label for="qa-resp-input">Responsable(s) — plusieurs possibles</label>
            <div class="tag-picker" id="qa-resp-picker"></div>
          </div>
          <div class="form-group">
            <label for="qa-ref-input">Référent(s) 2A — plusieurs possibles</label>
            <div class="tag-picker" id="qa-ref-picker"></div>
          </div>
        </div>

        <div class="form-group">
          <label for="qa-deliverable">Objectif / Livrable (optionnel)</label>
          <input type="text" id="qa-deliverable" placeholder="Ex: Prototype fonctionnel testé sur table" />
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label for="qa-deadline">Date limite</label>
            <input type="date" id="qa-deadline" />
          </div>
          <div class="form-group">
            <label for="qa-status">Statut initial</label>
            <select id="qa-status">
              <option value="À commencer" selected>À commencer</option>
              <option value="En cours">En cours</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label for="qa-remarks">Remarques (optionnel)</label>
          <textarea id="qa-remarks" rows="2" placeholder="Infos utiles, liens, contraintes..."></textarea>
        </div>

        <div class="quick-add-actions">
          <button type="submit" class="btn btn-ghost" data-qa-mode="stay">➕ Ajouter et en créer une autre</button>
          <button type="submit" class="btn btn-primary" data-qa-mode="view">✅ Ajouter la tâche</button>
        </div>
      </form>
    </div>
    ${recentHtml}
  `;

  const allKnown = getKnownNames('all');
  const knownRefs = getKnownNames('referent');
  const refSuggestions = Array.from(new Set([...knownRefs, ...allKnown]));

  const qaRespPicker = createTagPicker($('#qa-resp-picker'), {
    inputId: 'qa-resp-input',
    placeholder: 'Tapez un prénom (ex: Val, Luc...) + Entrée',
    suggestions: allKnown,
    showQuickPicks: true,
  });

  const qaRefPicker = createTagPicker($('#qa-ref-picker'), {
    inputId: 'qa-ref-input',
    placeholder: 'Tapez un référent (ex: Val, Tug...) + Entrée',
    suggestions: refSuggestions,
    showQuickPicks: true,
  });

  $('#btn-qa-back').addEventListener('click', () => {
    state.activeView = 'table';
    renderAll();
  });

  $('#qa-pole').addEventListener('change', (e) => {
    const ths = getThemesForPole(e.target.value);
    $('#qa-theme').innerHTML = ths
      .map((th) => `<option value="${escapeHtml(th)}">${escapeHtml(th)}</option>`)
      .join('');
  });

  let submitMode = 'view';
  container.querySelectorAll('[data-qa-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      submitMode = btn.dataset.qaMode;
    });
  });

  $('#form-quick-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newTask = {
      id: `task-${Date.now()}`,
      pole: $('#qa-pole').value,
      theme: $('#qa-theme').value,
      title: $('#qa-title').value.trim(),
      responsibles: qaRespPicker.getValue(),
      referent2A: qaRefPicker.getValue(),
      deliverable: $('#qa-deliverable').value.trim(),
      deadline: $('#qa-deadline').value,
      priority: 'Moyenne',
      status: $('#qa-status').value,
      remarks: $('#qa-remarks').value.trim(),
    };

    try {
      await Storage.createTask(newTask, state.role);
      state.tasks.push(newTask);
      state.recentlyAddedIds.unshift(newTask.id);
      if (state.recentlyAddedIds.length > 6) state.recentlyAddedIds.pop();
      showToast(`Tâche « ${newTask.title} » ajoutée`, 'success');

      if (submitMode === 'stay') {
        renderAll();
        setTimeout(() => $('#qa-title')?.focus(), 30);
      } else {
        state.activeView = 'table';
        renderAll();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// ==================== MASTER RENDER ====================
function renderAll() {
  const effRole = getEffectiveRole();

  if (effRole !== 'bureau' && state.activePole === 'bureau') {
    state.activePole = 'all';
    $$('.pole-tab').forEach((t) => {
      const isAll = t.dataset.pole === 'all';
      t.classList.toggle('active', isAll);
      t.setAttribute('aria-selected', isAll ? 'true' : 'false');
    });
  }

  if (
    effRole === 'membre' &&
    (state.activeView === 'table' ||
      state.activeView === 'referents' ||
      state.activeView === 'directory' ||
      state.activeView === 'add')
  ) {
    state.activeView = 'people';
  }
  if (effRole === 'membre') {
    state.showDoneArchive = false;
    state.filters.search = '';
    state.filters.theme = '';
    state.filters.status = '';
    state.filters.priority = '';
  }
  $$('.view-btn').forEach((b) => {
    b.classList.toggle(
      'active',
      !state.showDoneArchive && b.dataset.view === state.activeView
    );
  });
  $$('[data-mobile-view]').forEach((b) => {
    b.classList.toggle(
      'active',
      !state.showDoneArchive && b.dataset.mobileView === state.activeView
    );
  });
  $$('[data-mobile-pole]').forEach((b) => {
    b.classList.toggle('active', b.dataset.mobilePole === state.activePole);
  });
  $('#btn-toggle-done-view').classList.toggle('active', state.showDoneArchive);
  $('#btn-mobile-done-view')?.classList.toggle('active', state.showDoneArchive);

  renderRoleUI();
  if (!state.role) return;

  renderMyTasksButton();
  renderCountdown();
  populateThemeFilter();
  populatePersonFilter();

  const allMatching = getFilteredTasks(true);
  const activeTasks = allMatching.filter((t) => t.status !== 'Terminé');
  const doneTasks = allMatching.filter((t) => t.status === 'Terminé');

  $('#done-archive-count').textContent = doneTasks.length;
  const mobileDoneCount = $('#mobile-done-count');
  if (mobileDoneCount) mobileDoneCount.textContent = doneTasks.length;

  renderPersonBanner(state.showDoneArchive ? doneTasks : activeTasks);
  renderKPIs(allMatching);

  if (state.showDoneArchive) {
    renderDoneArchiveView(doneTasks);
  } else if (state.activeView === 'add') {
    renderQuickAddView();
  } else if (state.activeView === 'directory') {
    renderDirectoryView();
  } else if (state.activeView === 'table') {
    renderTableView(activeTasks);
  } else if (state.activeView === 'kanban') {
    renderKanbanView(activeTasks);
  } else if (state.activeView === 'deadlines') {
    renderDeadlinesView(activeTasks);
  } else if (state.activeView === 'calendar') {
    renderCalendarView(activeTasks);
  } else if (state.activeView === 'gantt') {
    renderGanttView(activeTasks);
  } else if (state.activeView === 'referents') {
    renderReferentsView(activeTasks);
  } else {
    renderPeopleView(activeTasks);
  }

  $('#last-updated').textContent = `Mis à jour à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

// ==================== ACTIONS & MUTATIONS ====================
async function handleQuickStatusChange(taskId, newStatus) {
  try {
    await Storage.updateTask(taskId, { status: newStatus }, state.role);
    const task = state.tasks.find((t) => t.id === taskId);
    if (task) task.status = newStatus;
    renderAll();
    showToast(`Statut mis à jour → ${newStatus}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
    renderAll();
  }
}

async function handleToggleDoneTask(taskId) {
  if (!isBureauView()) {
    showToast('Seul le Bureau peut valider une tâche comme terminée.', 'error');
    return;
  }
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;
  const prevStatus = task.status;
  const nextStatus = prevStatus === 'Terminé' ? 'En cours' : 'Terminé';
  try {
    await Storage.updateTask(taskId, { status: nextStatus }, state.role);
    task.status = nextStatus;
    renderAll();
    showToast(
      nextStatus === 'Terminé'
        ? `✅ « ${task.title} » terminée !`
        : `↩️ « ${task.title} » repassée en cours`,
      'success',
      async () => {
        try {
          await Storage.updateTask(taskId, { status: prevStatus }, state.role);
          task.status = prevStatus;
          renderAll();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    );
  } catch (err) {
    showToast(err.message, 'error');
    renderAll();
  }
}

async function handleDuplicateTask(taskId, openCopyAfter = false) {
  if (!isBureauView()) return;
  const src = state.tasks.find((t) => t.id === taskId);
  if (!src) return;
  const copy = {
    ...src,
    id: `task-${Date.now()}`,
    title: `${src.title} (copie)`,
    status: src.status === 'Terminé' ? 'À commencer' : src.status,
  };
  try {
    await Storage.createTask(copy, state.role);
    state.tasks.push(copy);
    renderAll();
    showToast(`📑 Tâche « ${src.title} » dupliquée`, 'success');
    if (openCopyAfter) {
      openTaskModal(copy.id);
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleQuickDeadlineChange(taskId, newDeadline) {
  try {
    await Storage.updateTask(taskId, { deadline: newDeadline }, state.role);
    const task = state.tasks.find((t) => t.id === taskId);
    if (task) task.deadline = newDeadline;
    renderAll();
    showToast('Deadline mise à jour', 'success');
  } catch (err) {
    showToast(err.message, 'error');
    renderAll();
  }
}

async function handleMemberStatusChange(memberName, newStatus) {
  try {
    const nextStatuses = {
      ...(state.settings.memberStatuses || {}),
      [memberName]: newStatus,
    };
    const nextSettings = {
      ...state.settings,
      memberStatuses: nextStatuses,
    };
    await Storage.saveSettings(nextSettings, state.role);
    state.settings = nextSettings;
    renderAll();
    const meta = MEMBER_STATUS_META[newStatus] || MEMBER_STATUS_META.actif;
    showToast(`${memberName} → ${meta.icon} ${meta.label}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
    renderAll();
  }
}

function openTaskModal(taskId = null, prefillDeadline = '') {
  const isNew = !taskId;
  const defaultPole = state.activePole === 'all' ? 'robot-principal' : state.activePole;
  const task = isNew
    ? {
        id: '',
        pole: defaultPole,
        theme: getThemesForPole(defaultPole)[0],
        title: '',
        responsibles: '',
        referent2A: '',
        deliverable: '',
        startDate: '',
        deadline: prefillDeadline,
        dependsOn: [],
        priority: 'Moyenne',
        status: 'À commencer',
        remarks: '',
      }
    : state.tasks.find((t) => t.id === taskId);

  if (!task) return;

  $('#modal-task-title').textContent = isNew
    ? task.pole === 'bureau'
      ? 'Nouvelle tâche Bureau (privée)'
      : 'Nouvelle tâche CDFR'
    : isBureauView()
      ? 'Modifier la tâche (Bureau)'
      : getEffectiveRole() === 'membre'
        ? 'Mettre à jour la tâche (Membre)'
        : 'Détails de la tâche (Lecture seule)';

  $('#task-id').value = task.id;
  $('#task-pole').value = task.pole;
  populateTaskThemeOptions(task.pole, task.theme);
  $('#task-title').value = task.title;
  $('#task-responsibles').value = task.responsibles;
  $('#task-referent').value = task.referent2A;
  $('#task-deliverable').value = task.deliverable;
  $('#task-start-date').value = task.startDate || '';
  $('#task-deadline').value = task.deadline || '';
  $('#task-status').value = task.status;
  $('#task-remarks').value = task.remarks;

  const isBureau = isBureauView();
  const canEditMemberFields = getEffectiveRole() === 'membre' || isBureau;

  // Rendre le sélecteur de dépendances (éditable Bureau, lecture seule Membre)
  const depsContainer = $('#task-depends-picker');
  const selectedDeps = new Set(Array.isArray(task.dependsOn) ? task.dependsOn : []);
  const otherTasks = state.tasks
    .filter((t) => t.id !== task.id && (isBureau || t.pole !== 'bureau'))
    .sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));

  if (isBureau) {
    depsContainer.innerHTML =
      otherTasks.length === 0
        ? '<span style="font-size:0.8rem;color:var(--text-soft);">Aucune autre tâche disponible.</span>'
        : otherTasks
            .map((ot) => {
              const checked = selectedDeps.has(ot.id) ? 'checked' : '';
              const pole = getPoleInfo(ot.pole);
              return `
                <label class="depends-option">
                  <input type="checkbox" value="${escapeHtml(ot.id)}" ${checked} />
                  <span>${pole.icon} ${escapeHtml(ot.title)}</span>
                  <span class="depends-option-meta">${ot.deadline ? formatDateFr(ot.deadline) : '—'}</span>
                </label>
              `;
            })
            .join('');
  } else {
    const depObjects = Array.from(selectedDeps)
      .map((did) => state.tasks.find((t) => t.id === did))
      .filter(Boolean);
    depsContainer.innerHTML =
      depObjects.length === 0
        ? '<span style="font-size:0.8rem;color:var(--text-soft);">Aucun prérequis défini.</span>'
        : `<div class="depends-readonly-list">
            ${depObjects
              .map((d) => {
                const done = d.status === 'Terminé';
                return `<span class="depends-badge ${done ? 'is-done' : ''}">${done ? '✅' : '⏳'} ${escapeHtml(d.title)}</span>`;
              })
              .join('')}
          </div>`;
  }

  const allKnown = getKnownNames('all');
  const knownRefs = getKnownNames('referent');
  modalRespPicker = createTagPicker($('#modal-resp-picker'), {
    inputId: 'task-responsibles-input',
    placeholder: 'Tapez un prénom + Entrée',
    suggestions: allKnown,
    initialValues: extractNames(task.responsibles),
    disabled: !isBureau,
    onChange: (val) => {
      $('#task-responsibles').value = val;
    },
  });
  modalRefPicker = createTagPicker($('#modal-ref-picker'), {
    inputId: 'task-referent-input',
    placeholder: 'Tapez un référent + Entrée',
    suggestions: Array.from(new Set([...knownRefs, ...allKnown])),
    initialValues: extractNames(task.referent2A),
    disabled: !isBureau,
    onChange: (val) => {
      $('#task-referent').value = val;
    },
  });

  // Champs réservés au Bureau
  [
    '#task-pole',
    '#task-theme',
    '#task-title',
    '#task-deliverable',
    '#task-start-date',
    '#task-deadline',
  ].forEach((sel) => {
    $(sel).disabled = !isBureau;
  });

  // Champs ouverts aux Membres et au Bureau
  $('#task-status').disabled = !canEditMemberFields;
  $('#task-remarks').disabled = !canEditMemberFields;
  const doneOpt = $('#task-status-done-opt');
  if (doneOpt) {
    doneOpt.hidden = !isBureau;
    doneOpt.disabled = !isBureau;
  }

  $('#start-lock-label').classList.toggle('hidden', isBureau);
  $('#deadline-lock-label').classList.toggle('hidden', isBureau);
  $('#depends-lock-label').classList.toggle('hidden', isBureau);
  $('#btn-save-task').classList.toggle('hidden', !canEditMemberFields);
  $('#btn-delete-task').classList.toggle('hidden', isNew || !isBureau);
  $('#btn-duplicate-task').classList.toggle('hidden', isNew || !isBureau);

  openModal('modal-task');
}

function openDayModal(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const fullLabel = dateObj.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const titleCap = fullLabel.charAt(0).toUpperCase() + fullLabel.slice(1);
  $('#modal-day-title').textContent = `📆 ${titleCap}`;

  // Récupérer les événements et tâches filtrées de ce jour
  const dayEvents = state.events.filter((ev) => {
    if (!isBureauView() && (ev.bureauOnly || ev.category === 'bureau')) {
      return false;
    }
    if (state.activePole === 'bureau' && !ev.bureauOnly && ev.category !== 'bureau') {
      return false;
    }
    const end = ev.endDate || ev.startDate;
    return isoDate >= ev.startDate && isoDate <= end;
  });

  const dayTasks = getFilteredTasks(false).filter((t) => t.deadline === isoDate);

  let html = '';

  if (dayEvents.length > 0) {
    html += `
      <div class="day-modal-section">
        <h3 class="day-modal-section-title">🏆 Événements (${dayEvents.length})</h3>
        <div class="day-modal-list">
          ${dayEvents
            .map((ev) => {
              const cat = EVENT_CATEGORIES[ev.category] || EVENT_CATEGORIES.club;
              return `
                <button type="button" class="day-modal-item" data-day-open-event="${ev.id}">
                  <div class="day-modal-item-head">
                    <span class="day-modal-item-title">${cat.icon} ${escapeHtml(ev.title)}</span>
                    <span class="badge prio-moyenne">${escapeHtml(cat.label)}</span>
                  </div>
                  <div class="day-modal-item-meta">
                    <span>📅 ${formatEventDateRange(ev)}${ev.location ? ` · 📍 ${escapeHtml(ev.location)}` : ''}</span>
                  </div>
                  ${ev.description ? `<div class="kanban-card-remark" style="margin-top:0.2rem;">${escapeHtml(ev.description)}</div>` : ''}
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  html += `
    <div class="day-modal-section">
      <h3 class="day-modal-section-title">📌 Tâches à échéance ce jour (${dayTasks.length})</h3>
      ${
        dayTasks.length === 0
          ? `<div style="font-size:0.84rem;color:var(--text-muted);padding:0.4rem 0;">Aucune tâche prévue pour ce jour.</div>`
          : `<div class="day-modal-list">
              ${dayTasks
                .map((t) => {
                  const pole = getPoleInfo(t.pole);
                  return `
                    <button type="button" class="day-modal-item" data-day-open-task="${t.id}">
                      <div class="day-modal-item-head">
                        <span class="badge ${getThemeClass(t.theme)}">${escapeHtml(t.theme)}</span>
                        <span class="badge ${getStatusClass(t.status)}">${escapeHtml(t.status)}</span>
                      </div>
                      <div class="day-modal-item-title">${escapeHtml(t.title)}</div>
                      <div class="day-modal-item-meta">
                        <span class="kanban-card-person">👤 ${escapeHtml(t.responsibles || 'Non assigné')}</span>
                        <span>${pole.icon} ${escapeHtml(pole.shortLabel)}</span>
                      </div>
                      ${t.remarks ? `<div class="kanban-card-remark" style="margin-top:0.2rem;">💬 ${escapeHtml(t.remarks)}</div>` : ''}
                    </button>
                  `;
                })
                .join('')}
            </div>`
      }
    </div>
  `;

  if (isBureauView()) {
    html += `
      <div class="modal-footer modal-footer-between" style="border-top:1px solid var(--border-subtle);padding-top:0.85rem;">
        <button type="button" class="btn btn-ghost btn-sm" id="btn-day-add-event">+ Événement ce jour</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-day-add-task">+ Tâche ce jour</button>
      </div>
    `;
  }

  const body = $('#modal-day-body');
  body.innerHTML = html;

  body.querySelectorAll('[data-day-open-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal('modal-day');
      openTaskModal(btn.dataset.dayOpenTask);
    });
  });

  body.querySelectorAll('[data-day-open-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal('modal-day');
      openEventModal(btn.dataset.dayOpenEvent);
    });
  });

  const addEvBtn = $('#btn-day-add-event');
  if (addEvBtn) {
    addEvBtn.addEventListener('click', () => {
      closeModal('modal-day');
      openEventModal(null, isoDate);
    });
  }

  const addTaskBtn = $('#btn-day-add-task');
  if (addTaskBtn) {
    addTaskBtn.addEventListener('click', () => {
      closeModal('modal-day');
      openTaskModal(null, isoDate);
    });
  }

  openModal('modal-day');
}

function openEventModal(eventId = null, prefillDate = '') {
  const isNew = !eventId;
  const isBureau = isBureauView();
  const defaultCat = state.activePole === 'bureau' ? 'bureau' : 'competition';
  const ev = isNew
    ? {
        id: '',
        title: '',
        startDate: prefillDate || toIsoDate(state.calendarYear, state.calendarMonth, 1),
        endDate: prefillDate || '',
        category: defaultCat,
        location: '',
        description: '',
        bureauOnly: defaultCat === 'bureau',
      }
    : state.events.find((e) => e.id === eventId);

  if (!ev) return;

  $('#modal-event-title').textContent = isNew
    ? 'Nouvel événement'
    : isBureau
      ? "Modifier l'événement (Bureau)"
      : "Détails de l'événement";

  $('#event-id').value = ev.id;
  $('#event-title').value = ev.title;
  $('#event-category').value = ev.category;
  $('#event-location').value = ev.location || '';
  $('#event-start-date').value = ev.startDate || '';
  $('#event-end-date').value = ev.endDate && ev.endDate !== ev.startDate ? ev.endDate : '';
  $('#event-description').value = ev.description || '';
  $('#event-bureau-only').checked = Boolean(ev.bureauOnly || ev.category === 'bureau');

  [
    '#event-title',
    '#event-category',
    '#event-location',
    '#event-start-date',
    '#event-end-date',
    '#event-description',
    '#event-bureau-only',
  ].forEach((sel) => {
    $(sel).disabled = !isBureau;
  });

  $('#event-private-wrap').classList.toggle('hidden', !isBureau);
  $('#btn-save-event').classList.toggle('hidden', !isBureau);
  $('#btn-delete-event').classList.toggle('hidden', isNew || !isBureau);

  openModal('modal-event');
}

// ==================== EXPORT / IMPORT ====================
function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportCsv() {
  const headers = [
    'Pôle',
    'Thème',
    'Tâche / Sous-projet',
    'Responsable(s)',
    'Référent 2A',
    'Objectif / Livrable',
    'Date limite',
    'Statut',
    'Remarques',
  ];
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const rows = state.tasks.map((t) =>
    [
      getPoleInfo(t.pole).shortLabel,
      t.theme,
      t.title,
      t.responsibles,
      t.referent2A,
      t.deliverable,
      t.deadline,
      t.status,
      t.remarks,
    ]
      .map(esc)
      .join(';')
  );
  const csv = '\uFEFF' + [headers.map(esc).join(';'), ...rows].join('\r\n');
  downloadFile('7robot-cdfr-suivi.csv', csv, 'text/csv;charset=utf-8');
  showToast('Export CSV téléchargé (ouvrable dans Excel)', 'success');
}

function exportJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    tasks: state.tasks,
  };
  downloadFile(
    '7robot-cdfr-backup.json',
    JSON.stringify(payload, null, 2),
    'application/json'
  );
  showToast('Sauvegarde JSON téléchargée', 'success');
}

// ==================== THEME ====================
function initTheme() {
  const saved = localStorage.getItem('7robot_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  $('#theme-icon').textContent = saved === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('7robot_theme', next);
  $('#theme-icon').textContent = next === 'dark' ? '☀️' : '🌙';
}

// ==================== EVENT LISTENERS ====================
function bindEvents() {
  // Theme
  $('#btn-theme-toggle').addEventListener('click', toggleTheme);
  $('#btn-gate-theme').addEventListener('click', toggleTheme);

  // Menu hamburger mobile + tiroir + barre de navigation basse
  const mobileBackdrop = $('#mobile-drawer-backdrop');
  const mobileMenuBtn = $('#btn-mobile-menu');
  const openMobileMenu = () => {
    mobileBackdrop.classList.remove('hidden');
    mobileMenuBtn.setAttribute('aria-expanded', 'true');
  };
  const closeMobileMenu = () => {
    mobileBackdrop.classList.add('hidden');
    mobileMenuBtn.setAttribute('aria-expanded', 'false');
  };

  mobileMenuBtn.addEventListener('click', openMobileMenu);
  $('#btn-close-mobile-menu').addEventListener('click', closeMobileMenu);
  mobileBackdrop.addEventListener('click', (e) => {
    if (e.target === mobileBackdrop) closeMobileMenu();
  });

  $$('[data-mobile-pole]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activePole = btn.dataset.mobilePole;
      $$('.pole-tab').forEach((t) => {
        const isMatch = t.dataset.pole === state.activePole;
        t.classList.toggle('active', isMatch);
        t.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      });
      closeMobileMenu();
      renderAll();
    });
  });

  $$('[data-mobile-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.showDoneArchive = false;
      state.activeView = btn.dataset.mobileView;
      closeMobileMenu();
      renderAll();
    });
  });

  $('#btn-mobile-done-view').addEventListener('click', () => {
    state.showDoneArchive = true;
    closeMobileMenu();
    renderAll();
  });

  $('#btn-mobile-new-task').addEventListener('click', () => {
    state.showDoneArchive = false;
    state.activeView = 'add';
    closeMobileMenu();
    renderAll();
    setTimeout(() => $('#qa-title')?.focus(), 30);
  });

  $('#btn-mobile-theme').addEventListener('click', () => {
    toggleTheme();
    closeMobileMenu();
  });

  // Écran de connexion obligatoire (Auth Gate)
  $('#form-gate-auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const role = document.querySelector('input[name="gate-role"]:checked').value;
    const password = $('#gate-password').value;
    const errEl = $('#gate-error');
    const submitBtn = $('#btn-gate-submit');
    errEl.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Connexion...';

    try {
      state.role = await Storage.login(role, password);
      state.previewAsMember = false;
      state.showDoneArchive = false;
      state.activeView = 'people';
      $('#gate-password').value = '';
      await loadProtectedData();
      await startRealtimeSync();
      renderAll();
      showToast(
        role === 'bureau'
          ? 'Connecté en mode Bureau (deadlines déverrouillées)'
          : 'Connecté en mode Membre',
        'success'
      );
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Se connecter';
    }
  });

  // Close modals
  $$('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  $$('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) bg.classList.add('hidden');
    });
  });

  // Menu déroulant du bouton rôle (Bureau / Membre)
  const roleMenu = $('#role-menu');
  const roleTrigger = $('#role-badge');
  const closeRoleMenu = () => {
    roleMenu.classList.add('hidden');
    roleTrigger.setAttribute('aria-expanded', 'false');
  };

  roleTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = roleMenu.classList.toggle('hidden');
    roleTrigger.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#role-dropdown')) {
      closeRoleMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeRoleMenu();
  });

  // Bouton ⭐ Mes tâches (prénom mémorisé sur l'appareil)
  $('#btn-my-tasks').addEventListener('click', () => {
    if (!state.myName) {
      openMyNameModal();
      return;
    }
    const isMe =
      state.filters.person.toLowerCase() === state.myName.toLowerCase();
    state.filters.person = isMe ? '' : state.myName;
    $('#filter-person').value = state.filters.person;
    renderAll();
  });

  $('#btn-change-my-name').addEventListener('click', () => {
    closeRoleMenu();
    openMyNameModal();
  });

  $('#btn-forget-my-name').addEventListener('click', () => {
    if (
      state.myName &&
      state.filters.person.toLowerCase() === state.myName.toLowerCase()
    ) {
      state.filters.person = '';
      $('#filter-person').value = '';
    }
    state.myName = '';
    localStorage.removeItem(MY_NAME_STORAGE_KEY);
    closeModal('modal-my-name');
    renderAll();
    showToast('Prénom mémorisé effacé', 'info');
  });

  // Auth modal
  $('#btn-auth').addEventListener('click', () => {
    closeRoleMenu();
    $('#auth-password').value = '';
    $('#auth-error').classList.add('hidden');
    $('#auth-hint').textContent = Storage.isCloudMode()
      ? 'Connexion sécurisée via Supabase.'
      : 'Mode local : codes configurables dans js/config.js.';
    openModal('modal-auth');
    setTimeout(() => $('#auth-password').focus(), 50);
  });

  $('#form-auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const role = document.querySelector('input[name="auth-role"]:checked').value;
    const password = $('#auth-password').value;
    const errEl = $('#auth-error');
    errEl.classList.add('hidden');

    try {
      state.role = await Storage.login(role, password);
      state.previewAsMember = false;
      state.showDoneArchive = false;
      state.activeView = 'people';
      closeModal('modal-auth');
      await loadProtectedData();
      await startRealtimeSync();
      renderAll();
      showToast(
        role === 'bureau'
          ? 'Connecté en mode Bureau (deadlines déverrouillées)'
          : 'Connecté en mode Membre',
        'success'
      );
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Aperçu membre (Bureau uniquement)
  const togglePreviewMember = () => {
    closeRoleMenu();
    if (state.role !== 'bureau') return;
    state.previewAsMember = !state.previewAsMember;
    if (state.previewAsMember) {
      state.activeView = 'people';
      state.showDoneArchive = false;
    }
    renderAll();
    showToast(
      state.previewAsMember
        ? 'Aperçu Membre activé'
        : 'Retour en mode Bureau',
      'info'
    );
  };
  $('#btn-preview-member').addEventListener('click', togglePreviewMember);
  $('#btn-exit-preview').addEventListener('click', () => {
    if (!state.previewAsMember) return;
    state.previewAsMember = false;
    renderAll();
    showToast('Retour en mode Bureau', 'info');
  });

  $('#btn-logout').addEventListener('click', async () => {
    closeRoleMenu();
    await Storage.unsubscribeRealtime();
    await Storage.logout();
    state.role = null;
    state.previewAsMember = false;
    state.tasks = [];
    state.events = [];
    state.members = [];
    renderAll();
    showToast('Déconnecté', 'info');
  });

  // Pole tabs
  $$('.pole-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.pole-tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      state.activePole = tab.dataset.pole;
      renderAll();
    });
  });

  // View switcher
  $$('.view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.showDoneArchive = false;
      $$('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeView = btn.dataset.view;
      renderAll();
    });
  });

  // Bouton dédié "Tâches terminées" (à part)
  $('#btn-toggle-done-view').addEventListener('click', () => {
    state.showDoneArchive = !state.showDoneArchive;
    renderAll();
  });

  // Filters
  $('#filter-search').addEventListener('input', (e) => {
    state.filters.search = e.target.value;
    renderAll();
  });
  $('#filter-theme').addEventListener('change', (e) => {
    state.filters.theme = e.target.value;
    renderAll();
  });
  $('#filter-status').addEventListener('change', (e) => {
    state.filters.status = e.target.value;
    renderAll();
  });
  $('#filter-person').addEventListener('change', (e) => {
    state.filters.person = e.target.value;
    renderAll();
  });
  $('#btn-reset-filters').addEventListener('click', () => {
    state.filters = {
      search: '',
      theme: '',
      status: '',
      person: '',
    };
    $('#filter-search').value = '';
    $('#filter-theme').value = '';
    $('#filter-status').value = '';
    $('#filter-person').value = '';
    renderAll();
  });

  // Delegated events inside view container
  const viewContainer = $('#view-container');
  viewContainer.addEventListener('change', (e) => {
    if (e.target.matches('[data-inline-status]')) {
      handleQuickStatusChange(e.target.dataset.inlineStatus, e.target.value);
    } else if (e.target.matches('[data-inline-deadline]')) {
      handleQuickDeadlineChange(e.target.dataset.inlineDeadline, e.target.value);
    } else if (e.target.matches('[data-member-status]')) {
      handleMemberStatusChange(e.target.dataset.memberStatus, e.target.value);
    }
  });

  viewContainer.addEventListener('click', (e) => {
    const dupBtn = e.target.closest('[data-duplicate-task]');
    if (dupBtn) {
      e.stopPropagation();
      handleDuplicateTask(dupBtn.dataset.duplicateTask, true);
      return;
    }
    const toggleDoneBtn = e.target.closest('[data-toggle-done]');
    if (toggleDoneBtn) {
      e.stopPropagation();
      handleToggleDoneTask(toggleDoneBtn.dataset.toggleDone);
      return;
    }
    if (e.target.matches('[data-inline-deadline]')) {
      e.stopPropagation();
      if (typeof e.target.showPicker === 'function') {
        try {
          e.target.showPicker();
        } catch {
          // fallback navigateur
        }
      }
      return;
    }
    const calAddEventBtn = e.target.closest('[data-calendar-add-event]');
    if (calAddEventBtn) {
      e.stopPropagation();
      openEventModal(null, calAddEventBtn.dataset.calendarAddEvent);
      return;
    }
    const eventTrigger = e.target.closest('[data-open-event]');
    if (eventTrigger) {
      e.stopPropagation();
      openEventModal(eventTrigger.dataset.openEvent);
      return;
    }
    const toggleRemBtn = e.target.closest('[data-toggle-member-reminder]');
    if (toggleRemBtn) {
      e.stopPropagation();
      const id = toggleRemBtn.dataset.toggleMemberReminder;
      const m = state.members.find((x) => x.id === id);
      if (m) {
        const updated = { ...m, mailReminders: !(m.mailReminders !== false) };
        Storage.updateMember(id, updated, state.role)
          .then(() => {
            m.mailReminders = updated.mailReminders;
            renderAll();
            showToast(
              `Rappels mail ${updated.mailReminders ? 'activés' : 'désactivés'} pour ${m.firstName}`,
              'info'
            );
          })
          .catch((err) => showToast(err.message, 'error'));
      }
      return;
    }
    const recapMailBtn = e.target.closest('[data-recap-member-mail]');
    if (recapMailBtn) {
      e.stopPropagation();
      const id = recapMailBtn.dataset.recapMemberMail;
      const m = state.members.find((x) => x.id === id);
      if (m) {
        recapMailBtn.disabled = true;
        const prevText = recapMailBtn.textContent;
        recapMailBtn.textContent = 'Envoi...';
        Storage.sendMemberRecapEmail(m, state.role)
          .then((res) => {
            showToast(
              `📨 Récapitulatif (${res.count} tâche(s)) envoyé à ${m.email} !`,
              'success'
            );
          })
          .catch((err) => {
            showToast(err.message, 'error');
          })
          .finally(() => {
            recapMailBtn.disabled = false;
            recapMailBtn.textContent = prevText;
          });
      }
      return;
    }
    const memberBtn = e.target.closest('[data-open-member]');
    if (memberBtn) {
      e.stopPropagation();
      openMemberModal(memberBtn.dataset.openMember);
      return;
    }
    const personBtn = e.target.closest('[data-select-person]');
    if (personBtn) {
      e.stopPropagation();
      const name = personBtn.dataset.selectPerson;
      state.filters.person = name;
      $('#filter-person').value = name;
      renderAll();
      return;
    }
    const trigger = e.target.closest('[data-open-task]');
    if (trigger) {
      openTaskModal(trigger.dataset.openTask);
      return;
    }
    const moreBtn = e.target.closest('[data-calendar-more]');
    if (moreBtn) {
      e.stopPropagation();
      openDayModal(moreBtn.dataset.calendarMore);
      return;
    }
    const dayCell = e.target.closest('.calendar-cell[data-calendar-date]');
    if (dayCell) {
      openDayModal(dayCell.dataset.calendarDate);
    }
  });

  // Corbeille flottante drag & drop (Bureau uniquement)
  let draggedTaskForTrash = null;
  const trashZone = $('#trash-dropzone');

  viewContainer.addEventListener('dragstart', (e) => {
    const dragEl = e.target.closest('[data-drag-task]');
    if (!dragEl) return;
    draggedTaskForTrash = dragEl.dataset.dragTask;
    e.dataTransfer.setData('text/plain', draggedTaskForTrash);
    e.dataTransfer.effectAllowed = 'move';
    if (isBureauView()) {
      trashZone.classList.add('is-dragging-active');
    }
  });

  viewContainer.addEventListener('dragend', () => {
    draggedTaskForTrash = null;
    trashZone.classList.remove('is-dragging-active', 'is-drag-over');
  });

  trashZone.addEventListener('dragover', (e) => {
    if (!isBureauView()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    trashZone.classList.add('is-drag-over');
  });

  trashZone.addEventListener('dragleave', () => {
    trashZone.classList.remove('is-drag-over');
  });

  trashZone.addEventListener('drop', async (e) => {
    e.preventDefault();
    trashZone.classList.remove('is-dragging-active', 'is-drag-over');
    if (!isBureauView()) return;
    const rawTrashId =
      draggedTaskForTrash || e.dataTransfer.getData('text/plain') || '';
    const taskId = rawTrashId.startsWith('task:')
      ? rawTrashId.slice(5)
      : rawTrashId.startsWith('event:')
        ? ''
        : rawTrashId;
    draggedTaskForTrash = null;
    if (!taskId) return;

    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (!confirm(`Supprimer définitivement la tâche « ${task.title} » ?`)) {
      return;
    }

    try {
      await Storage.deleteTask(taskId, state.role);
      state.tasks = state.tasks.filter((t) => t.id !== taskId);
      renderAll();
      showToast(`Tâche « ${task.title} » supprimée`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // New task button (Bureau) → ouvre la vue d'ajout rapide
  $('#btn-new-task').addEventListener('click', () => {
    state.showDoneArchive = false;
    state.activeView = 'add';
    renderAll();
    setTimeout(() => $('#qa-title')?.focus(), 30);
  });

  // Mettre à jour les thèmes quand on change de pôle dans la modale
  $('#task-pole').addEventListener('change', (e) => {
    populateTaskThemeOptions(e.target.value);
  });

  // Task form save
  $('#form-task').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#task-id').value;
    const isNew = !id;
    const responsiblesVal = modalRespPicker
      ? modalRespPicker.getValue()
      : $('#task-responsibles').value.trim();
    const referentVal = modalRefPicker
      ? modalRefPicker.getValue()
      : $('#task-referent').value.trim();

    const selectedDependsOn = Array.from(
      document.querySelectorAll('#task-depends-picker input[type="checkbox"]:checked')
    ).map((cb) => cb.value);

    try {
      if (isNew) {
        const newTask = {
          id: `task-${Date.now()}`,
          pole: $('#task-pole').value,
          theme: $('#task-theme').value,
          title: $('#task-title').value.trim(),
          responsibles: responsiblesVal,
          referent2A: referentVal,
          deliverable: $('#task-deliverable').value.trim(),
          startDate: $('#task-start-date').value,
          deadline: $('#task-deadline').value,
          dependsOn: selectedDependsOn,
          priority: 'Moyenne',
          status: $('#task-status').value,
          remarks: $('#task-remarks').value.trim(),
        };
        await Storage.createTask(newTask, state.role);
        state.tasks.push(newTask);
        showToast('Nouvelle tâche créée', 'success');
      } else {
        const patch =
          isBureauView()
            ? {
                pole: $('#task-pole').value,
                theme: $('#task-theme').value,
                title: $('#task-title').value.trim(),
                responsibles: responsiblesVal,
                referent2A: referentVal,
                deliverable: $('#task-deliverable').value.trim(),
                startDate: $('#task-start-date').value,
                deadline: $('#task-deadline').value,
                dependsOn: selectedDependsOn,
                status: $('#task-status').value,
                remarks: $('#task-remarks').value.trim(),
              }
            : {
                status: $('#task-status').value,
                remarks: $('#task-remarks').value.trim(),
              };

        await Storage.updateTask(id, patch, state.role);
        const idx = state.tasks.findIndex((t) => t.id === id);
        if (idx !== -1) state.tasks[idx] = { ...state.tasks[idx], ...patch };
        showToast('Tâche enregistrée', 'success');
      }

      closeModal('modal-task');
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Duplicate task (Bureau)
  $('#btn-duplicate-task').addEventListener('click', async () => {
    const id = $('#task-id').value;
    if (!id) return;
    closeModal('modal-task');
    await handleDuplicateTask(id, true);
  });

  // Delete task (Bureau)
  $('#btn-delete-task').addEventListener('click', async () => {
    const id = $('#task-id').value;
    if (!id) return;
    if (!confirm('Supprimer définitivement cette tâche ?')) return;
    try {
      await Storage.deleteTask(id, state.role);
      state.tasks = state.tasks.filter((t) => t.id !== id);
      closeModal('modal-task');
      renderAll();
      showToast('Tâche supprimée', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Event form save (Bureau)
  $('#event-category').addEventListener('change', (e) => {
    if (e.target.value === 'bureau') {
      $('#event-bureau-only').checked = true;
    }
  });

  $('#form-event').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#event-id').value;
    const isNew = !id;
    const startDate = $('#event-start-date').value;
    const endDateRaw = $('#event-end-date').value;
    const endDate = endDateRaw && endDateRaw >= startDate ? endDateRaw : startDate;
    const category = $('#event-category').value;
    const bureauOnly = $('#event-bureau-only').checked || category === 'bureau';

    const payload = {
      id: isNew ? `ev-${Date.now()}` : id,
      title: $('#event-title').value.trim(),
      startDate,
      endDate,
      category,
      location: $('#event-location').value.trim(),
      description: $('#event-description').value.trim(),
      bureauOnly,
    };

    try {
      if (isNew) {
        await Storage.createEvent(payload, state.role);
        state.events.push(payload);
        showToast('Événement ajouté au calendrier', 'success');
      } else {
        await Storage.updateEvent(id, payload, state.role);
        const idx = state.events.findIndex((ev) => ev.id === id);
        if (idx !== -1) state.events[idx] = payload;
        showToast('Événement mis à jour', 'success');
      }
      closeModal('modal-event');
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('#btn-delete-event').addEventListener('click', async () => {
    const id = $('#event-id').value;
    if (!id) return;
    if (!confirm('Supprimer cet événement du calendrier ?')) return;
    try {
      await Storage.deleteEvent(id, state.role);
      state.events = state.events.filter((ev) => ev.id !== id);
      closeModal('modal-event');
      renderAll();
      showToast('Événement supprimé', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Member directory form save/delete (Bureau)
  $('#form-member').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#member-id').value;
    const isNew = !id;
    const payload = {
      id: isNew ? `mem-${Date.now()}` : id,
      firstName: $('#member-first-name').value.trim(),
      lastName: $('#member-last-name').value.trim(),
      discord: $('#member-discord').value.trim(),
      email: $('#member-email').value.trim(),
      git: $('#member-git').value.trim(),
      mailReminders: $('#member-mail-reminders').checked,
    };
    try {
      if (isNew) {
        await Storage.createMember(payload, state.role);
        state.members.push(payload);
        showToast(`${payload.firstName} ajouté à l'annuaire`, 'success');
      } else {
        await Storage.updateMember(id, payload, state.role);
        const idx = state.members.findIndex((m) => m.id === id);
        if (idx !== -1) state.members[idx] = payload;
        showToast(`Fiche de ${payload.firstName} mise à jour`, 'success');
      }
      closeModal('modal-member');
      renderAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('#btn-delete-member').addEventListener('click', async () => {
    const id = $('#member-id').value;
    if (!id) return;
    if (!confirm("Supprimer ce membre de l'annuaire ?")) return;
    try {
      await Storage.deleteMember(id, state.role);
      state.members = state.members.filter((m) => m.id !== id);
      closeModal('modal-member');
      renderAll();
      showToast("Membre supprimé de l'annuaire", 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Edit CDFR date (Bureau)
  $('#btn-edit-cdfr-date').addEventListener('click', () => {
    $('#input-cdfr-date').value = state.settings.competitionDate || '';
    openModal('modal-cdfr-date');
  });

  $('#form-cdfr-date').addEventListener('submit', async (e) => {
    e.preventDefault();
    const date = $('#input-cdfr-date').value;
    try {
      const nextSettings = { ...state.settings, competitionDate: date };
      await Storage.saveSettings(nextSettings, state.role);
      state.settings = nextSettings;
      closeModal('modal-cdfr-date');
      renderCountdown();
      showToast('Date de la CDFR mise à jour', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Export / Import / Reset
  $('#btn-export-csv').addEventListener('click', exportCsv);
  $('#btn-export-json').addEventListener('click', exportJson);

  $('#input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const tasks = Array.isArray(parsed) ? parsed : parsed.tasks;
      if (!Array.isArray(tasks)) throw new Error('Format JSON invalide.');
      await Storage.replaceAllTasks(tasks, state.role);
      state.tasks = tasks;
      if (parsed.settings) {
        const mergedSettings = {
          competitionDate:
            parsed.settings.competitionDate || state.settings.competitionDate,
          memberStatuses: parsed.settings.memberStatuses || {},
        };
        await Storage.saveSettings(mergedSettings, state.role);
        state.settings = mergedSettings;
      }
      renderAll();
      showToast(`${tasks.length} tâches importées avec succès`, 'success');
    } catch (err) {
      showToast(`Erreur d'import : ${err.message}`, 'error');
    } finally {
      e.target.value = '';
    }
  });
}

// ==================== BOOTSTRAP & REALTIME ====================
let realtimeDebounceTimer = null;

async function startRealtimeSync() {
  if (!state.role) return;
  await Storage.subscribeRealtime(state.role, () => {
    clearTimeout(realtimeDebounceTimer);
    realtimeDebounceTimer = setTimeout(async () => {
      if (!state.role) return;
      try {
        await loadProtectedData();
        // Ne pas écraser le formulaire si le Bureau est en train de créer une tâche
        if (state.activeView !== 'add') {
          renderAll();
        }
      } catch {
        // ignore erreur réseau passagère
      }
    }, 250);
  });
}

async function loadProtectedData() {
  const [settings, tasks, events, members] = await Promise.all([
    Storage.loadSettings(),
    Storage.loadTasks(),
    Storage.loadEvents(),
    Storage.loadMembers(state.role),
  ]);
  state.settings = settings;
  state.tasks = tasks;
  state.events = events;
  state.members = members;
}

// ==================== PWA INSTALLATION ====================
let deferredInstallPrompt = null;

function initPwa() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // ignore en environnement non supporté
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = $('#btn-install-pwa');
    if (btn) btn.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    const btn = $('#btn-install-pwa');
    if (btn) btn.classList.add('hidden');
    showToast('Appli 7robot installée sur votre appareil !', 'success');
  });

  const installBtn = $('#btn-install-pwa');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      $('#role-menu')?.classList.add('hidden');
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installBtn.classList.add('hidden');
    });
  }
}

async function init() {
  initTheme();
  initPwa();
  $('#season-badge').textContent = `CDFR ${APP_CONFIG.season}`;
  bindEvents();

  try {
    state.role = await Storage.getSessionRole();
    if (state.role) {
      await loadProtectedData();
      await startRealtimeSync();
    }
    renderAll();
  } catch (err) {
    state.role = null;
    state.tasks = [];
    renderAll();
    showToast(`Erreur de chargement : ${err.message}`, 'error');
  }
}

init();
