// YouSound — popup.js  v2
// Full popup: toggle, media player controls, stats, sleep timer, language, export.
'use strict';

// ===== 47 Supported Languages =====
const SUPPORTED_LANGS = [
  { code:'ar',    name:'العربية',                dir:'rtl' },
  { code:'en',    name:'English',                dir:'ltr' },
  { code:'de',    name:'Deutsch',                dir:'ltr' },
  { code:'fr',    name:'Français',               dir:'ltr' },
  { code:'es',    name:'Español',                dir:'ltr' },
  { code:'it',    name:'Italiano',               dir:'ltr' },
  { code:'pt_BR', name:'Português',              dir:'ltr' },
  { code:'ru',    name:'Русский',                dir:'ltr' },
  { code:'ja',    name:'日本語',                  dir:'ltr' },
  { code:'ko',    name:'한국어',                  dir:'ltr' },
  { code:'zh_CN', name:'中文（简体）',             dir:'ltr' },
  { code:'zh_TW', name:'中文（繁體）',             dir:'ltr' },
  { code:'hi',    name:'हिन्दी',                 dir:'ltr' },
  { code:'tr',    name:'Türkçe',                 dir:'ltr' },
  { code:'he',    name:'עברית',                  dir:'rtl' },
  { code:'nl',    name:'Nederlands',             dir:'ltr' },
  { code:'pl',    name:'Polski',                 dir:'ltr' },
  { code:'sv',    name:'Svenska',                dir:'ltr' },
  { code:'no',    name:'Norsk',                  dir:'ltr' },
  { code:'da',    name:'Dansk',                  dir:'ltr' },
  { code:'fi',    name:'Suomi',                  dir:'ltr' },
  { code:'cs',    name:'Čeština',                dir:'ltr' },
  { code:'sk',    name:'Slovenčina',             dir:'ltr' },
  { code:'sl',    name:'Slovenščina',            dir:'ltr' },
  { code:'hu',    name:'Magyar',                 dir:'ltr' },
  { code:'ro',    name:'Română',                 dir:'ltr' },
  { code:'bg',    name:'Български',              dir:'ltr' },
  { code:'uk',    name:'Українська',             dir:'ltr' },
  { code:'el',    name:'Ελληνικά',               dir:'ltr' },
  { code:'hr',    name:'Hrvatski',               dir:'ltr' },
  { code:'sr',    name:'Srpski',                 dir:'ltr' },
  { code:'lt',    name:'Lietuvių',               dir:'ltr' },
  { code:'lv',    name:'Latviešu',               dir:'ltr' },
  { code:'et',    name:'Eesti',                  dir:'ltr' },
  { code:'ca',    name:'Català',                 dir:'ltr' },
  { code:'id',    name:'Indonesia',              dir:'ltr' },
  { code:'ms',    name:'Melayu',                 dir:'ltr' },
  { code:'vi',    name:'Tiếng Việt',             dir:'ltr' },
  { code:'fil',   name:'Filipino',               dir:'ltr' },
  { code:'th',    name:'ไทย',                    dir:'ltr' },
  { code:'bn',    name:'বাংলা',                  dir:'ltr' },
  { code:'mr',    name:'मराठी',                  dir:'ltr' },
  { code:'gu',    name:'ગુજરાતી',                dir:'ltr' },
  { code:'ta',    name:'தமிழ்',                  dir:'ltr' },
  { code:'te',    name:'తెలుగు',                 dir:'ltr' },
  { code:'kn',    name:'ಕನ್ನಡ',                  dir:'ltr' },
  { code:'ml',    name:'മലയാളം',                 dir:'ltr' },
];

