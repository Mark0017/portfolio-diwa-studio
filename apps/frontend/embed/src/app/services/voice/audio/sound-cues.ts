import type { PcmPlayer } from './pcm-player';

type Cue = 'connecting' | 'connected';

const FILES: Record<Cue, string> = {
  connecting: 'music/connecting.mp3',
  connected: 'music/connected.mp3',
};
const VOLUME: Record<Cue, number> = { connecting: 0.16, connected: 0.22 };

/** Raw cue files, fetched once per page. Decoding happens per AudioContext. */
const raw = new Map<Cue, Promise<ArrayBuffer | null>>();

function load(cue: Cue): Promise<ArrayBuffer | null> {
  let pending = raw.get(cue);
  if (!pending) {
    pending = fetch(new URL(FILES[cue], document.baseURI).href)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    raw.set(cue, pending);
  }
  return pending;
}

/**
 * Subtle connection sounds, played through the (already unlocked) playback context so they
 * work on iOS without a fresh gesture. Failures are silent: the cues are decoration.
 * Resolves to a function that fades the cue out.
 */
export async function playCue(player: PcmPlayer, cue: Cue): Promise<() => void> {
  const data = await load(cue);
  if (!data) return () => undefined;
  try {
    const buffer = await player.context.decodeAudioData(data.slice(0));
    return player.playCue(buffer, VOLUME[cue]);
  } catch {
    return () => undefined;
  }
}
