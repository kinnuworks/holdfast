import { describe, expect, it } from 'vitest'
import { upcomingMeetings } from './calendar'
import { sampleIcs } from './sample-calendar'

const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
BEGIN:VTIMEZONE
TZID:Asia/Kolkata
BEGIN:STANDARD
DTSTART:19700101T000000
TZOFFSETFROM:+0530
TZOFFSETTO:+0530
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:one
SUMMARY:Dana Reyes
DTSTART;TZID=Asia/Kolkata:20261130T140000
DTEND;TZID=Asia/Kolkata:20261130T150000
END:VEVENT
BEGIN:VEVENT
UID:standup
SUMMARY:Standup
DTSTART:20261123T043000Z
DTEND:20261123T044500Z
RRULE:FREQ=DAILY
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID:20261130T043000Z
SUMMARY:Standup (moved)
DTSTART:20261130T050000Z
DTEND:20261130T051500Z
END:VEVENT
BEGIN:VEVENT
UID:holiday
SUMMARY:Holiday
DTSTART;VALUE=DATE:20261130
DTEND;VALUE=DATE:20261201
END:VEVENT
BEGIN:VEVENT
UID:gone
SUMMARY:Cancelled call
STATUS:CANCELLED
DTSTART:20261130T060000Z
DTEND:20261130T063000Z
END:VEVENT
END:VCALENDAR`

describe('calendar', () => {
  const from = new Date('2026-11-30T00:00:00Z')
  const ms = upcomingMeetings(ics, from)
  it('applies the time zone', () => {
    const dana = ms.find(m => m.title === 'Dana Reyes')!
    expect(dana.start.toISOString()).toBe('2026-11-30T08:30:00.000Z')
  })
  it('uses the moved instance of a recurring meeting, not the original', () => {
    expect(ms.filter(m => m.title.startsWith('Standup')).map(m => m.title)).toEqual(['Standup (moved)'])
  })
  it('skips all-day and cancelled entries', () => {
    expect(ms.some(m => m.title === 'Holiday' || m.title === 'Cancelled call')).toBe(false)
  })
  it('orders by start', () => {
    expect(ms.map(m => m.title)).toEqual(['Standup (moved)', 'Dana Reyes'])
  })
})

describe('sample calendar', () => {
  it('always has the next sample meeting within 30 minutes, labelled as a sample', () => {
    const now = new Date('2026-11-30T08:41:10Z')
    const next = upcomingMeetings(sampleIcs(now), now)[0]
    expect(next.title).toBe('Sample: call with Dana')
    expect(next.start.toISOString()).toBe('2026-11-30T09:00:00.000Z')
  })
})