const LOCALE_MAP = {
  'en':'en','en-US':'en','en-AU':'en','en-CA':'en','en-GB':'en','en-NZ':'en',
  'es':'es','es-ES':'es','es-419':'es','es-MX':'es','es-AR':'es',
  'pt':'pt_BR','pt-BR':'pt_BR','pt-PT':'pt_BR',
  'zh':'zh_CN','zh-CN':'zh_CN','zh-Hans':'zh_CN',
  'zh-TW':'zh_TW','zh-Hant':'zh_TW','zh-HK':'zh_TW',
  'ar':'ar','de':'de','fr':'fr','it':'it','ja':'ja','ko':'ko','ru':'ru','hi':'hi',
  'tr':'tr','he':'he','nl':'nl','pl':'pl','uk':'uk','bg':'bg','cs':'cs','da':'da',
  'el':'el','et':'et','fi':'fi','hr':'hr','hu':'hu','id':'id','lt':'lt','lv':'lv',
  'ms':'ms','no':'no','ro':'ro','sk':'sk','sl':'sl','sr':'sr','sv':'sv','vi':'vi',
  'ca':'ca','fil':'fil','mr':'mr','bn':'bn','gu':'gu','ta':'ta','te':'te','kn':'kn',
  'ml':'ml','th':'th'
};

// ===== State =====
let currentLang = 'en';
let msgs = {};
let audioModeActive = false;
let currentTab = null;
let currentStatPeriod = 'month';
let sleepTimerInterval = null;
let langPanelOpen = false;
let playerPollInterval = null;
let isSeeking = false;
let isMuted = false;
let lastVolume = 100;
let mediaState = null;

// ===== Helpers =====
const $ = id => document.getElementById(id);
const t = k => (msgs && msgs[k] !== undefined && msgs[k] !== k) ? msgs[k] : null;

function mapLocale(lang) {
  if (!lang) return 'en';
  if (LOCALE_MAP[lang]) return LOCALE_MAP[lang];
  const base = lang.split('-')[0].split('_')[0];
  return LOCALE_MAP[base] || 'en';
}

