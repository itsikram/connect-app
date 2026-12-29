import { SITE } from '../../config/legalLinks';

// The twin of web/src/components/GameRoom/roomCode.js.

const LENGTH = 8;
const BANGLA = '০১২৩৪৫৬৭৮৯';

/** The digits somebody typed or pasted, at most one room ID: "1234-5678" and "১২৩৪ ৫৬৭৮" count too. */
export const codeDigits = (text: unknown) =>
  String(text || '')
    .replace(/[০-৯]/g, (digit) => String(BANGLA.indexOf(digit)))
    .replace(/\D/g, '')
    .slice(0, LENGTH);

/** "12345678" as people read it out: "1234 5678". */
export const spacedCode = (code: unknown) => codeDigits(code).replace(/^(\d{4})(?=\d)/, '$1 ');

export const isWholeCode = (code: unknown) => codeDigits(code).length === LENGTH;

/** What goes along when somebody shares the room. The password never does. */
export const shareText = ({ name, code, locked }: { name: string; code: string; locked: boolean }) =>
  `Play ${name} with me on Connect. Room ID: ${spacedCode(code)}${locked ? ' (ask me for the password)' : ''}`;

/** The game's page on the website; the app opens it too (lib/appLinkTargets.ts). */
export const gameAddress = (path: string, gameId: string) => `${SITE}/${path}/${encodeURIComponent(gameId)}`;
