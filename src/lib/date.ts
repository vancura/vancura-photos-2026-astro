// Apart from text.ts so the client can format dates without bundling marked.
const dateFormat = new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
});

/** `2026-12-19` to `December 19, 2026`. UTC throughout, so the day never shifts with the time zone. */
export function formatDate(iso: string): string {
    return dateFormat.format(new Date(`${iso}T00:00:00Z`));
}

/** The line under the title: `Berlin, December 19, 2026`, or only the part that the photo has. */
export function placeAndDate(p: { location?: string | undefined; date?: string | undefined }): string {
    return [p.location, p.date && formatDate(p.date)].filter(Boolean).join(', ');
}