function formatTime(sec) {
  if (!sec || isNaN(sec) || sec < 0) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function formatMB(mb) {
  if (!mb || isNaN(mb)) return '0 MB';
  if (mb >= 1024) return (mb / 1024).toFixed(1) + ' GB';
  return mb.toFixed(0) + ' MB';
}

function formatTimeStat(sec) {
  if (!sec || isNaN(sec)) return '0m';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// ===== Language =====
async function loadMessages(locale) {
  try {
    const url = chrome.runtime.getURL(`_locales/${locale}/messages.json`);
    const res = await fetch(url);
    if (!res.ok) throw new Error();
    const data = await res.json();
    msgs = {};
    for (const [k, v] of Object.entries(data)) msgs[k] = v.message;
    currentLang = locale;
  } catch {
    if (locale !== 'en') await loadMessages('en');
  }
}

async function detectLanguage() {
  const stored = await chrome.storage.sync.get(['language']).catch(() => ({}));
  if (stored.language) { await loadMessages(stored.language); return stored.language; }
  const uiLang = chrome.i18n?.getUILanguage?.() || navigator.language || 'en';
  const locale = mapLocale(uiLang);
  await loadMessages(locale);
  return locale;
}

function applyLanguage() {
  document.documentElement.lang = currentLang;
  document.documentElement.dir = ['ar','he'].includes(currentLang.split('_')[0]) ? 'rtl' : 'ltr';
  const langObj = SUPPORTED_LANGS.find(l => l.code === currentLang);
  const label = $('ys-lang-label');
  if (label) label.textContent = langObj ? langObj.code.toUpperCase().slice(0,2) : 'EN';
  
  // Dynamic translations mapping
  const isAr = (currentLang === 'ar');
  
  setText('ys-toggle-title', t('activeTitle') || (isAr ? 'وضع الصوت فقط' : 'YouSound Active'));
  setText('ys-toggle-sub',   t('appDesc') || (isAr ? 'وفّر الإنترنت، استمع بالصوت' : 'Pure Audio. Zero Waste.'));
  setText('ys-no-video-text', t('noVideo') || (isAr ? 'لم يتم تشغيل أي فيديو' : 'No Video Playing'));
  setText('ys-no-video-desc', isAr ? 'يرجى الانتقال إلى يوتيوب وتفعيل وضع الصوت' : 'Please open YouTube and activate audio mode');
  setText('ys-lbl-open-youtube', isAr ? 'الانتقال إلى يوتيوب' : 'Open YouTube');
  
  setText('ys-lbl-stats',    isAr ? 'الإحصائيات' : (t('statistics') || 'Statistics'));
  setText('ys-tab-month',    t('thisMonth') || (isAr ? 'هذا الشهر' : 'This Month'));
  setText('ys-tab-all',      t('allTime') || (isAr ? 'كل الوقت' : 'All Time'));
  setText('ys-lbl-used',     t('usedData') || (isAr ? 'البيانات المستخدمة' : 'Data Used'));
  setText('ys-lbl-listened', t('listenedTime') || (isAr ? 'وقت الاستماع' : 'Listened'));
  setText('ys-lbl-saved',    t('savedData') || (isAr ? 'التوفير (مقارنة بـ 720p)' : 'Saved vs 720p'));
  setText('ys-lbl-saving',   t('savingPercent') || (isAr ? 'نسبة التوفير' : 'Saving'));
  
  setText('ys-lbl-sleep',    t('sleepTimer') || (isAr ? 'مؤقت النوم' : 'Sleep Timer'));
  setText('ys-sleep-off',    t('sleepTimerOff') || (isAr ? 'إيقاف' : 'Off'));
  setText('ys-lbl-quality',  t('restoreQualityLabel') || (isAr ? 'جودة الفيديو عند إيقاف الإضافة:' : 'Quality after turning off:'));
  
  const optPreserve = $('ys-opt-preserve');
  if (optPreserve) {
    optPreserve.textContent = t('keepCurrentQuality') || (isAr ? 'المحافظة على الجودة الحالية' : 'Keep current quality');
  }
  
  const optAuto = document.querySelector('#ys-quality option[value="auto"]');
  if (optAuto) {
    optAuto.textContent = t('qualityAuto') || (isAr ? 'تلقائي' : 'Auto');
  }
  
  setText('ys-export-btn', t('exportStats') || (isAr ? 'تصدير الإحصائيات' : 'Export Stats'));

  // Footer — developer credit localized per language, name always in Latin script
  const devLabel = $('ys-dev-label');
  if (devLabel) {
    const devText = t('developedBy') || 'Developed by: Basem Meshali';
    devLabel.innerHTML = devText.replace('Basem Meshali', '<strong class="ys-dev-name">Basem Meshali</strong>');
  }
  setText('ys-support-btn',  t('supportBtn')  || (isAr ? '☕ دعم الإضافة' : '☕ Support Extension'));
  setText('ys-sponsor-btn',  t('sponsorBtn')  || (isAr ? 'بدعم من الصقر للتسويق الرقمي والبرمجيات' : 'Supported by Saqqr Digital Marketing & Software'));
}

function setText(id, txt) {
  const el = $(id);
  if (el && txt) el.textContent = txt;
}

// ===== Lang Panel =====
function buildLangList(filter = '') {
  const list = $('ys-lang-list');
  if (!list) return;
  list.innerHTML = '';
  SUPPORTED_LANGS
    .filter(l => !filter || l.name.toLowerCase().includes(filter.toLowerCase()) || l.code.toLowerCase().includes(filter.toLowerCase()))
    .forEach(lang => {
      const btn = document.createElement('button');
      btn.className = 'ys-lang-item' + (lang.code === currentLang ? ' active' : '');
      btn.textContent = lang.name;
      btn.addEventListener('click', () => selectLanguage(lang.code));
      list.appendChild(btn);
    });
}

async function selectLanguage(code) {
  await loadMessages(code);
  await chrome.storage.sync.set({ language: code });
  applyLanguage();
  buildLangList();
  closeLangPanel();
  refreshStats();
  if (currentTab?.id) chrome.tabs.sendMessage(currentTab.id, { action: 'updateOverlay' }).catch(() => {});
}

function openLangPanel() {
  langPanelOpen = true;
  $('ys-lang-panel')?.classList.add('open');
  $('ys-lang-panel')?.removeAttribute('aria-hidden');
  $('ys-lang-search')?.focus();
  buildLangList();
}

function closeLangPanel() {
  langPanelOpen = false;
  $('ys-lang-panel')?.classList.remove('open');
  $('ys-lang-panel')?.setAttribute('aria-hidden', 'true');
}

// ===== Toggle mode =====
async function setMode(active) {
  audioModeActive = active;
  await chrome.storage.sync.set({ audioMode: active });
  updateToggleUI();
  if (currentTab?.id) {
    chrome.tabs.sendMessage(currentTab.id, { action: active ? 'enable' : 'disable' })
      .then(() => {
        chrome.tabs.reload(currentTab.id);
      })
      .catch(() => {
        chrome.tabs.reload(currentTab.id);
      });
  }
  if (active) {
    startPlayerPoll();
  } else {
    stopPlayerPoll();
    hidePlayerCard();
  }
}

function updateToggleUI() {
  const toggle = $('ys-toggle');
  const dot    = $('ys-status-dot');
  if (toggle) toggle.checked = audioModeActive;
  if (dot) dot.classList.toggle('active', audioModeActive);
}

// ===== Player Card =====
function showPlayerCard() { const c = $('ys-player-card'); if (c) c.style.display = 'block'; }
function hidePlayerCard() { const c = $('ys-player-card'); if (c) c.style.display = 'none'; }

function startPlayerPoll() {
  stopPlayerPoll();
  pollPlayer(); // immediate
  playerPollInterval = setInterval(pollPlayer, 1000);
}

function stopPlayerPoll() {
  if (playerPollInterval) { clearInterval(playerPollInterval); playerPollInterval = null; }
}

async function pollPlayer() {
  if (!currentTab?.id) return;
  try {
    const state = await chrome.tabs.sendMessage(currentTab.id, { action: 'getMediaState' });
    if (state && state.ok) {
      mediaState = state;
      updatePlayerUI(state);
    }
  } catch {
    // content script not ready
  }
}

function updatePlayerUI(state) {
  if (!state) return;

  showPlayerCard();

  // Title + channel
  const titleEl = $('ys-player-title');
  const channelEl = $('ys-player-channel');
  if (titleEl && state.title) titleEl.textContent = state.title;
  if (channelEl && state.channel) channelEl.textContent = state.channel;

  // Thumbnail
  const thumb = $('ys-player-thumb');
  if (thumb && state.videoId && thumb.dataset.vid !== state.videoId) {
    thumb.src = `https://i.ytimg.com/vi/${state.videoId}/hqdefault.jpg`;
    thumb.dataset.vid = state.videoId;
  }

  // Seek bar (don't update while user is dragging)
  if (!isSeeking) {
    const seek = $('ys-seek');
    if (seek && state.duration > 0) {
      const pct = (state.currentTime / state.duration) * 100;
      seek.value = pct;
    }
  }

  // Times
  setText('ys-current-time', formatTime(state.currentTime));
  setText('ys-duration', formatTime(state.duration));

  // Play/Pause icon
  const iconPlay  = $('ys-icon-play');
  const iconPause = $('ys-icon-pause');
  if (iconPlay && iconPause) {
    iconPlay.style.display  = state.paused ? 'block' : 'none';
    iconPause.style.display = state.paused ? 'none'  : 'block';
  }

  // Volume
  if (!isMuted) {
    const volSlider = $('ys-vol-slider');
    const volPct    = $('ys-vol-pct');
    const vol = Math.round((state.volume || 0) * 100);
    if (volSlider) volSlider.value = vol;
    if (volPct)    volPct.textContent = vol + '%';
    updateVolIcon(state.volume || 0);
  }

  // Speed
  const speedSel = $('ys-speed');
  if (speedSel && state.playbackRate) {
    speedSel.value = String(state.playbackRate);
  }

  // Saving badge is updated dynamically in refreshStats() from real data
}

function updateVolIcon(vol) {
  const icon = $('ys-vol-icon');
  if (!icon) return;
  if (vol === 0) {
    icon.innerHTML = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>`;
  } else if (vol < 0.5) {
    icon.innerHTML = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>`;
  } else {
    icon.innerHTML = `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>`;
  }
}

// ===== Send media commands to content.js =====
function sendMediaCmd(action, extra = {}) {
  if (!currentTab?.id) return;
  chrome.tabs.sendMessage(currentTab.id, { action, ...extra }).catch(() => {});
}

// ===== Stats =====
async function refreshStats(period) {
  if (period) currentStatPeriod = period;
  const data = await chrome.storage.sync.get(['stats']).catch(() => ({}));
  const stats = data.stats || { thisMonth: {}, allTime: {} };
  const s = currentStatPeriod === 'month' ? (stats.thisMonth || {}) : (stats.allTime || {});

  setText('ys-stat-used',     formatMB(s.usedMB || 0));
  setText('ys-stat-saved',    formatMB(s.savedMB || 0));
  setText('ys-stat-listened', formatTimeStat(s.listenedSec || 0));

  const total = (s.usedMB || 0) + (s.savedMB || 0);
  // Default 96% = (0.3000 / 0.3125) × 100 when no data yet, matching our bandwidth constants
  const pct = total > 0 ? Math.round((s.savedMB || 0) / total * 100) : 96;
  setText('ys-stat-saving', pct + '%');
}

// ===== Sleep Timer =====
function setSleepTimer(minutes) {
  document.querySelectorAll('.ys-sleep-chip').forEach(b => b.classList.remove('active'));
  if (minutes <= 0) {
    $('ys-sleep-off')?.classList.add('active');
    chrome.runtime.sendMessage({ action: 'cancelSleepTimer' }).catch(() => {});
    clearInterval(sleepTimerInterval);
    sleepTimerInterval = null;
    const s = $('ys-sleep-status');
    if (s) s.style.display = 'none';
    return;
  }
  document.querySelector(`.ys-sleep-chip[data-min="${minutes}"]`)?.classList.add('active');
  if (currentTab?.id) {
    chrome.runtime.sendMessage({ action: 'setSleepTimer', minutes, tabId: currentTab.id })
      .then(res => { if (res?.endTime) startSleepCountdown(res.endTime); })
      .catch(() => {});
  }
}

function startSleepCountdown(endTime) {
  clearInterval(sleepTimerInterval);
  const statusEl = $('ys-sleep-status');
  sleepTimerInterval = setInterval(() => {
    const rem = endTime - Date.now();
    if (rem <= 0) {
      clearInterval(sleepTimerInterval);
      if (statusEl) statusEl.style.display = 'none';
      document.querySelectorAll('.ys-sleep-chip').forEach(b => b.classList.remove('active'));
      $('ys-sleep-off')?.classList.add('active');
      return;
    }
    const min = Math.floor(rem / 60000);
    const sec = Math.floor((rem % 60000) / 1000);
    if (statusEl) {
      statusEl.textContent = `${t('sleepTimerActive') || 'مؤقت نشط:'} ${min}:${String(sec).padStart(2,'0')}`;
      statusEl.style.display = 'block';
    }
  }, 1000);
}

// ===== Export =====
async function exportStats() {
  const data = await chrome.storage.sync.get(['stats']).catch(() => ({}));
  const stats = data.stats || { thisMonth: {}, allTime: {} };
  const lines = [
    '=== YouSound Stats ===', `Date: ${new Date().toLocaleString()}`, '',
    `-- ${t('thisMonth') || 'This Month'} --`,
    `${t('usedData') || 'Data Used'}: ${formatMB(stats.thisMonth?.usedMB || 0)}`,
    `${t('savedData') || 'Saved'}: ${formatMB(stats.thisMonth?.savedMB || 0)}`,
    `${t('listenedTime') || 'Listened'}: ${formatTimeStat(stats.thisMonth?.listenedSec || 0)}`,
    '', `-- ${t('allTime') || 'All Time'} --`,
    `${t('usedData') || 'Data Used'}: ${formatMB(stats.allTime?.usedMB || 0)}`,
    `${t('savedData') || 'Saved'}: ${formatMB(stats.allTime?.savedMB || 0)}`,
    `${t('listenedTime') || 'Listened'}: ${formatTimeStat(stats.allTime?.listenedSec || 0)}`
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `yousound-stats-${Date.now()}.txt`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ===== Bind Events =====
function bindEvents() {
  // Toggle
  $('ys-toggle')?.addEventListener('change', e => setMode(e.target.checked));

  // Open YouTube button
  $('ys-open-youtube-btn')?.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://www.youtube.com' });
  });

  // Stats tabs
  document.querySelectorAll('.ys-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ys-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      refreshStats(btn.dataset.tab);
    });
  });

  // Sleep chips
  document.querySelectorAll('.ys-sleep-chip').forEach(btn => {
    btn.addEventListener('click', () => setSleepTimer(parseInt(btn.dataset.min)));
  });

  // Lang btn
  $('ys-lang-btn')?.addEventListener('click', e => {
    e.stopPropagation();
    langPanelOpen ? closeLangPanel() : openLangPanel();
  });

  $('ys-lang-search')?.addEventListener('input', e => buildLangList(e.target.value));

  document.addEventListener('click', e => {
    if (langPanelOpen && !e.target.closest('#ys-lang-panel') && !e.target.closest('#ys-lang-btn')) closeLangPanel();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && langPanelOpen) closeLangPanel();
  });

  // Quality select
  $('ys-quality')?.addEventListener('change', e => {
    const quality = e.target.value;
    chrome.storage.sync.set({ restoreQuality: quality });
    if (currentTab?.id) {
      chrome.tabs.sendMessage(currentTab.id, { action: 'updateRestoreQuality', quality }).catch(() => {});
    }
  });

  // Export
  $('ys-export-btn')?.addEventListener('click', exportStats);

  // ===== PLAYER CONTROLS =====

  // Play / Pause
  $('ys-play-pause')?.addEventListener('click', () => {
    sendMediaCmd('playPause');
    // Optimistic toggle
    if (mediaState) {
      mediaState.paused = !mediaState.paused;
      updatePlayerUI(mediaState);
    }
  });

  // Seek backward 10s
  $('ys-seek-back')?.addEventListener('click', () => {
    sendMediaCmd('seekBy', { seconds: -10 });
    if (mediaState) {
      mediaState.currentTime = Math.max(0, (mediaState.currentTime || 0) - 10);
      updatePlayerUI(mediaState);
    }
  });

  // Seek forward 10s
  $('ys-seek-fwd')?.addEventListener('click', () => {
    sendMediaCmd('seekBy', { seconds: 10 });
    if (mediaState) {
      mediaState.currentTime = Math.min(mediaState.duration || 0, (mediaState.currentTime || 0) + 10);
      updatePlayerUI(mediaState);
    }
  });

  // Seek bar
  const seekBar = $('ys-seek');
  seekBar?.addEventListener('mousedown',  () => { isSeeking = true; });
  seekBar?.addEventListener('touchstart', () => { isSeeking = true; });
  seekBar?.addEventListener('input', () => {
    if (mediaState?.duration) {
      const t = (parseFloat(seekBar.value) / 100) * mediaState.duration;
      setText('ys-current-time', formatTime(t));
    }
  });
  seekBar?.addEventListener('change', () => {
    isSeeking = false;
    if (mediaState?.duration) {
      const t = (parseFloat(seekBar.value) / 100) * mediaState.duration;
      sendMediaCmd('seekTo', { time: t });
    }
  });

  // Volume slider
  $('ys-vol-slider')?.addEventListener('input', e => {
    const vol = parseInt(e.target.value) / 100;
    sendMediaCmd('setVolume', { volume: vol });
    setText('ys-vol-pct', Math.round(vol * 100) + '%');
    updateVolIcon(vol);
    if (vol > 0) { lastVolume = vol; isMuted = false; }
    else { isMuted = true; }
  });

  // Mute button
  $('ys-mute-btn')?.addEventListener('click', () => {
    const slider = $('ys-vol-slider');
    if (!slider) return;
    if (isMuted || parseInt(slider.value) === 0) {
      isMuted = false;
      const restoreVol = lastVolume || 0.8;
      slider.value = Math.round(restoreVol * 100);
      setText('ys-vol-pct', Math.round(restoreVol * 100) + '%');
      sendMediaCmd('setVolume', { volume: restoreVol });
      updateVolIcon(restoreVol);
    } else {
      lastVolume = parseInt(slider.value) / 100;
      isMuted = true;
      slider.value = 0;
      setText('ys-vol-pct', '0%');
      sendMediaCmd('setVolume', { volume: 0 });
      updateVolIcon(0);
    }
  });

  // Speed
  $('ys-speed')?.addEventListener('change', e => {
    const rate = parseFloat(e.target.value);
    sendMediaCmd('setPlaybackRate', { rate });
  });
}

