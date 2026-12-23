function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toIcsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function downloadCalendarEvent(params: {
  title: string;
  description: string;
  startIso: string;
  durationMinutes?: number;
}): void {
  const start = new Date(params.startIso);
  if (isNaN(start.getTime())) return;

  const end = new Date(start.getTime() + (params.durationMinutes ?? 60) * 60_000);
  const now = new Date();
  const uid = `sumiss-${start.getTime()}-${Math.random().toString(36).slice(2, 8)}@local`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sumiss//Chat Triage//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toIcsUtc(now)}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(params.title.slice(0, 120))}`,
    `DESCRIPTION:${escapeIcsText(params.description.slice(0, 1000))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sumiss-event-${start.toISOString().slice(0, 10)}.ics`;
  link.click();
  URL.revokeObjectURL(url);
}
