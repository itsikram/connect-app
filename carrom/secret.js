// Secret messages with the server's own code (utils/secureMessages.js, controllers/messageController.js); the two tables are kept in memory.
module.exports = ({ SRV, msgs, id, say, io, stub, ANA, BEN }) => {
  const db = require(SRV + '/utils/db'), rows = new Map(), wiped = [];
  const byId = i => msgs.find(m => m._id === String(i));
  const out = m => m && { ...m, id: m._id };
  Object.assign(db.prisma.message, {
    findUnique: async ({ where }) => out(byId(where.id)),
    updateMany: async ({ where, data }) => { const m = byId(where.id); if (!m) return { count: 0 }; Object.assign(m, data); return { count: 1 }; },
    deleteMany: async () => ({ count: 0 }),
  });
  const create = db.prisma.message.create;
  db.prisma.message.create = async a => out(await create(a));
  db.prisma.secureMessage = {
    create: async ({ data }) => { rows.set(data.id, { createdAt: new Date(), openedAt: null, ...data }); return data; },
    findUnique: async ({ where }) => { const r = rows.get(String(where.id)); return r ? { ...r } : null; },
    findMany: async ({ where }) => (where.id && where.id.in ? where.id.in.map(String) : []).map(i => rows.get(i)).filter(Boolean).map(r => ({ ...r })),
    deleteMany: async ({ where }) => ({ count: rows.delete(String(where.id)) ? 1 : 0 }),
  };
  db.prisma.$transaction = steps => Promise.all(steps);
  db.prisma.$executeRawUnsafe = async () => 0;
  db.prisma.$executeOnly = async (_m, { sql, values }) => {
    if (/SET openedAt = \?/.test(sql)) { const [openedAt, expiresAt, i] = values, r = rows.get(i); if (!r || r.openedAt) return 0; Object.assign(r, { openedAt, expiresAt }); return 1; }
    const wipe = /SET payload = ''/.test(sql), [expiresAt, i] = wipe ? [null, values[0]] : values, r = rows.get(i);
    if (!r || !r.openedAt || r.payload === '') return 0;
    if (wipe) { r.payload = ''; wiped.push(i); } else r.expiresAt = expiresAt;
    if (/SET openedAt = NULL/.test(sql)) r.openedAt = null;
    return 1;
  };
  if (!db.populated) db.populated = r => r;
  const more = (f, e) => Object.assign(require(SRV + '/' + f), e);
  more('utils/chatRules', { personId: x => x, mayReach: async () => true });
  for (const f of ['utils/personalDriveMessage', 'utils/chatNotifications', 'utils/conversationPage', 'utils/requestContacts', 'utils/messagedContacts', 'utils/hiddenChats', 'utils/cloudinaryCleanup']) stub(f, { deleteCloudinaryResources: async () => {}, deleteFilesLater: () => {} });
  // The runner installs without scripts, so there may be no generated Prisma client.
  const pc = require.resolve('@prisma/client', { paths: [SRV] }); try { if (!require(pc).Prisma) throw 0; } catch { require.cache[pc] = { id: pc, filename: pc, loaded: true, exports: { Prisma: { sql: (t, ...values) => ({ sql: t.join('?'), values }) } } }; }
  stub('config/prisma', { isMySQLReady: () => false, prisma: db.prisma }); stub('sockets/presence', {});
  const S = require(SRV + '/utils/secureMessages'), C = require(SRV + '/controllers/messageController');
  const refresh = async () => { for (const m of msgs) { if (m.messageType !== 'secure') { delete m.secure; continue; } const [x] = await S.withSecureState([{ ...m, id: m._id }]); m.secure = x.secure; } };
  const doors = { open: C.openSecureMessage, finish: C.finishSecureMessage, keep: C.keepSecureMessage, unlock: C.unlockSecureMessage };
  return {
    async add(text) {
      const { ok, content, error } = S.prepareSecureContent({ message: text }); if (!ok) throw new Error(error);
      const m = await S.createSecureMessage({ room: [ANA, BEN].sort().join('_'), senderId: BEN, receiverId: ANA, content }); await refresh();
      say('SECRET new ' + m._id); return { id: m._id };
    },
    async ask(name, body, profile, j) {
      if (!doors[name]) return j({ message: 'no such door' }, 404);
      let code = 200; const res = { set() {}, status(c) { code = c; return this; }, json(b) { say(`SECRET ${name} ${code} ${JSON.stringify(b)}`); j(b, code); return this; } };
      await doors[name]({ body, profile: { _id: profile, id: profile }, app: { get: () => io } }, res, e => { say('SECRET ERR ' + e.stack); j({ message: 'error' }, 500); });
      await refresh();
    },
    look: i => { const r = rows.get(i), m = byId(i); return { row: r ? { opened: !!r.openedAt, payload: r.payload.length } : null, message: m && { type: m.messageType, text: m.message, secure: m.secure } }; },
  };
};
