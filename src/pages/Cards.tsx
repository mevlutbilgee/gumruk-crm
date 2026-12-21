// Kartvizitler: fotoğrafını çek/yükle, yazıyı otomatik oku, kişi (ve istenirse aday) olarak kaydet.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, IdCard, ImagePlus, Pencil, ScanText, Search, Trash2, UserCheck, UserPlus } from 'lucide-react';
import { actions, getDb, useDb, usePermissions } from '@/data/store';
import { findLinkedContact } from '@/lib/contactSync';
import type { BusinessCard, EntityRef } from '@/data/types';
import { parseCardScan, recognizeCard, type ParsedCard } from '@/lib/cardOcr';
import { getBlob } from '@/lib/fileStore';
import { uploadFiles } from '@/lib/files';
import { splitName } from '@/data/seedModules';
import { fmtDate, matches, trLower, today } from '@/lib/utils';
import { EmptyState, Field, Modal, PageHeader, useConfirm, useToast } from '@/components/ui';
import { FileThumb } from '@/components/FileManager';
import { CompanyInput } from '@/components/ContactModal';
import { WhatsAppButton } from '@/components/Contact';
import { ExcelMenu } from '@/components/ExcelMenu';

const EMPTY: ParsedCard = { fullName: '', title: '', company: '', phone: '', phone2: '', email: '', website: '', address: '' };

/** Firma adını sistemdeki müşteri/adaylarla eşleştirir (benzer yazımlar dahil). */
function useCompanyMatch(name: string): (EntityRef & { type: 'customer' | 'lead'; name: string }) | undefined {
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  return useMemo(() => {
    const key = (s: string) => trLower(s).replace(/\b(a\.?ş\.?|ltd\.?|şti\.?|san\.?|ve|tic\.?|ith\.?|ihr\.?|limited|şirketi)\b/g, '').replace(/[^a-z0-9çğıöşü]/g, '');
    const k = key(name);
    if (k.length < 4) return undefined;
    const c = customers.find((x) => key(x.companyName).startsWith(k) || k.startsWith(key(x.companyName)));
    if (c) return { type: 'customer', id: c.id, name: c.companyName };
    const l = leads.find((x) => key(x.companyName).startsWith(k) || k.startsWith(key(x.companyName)));
    return l ? { type: 'lead', id: l.id, name: l.companyName } : undefined;
  }, [name, customers, leads]);
}