// ===== Target Tab Discovery (Crucial Fix) =====
async function findTargetTab() {
  // 1. Check Active Tab First
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => [null]);
  if (activeTab && activeTab.url && (activeTab.url.includes('youtube.com/watch') || activeTab.url.includes('music.youtube.com'))) {
    return activeTab;
  }

  // 2. Search for background YouTube tabs
  const tabs = await chrome.tabs.query({ url: "*://*.youtube.com/watch*" }).catch(() => []);
  const musicTabs = await chrome.tabs.query({ url: "*://music.youtube.com/*" }).catch(() => []);
  const allTabs = [...tabs, ...musicTabs];

  if (allTabs.length === 0) return null;

  // 3. Sort tabs: Audible tabs first
  allTabs.sort((a, b) => {
    if (a.audible && !b.audible) return -1;
    if (!a.audible && b.audible) return 1;
    return 0;
  });

  return allTabs[0];
}

// ===== Init =====
async function init() {
  await detectLanguage();

  // Find target YouTube tab (active or background)
  currentTab = await findTargetTab();

  const isYT = !!currentTab;

  // Show/hide no-video
  const noVideoEl = $('ys-no-video');
  if (noVideoEl) noVideoEl.style.display = isYT ? 'none' : 'flex';

  // Load saved state
  const stored = await chrome.storage.sync.get(['audioMode', 'restoreQuality']).catch(() => ({}));
  audioModeActive = stored.audioMode || false;

  const qualSel = $('ys-quality');
  if (qualSel) {
    qualSel.value = stored.restoreQuality || 'preserve';
  }

  applyLanguage();
  refreshStats('month');
  updateToggleUI();
  bindEvents();

  if (isYT) {
    // Ask content.js to flush pending stats NOW so popup sees fresh numbers immediately
    if (currentTab?.id) {
      chrome.tabs.sendMessage(currentTab.id, { action: 'flushStats' }).catch(() => {});
    }
    if (audioModeActive) {
      startPlayerPoll();
    }
  }

  // Check sleep timer
  chrome.runtime.sendMessage({ action: 'getSleepTimer', tabId: currentTab?.id })
    .then(res => {
      if (res?.active && res.endTime) {
        const min = Math.ceil(res.remaining / 60000);
        document.querySelector(`.ys-sleep-chip[data-min="${min}"]`)?.classList.add('active');
        $('ys-sleep-off')?.classList.remove('active');
        startSleepCountdown(res.endTime);
      } else {
        $('ys-sleep-off')?.classList.add('active');
      }
    })
    .catch(() => {});
}

document.addEventListener('DOMContentLoaded', init);

// Auto-refresh stats display whenever background.js writes new sync data
// This keeps the popup live without any polling interval.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.stats) {
    refreshStats();
  }
});
