// Phones on one network, in memory: the same calls and events as the native
// local-network modules (src/lib/ludo/lan/native.ts), with every line written
// down and a switch that takes a phone off the network without closing anything.
import type { LanEvent, LanNative } from '../../src/lib/ludo/lan/native';

export type LanPhone = LanNative & { ip: string; scans: number };

export const createLanNet = () => {
  const phones = new Map<string, any>();
  const gone = new Set<string>();
  const wire: string[] = [];
  let ids = 0;
  const later = (fn: () => void) => setTimeout(fn, 1);

  const phone = (ip: string): LanPhone => {
    const listeners = new Set<(event: LanEvent) => void>();
    const conns = new Map<string, { other: any; otherConn: string }>();
    let port = 0;
    const emit = (event: LanEvent) => listeners.forEach((fn) => fn(event));
    const self: any = {
      supported: true,
      ip,
      scans: 0,
      conns,
      emit,
      port: () => port,
      async listen(p: number) {
        port = p;
        return p;
      },
      stopListening() {
        port = 0;
        [...conns.keys()].filter((id) => id.startsWith('s')).forEach((id) => self.close(id));
      },
      async connect(to: string, p: number) {
        const target = phones.get(to);
        if (!target || target.port() !== p || gone.has(to) || gone.has(ip)) throw new Error('connect_failed');
        ids += 1;
        const mine = `c${ids}`;
        const theirs = `s${ids}`;
        conns.set(mine, { other: target, otherConn: theirs });
        target.conns.set(theirs, { other: self, otherConn: mine });
        later(() => target.emit({ type: 'open', conn: theirs, ip }));
        return mine;
      },
      async send(conn: string, text: string) {
        const line = conns.get(conn);
        if (!line) return false;
        if (text.includes('\n')) throw new Error('a line break in a line');
        wire.push(text);
        if (gone.has(ip) || gone.has(line.other.ip)) return true; // goes nowhere
        later(() => line.other.emit({ type: 'line', conn: line.otherConn, text }));
        return true;
      },
      close(conn: string) {
        const line = conns.get(conn);
        if (!line) return;
        // Lines already given to send still go out first.
        later(() => {
          if (!conns.delete(conn)) return;
          emit({ type: 'close', conn });
          if (gone.has(ip) || gone.has(line.other.ip)) return;
          if (line.other.conns.delete(line.otherConn)) line.other.emit({ type: 'close', conn: line.otherConn });
        });
      },
      async scan(ips: string[], p: number, hello: string) {
        self.scans += 1;
        const answers = await Promise.all(
          ips
            .filter((to) => phones.has(to))
            .map(
              (to) =>
                new Promise<{ ip: string; reply: string } | null>((resolve) => {
                  self.connect(to, p).then(
                    (conn: string) => {
                      const off = self.onEvent((event: LanEvent) => {
                        if (event.conn !== conn) return;
                        off();
                        resolve(event.type === 'line' ? { ip: to, reply: event.text } : null);
                        self.close(conn);
                      });
                      later(() => self.send(conn, hello));
                    },
                    () => resolve(null),
                  );
                }),
            ),
        );
        return answers.filter(Boolean);
      },
      onEvent(listener: (event: LanEvent) => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    phones.set(ip, self);
    return self;
  };

  return {
    phone,
    wire,
    cut: (ip: string, off: boolean) => void (off ? gone.add(ip) : gone.delete(ip)),
    isCut: (ip: string) => gone.has(ip),
    /** Connections open right now, on phones that call. */
    open: () => [...phones.values()].reduce((sum, one) => sum + [...one.conns.keys()].filter((id: string) => id.startsWith('c')).length, 0),
  };
};