function ScanModal({ open, onClose, card }: { open: boolean; onClose: () => void; card?: BusinessCard | null }) {
  const { user } = usePermissions();
  const toast = useToast();
  const navigate = useNavigate();
  const [images, setImages] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [f, setF] = useState<ParsedCard>(EMPTY);
  const [raw, setRaw] = useState('');
  const [notes, setNotes] = useState('');
  const [ocr, setOcr] = useState<{ p: number; label: string } | null>(null);
  const [link, setLink] = useState<{ ref?: EntityRef; name: string }>({ name: '' });
  const [asLead, setAsLead] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const match = useCompanyMatch(f.company);

  useEffect(() => {
    if (!open) return;
    setImages([]); setPreviews([]); setOcr(null); setAsLead(false);
    if (card) { setF({ ...EMPTY, fullName: card.fullName, title: card.title ?? '', company: card.company ?? '', phone: card.phone ?? '', email: card.email ?? '', website: card.website ?? '', address: card.address ?? '' }); setRaw(card.rawText ?? ''); setNotes(card.notes ?? ''); }
    else { setF(EMPTY); setRaw(''); setNotes(''); }
    setLink({ name: '' });
  }, [open, card]);
  useEffect(() => { if (match && !link.ref) setLink({ ref: match, name: match.name }); }, [match?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const addImages = (list: FileList | null) => {
    if (!list?.length) return;
    const arr = [...images, ...Array.from(list)].slice(0, 2);
    setImages(arr); setPreviews(arr.map((x) => URL.createObjectURL(x)));
  };
  const read = async () => {
    if (!images.length) { toast('Önce kartvizitin fotoğrafını ekleyin.', 'error'); return; }
    try {
      setOcr({ p: 0, label: 'Başlıyor…' });
      const scan = await recognizeCard(images, (p, label) => setOcr({ p, label }));
      setRaw([scan.qr.length ? `QR: ${scan.qr.join('\n')}` : '', scan.text, scan.raw ? `— Ham çıktı —\n${scan.raw.trim()}` : ''].filter(Boolean).join('\n\n'));
      // Yeni okuma önceki sonucun yerini alır (önceki denemeden kalan hatalı değerler taşınmasın)
      setF({ ...EMPTY, ...parseCardScan(scan) });
      toast(scan.qr.length ? 'Kartvizit ve QR kod okundu; bilgileri kontrol edin.' : 'Kartvizit okundu; bilgileri kontrol edin.');
    } catch {
      toast('Yazı okunamadı (internet bağlantısı gerekebilir). Bilgileri elle girebilirsiniz.', 'error');
    } finally { setOcr(null); }
  };

  const save = async (createContact: boolean) => {
    if (!user) return;
    if (!f.fullName.trim() && !f.company.trim()) { toast('En az ad soyad veya firma girin.', 'error'); return; }
    let fileIds = card?.fileIds ?? [];
    if (images.length) { const r = await uploadFiles(images, { folder: 'card', createdBy: user.id }); fileIds = [...fileIds, ...r.saved.map((x) => x.id)]; }
    const saved = actions.saveCard({ id: card?.id, fileIds, fullName: f.fullName.trim(), company: f.company.trim() || undefined, title: f.title.trim() || undefined, phone: f.phone.trim() || undefined, email: f.email.trim() || undefined, website: f.website.trim() || undefined, address: f.address.trim() || undefined, rawText: raw || undefined, notes: notes.trim() || undefined, contactId: card?.contactId });
    if (!createContact) { toast('Kartvizit kaydedildi.'); onClose(); return; }
    // İsteğe bağlı: firma sistemde yoksa potansiyel müşteri olarak aç
    let ref = link.ref as (EntityRef & { type: 'customer' | 'lead' }) | undefined;
    let companyName = link.ref ? link.name : f.company.trim();
    if (!ref && asLead && f.company.trim()) {
      const lead = actions.saveLead({
        companyName: f.company.trim(), sector: '', contactName: f.fullName.trim(), contactTitle: f.title.trim() || undefined, email: f.email.trim(), phone: f.phone.trim() || f.phone2.trim(),
        city: '', address: f.address.trim() || undefined, website: f.website.trim() || undefined, source: 'fair', stage: 'new', probability: 10, interests: [], ownerId: user.id, tags: ['Kartvizit'], certificates: [],
        followStatus: 'Takipte', lastContactDate: today(),
      }, { syncContact: false });
      ref = { type: 'lead', id: lead.id }; companyName = lead.companyName;
    }
    const { firstName, lastName } = splitName(f.fullName.trim() || f.company.trim());
    // Firmanın yetkilisi olarak zaten Kişiler'deyse yeni kişi açmak yerine o kişi güncellenir
    const prev = ref && f.fullName.trim() ? findLinkedContact(getDb(), ref.type, ref.id, f.fullName.trim()) : undefined;
    const v = (x: string) => x.trim() || undefined;
    const contact = prev
      ? actions.saveContact({
        ...prev, email: v(f.email) ?? prev.email, phone: v(f.phone) ?? prev.phone, phone2: v(f.phone2) ?? prev.phone2, address: v(f.address) ?? prev.address,
        employments: prev.employments.map((e) => (e.entityType === ref?.type && e.entityId === ref?.id ? { ...e, title: v(f.title) ?? e.title } : e)),
        tags: prev.tags.includes('Kartvizit') ? prev.tags : [...prev.tags, 'Kartvizit'],
        notes: [prev.notes, v(notes)].filter(Boolean).join('\n') || undefined, cardId: saved.id,
      })
      : actions.saveContact({
        firstName, lastName, kind: companyName ? 'employee' : 'other', email: v(f.email), phone: v(f.phone), phone2: v(f.phone2),
        address: v(f.address), employments: companyName ? [{ id: `em_${Date.now().toString(36)}`, entityType: ref?.type, entityId: ref?.id, companyName, title: v(f.title), startDate: today(), current: true }] : [],
        tags: ['Kartvizit'], notes: v(notes), ownerId: user.id, cardId: saved.id,
      });
    actions.saveCard({ ...saved, contactId: contact.id });
    // Kartvizit görüntüsü kişinin dosyalarında da görünsün
    fileIds.forEach((id) => actions.updateFile(id, { folder: 'card' }));
    toast(ref?.type === 'lead' && asLead ? 'Kişi ve potansiyel müşteri oluşturuldu.' : 'Kişi kaydedildi.');
    onClose();
    navigate(`/contacts/${contact.id}`);
  };

  const set = (k: keyof ParsedCard, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open={open} onClose={onClose} size="lg" title={card ? 'Kartvizit' : 'Kartvizit tara'} subtitle="Fotoğrafı çekin veya yükleyin, “Yazıyı oku” ile bilgiler otomatik doldurulsun; kontrol edip kaydedin."
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
        <button className="btn btn-secondary" onClick={() => void save(false)} disabled={!!ocr}>Sadece kartviziti kaydet</button>
        {!card?.contactId && <button className="btn btn-primary" onClick={() => void save(true)} disabled={!!ocr}><UserPlus size={15} /> Kişi olarak kaydet</button>}
      </>}>
      <div className="card-scan">
        <div className="card-scan__images">
          {previews.map((u, i) => <img key={u} src={u} alt={i === 0 ? 'Ön yüz' : 'Arka yüz'} />)}
          {card && !previews.length && card.fileIds.map((id) => <CardFile key={id} id={id} />)}
          {images.length < 2 && (
            <div className="card-scan__add">
              <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addImages(e.target.files); e.target.value = ''; }} />
              <input ref={fileRef} type="file" accept="image/*" hidden multiple onChange={(e) => { addImages(e.target.files); e.target.value = ''; }} />
              <button className="btn btn-primary" onClick={() => camRef.current?.click()}><Camera size={16} /> {images.length ? 'Arka yüzü çek' : 'Fotoğraf çek'}</button>
              <button className="btn btn-secondary" onClick={() => fileRef.current?.click()}><ImagePlus size={16} /> Görsel seç</button>
            </div>
          )}
          {images.length > 0 && <button className="btn btn-secondary" onClick={() => void read()} disabled={!!ocr}><ScanText size={16} /> {ocr ? 'Okunuyor…' : 'Yazıyı oku'}</button>}
          {!images.length && !card && <div className="subtle">İpucu: Kartı kadrajı dolduracak şekilde, düz ve iyi ışıkta çekin. Kartta QR kod varsa bilgiler oradan da okunur.</div>}
          {ocr && <div className="ocr-progress"><div className="progress"><span style={{ width: `${Math.round(ocr.p * 100)}%` }} /></div><div className="subtle">{ocr.label}</div></div>}
        </div>
        <div className="form-grid">
          <Field label="Ad soyad"><input className="input" value={f.fullName} onChange={(e) => set('fullName', e.target.value)} /></Field>
          <Field label="Ünvan"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
          <Field label="Firma (kartta yazan)" className="span-2"><input className="input" value={f.company} onChange={(e) => set('company', e.target.value)} /></Field>
          <Field label="Cep telefonu"><input className="input" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Sabit telefon"><input className="input" value={f.phone2} onChange={(e) => set('phone2', e.target.value)} /></Field>
          <Field label="E-posta"><input className="input" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Web"><input className="input" value={f.website} onChange={(e) => set('website', e.target.value)} /></Field>
          <Field label="Adres" className="span-2"><input className="input" value={f.address} onChange={(e) => set('address', e.target.value)} /></Field>
          {!card?.contactId && <>
            <Field label="Sistemdeki firmaya bağla" className="span-2" hint={match ? `Eşleşme bulundu: ${match.name} (${match.type === 'customer' ? 'müşteri' : 'potansiyel'})` : 'Firma sistemde yoksa boş bırakın.'}>
              <CompanyInput value={link.ref} name={link.ref ? link.name : ''} onChange={(ref, name) => setLink({ ref, name })} />
            </Field>
            {!link.ref && f.company.trim() && <label className="check span-2"><input type="checkbox" checked={asLead} onChange={(e) => setAsLead(e.target.checked)} /> “{f.company.trim()}” firmasını potansiyel müşteri olarak da ekle</label>}
          </>}
          <Field label="Not" className="span-2" hint="Örn. hangi fuarda / toplantıda alındı"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {raw && <details className="span-2"><summary className="subtle">Okunan metin</summary><pre className="ocr-raw">{raw}</pre></details>}
        </div>
      </div>
    </Modal>
  );
}

