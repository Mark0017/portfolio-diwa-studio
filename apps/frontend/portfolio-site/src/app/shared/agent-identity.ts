const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** The agent's two brand colours, falling back to the DIWA blue and teal. */
export function agentColors(appearance: { primaryColor: string | null; secondaryColor: string | null } | null | undefined): {
  a: string;
  b: string;
} {
  const a = appearance?.primaryColor && HEX_COLOR.test(appearance.primaryColor) ? appearance.primaryColor : '#2f6fe0';
  const b = appearance?.secondaryColor && HEX_COLOR.test(appearance.secondaryColor) ? appearance.secondaryColor : '#3cc6a0';
  return { a, b };
}

/** Up to two initials for an avatar fallback. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'AI';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
