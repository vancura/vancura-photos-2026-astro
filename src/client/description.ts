const meta = (): HTMLMetaElement | null => document.querySelector<HTMLMetaElement>('meta[name=description]');

export const getDescription = (): string => meta()?.content ?? '';

/** Sets `<meta name=description>`, as `setCanonical` does for the canonical link, so a shared link follows navigation. */
export function setDescription(text: string): void {
  const m = meta();
  if (m) m.content = text;
}