function CardFile({ id }: { id: string }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { let url: string | null = null; void getBlob(id).then((b) => { if (b) { url = URL.createObjectURL(b); setU(url); } }); return () => { if (url) URL.revokeObjectURL(url); }; }, [id]);
  return u ? <img src={u} alt="Kartvizit" /> : null;
}

export default function Cards() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const cards = useDb((d) => d.cards);
  const files = useDb((d) => d.files);
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<{ open: boolean; card?: BusinessCard | null }>({ open: false });
  const list = cards.filter((c) => matches(q, c.fullName, c.company, c.title, c.email, c.phone, c.notes, c.rawText));
  const fileMap = new Map(files.map((f) => [f.id, f]));
  return (
    <>
      <PageHeader title="Kartvizitler" back={{ to: '/contacts', label: 'Kişiler' }} description="Toplantı ve fuarlarda alınan kartvizitleri tarayıp saklayın; yazıları otomatik okunur, tek tıkla kişi ve aday olur."
        actions={<><ExcelMenu sheet="cards" />{can('cards.manage') && <button className="btn btn-primary" onClick={() => setModal({ open: true, card: null })}><Camera size={16} /> Kartvizit tara</button>}</>} />
      <div className="card">
        <div className="filters"><div className="filters__search"><Search size={15} /><input className="input" placeholder="Ad, firma, telefon…" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
        {list.length === 0 ? <EmptyState icon={<IdCard size={24} />} title="Kartvizit yok" text="Telefonunuzla kartvizitin fotoğrafını çekerek başlayın." action={can('cards.manage') ? <button className="btn btn-primary" onClick={() => setModal({ open: true, card: null })}><Camera size={16} /> Kartvizit tara</button> : undefined} /> : (
          <div className="bcard-grid">
            {list.map((c) => {
              const img = c.fileIds.map((id) => fileMap.get(id)).find(Boolean);
              return (
                <div key={c.id} className="bcard">
                  <button className="bcard__img" onClick={() => setModal({ open: true, card: c })}>{img ? <FileThumb file={img} /> : <IdCard size={28} />}</button>
                  <div className="bcard__body">
                    <div className="strong ellipsis">{c.fullName || '—'}</div>
                    <div className="subtle ellipsis">{[c.title, c.company].filter(Boolean).join(' · ')}</div>
                    <div className="row gap-sm wrap" style={{ marginTop: 6 }}>
                      {c.phone && <a className="btn btn-ghost btn-sm" href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a>}
                      {c.phone && <WhatsAppButton phone={c.phone} />}
                    </div>
                    <div className="row-between" style={{ marginTop: 6 }}>
                      <span className="subtle">{fmtDate(c.createdAt)}</span>
                      <div className="row gap-sm">
                        {c.contactId ? <Link to={`/contacts/${c.contactId}`} className="btn btn-ghost btn-sm"><UserCheck size={14} /> Kişi</Link> : can('cards.manage') && <button className="btn btn-secondary btn-sm" onClick={() => setModal({ open: true, card: c })}><UserPlus size={14} /> Kişi yap</button>}
                        {can('cards.manage') && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setModal({ open: true, card: c })} aria-label="Düzenle"><Pencil size={14} /></button>}
                        {can('cards.manage') && <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" onClick={async () => { if (await confirm({ title: 'Kartvizit silinsin mi?', message: 'Kartvizit ve görüntüsü silinecek. Oluşturulan kişi kaydı silinmez.', confirmText: 'Sil', danger: true })) { actions.deleteCard(c.id); toast('Kartvizit silindi.'); } }}><Trash2 size={14} /></button>}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <ScanModal open={modal.open} card={modal.card} onClose={() => setModal({ open: false })} />
    </>
  );
}
