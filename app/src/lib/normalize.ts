/* Volume normalization, like Spotify's "Normalize volume" (owner's choice, 07/10/2026): every
 * song near the same loudness, from Deezer's ReplayGain (OpenSubsonic replayGain.trackGain, dB
 * against the -18 LUFS reference). Spotify's levels are targets: Loud -11, Normal -14,
 * Quiet -19 LUFS, so the preamp is target + 18. The browser can only turn down (volume ≤ 1),
 * and iPhone ignores it altogether (the switch is hidden there). */

export type Loudness = 'loud' | 'normal' | 'quiet'
const PREAMP: Record<Loudness, number> = { loud: 7, normal: 4, quiet: -1 }
/** While a song's gain is being looked up, or when Deezer has none: a typical modern master's, so it does not jump out. */
export const TYPICAL_GAIN = -9

export function normalizeFactor(gain: number | undefined, level: Loudness): number {
	return Math.min(1, 10 ** (((gain ?? TYPICAL_GAIN) + PREAMP[level]) / 20))
}
