// Links in a message's text, plus its attachment when that is a public URL
// (private Drive attachments are not links anyone else can open).
const LINK_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

export const messageLinks = (msg: any): string[] => {
  const text = typeof msg?.message === 'string' ? msg.message : '';
  const found = (text.match(LINK_PATTERN) || []).map((link: string) => {
    const trimmed = link.replace(/[.,;:!?)\]}]+$/, '');
    return /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  });
  const attachment = typeof msg?.attachment === 'string' ? msg.attachment : '';
  if (/^https?:\/\//i.test(attachment)) found.push(attachment);
  return Array.from(new Set<string>(found));
};
