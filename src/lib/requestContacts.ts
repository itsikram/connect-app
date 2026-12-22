/**
 * People in the message list because of a pending connect request, sent or
 * received. The server marks their row with
 *   request: { kind: 'received' | 'sent', at }
 * and tells both sides the moment something changes (connectRelationshipUpdate),
 * with the other one's row, so the list shows it before it has loaded again.
 * Kept in step with web/src/utils/requestContacts.js.
 */
export type ConnectRequestMark = { kind: 'received' | 'sent'; at?: string };
export type RequestContact = {
  person: any;
  messages: any[];
  request?: ConnectRequestMark;
  connectedAt?: string;
  [key: string]: any;
};
export type RelationshipEvent = {
  actorId?: string;
  targetId?: string;
  status?: string;
  contact?: RequestContact | null;
};

const idOf = (value: any) => String(value?._id || value || '');
const personId = (contact: any) => idOf(contact?.person?._id);

/** The list after a relationship event; the same list when it changes nothing. */
export function applyRelationshipToContacts<T extends RequestContact>(
  contacts: T[],
  event: RelationshipEvent,
  myId?: string | null,
): T[] {
  const list = Array.isArray(contacts) ? contacts : [];
  const actor = idOf(event?.actorId);
  const target = idOf(event?.targetId);
  const me = idOf(myId);
  if (!me || (actor !== me && target !== me)) return contacts;
  const other = actor === me ? target : actor;
  const current = list.find((contact) => personId(contact) === other);
  const others = () => list.filter((contact) => contact !== current);

  if (event.status === 'incoming') {
    const contact = event.contact;
    if (personId(contact) !== other || (current && !current.request)) return contacts;
    return [
      { ...contact, messages: current?.messages?.length ? current.messages : contact?.messages || [] } as T,
      ...others(),
    ];
  }
  if (event.status === 'connects') {
    if (!current?.request) return contacts;
    const { request, ...connected } = current;
    // Just accepted: stays where it is, although it has no message yet.
    return list.map((contact) =>
      contact === current ? ({ ...connected, connectedAt: new Date().toISOString() } as unknown as T) : contact,
    );
  }
  // Declined, taken back or disconnected.
  if (event.status === 'none') return current ? others() : contacts;
  return contacts;
}

/** Where a row stands in the list: its last message or, without one, the request. */
export const contactTime = (contact: any): number =>
  new Date(contact?.messages?.[0]?.timestamp || contact?.request?.at || contact?.connectedAt || 0).getTime() || 0;

export const requestText = (contact: any): string => {
  if (!contact?.request || contact.messages?.length) return '';
  return contact.request.kind === 'received' ? 'Wants to connect' : 'Connect request sent';
};
