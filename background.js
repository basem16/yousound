// YouSound — background.js
// MV3 Service Worker: badge management, sleep timer, keyboard shortcut, tab tracking.

'use strict';

// ===== State =====
const tabState = new Map(); // tabId → { audioMode: bool, sleepTimerEnd: number|null }
const badgeIntervals = new Map(); // tabId → intervalId
const badgeFrames = [' ▂ ', ' ▂▄', '▂▄▆', '▄▆█', '▆█▅', '█▅▃', '▅▃ ', '▃  '];

// ===== Badge helpers =====
function setBadge(tabId, active) {
  if (active) {
    if (badgeIntervals.has(tabId)) return; // already animating
    
    let frameIdx = 0;
    const intervalId = setInterval(() => {
      chrome.action.setBadgeText({ text: badgeFrames[frameIdx], tabId }).catch(() => {
        clearInterval(intervalId);
        badgeIntervals.delete(tabId);
      });
      chrome.action.setBadgeBackgroundColor({ color: '#6C3AE8', tabId }).catch(() => {});
      chrome.action.setBadgeTextColor({ color: '#FFFFFF', tabId }).catch(() => {});
      frameIdx = (frameIdx + 1) % badgeFrames.length;
    }, 250);
    
    badgeIntervals.set(tabId, intervalId);
  } else {
    if (badgeIntervals.has(tabId)) {
      clearInterval(badgeIntervals.get(tabId));
      badgeIntervals.delete(tabId);
    }
    chrome.action.setBadgeText({ text: '', tabId }).catch(() => {});
  }
}

// ===== Installation / startup =====
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    audioMode: false,
    language: '',          // '' = auto-detect
    restoreQuality: 'preserve',
    appearance: { type: 'color', preset: 'purple', customColor: '#6C3AE8', imageUrl: '' },
    stats: { thisMonth: { usedMB: 0, savedMB: 0, listenedSec: 0, activeSec: 0 }, allTime: { usedMB: 0, savedMB: 0, listenedSec: 0, activeSec: 0 } },
    statsMonth: new Date().getMonth()
  });
  console.log('[YouSound] Extension installed.');
});

// ===== Keyboard shortcut =====
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-audio-mode') return;
  if (!tab?.id) return;

  const state = await getTabState(tab.id);
  const newMode = !state.audioMode;

  await setTabMode(tab.id, newMode);
  chrome.tabs.sendMessage(tab.id, { action: newMode ? 'enable' : 'disable' }).catch(() => {});
});

// ===== Messages from content.js / popup.js =====
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id || msg.tabId;

  switch (msg.action) {
    // ---- Mode toggle ----
    case 'setMode': {
      const { active } = msg;
      setTabMode(tabId, active).then(() => sendResponse({ ok: true }));
      return true;
    }

    // ---- Badge update ----
    case 'updateBadge': {
      setBadge(tabId, msg.active);
      sendResponse({ ok: true });
      break;
    }

    // ---- Sleep timer ----
    case 'setSleepTimer': {
      const { minutes } = msg;
      if (minutes <= 0) {
        clearSleepTimer(tabId);
        sendResponse({ ok: true, cleared: true });
        break;
      }
      const endTime = Date.now() + minutes * 60 * 1000;
      updateTabState(tabId, { sleepTimerEnd: endTime });
      scheduleSleepTimer(tabId, endTime);
      sendResponse({ ok: true, endTime });
      break;
    }

    // ---- Cancel sleep timer ----
    case 'cancelSleepTimer': {
      clearSleepTimer(tabId);
      sendResponse({ ok: true });
      break;
    }

    // ---- Get sleep timer status ----
    case 'getSleepTimer': {
      const state = tabState.get(tabId) || {};
      const remaining = state.sleepTimerEnd ? Math.max(0, state.sleepTimerEnd - Date.now()) : 0;
      sendResponse({ active: remaining > 0, remaining, endTime: state.sleepTimerEnd || null });
      break;
    }

    // ---- Stats update (from content.js) ----
    case 'updateStats': {
      mergeStats(msg.delta).then(() => sendResponse({ ok: true }));
      return true;
    }

    // ---- Tab mode query ----
    case 'getMode': {
      getTabState(tabId).then(s => sendResponse({ active: s.audioMode }));
      return true;
    }
  }
});

