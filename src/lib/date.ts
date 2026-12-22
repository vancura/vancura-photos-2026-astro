const dateFormat = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
});

/** `2026-12-19` to `19 December 2026`. UTC throughout, so the day never shifts with the time zone. */
export function formatDate(iso: string): string {
    return dateFormat.format(new Date(`${iso}T00:00:00Z`));
}
