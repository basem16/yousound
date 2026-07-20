// YouSound — inject.js
// Runs in main page context to securely access YouTube's player API quality events.
// This is identical to the highly-stable original implementation.

(function() {
    let hooked = false;
    function hookPlayer() {
        const player = document.getElementById('movie_player');
        if (player && player.addEventListener && !hooked) {
            player.addEventListener('onPlaybackQualityChange', (quality) => {
                window.postMessage({ type: 'AM_QUALITY_CHANGE', quality: quality }, '*');
            });
            hooked = true;
        }
    }
    
    hookPlayer();
    document.addEventListener('yt-navigate-finish', hookPlayer);
    setInterval(hookPlayer, 2000);
})();
