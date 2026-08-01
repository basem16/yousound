// YouTube Audio Mode - Content Script
// This script runs on YouTube pages and enables audio-only playback

if (!window.__youtubeAudioModeLoaded) {
    window.__youtubeAudioModeLoaded = true;

    // ===== CONFIGURATION CONSTANTS =====
    const TIMING = {
        RETRY_DELAY: 1000,
        QUALITY_SET_DELAY: 1000,
        QUALITY_CHECK_INTERVAL: 5000,
        USAGE_TRACKING_INTERVAL: 5000,
        FALLBACK_TIMEOUT: 3000,
        UI_INTERACTION_BASE: 300,
        UI_INTERACTION_STEP: 100,
        UI_INTERACTION_FINAL: 200,
        API_VERIFICATION_DELAY: 500,
        LOCK_DURATION: 7000 // 7 seconds grace period for programmatic changes
    };

    const QUALITY = {
        TARGET: 'tiny',  // 144p
        FALLBACK: 'small',
        RESTORE: 'hd720' // 720p
    };

    const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    // ===== STATE VARIABLES =====
    let audioModeEnabled = false;
    let audioModeOverlay = null;
    let qualityCheckInterval = null;
    let usageTrackingInterval = null;
    let cachedVideoElement = null;
    let currentLanguage = 'en';
    let videoPlayHandler = null;
    let videoPauseHandler = null;
    let videoTimeUpdateHandler = null;
    let currentPlaybackSpeed = 1;
    let isApplyingSpeed = false;
    let userSetSpeed = false;
    let currentVideoSavedSeconds = 0;
    let liveSavingsInterval = null;

    // Bi-directional Sync Variables
    let programmaticQualityLock = 0;
    let userManuallyChangedQuality = false;
    let currentRestoreQuality = 'preserve';
    let savedOriginalQuality = null;

    function captureOriginalQuality() {
        try {
            const player = document.getElementById('movie_player');
            if (player && typeof player.getPlaybackQuality === 'function') {
                const q = player.getPlaybackQuality();
                if (q && q !== 'tiny' && q !== 'small' && q !== 'unknown') {
                    savedOriginalQuality = q;
                    console.log('[Audio Mode] Saved original quality:', savedOriginalQuality);
                }
            }
        } catch (e) {}
    }

    // Quality mapping for fallback labels and settings click
    const QUALITY_MAP = {
        auto:    { id: 'auto',    labelEn: 'Auto',         labelAr: 'تلقائية' },
        tiny:    { id: 'tiny',    labelEn: '144p',         labelAr: '144p'    },
        small:   { id: 'small',   labelEn: '240p',         labelAr: '240p'    },
        medium:  { id: 'medium',  labelEn: '360p',         labelAr: '360p'    },
        large:   { id: 'large',   labelEn: '480p',         labelAr: '480p'    },
        hd720:   { id: 'hd720',   labelEn: '720p',         labelAr: '720p'    },
        hd1080:  { id: 'hd1080',  labelEn: '1080p',        labelAr: '1080p'   },
        hd1440:  { id: 'hd1440',  labelEn: '1440p',        labelAr: '1440p'   },
        highres: { id: 'highres', labelEn: '2160p (4K)',   labelAr: '2160p (4K)' }
    };

    // Utility to lock manual detection during automated changes
    function setProgrammaticLock() {
        programmaticQualityLock = Date.now();
    }

    function isQualityLocked() {
        return (Date.now() - programmaticQualityLock) < TIMING.LOCK_DURATION;
    }

    let loadedMessages = {};

    function t(messageName) {
        if (loadedMessages[messageName] && loadedMessages[messageName].message) {
            return loadedMessages[messageName].message;
        }
        // FIX #3: Guard chrome.i18n access in case extension context is invalidated
        try {
            return chrome.i18n.getMessage(messageName) || messageName;
        } catch (e) {
            return messageName;
        }
    }

    async function loadMessages(lang) {
        // FIX #3: Guard chrome.runtime.getURL — it throws if the extension
        // context has been invalidated (e.g. after an extension update/reload).
        if (!chrome.runtime?.id) {
            console.warn('[Audio Mode] Extension context invalidated, skipping loadMessages');
            return null;
        }
        try {
            const url = chrome.runtime.getURL(`_locales/${lang}/messages.json`);
            const response = await fetch(url);
            const messages = await response.json();
            loadedMessages = messages;
            currentLanguage = lang;
            return messages;
        } catch (error) {
            console.error(`Failed to load messages for ${lang}:`, error);
            return null;
        }
    }

    // Safely inject API hook via external file to bypass MV3 CSP
    function injectYouTubeAPIHook() {
        if (document.getElementById('am-yt-api-hook')) return;
        if (!chrome.runtime?.id) return; // FIX #3: guard here too
        const script = document.createElement('script');
        script.id = 'am-yt-api-hook';
        script.src = chrome.runtime.getURL('inject.js');
        (document.head || document.documentElement).appendChild(script);
    }

    window.addEventListener('message', (event) => {
        if (event.source !== window || !event.data) return;
        if (event.data.type === 'AM_QUALITY_CHANGE') {
            if (isQualityLocked()) return;
            console.log('[Audio Mode] User manually changed quality to', event.data.quality);
            userManuallyChangedQuality = true;
        }
    });

    if (chrome.runtime?.id) {
        try {
            chrome.storage.sync.get(['audioMode', 'language', 'playbackSpeed', 'userSetSpeed', 'restoreQuality'], async function (result) {
                if (chrome.runtime.lastError) return;

                if (result.restoreQuality) {
                    currentRestoreQuality = result.restoreQuality;
                }

                if (result.language) {
                    await loadMessages(result.language);
                } else {
                    const detectedLang = chrome.i18n.getUILanguage().startsWith('ar') ? 'ar' : 'en';
                    await loadMessages(detectedLang);
                }

                if (result.audioMode) enableAudioMode();

                if (result.userSetSpeed !== undefined && result.playbackSpeed) {
                    userSetSpeed = result.userSetSpeed;
                    currentPlaybackSpeed = result.playbackSpeed;
                    applyPlaybackSpeed();
                }
            });
        } catch (error) {
            console.log('[Audio Mode] Error during initialization:', error);
        }
    }

    // Listen for storage changes to keep preferred restore quality synced live across tabs
    if (chrome.runtime?.id) {
        chrome.storage.onChanged.addListener((changes, namespace) => {
            if (namespace === 'sync' && changes.restoreQuality && changes.restoreQuality.newValue) {
                currentRestoreQuality = changes.restoreQuality.newValue;
                console.log('[Audio Mode] Restore quality updated to', currentRestoreQuality);
            }
        });
    }

    function getVideoElement() {
        if (!cachedVideoElement || !document.contains(cachedVideoElement)) {
            cachedVideoElement = document.querySelector('video');
        }
        return cachedVideoElement;
    }

    function clearVideoCache() {
        cachedVideoElement = null;
    }

    let _broadcastTimer = null;
    function broadcastPlaybackState() {
        if (_broadcastTimer) return;
        _broadcastTimer = setTimeout(() => {
            _broadcastTimer = null;
            if (!chrome.runtime?.id) return;
            const state = getPlaybackState();
            if (!state) return;
            try {
                chrome.runtime.sendMessage({ action: 'playbackStateUpdate', state }).catch(() => { });
            } catch (e) { }
        }, 250);
    }

    let _videoPushListenersAttached = false;
    function attachVideoPushListeners() {
        const video = getVideoElement();
        if (!video || _videoPushListenersAttached) return;
        _videoPushListenersAttached = true;

        const pushEvents = ['play', 'pause', 'seeked', 'volumechange', 'ratechange'];
        pushEvents.forEach(evt => {
            video.addEventListener(evt, broadcastPlaybackState);
        });
    }

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'toggleAudioMode') {
            if (audioModeEnabled) disableAudioMode();
            else enableAudioMode();
            sendResponse({ enabled: audioModeEnabled });
        } else if (request.action === 'getStatus') {
            sendResponse({ enabled: audioModeEnabled });
        } else if (request.action === 'updateTheme') {
            updateOverlayTheme(request.backgroundType, request.backgroundValue);
            sendResponse({ success: true });
        } else if (request.action === 'updateLanguage') {
            currentLanguage = request.language;
            updateOverlayLanguage().then(() => sendResponse({ success: true }))
                .catch(err => sendResponse({ success: false, error: err.message }));
            return true;
        } else if (request.action === 'setPlaybackSpeed') {
            userSetSpeed = true;
            currentPlaybackSpeed = request.speed;
            applyPlaybackSpeed();
            sendResponse({ success: true });
        } else if (request.action === 'getPlaybackState') {
            sendResponse(getPlaybackState());
        } else if (request.action === 'togglePlayback') {
            const video = getVideoElement();
            if (video) video.paused ? video.play() : video.pause();
            sendResponse({ success: true });
        } else if (request.action === 'seek') {
            const video = getVideoElement();
            if (video && request.time !== undefined) video.currentTime = request.time;
            sendResponse({ success: true });
        } else if (request.action === 'seekBy') {
            const video = getVideoElement();
            if (video && request.offset !== undefined) video.currentTime += request.offset;
            sendResponse({ success: true });
        } else if (request.action === 'setVolume') {
            const video = getVideoElement();
            if (video && request.volume !== undefined) {
                video.volume = request.volume;
                if (request.volume > 0 && video.muted) video.muted = false;
            }
            sendResponse({ success: true });
        } else if (request.action === 'getVolume') {
            const video = getVideoElement();
            sendResponse({ volume: video ? video.volume : 1, muted: video ? video.muted : false });
        } else if (request.action === 'flushStats') {
            // Popup asks for an immediate flush so it shows the most current numbers
            flushStatsToStorage();
            sendResponse({ ok: true });
        } else if (request.action === 'getMediaState') {
            const state = getPlaybackState();
            sendResponse(state ? { ok: true, ...state } : { ok: false });
        } else if (request.action === 'updateOverlay') {
            updateOverlayLanguage().then(() => sendResponse({ ok: true }));
            return true;
        }
    });

    let enableRetries = 0;
    async function enableAudioMode(isRetry = false) {
        audioModeEnabled = true;
        setProgrammaticLock();

        if (!isRetry) {
            enableRetries = 0;
            userManuallyChangedQuality = false;
            captureOriginalQuality();
            injectYouTubeAPIHook();
        }

        const video = getVideoElement();
        if (!video) {
            if (enableRetries < 10) {
                enableRetries++;
                setTimeout(() => {
                    // FIX #2: Don't retry if mode was disabled while we were waiting
                    if (audioModeEnabled) enableAudioMode(true);
                }, TIMING.RETRY_DELAY);
            }
            return;
        }
        enableRetries = 0;

        attachVideoPushListeners();
        video.style.opacity = '0';
        await createAudioModeOverlay();

        // FIX #2: Capture the enabled state at the time this closure is created
        // so async callbacks can detect a rapid toggle and abort.
        const sessionEnabled = () => audioModeEnabled;

        const setQualityWhenReady = () => {
            if (video.readyState >= 2 && !video.paused) {
                // FIX #2: Check mode is still enabled before applying quality
                if (sessionEnabled()) setLowestQuality();
            } else {
                const playListener = () => {
                    setTimeout(() => {
                        if (sessionEnabled()) setLowestQuality();
                    }, TIMING.QUALITY_SET_DELAY);
                    video.removeEventListener('play', playListener);
                };
                video.addEventListener('play', playListener, { once: true });

                setTimeout(() => {
                    // FIX #2: Check before fallback quality set
                    if (sessionEnabled()) setLowestQuality();
                }, TIMING.FALLBACK_TIMEOUT);
            }
        };

        setQualityWhenReady();

        if (chrome.runtime?.id) {
            try { chrome.storage.sync.set({ audioMode: true }); } catch (e) { }
        }
        startUsageTracking();
    }

    function disableAudioMode() {
        audioModeEnabled = false;
        const video = getVideoElement();
        if (video) video.style.opacity = '1';

        restoreQuality();

        const player = document.getElementById('movie_player');
        if (player) delete player.__audioModeQualityAttempted;

        if (video) {
            if (videoPlayHandler) {
                video.removeEventListener('play', videoPlayHandler);
                videoPlayHandler = null;
            }
            if (videoPauseHandler) {
                video.removeEventListener('pause', videoPauseHandler);
                videoPauseHandler = null;
            }
            if (videoTimeUpdateHandler) {
                video.removeEventListener('timeupdate', videoTimeUpdateHandler);
                video.removeEventListener('loadedmetadata', videoTimeUpdateHandler);
                videoTimeUpdateHandler = null;
            }
        }

        if (audioModeOverlay) {
            audioModeOverlay.remove();
            audioModeOverlay = null;
        }

        if (liveSavingsInterval) {
            clearInterval(liveSavingsInterval);
            liveSavingsInterval = null;
        }
        currentVideoSavedSeconds = 0;

        if (chrome.runtime?.id) {
            try { chrome.storage.sync.set({ audioMode: false }); } catch (e) { }
        }

        if (qualityCheckInterval) {
            clearInterval(qualityCheckInterval);
            qualityCheckInterval = null;
        }
        stopUsageTracking();
    }

    /**
     * UI Clicker: Multilingual & Regex-based
     * FIX #1: Always close the settings menu on exit, even on error or early return.
     * FIX #1: Never leave the player in a half-open menu state that blocks native gear clicks.
     */
    const clickQualitySetting = async (video, targetText = '144p') => {
        if (userManuallyChangedQuality) return;

        const wasPlaying = !video.paused;
        const currentTime = video.currentTime;

        const settingsPanel = document.querySelector('.ytp-settings-menu');
        const popup = document.querySelector('.ytp-popup');

        const originalPanelStyles = {};
        const originalPopupStyles = {};

        // FIX #1: Extracted close-menu helper so we can call it from anywhere
        // in this function (including early returns) to guarantee the menu
        // is always dismissed and never left in a state that blocks the gear button.
        const closeMenuAndUnlock = () => {
            // Close via Escape first
            const escapeEvent = new KeyboardEvent('keydown', {
                key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
            });
            document.dispatchEvent(escapeEvent);

            // Also close by clicking the settings button again if menu is still open
            const menu = document.querySelector('.ytp-settings-menu');
            if (menu && menu.style.display !== 'none' && menu.offsetParent !== null) {
                const settingsButton = document.querySelector('.ytp-settings-button');
                if (settingsButton) settingsButton.click();
            }

            // Re-lock after close so our own close action doesn't register as manual
            setTimeout(() => { programmaticQualityLock = Date.now(); }, 500);
        };

        const restoreUI = () => {
            if (settingsPanel) {
                settingsPanel.style.visibility = originalPanelStyles.visibility || '';
                settingsPanel.style.opacity = originalPanelStyles.opacity || '';
                settingsPanel.style.pointerEvents = originalPanelStyles.pointerEvents || '';
            }
            if (popup) {
                popup.style.visibility = originalPopupStyles.visibility || '';
                popup.style.opacity = originalPopupStyles.opacity || '';
                popup.style.pointerEvents = originalPopupStyles.pointerEvents || '';
            }
        };

        try {
            setProgrammaticLock();

            if (settingsPanel) {
                originalPanelStyles.visibility = settingsPanel.style.visibility;
                originalPanelStyles.opacity = settingsPanel.style.opacity;
                originalPanelStyles.pointerEvents = settingsPanel.style.pointerEvents;
                settingsPanel.style.visibility = 'hidden';
                settingsPanel.style.opacity = '0';
                settingsPanel.style.pointerEvents = 'none';
            }
            if (popup) {
                originalPopupStyles.visibility = popup.style.visibility;
                originalPopupStyles.opacity = popup.style.opacity;
                originalPopupStyles.pointerEvents = popup.style.pointerEvents;
                popup.style.visibility = 'hidden';
                popup.style.opacity = '0';
                popup.style.pointerEvents = 'none';
            }

            const settingsButton = document.querySelector('.ytp-settings-button');
            // FIX #1: Early return now calls restoreUI so styles are never left dirty
            if (!settingsButton) {
                restoreUI();
                return;
            }

            settingsButton.click();
            await delay(150);

            // Multilingual detection: Find the menu item based on common strings or regex matching resolutions (e.g. 480p)
            const qualityMenuItem = Array.from(document.querySelectorAll('.ytp-menuitem')).find(item => {
                const text = item.textContent.toLowerCase();
                return text.includes('quality') ||
                    text.includes('الجودة') ||
                    text.includes('calidad') ||
                    text.includes('qualité') ||
                    text.match(/\d{3,4}p/);
            });

            if (qualityMenuItem) {
                qualityMenuItem.click();
                await delay(250);

                let menuItems = Array.from(document.querySelectorAll('.ytp-menuitem'));
                const isAutoTarget = (targetText.toLowerCase() === 'auto' || targetText === 'تلقائية' || targetText === 'تلقائي');

                if (isAutoTarget) {
                    const autoOption = menuItems.find(item => {
                        const t = item.textContent.toLowerCase();
                        return t.includes('auto') || t.includes('تلقائي') || t.includes('تلقائية');
                    });
                    if (autoOption) {
                        setProgrammaticLock();
                        autoOption.click();
                    }
                } else {
                    // Check if resolution option (e.g. "480p") is directly in the quality list (excluding "Auto (480p)")
                    let targetOption = menuItems.find(item => {
                        const text = item.textContent;
                        const lower = text.toLowerCase();
                        return text.includes(targetText) && !lower.includes('auto') && !text.includes('تلقائ');
                    });

                    // In YouTube's modern UI, specific resolutions live under "Advanced" / "متقدمة"
                    if (!targetOption) {
                        const advancedMenuItem = menuItems.find(item => {
                            const t = item.textContent.toLowerCase();
                            return t.includes('advanced') ||
                                   t.includes('متقدمة') ||
                                   t.includes('خيارات متقدمة') ||
                                   t.includes('avanzad') ||
                                   t.includes('erweitert') ||
                                   t.includes('avancé');
                        });

                        if (advancedMenuItem) {
                            advancedMenuItem.click();
                            await delay(250);
                            menuItems = Array.from(document.querySelectorAll('.ytp-menuitem'));

                            targetOption = menuItems.find(item => item.textContent.includes(targetText));
                        }
                    }

                    if (targetOption) {
                        setProgrammaticLock();
                        targetOption.click();
                    } else if (targetText === '144p' && menuItems.length > 0) {
                        setProgrammaticLock();
                        const pOptions = menuItems.filter(item => item.textContent.match(/\d{3,4}p/));
                        if (pOptions.length > 0) {
                            pOptions[pOptions.length - 1].click();
                        } else {
                            menuItems[menuItems.length - 1].click();
                        }
                    } else {
                        // Fallback: click Auto/تلقائية
                        const autoOption = menuItems.find(item => {
                            const t = item.textContent.toLowerCase();
                            return t.includes('auto') || t.includes('تلقائ');
                        });
                        if (autoOption) {
                            setProgrammaticLock();
                            autoOption.click();
                        }
                    }
                }

                await delay(200);
            }

            // FIX #1: Always close the menu whether or not we found qualityMenuItem
            closeMenuAndUnlock();

            if (wasPlaying && video.paused) {
                video.currentTime = currentTime;
                video.play().catch(err => console.log('[Audio Mode] Could not resume:', err));
            }

        } catch (error) {
            console.error('[Audio Mode] Error in invisible UI interaction:', error);
            // FIX #1: Ensure menu is closed on error path too
            closeMenuAndUnlock();
        } finally {
            restoreUI();
        }
    };

    const forceLowestQuality = (player, video) => {
        // FIX #2: Abort if audio mode was disabled before this runs
        if (!audioModeEnabled) return;
        if (userManuallyChangedQuality) return;

        const applyAPI = () => {
            try {
                if (player.setPlaybackQualityRange) player.setPlaybackQualityRange('tiny', 'tiny');
                if (player.setPlaybackQuality) player.setPlaybackQuality('tiny');
                if (typeof player.setInternalQuality === 'function') player.setInternalQuality('tiny');
                if (player.playerInfo && player.playerInfo.setPlaybackQuality) player.playerInfo.setPlaybackQuality('tiny');
            } catch (e) { }
        }

        try {
            setProgrammaticLock();
            const wasPlaying = !video.paused;

            // Apply immediately
            applyAPI();

            // Aggressively re-apply for 2 seconds to defeat YouTube's startup adaptive engine
            let attempts = 0;
            const aggressiveLock = setInterval(() => {
                // FIX #2: Stop interval if audio mode was disabled mid-flight
                if (!audioModeEnabled || userManuallyChangedQuality || attempts > 4) {
                    clearInterval(aggressiveLock);
                    return;
                }
                const currentQuality = player.getPlaybackQuality ? player.getPlaybackQuality() : 'unknown';
                if (currentQuality !== 'tiny' && currentQuality !== 'small') {
                    applyAPI();
                }
                attempts++;
            }, 500);

            // Give API 2.5 seconds to settle before attempting the UI click fallback
            setTimeout(() => {
                // FIX #2: Don't touch quality if audio mode was disabled while waiting
                if (!audioModeEnabled) return;

                const currentQuality = player.getPlaybackQuality ? player.getPlaybackQuality() : 'unknown';
                const isFirstAttempt = !player.__audioModeQualityAttempted;

                if (currentQuality !== 'tiny' && currentQuality !== 'small') {
                    if (isFirstAttempt) {
                        player.__audioModeQualityAttempted = true;
                        clickQualitySetting(video, '144p');
                        return;
                    }
                } else {
                    player.__audioModeQualityAttempted = true;
                }

                if (wasPlaying && video.paused) {
                    video.play().catch(err => console.log('[Audio Mode] Could not resume playback:', err));
                }
            }, 2500);

        } catch (error) {
            console.error('[Audio Mode] Error setting quality:', error);
        }
    };

    const restoreQuality = () => {
        const player = document.getElementById('movie_player');
        const video = getVideoElement();

        if (!player || !video) {
            setTimeout(() => {
                const p = document.getElementById('movie_player');
                const v = getVideoElement();
                if (p && v) doRestoreQuality(p, v);
            }, 200);
            return;
        }

        doRestoreQuality(player, video);
    };

    const doRestoreQuality = (player, video) => {
        setProgrammaticLock();
        userManuallyChangedQuality = false;

        try {
            const availableLevels = player.getAvailableQualityLevels ? player.getAvailableQualityLevels() : [];
            let target = currentRestoreQuality || 'preserve';

            // If target is 'preserve', restore the recorded original quality before audio mode, or fallback to auto
            if (target === 'preserve') {
                target = savedOriginalQuality || 'auto';
            }

            // Fallback: degrade to auto if preferred quality not available on this video
            if (target !== 'auto' && availableLevels.length > 0 && !availableLevels.includes(target)) {
                target = 'auto';
            }

            let uiTargetText = 'Auto';
            if (target !== 'auto' && QUALITY_MAP[target]) {
                uiTargetText = QUALITY_MAP[target].labelEn; // e.g. '480p', '720p', '1080p'
            }

            console.log('[Audio Mode] Restoring quality to:', target, '(UI label:', uiTargetText, ')');

            try {
                if (target === 'auto') {
                    if (player.setPlaybackQualityRange) player.setPlaybackQualityRange('auto', 'auto');
                    if (player.setPlaybackQuality) player.setPlaybackQuality('auto');
                } else {
                    if (player.setPlaybackQualityRange) player.setPlaybackQualityRange(target, target);
                    if (player.setPlaybackQuality) player.setPlaybackQuality(target);
                    if (typeof player.setInternalQuality === 'function') player.setInternalQuality(target);
                }
            } catch (e) {}

            clickQualitySetting(video, uiTargetText);
        } catch (e) {
            console.error('[Audio Mode] Error restoring quality:', e);
        }
    };

    let pendingStats = { listened: 0, active: 0 };
    const FLUSH_INTERVAL = 30000;
    const RETENTION_DAYS = 90;

    function pruneOldEntries(obj) {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);
        const cutoffStr = cutoff.toISOString().split('T')[0];
        for (const key of Object.keys(obj)) {
            if (key < cutoffStr) delete obj[key];
        }
    }

    // ── Bandwidth estimates (realistic YouTube averages) ──────────────────────
    // 144p audio-only (tiny quality): ~100 kbps = 0.0125 MB/s
    // 720p HD video reference:        ~2.5 Mbps  = 0.3125 MB/s
    // These two constants drive BOTH the overlay display AND the popup stats.
    const AUDIO_MB_PER_SEC   = 0.0125; // what we actually consume
    const VIDEO720_MB_PER_SEC = 0.3125; // what the user would have consumed
    const SAVE_MB_PER_SEC    = VIDEO720_MB_PER_SEC - AUDIO_MB_PER_SEC; // = 0.3000
    const SAVING_PCT         = Math.round((SAVE_MB_PER_SEC / VIDEO720_MB_PER_SEC) * 100); // = 96%

    function flushStatsToStorage() {
        if (pendingStats.listened === 0 && pendingStats.active === 0) return;
        if (!chrome.runtime?.id || !chrome.storage?.local) return;

        const today = new Date().toISOString().split('T')[0];
        const toFlush = { ...pendingStats };
        pendingStats.listened = 0;
        pendingStats.active = 0;

        // Calculate real MB from seconds
        const listenedSec = toFlush.listened;
        const activeSec   = toFlush.active;
        const usedMB  = parseFloat((listenedSec * AUDIO_MB_PER_SEC).toFixed(4));
        const savedMB = parseFloat((listenedSec * SAVE_MB_PER_SEC).toFixed(4));

        // Send to background.js so popup.js can read from sync storage
        try {
            chrome.runtime.sendMessage({
                action: 'updateStats',
                delta: { usedMB, savedMB, listenedSec, activeSec }
            }).catch(() => {});
        } catch (e) {}

        // Also keep local log for future reference
        chrome.storage.local.get(['statsLogs', 'activeLogs'], (result) => {
            if (chrome.runtime.lastError) return;
            const statsLogs = result.statsLogs || {};
            const activeLogs = result.activeLogs || {};

            statsLogs[today] = (statsLogs[today] || 0) + listenedSec;
            activeLogs[today] = (activeLogs[today] || 0) + activeSec;

            pruneOldEntries(statsLogs);
            pruneOldEntries(activeLogs);

            chrome.storage.local.set({ statsLogs, activeLogs });
        });
    }

    function startUsageTracking() {
        if (usageTrackingInterval) return;

        usageTrackingInterval = setInterval(() => {
            if (!chrome.runtime?.id) {
                clearInterval(usageTrackingInterval);
                usageTrackingInterval = null;
                return;
            }

            const video = getVideoElement();
            if (!audioModeEnabled || !video) return;

            pendingStats.active += 5;

            if (!video.paused && !video.ended && video.readyState > 2) {
                pendingStats.listened += 5;
            }
        }, TIMING.USAGE_TRACKING_INTERVAL);

        qualityCheckInterval = setInterval(flushStatsToStorage, FLUSH_INTERVAL);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) flushStatsToStorage();
        });
    }

    function stopUsageTracking() {
        flushStatsToStorage();
        if (usageTrackingInterval) {
            clearInterval(usageTrackingInterval);
            usageTrackingInterval = null;
        }
        if (qualityCheckInterval) {
            clearInterval(qualityCheckInterval);
            qualityCheckInterval = null;
        }
    }

    let setQualityRetries = 0;
    function setLowestQuality() {
        // FIX #2: Don't set quality if audio mode is no longer enabled
        if (!audioModeEnabled) return;

        const player = document.getElementById('movie_player');
        const video = getVideoElement();

        if (!player || !video) {
            if (setQualityRetries < 5) {
                setQualityRetries++;
                setTimeout(() => {
                    // FIX #2: Check again when the retry fires
                    if (audioModeEnabled) setLowestQuality();
                }, 1000);
            }
            return;
        }
        setQualityRetries = 0;
        forceLowestQuality(player, video);
    }

    async function createAudioModeOverlay() {
        // FIX #3: Guard against invalidated extension context before any chrome API use
        if (!chrome.runtime?.id) {
            console.warn('[Audio Mode] Extension context invalidated, skipping overlay creation');
            return;
        }

        await loadMessages(currentLanguage);

        if (audioModeOverlay) audioModeOverlay.remove();

        // Attach to the full player element so the overlay covers the entire black area
        const videoContainer = document.getElementById('movie_player')
                            || document.querySelector('.html5-video-player')
                            || document.querySelector('.html5-video-container')
                            || document.querySelector('#player-container');
        if (!videoContainer) return;

        audioModeOverlay = document.createElement('div');
        audioModeOverlay.id = 'youtube-audio-mode-overlay';

        audioModeOverlay.innerHTML = `
    <div class="audio-mode-content">
      <div class="am-brand-row">
        <span class="am-brand-name">YouSound</span>
        <span class="am-brand-badge" id="am-overlay-title"></span>
      </div>

      <div class="audio-visualizer">
        <span class="bar"></span><span class="bar"></span><span class="bar"></span>
        <span class="bar"></span><span class="bar"></span><span class="bar"></span>
        <span class="bar"></span><span class="bar"></span><span class="bar"></span>
        <span class="bar"></span><span class="bar"></span><span class="bar"></span>
        <span class="bar"></span><span class="bar"></span><span class="bar"></span>
        <span class="bar"></span>
      </div>

      <p id="am-overlay-desc"></p>

      <div class="am-stats-row">
        <div class="am-stat-card">
          <div class="am-stat-icon">💾</div>
          <div class="am-stat-val" id="am-live-saving-value">0.00</div>
          <div class="am-stat-lbl" id="am-overlay-stats-label"></div>
        </div>
        <div class="am-stat-divider"></div>
        <div class="am-stat-card">
          <div class="am-stat-icon">⚡</div>
          <div class="am-stat-val am-stat-pct" id="am-overlay-saving-pct">~83%</div>
          <div class="am-stat-lbl" id="am-overlay-stats-badge"></div>
        </div>
      </div>

      <button id="am-quick-disable-btn"></button>

      <div class="am-developer-credit">
        <span id="am-dev-credit">Developed by: <strong>Basem Meshali</strong></span>
        <span class="am-divider">|</span>
        <a href="https://saqqr.com" target="_blank" rel="noopener">saqqr.com</a>
      </div>
    </div>
    `;

        const overlayTitleEl = audioModeOverlay.querySelector('#am-overlay-title');
        if (overlayTitleEl) overlayTitleEl.textContent = t('activeTitle') || 'Audio Only';
        audioModeOverlay.querySelector('#am-overlay-desc').textContent = t('activeDesc') || 'Pure audio. Zero waste.';
        audioModeOverlay.querySelector('#am-overlay-stats-label').textContent = t('savedThisVideo') || 'Saved this video:';
        audioModeOverlay.querySelector('#am-overlay-stats-badge').textContent = t('realTimeSaving') || 'Real-time saving';
        // Set the accurate saving % based on real constants (vs 720p)
        const pctEl = audioModeOverlay.querySelector('#am-overlay-saving-pct');
        if (pctEl) pctEl.textContent = '~' + SAVING_PCT + '%';
        // Dev credit: show localized "Developed by"
        const devCreditEl = audioModeOverlay.querySelector('#am-dev-credit');
        if (devCreditEl) {
            const devText = t('developedBy') || 'Developed by: Basem Meshali';
            devCreditEl.innerHTML = devText.replace('Basem Meshali', '<strong>Basem Meshali</strong>');
        }
        
        const disableBtn = audioModeOverlay.querySelector('#am-quick-disable-btn');
        disableBtn.textContent = t('disableAudioMode') || 'Stop Audio Mode';

        // Intercept at mousedown phase first to prevent YouTube's capture-phase listeners
        const blockEvent = (e) => {
            e.stopImmediatePropagation();
            e.stopPropagation();
        };
        disableBtn.addEventListener('mousedown', blockEvent, { capture: true });
        disableBtn.addEventListener('mouseup',   blockEvent, { capture: true });

        // The actual click handler
        disableBtn.addEventListener('click', (e) => {
            e.stopImmediatePropagation();
            e.stopPropagation();
            e.preventDefault();
            disableAudioMode();
        }, { capture: true });

        videoContainer.style.position = 'relative';
        videoContainer.style.width = '100%';
        videoContainer.style.height = '100%';
        videoContainer.appendChild(audioModeOverlay);

        if (currentLanguage === 'ar') audioModeOverlay.setAttribute('dir', 'rtl');

        // FIX #3: Guard chrome.storage access
        if (chrome.runtime?.id) {
            try {
                chrome.storage.sync.get(['backgroundType', 'backgroundValue'], (result) => {
                    if (!chrome.runtime.lastError) updateOverlayTheme(result.backgroundType, result.backgroundValue);
                });
            } catch (error) { }
        }

        const video = getVideoElement();
        const visualizer = audioModeOverlay.querySelector('.audio-visualizer');

        if (video && visualizer) {
            if (video.paused) visualizer.classList.add('paused');

            const updatePlayState = () => {
                video.paused ? visualizer.classList.add('paused') : visualizer.classList.remove('paused');
            };

            videoPlayHandler = updatePlayState;
            videoPauseHandler = updatePlayState;
            video.addEventListener('play', videoPlayHandler);
            video.addEventListener('pause', videoPauseHandler);
        }

        // Live statistics counter logic (updates every second)
        if (liveSavingsInterval) clearInterval(liveSavingsInterval);
        
        // Initial draw
        const updateLiveSavingsDisplay = () => {
            // Use same SAVE_MB_PER_SEC constant as flushStatsToStorage → numbers match popup
            const mbSaved = currentVideoSavedSeconds * SAVE_MB_PER_SEC;
            const unit = currentLanguage === 'ar' ? " م.ب" : " MB";
            const valEl = audioModeOverlay.querySelector('#am-live-saving-value');
            if (valEl) {
                valEl.textContent = mbSaved.toFixed(2) + unit;
            }
        };
        updateLiveSavingsDisplay();

        liveSavingsInterval = setInterval(() => {
            const videoEl = getVideoElement();
            if (videoEl && !videoEl.paused && !videoEl.ended && videoEl.readyState >= 2) {
                currentVideoSavedSeconds++;
                updateLiveSavingsDisplay();
            }
        }, 1000);
    }

    function formatVideoTime(seconds) {
        if (isNaN(seconds)) return "0:00";
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);

        const mStr = m.toString().padStart(h > 0 ? 2 : 1, '0');
        const sStr = s.toString().padStart(2, '0');

        if (h > 0) return `${h}:${mStr}:${sStr}`;
        return `${m}:${sStr}`;
    }

    function updateOverlayTheme(type, value) {
        if (!audioModeOverlay) return;

        if (!type) type = 'color';
        if (!value) value = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';

        if (type === 'image') {
            audioModeOverlay.style.background = `url("${value}") no-repeat center center / cover`;
            audioModeOverlay.classList.add('has-image');
        } else {
            audioModeOverlay.style.background = value;
            audioModeOverlay.classList.remove('has-image');
        }
    }

    async function updateOverlayLanguage() {
        await loadMessages(currentLanguage);

        if (audioModeOverlay) {
            const title = audioModeOverlay.querySelector('#am-overlay-title');
            const desc = audioModeOverlay.querySelector('#am-overlay-desc');

            if (title) title.textContent = t('activeTitle');
            if (desc) desc.textContent = t('activeDesc');

            if (currentLanguage === 'ar') audioModeOverlay.setAttribute('dir', 'rtl');
            else audioModeOverlay.removeAttribute('dir');
        }
    }

    function applyPlaybackSpeed() {
        if (!userSetSpeed) return;
        const video = getVideoElement();
        if (video && !isApplyingSpeed) {
            if (Math.abs(video.playbackRate - currentPlaybackSpeed) > 0.01) {
                isApplyingSpeed = true;
                video.playbackRate = currentPlaybackSpeed;
                setTimeout(() => { isApplyingSpeed = false; }, 100);
            }
        }
    }

    function getPlaybackState() {
        const video = getVideoElement();
        if (!video) return null;

        let videoTitle = "YouTube Video";
        let channelName = "YouTube";
        let videoId = null;

        try {
            const titleEl = document.querySelector("#title h1") ||
                document.querySelector(".ytd-video-primary-info-renderer h1") ||
                document.querySelector("h1.title");

            if (titleEl) videoTitle = titleEl.textContent.trim();
            else if (document.title) videoTitle = document.title.replace(" - YouTube", "");

            const channelEl = document.querySelector("#upload-info #channel-name a") ||
                document.querySelector("ytd-channel-name a");
            if (channelEl) channelName = channelEl.textContent.trim();

            const urlParams = new URLSearchParams(window.location.search);
            videoId = urlParams.get('v');
        } catch (e) { }

        const thumbnailUrl = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';

        return {
            title: videoTitle,
            channel: channelName,
            thumbnail: thumbnailUrl,
            paused: video.paused,
            currentTime: video.currentTime,
            duration: video.duration,
            playbackSpeed: video.playbackRate,
            volume: video.volume,
            muted: video.muted
        };
    }

    let lastUrl = location.href;

    function handleNavigation() {
        const url = location.href;
        if (url !== lastUrl) {
            lastUrl = url;
            clearVideoCache();
            _videoPushListenersAttached = false;

            setProgrammaticLock();
            userManuallyChangedQuality = false;

            // Reset current video stats immediately on SPA navigation
            if (liveSavingsInterval) {
                clearInterval(liveSavingsInterval);
                liveSavingsInterval = null;
            }
            currentVideoSavedSeconds = 0;

            if (audioModeEnabled) {
                // Instantly re-run audio mode and apply quality lock
                enableAudioMode();
            }

            setTimeout(attachVideoPushListeners, TIMING.RETRY_DELAY + 500);
        }
    }

    function initNavigationObserver() {
        document.addEventListener('yt-navigate-finish', handleNavigation);
        window.addEventListener('popstate', handleNavigation);

        const speedEnforcementEvents = ['play', 'loadedmetadata', 'loadeddata', 'canplay'];

        speedEnforcementEvents.forEach(eventName => {
            document.addEventListener(eventName, (e) => {
                if (!userSetSpeed) return;
                if (e.target.tagName === 'VIDEO') setTimeout(applyPlaybackSpeed, 150);
            });
        });

        document.addEventListener('ratechange', (e) => {
            if (!userSetSpeed) return;
            if (e.target.tagName === 'VIDEO' && !isApplyingSpeed) {
                if (Math.abs(e.target.playbackRate - currentPlaybackSpeed) > 0.01) {
                    setTimeout(() => {
                        const video = getVideoElement();
                        if (video && Math.abs(video.playbackRate - currentPlaybackSpeed) > 0.01) {
                            applyPlaybackSpeed();
                        }
                    }, 200);
                }
            }
        });
    }

    initNavigationObserver();

    setTimeout(attachVideoPushListeners, 1500);

    window.addEventListener('beforeunload', () => stopUsageTracking());
}