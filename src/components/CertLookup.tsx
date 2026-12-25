// VKN girilince firmanın sahip olduğu belgeleri tüm sertifika listelerinden bulup gösterir.
import { Award, Building2, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDb } from '@/data/store';
import { cleanTax, findCertificates, useRegistry, type CertHit, type HolderFirm } from '@/lib/certRegistry';
import { fmtDate } from '@/lib/utils';

export function useCertHits(taxNumber?: string, companyName?: string): { ready: boolean; empty: boolean; hits: CertHit[] } {
  const reg = useRegistry();
  return { ready: reg !== null, empty: !!reg && !Object.keys(reg).length, hits: reg ? findCertificates(reg, taxNumber, companyName) : [] };
}

function HitRows({ hits }: { hits: CertHit[] }) {
  return (
    <ul className="cert-hits">
      {hits.map(({ cert, firm, by }) => (
        <li key={cert.code}>
          <span className="cert-badge" style={{ ['--cert' as string]: cert.color }} title={cert.name}><Award size={12} />{cert.short}</span>
          <span>{[firm.docs[0].docNo, firm.docs[0].docDate && fmtDate(firm.docs[0].docDate), firm.docs.length > 1 && `toplam ${firm.docs.length} belge`].filter(Boolean).join(' · ') || 'Listede'}
            {by === 'name' && <span className="subtle"> (bu listede vergi no yok, unvandan eşleşti)</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Aday / müşteri formunda vergi no alanının altındaki uyarı */
export function CertLookup({ taxNumber, companyName, selfId, onFill }: { taxNumber?: string; companyName?: string; selfId?: string; onFill?: (f: HolderFirm) => void }) {
  const tax = cleanTax(taxNumber);
  const { ready, empty, hits } = useCertHits(tax, companyName);
  const customer = useDb((d) => (tax.length < 10 ? undefined : d.customers.find((c) => c.id !== selfId && cleanTax(c.taxNumber) === tax)));
  const lead = useDb((d) => (tax.length < 10 ? undefined : d.leads.find((l) => l.id !== selfId && !l.convertedCustomerId && cleanTax(l.taxNumber) === tax)));
  if (tax.length < 10) return null;
  const known = customer ?? lead;
  return (
    <div className="stack span-3" style={{ gap: 8 }} role="status">
      {known && known.id !== selfId && (
        <div className="callout tone-danger"><Building2 size={16} /><div>Bu vergi numarası zaten kayıtlı: <Link to={`/${customer ? 'customers' : 'leads'}/${known.id}`} target="_blank"><b>{known.companyName}</b></Link> ({customer ? 'müşteri' : 'potansiyel müşteri'}).</div></div>
      )}
      {!ready ? <div className="subtle">Sertifika listeleri aranıyor…</div>
        : hits.length > 0 ? (
          <div className="callout tone-warning"><Award size={16} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="strong">{hits[0].firm.name}: {hits.length} sertifikası var</div>
              <HitRows hits={hits} />
              {onFill && <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => onFill(hits[0].firm)}>Firma bilgilerini listeden doldur</button>}
            </div>
          </div>
        ) : <div className="callout tone-info"><Search size={16} /><div>{empty ? 'Henüz sertifika listesi yüklenmedi. Sertifikalar sayfasından bakanlık listesini yükleyince bu firma otomatik aranır.' : 'Bu vergi numarası yüklü sertifika listelerinde bulunamadı.'}</div></div>}
    </div>
  );
}

/** Kart ekranlarında listelerdeki belgeler (yoksa hiçbir şey göstermez) */
export function CertDocs({ taxNumber, companyName }: { taxNumber?: string; companyName?: string }) {
  const { hits } = useCertHits(taxNumber, companyName);
  return hits.length ? <HitRows hits={hits} /> : null;
}

/** Formdaki sertifika bölümü: listeden gelenler + kartta önceden işaretli olanlar. Elle ekleme yoktur. */
export function CertSummary({ taxNumber, companyName, marked, onRemove }: { taxNumber?: string; companyName?: string; marked: string[]; onRemove: (code: string) => void }) {
  const { hits } = useCertHits(taxNumber, companyName);
  const certs = useDb((d) => d.certificates);
  const found = new Set(hits.map((h) => h.cert.code));
  const old = certs.filter((c) => marked.includes(c.code) && !found.has(c.code));
  if (!hits.length && !old.length) return <div className="subtle">{cleanTax(taxNumber).length < 10 ? 'Vergi no girilince burada görünür.' : 'Yüklü listelerde belgesi yok.'}</div>;
  return (
    <>
      {hits.length > 0 && <HitRows hits={hits} />}
      {old.length > 0 && <ul className="cert-hits">{old.map((c) => (
        <li key={c.code}><span className="cert-badge" style={{ ['--cert' as string]: c.color }}><Award size={12} />{c.short}</span>
          <span className="subtle">kartta kayıtlı, bu vergi no ile listelerde yok</span><button type="button" className="link-btn" onClick={() => onRemove(c.code)}>Kaldır</button></li>
      ))}</ul>}
    </>
  );
}
