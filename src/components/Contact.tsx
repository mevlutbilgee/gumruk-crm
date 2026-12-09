import { Mail, Phone } from 'lucide-react';
import { cx, waLink } from '@/lib/utils';

/** WhatsApp logosu (sade glif) */
export function WhatsAppIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.23 8.23 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.83 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.25 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.16.04-.31-.02-.43-.06-.13-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.28Z" />
    </svg>
  );
}

/** WhatsApp sohbetini açan buton (wa.me). Numara tanınmazsa hiçbir şey göstermez. */
export function WhatsAppButton({ phone, label, className }: { phone?: string; label?: boolean; className?: string }) {
  const href = waLink(phone);
  if (!href) return null;
  return (
    <a className={cx('wa-btn', label && 'wa-btn--label', className)} href={href} target="_blank" rel="noopener noreferrer"
      title="WhatsApp'ta sohbet aç" aria-label="WhatsApp'ta sohbet aç" onClick={(e) => e.stopPropagation()}>
      <WhatsAppIcon size={label ? 15 : 14} />{label && <span>WhatsApp</span>}
    </a>
  );
}

/** Profil satırı için: telefon (aranabilir) + WhatsApp butonu */
export function PhoneWithWhatsApp({ phone }: { phone: string }) {
  return (
    <span className="phone-wa">
      <Phone size={14} /> <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>
      <WhatsAppButton phone={phone} label />
    </span>
  );
}

/** Telefonda büyük, parmakla kolay basılan iletişim butonları: Ara · WhatsApp · E-posta */
export function ContactActions({ phone, email }: { phone?: string; email?: string }) {
  const wa = waLink(phone);
  if (!phone && !email) return null;
  return (
    <div className="contact-actions">
      {phone && <a className="contact-actions__btn contact-actions__btn--call" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Phone size={20} /><span>Ara</span></a>}
      {wa && <a className="contact-actions__btn contact-actions__btn--wa" href={wa} target="_blank" rel="noopener noreferrer"><WhatsAppIcon size={20} /><span>WhatsApp</span></a>}
      {email && <a className="contact-actions__btn contact-actions__btn--mail" href={`mailto:${email}`}><Mail size={20} /><span>E-posta</span></a>}
    </div>
  );
}
