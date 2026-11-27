// The next meeting from a private iCal link (Google Calendar's "secret address in iCal
// format", Outlook's published ICS). Read-only: no sign-in, no OAuth inside the WebView.
import ICAL from 'ical.js'

export type Meeting = { title: string; start: Date; end: Date }

/** Meetings that start between `from` and `from + horizonMs`, earliest first, recurring ones expanded. */
export function upcomingMeetings(ics: string, from: Date, horizonMs = 24 * 3600_000): Meeting[] {
  const comp = new ICAL.Component(ICAL.parse(ics))
  for (const tz of comp.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz)
  const until = from.getTime() + horizonMs
  const out: Meeting[] = []
  const events = comp.getAllSubcomponents('vevent').map(v => new ICAL.Event(v))
  const overridden = new Set(events.filter(e => e.isRecurrenceException()).map(e => `${e.uid}|${e.recurrenceId?.toJSDate().getTime()}`))
  for (const ev of events) {
    if (ev.startDate.isDate) continue // all-day entries aren't meetings
    if ((ev.component.getFirstPropertyValue('status') as string | null)?.toUpperCase() === 'CANCELLED') continue
    const durMs = ev.endDate.toJSDate().getTime() - ev.startDate.toJSDate().getTime()
    if (ev.isRecurring() && !ev.isRecurrenceException()) {
      const it = ev.iterator()
      for (let next = it.next(), n = 0; next && n < 2000; next = it.next(), n++) {
        const start = next.toJSDate()
        if (start.getTime() > until) break
        if (overridden.has(`${ev.uid}|${start.getTime()}`)) continue
        if (start.getTime() >= from.getTime()) out.push({ title: ev.summary || 'Meeting', start, end: new Date(start.getTime() + durMs) })
      }
    } else {
      const start = ev.startDate.toJSDate()
      if (start.getTime() >= from.getTime() && start.getTime() <= until) out.push({ title: ev.summary || 'Meeting', start, end: ev.endDate.toJSDate() })
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime())
}

const icsCache = new Map<string, { at: number; text: string }>()

export async function fetchIcs(url: string, maxAgeMs = 60_000): Promise<string> {
  if (!/^https:\/\//.test(url)) throw new Error('The calendar link must be an https iCal address')
  const hit = icsCache.get(url)
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.text
  const res = await fetch(url, { headers: { Accept: 'text/calendar' } })
  if (!res.ok) throw new Error(`calendar link returned ${res.status}`)
  const text = await res.text()
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('that link is not an iCal feed')
  icsCache.set(url, { at: Date.now(), text })
  return text
}
