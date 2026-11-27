// A sample calendar for the public demo account only, labelled as a sample in every title:
// a 25-minute "Sample: call with Dana" at every :00 and :30. Real users give their own iCal link.
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

export function sampleIcs(now: Date): string {
  const start = new Date(now)
  start.setUTCSeconds(0, 0)
  start.setUTCMinutes(start.getUTCMinutes() < 30 ? 0 : 30)
  const events: string[] = []
  for (let i = 0; i < 6; i++) {
    const s = new Date(start.getTime() + i * 30 * 60_000)
    const e = new Date(s.getTime() + 25 * 60_000)
    events.push(['BEGIN:VEVENT', `UID:sample-${stamp(s)}@holdfast`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(e)}`, 'SUMMARY:Sample: call with Dana', 'END:VEVENT'].join('\r\n'))
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Holdfast//sample calendar//EN', ...events, 'END:VCALENDAR', ''].join('\r\n')
}