// ===== Tab state helpers =====
async function getTabState(tabId) {
  if (!tabState.has(tabId)) {
    tabState.set(tabId, { audioMode: false, sleepTimerEnd: null, sleepAlarmId: null });
  }
  return tabState.get(tabId);
}

function updateTabState(tabId, patch) {
  const s = tabState.get(tabId) || {};
  tabState.set(tabId, { ...s, ...patch });
}

async function setTabMode(tabId, active) {
  updateTabState(tabId, { audioMode: active });
  setBadge(tabId, active);
}

// ===== Sleep timer implementation =====
const sleepTimers = new Map(); // tabId → timeoutId

function scheduleSleepTimer(tabId, endTime) {
  clearSleepTimer(tabId);
  const delay = endTime - Date.now();
  if (delay <= 0) {
    triggerSleep(tabId);
    return;
  }
  const id = setTimeout(() => triggerSleep(tabId), delay);
  sleepTimers.set(tabId, id);
}

function clearSleepTimer(tabId) {
  if (sleepTimers.has(tabId)) {
    clearTimeout(sleepTimers.get(tabId));
    sleepTimers.delete(tabId);
  }
  updateTabState(tabId, { sleepTimerEnd: null });
}

function triggerSleep(tabId) {
  clearSleepTimer(tabId);
  // Disable audio mode
  setTabMode(tabId, false);
  // Notify content.js
  chrome.tabs.sendMessage(tabId, { action: 'sleepTimerFired' }).catch(() => {});
  // Show notification
  chrome.notifications.create(`sleep-${tabId}`, {
    type: 'basic',
    iconUrl: 'icons/icon48.png',
    title: 'YouSound',
    message: 'Sleep timer ended — playback paused.'
  });
}

// ===== Stats merge =====
async function mergeStats(delta) {
  if (!delta) return;
  const data = await chrome.storage.sync.get(['stats', 'statsMonth']);
  const currentMonth = new Date().getMonth();
  let stats = data.stats || { thisMonth: {}, allTime: {} };

  // Reset monthly stats if month changed
  if (data.statsMonth !== currentMonth) {
    stats.thisMonth = { usedMB: 0, savedMB: 0, listenedSec: 0, activeSec: 0 };
  }

  const add = (obj, key, val) => { obj[key] = (obj[key] || 0) + (val || 0); };

  ['usedMB', 'savedMB', 'listenedSec', 'activeSec'].forEach(k => {
    add(stats.thisMonth, k, delta[k]);
    add(stats.allTime, k, delta[k]);
  });

  await chrome.storage.sync.set({ stats, statsMonth: currentMonth });
}

// ===== Tab cleanup =====
chrome.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);
  clearSleepTimer(tabId);
});

// Handle YouTube navigation (new tabs and SPA navigation)
function handleYouTubeNavigation(tabId, url) {
  const isVideo = url && (url.includes('youtube.com/watch') || url.includes('music.youtube.com'));
  if (!isVideo) return;

  chrome.storage.sync.get(['audioMode'], (result) => {
    if (result.audioMode) {
      // Try to send enable message
      chrome.tabs.sendMessage(tabId, { action: 'enable' }, (response) => {
        if (chrome.runtime.lastError) {
          // Content script not ready, inject it programmatically
          console.log('[YouSound] Injecting content script for navigation:', url);
          chrome.scripting.executeScript({
            target: { tabId: tabId },
            files: ['content.js']
          }).then(() => {
            setTimeout(() => {
              chrome.tabs.sendMessage(tabId, { action: 'enable' }).catch(() => {});
            }, 300);
          }).catch(err => {
            console.log('[YouSound] Injection failed:', err.message);
          });
        }
      });
    }
  });
}

// ===== Navigation: reset state on URL change within same tab =====
chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId !== 0) return;
  clearSleepTimer(details.tabId);
  handleYouTubeNavigation(details.tabId, details.url);
}, { url: [{ hostContains: 'youtube.com' }, { hostContains: 'music.youtube.com' }] });

// Listen for new tabs loading YouTube
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    handleYouTubeNavigation(tabId, tab.url);
  }
});

console.log('[YouSound] background.js loaded ✓');
