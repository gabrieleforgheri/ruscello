/* The Library's filter chip, shared by the desktop column and the Library tab, so the
 * shortcuts ⌥⇧0/1/3/4 (lib/shortcuts.ts) can set it like Spotify's. */
export type LibFilter = 'all' | 'playlist' | 'album' | 'artist' | 'downloaded'
export const libFilter = $state<{ value: LibFilter }>({ value: 'all' })
