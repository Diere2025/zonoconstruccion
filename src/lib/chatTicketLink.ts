export const ZTICKET_DEFAULT_BASE_URL = 'https://zticket.zono.com.ar';

const WHATICKET_TICKET_RE = /^https:\/\/app\.whaticket\.com\/tickets\/\S+$/i;
const ZTICKET_TICKET_RE = /^https:\/\/zticket\.zono\.com\.ar\/tickets\/\S+$/i;

export function isZticketUrl(href: string | null | undefined): boolean {
  return Boolean(href && ZTICKET_TICKET_RE.test(href.trim()));
}

export function isWhaticketUrl(href: string | null | undefined): boolean {
  return Boolean(href && WHATICKET_TICKET_RE.test(href.trim()));
}

export function isChatTicketUrl(href: string | null | undefined): boolean {
  return isZticketUrl(href) || isWhaticketUrl(href);
}

export function chatTicketLabel(href: string | null | undefined): string {
  return isZticketUrl(href) ? 'Abrir en ZTicket' : 'Abrir en Whaticket';
}
