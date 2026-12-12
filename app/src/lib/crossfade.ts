/** Crossfade needs a second audio element playing with the first: iOS stops it in the background,
 *  so not on the iPhone/iPad web app (owner 12/12/2026: computer and Android; the native app has
 *  its own). */
export const crossfadeOk = typeof navigator !== 'undefined' && !(/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
