// ---------------------------------------------------------------------------
// E-posta teslimi. VITE_MAIL_ENDPOINT tanımlıysa mesajlar Cloudflare Worker'a
// (workers/payment-reminder → POST /send) gönderilir; Worker her alıcıya ayrı
// e-postayı Resend üzerinden yollar. Tanımlı değilse (demo) gönderim simüle edilir
// ve yalnızca E-posta Kayıtları'na yazılır.
// ---------------------------------------------------------------------------
import { DATA_MODE, supabase } from '@/data/supabase';

export interface OutgoingMail { to: string; subject: string; html: string; text: string; replyTo?: string }
export interface MailResult { ok: boolean; simulated?: boolean; error?: string }

const ENDPOINT = (import.meta.env.VITE_MAIL_ENDPOINT as string | undefined)?.replace(/\/$/, '');
export const MAIL_LIVE = !!ENDPOINT;

async function authHeader(): Promise<Record<string, string>> {
  if (DATA_MODE !== 'supabase') return {};
  try {
    const { data } = await supabase().auth.getSession();
    return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
  } catch { return {}; }
}

/** Mesajları 50'lik paketler halinde teslim eder; her mesaj için sonuç döner. */
export async function deliver(mails: OutgoingMail[], onProgress?: (done: number, total: number) => void): Promise<MailResult[]> {
  const out: MailResult[] = [];
  if (!ENDPOINT) {
    for (let i = 0; i < mails.length; i += 25) {
      out.push(...mails.slice(i, i + 25).map(() => ({ ok: true, simulated: true })));
      onProgress?.(out.length, mails.length);
      await new Promise((r) => setTimeout(r, 60));
    }
    return out;
  }
  const headers = { 'Content-Type': 'application/json', ...(await authHeader()) };
  for (let i = 0; i < mails.length; i += 50) {
    const chunk = mails.slice(i, i + 50);
    try {
      const res = await fetch(`${ENDPOINT}/send`, { method: 'POST', headers, body: JSON.stringify({ messages: chunk }) });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      const data = (await res.json()) as { results: MailResult[] };
      out.push(...chunk.map((_, j) => data.results[j] ?? { ok: false, error: 'Yanıt yok' }));
    } catch (e) {
      out.push(...chunk.map(() => ({ ok: false, error: e instanceof Error ? e.message : String(e) })));
    }
    onProgress?.(out.length, mails.length);
  }
  return out;
}
