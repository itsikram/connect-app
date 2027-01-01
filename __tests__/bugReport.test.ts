import { aroundPoint, boxOf, elementAtPoint, elementInBox } from '../src/lib/bugReport/marks';
import { clock, placeOf, reportMessage, reportSummary, type BugReport } from '../src/lib/bugReport/reportText';

const report = (extra: Partial<BugReport> = {}): BugReport => ({
  id: 'bug-1',
  ownerId: 'me',
  platform: 'App',
  page: 'Message > SingleMessage',
  device: 'Connect 2.4.46 (334), Android 15',
  createdAt: new Date(2027, 0, 1, 9, 5).getTime(),
  note: '',
  errors: [],
  shots: [],
  ...extra,
});
const mark = { x: 0.8, y: 0.9, w: 0.15, h: 0.06, text: 'Too small', on: 'button "Send"' };

describe('the message', () => {
  it('says where, what, and on which part of the picture', () => {
    expect(reportMessage(report({ note: 'Cut off\non the right', shots: [{ file: 'a', w: 1, h: 2, marks: [mark], link: 'https://x/a.jpg' }] }))).toBe(
      [
        'Connect bug report. Please fix this.',
        'Open the picture links to see it: the numbered marks are drawn on the pictures.',
        '',
        'Where: App, Message > SingleMessage',
        'Problem: Cut off',
        '  on the right',
        'Picture: https://x/a.jpg',
        '  Mark 1: Too small',
        '    Area: bottom right, left 80%, top 90%, 15% wide, 6% high; on button "Send"',
        'Device: Connect 2.4.46 (334), Android 15, 2027-01-01 09:05',
      ].join('\n'),
    );
  });

  it('puts several reports in one message, oldest first', () => {
    const text = reportMessage([report({ note: 'second', createdAt: 2 }), report({ note: 'first', createdAt: 1 })]);
    expect(text).toContain('Connect bug reports (2). Please fix these.');
    expect(text.indexOf('first')).toBeLessThan(text.indexOf('second'));
  });

  it('says what was not uploaded, and the moment in a video', () => {
    const text = reportMessage(report({ shots: [{ file: 'a', w: 1, h: 1, timeMs: 65000, marks: [] }], video: { durationMs: 70000 }, errors: ['GET /feed: 500'] }));
    expect(text).toContain('Picture (video at 1:05): not uploaded, I attach it by hand');
    expect(text).toContain('Video (1:10): not uploaded, I attach it by hand');
    expect(text).toContain('Errors just before:\n  GET /feed: 500');
  });

  it('sums up what was typed', () => {
    expect(reportSummary(report({ note: ' a ', shots: [{ file: 'a', w: 1, h: 1, marks: [mark] }] }))).toBe('a · Too small');
    expect(clock(119600)).toBe('2:00');
    expect(placeOf({ x: 0.4, y: 0.4, w: 0.1, h: 0.1 })).toBe('middle');
  });
});

describe('marks', () => {
  const elements = [
    { x: 0, y: 0, w: 1, h: 1, name: 'page' },
    { x: 0.1, y: 0.1, w: 0.4, h: 0.1, name: 'button "Send"' },
    { x: 0.2, y: 0.12, w: 0.01, h: 0.005, name: 'dot' },
  ];
  it('a tap takes the smallest part that can be seen', () => {
    expect(elementAtPoint(elements, 0.205, 0.123)?.name).toBe('button "Send"');
    expect(elementAtPoint(elements, 0.9, 0.9)?.name).toBe('page');
    expect(elementAtPoint([], 0.5, 0.5)).toBeNull();
  });
  it('a box takes the part it fits best', () => {
    expect(elementInBox(elements, { x: 0.08, y: 0.09, w: 0.45, h: 0.13 })?.name).toBe('button "Send"');
  });
  it('boxes stay on the picture in any direction', () => {
    const back = boxOf({ x: 0.5, y: 0.6 }, { x: 0.2, y: 0.1 });
    expect([back.x, back.y, back.w, back.h].map(n => Number(n.toFixed(3)))).toEqual([0.2, 0.1, 0.3, 0.5]);
    const corner = aroundPoint({ x: 1, y: 1 }, { w: 1080, h: 2400 });
    expect(corner.x + corner.w).toBeLessThanOrEqual(1);
    expect(corner.y + corner.h).toBeLessThanOrEqual(1);
  });
});
