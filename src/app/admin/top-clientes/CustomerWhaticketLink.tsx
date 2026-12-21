import { ExternalLink, MessageCircle } from 'lucide-react';
import { chatTicketLabel, isChatTicketUrl } from '@/lib/chatTicketLink';

export default function CustomerWhaticketLink({ href }: { href: string | null | undefined }) {
  if (!href || !isChatTicketUrl(href)) return null;
  const cleanHref = href.trim();
  return <a href={cleanHref} target="_blank" rel="noopener noreferrer"
    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-sm font-semibold text-blue-800 hover:bg-blue-100">
    <MessageCircle className="h-4 w-4" aria-hidden="true" /> {chatTicketLabel(cleanHref)}
    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
  </a>;
}
