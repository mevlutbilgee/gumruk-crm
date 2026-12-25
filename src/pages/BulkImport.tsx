import { useCallback, useMemo, useRef, useState } from 'react';
import { listHref } from '@/lib/hooks';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ClipboardPaste, FileSpreadsheet, FileText,
  Plus, Rows3, Trash2, Upload,
} from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import {
  type BulkContext, type Entity, ENTITY_LABEL, type ParsedFile, type RawRow, columnsFor, detectDelimiter,
  downloadCsvTemplate, downloadXlsxTemplate, headerMapping, isBlankRow, matchHeader, norm, parseDelimited, parseFile, receiptKey, validateRows,
} from '@/lib/bulk';
import { accountOptions, buildCustomerIndex } from '@/lib/finance';
import { cx, fmtMoney } from '@/lib/utils';
import { PageHeader, Switch, useConfirm, useToast } from '@/components/ui';

type Step = 'upload' | 'map' | 'review' | 'done';
const PAGE = 100;
const blankRows = (n: number): RawRow[] => Array.from({ length: n }, () => ({}));
/** Tablonun sonunda her zaman birkaç boş satır kalsın (yeni veri girişi / yapıştırma için). */
const withTrailingBlanks = (rows: RawRow[], n = 3) => {
  let blanks = 0;
  for (let i = rows.length - 1; i >= 0 && isBlankRow(rows[i]); i--) blanks++;
  return blanks >= n ? rows : [...rows, ...blankRows(n - blanks)];
};

export default function BulkImport({ entity, mode }: { entity: Entity; mode: 'bulk' | 'import' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = usePermissions();
  const packages = useDb((d) => d.packages);
  const users = useDb((d) => d.users);
  const names = useDb((d) => (entity === 'customers' ? d.customers : entity === 'leads' ? d.leads : []).map((x) => x.companyName));
  const taxNumbers = useDb((d) => [...d.customers, ...d.leads].map((c) => c.taxNumber ?? ''));
  const customers = useDb((d) => d.customers);
  const leadCodes = useDb((d) => (entity === 'leads' ? d.leads.map((l) => l.leadCode ?? '') : []));
  const invoices = useDb((d) => d.invoices);
  const receipts = useDb((d) => d.receipts);
  const columns = columnsFor(entity);
  const label = ENTITY_LABEL[entity];
  const base = label.base;
  const isPkg = entity === 'packages';
  const isFinance = entity === 'invoices' || entity === 'receipts';

  const ctx: BulkContext = useMemo(() => ({
    packages, users, currentUserId: user?.id ?? '',
    existingNames: new Set(names.map(norm)),
    existingTaxNumbers: new Set(taxNumbers.filter(Boolean)),
    existingLeadCodes: new Set(leadCodes.filter(Boolean).map(norm)),
    ...(isFinance ? {
      customerIndex: buildCustomerIndex(customers),
      customerNames: customers.map((c) => c.companyName),
      customerLabel: new Map(customers.map((c) => [c.id, c.companyName])),
      existingInvoiceNos: new Set(invoices.map((i) => i.invoiceNo).filter(Boolean)),
      existingReceiptKeys: new Set(receipts.map(receiptKey)),
      accountOptions: accountOptions(receipts),
    } : {}),
  }), [packages, users, user?.id, names, taxNumbers, leadCodes, isFinance, customers, invoices, receipts]);

  const [step, setStep] = useState<Step>(mode === 'bulk' ? 'review' : 'upload');
  const [rows, setRows] = useState<RawRow[]>(() => (mode === 'bulk' ? blankRows(10) : []));
  const [file, setFile] = useState<(ParsedFile & { name: string }) | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Paketlerde "mükerrer" = mevcut kod; varsayılan olarak güncellenir
  const [skipDup, setSkipDup] = useState(!isPkg);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [page, setPage] = useState(0);
  const [done, setDone] = useState<{ added: number; skipped: number; updated?: number; amount?: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => validateRows(entity, rows, ctx), [entity, rows, ctx]);
  const stats = useMemo(() => {
    const filled = results.filter(Boolean);
    const errors = filled.filter((r) => r!.hasError).length;
    const dups = filled.filter((r) => !r!.hasError && r!.duplicate).length;
    const okRows = filled.filter((r) => !r!.hasError && !(skipDup && r!.duplicate));
    const amount = okRows.reduce((a, r) => a + (r!.invoice?.amount ?? r!.receipt?.amount ?? 0), 0);
    return { total: filled.length, errors, dups, ready: okRows.length, amount };
  }, [results, skipDup]);

  const visible = useMemo(() => rows.map((_, i) => i).filter((i) => {
    if (!onlyProblems) return true;
    const r = results[i];
    return !!r && (r.hasError || Object.keys(r.issues).length > 0);
  }), [rows, results, onlyProblems]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE));
  const curPage = Math.min(page, pages - 1);
  const pageRows = visible.slice(curPage * PAGE, curPage * PAGE + PAGE);

  // ---------------- Yapıştırma ----------------
  const applyPaste = useCallback((text: string, r0: number, c0: number) => {
    const delim = text.includes('\t') ? '\t' : detectDelimiter(text);
    const matrix = parseDelimited(text, delim);
    if (matrix.length === 0) return;
    const hm = headerMapping(matrix[0], columns);
    const keys = hm ?? matrix[0].map((_, j) => columns[c0 + j]?.key ?? null);
    const data = hm ? matrix.slice(1) : matrix;
    setRows((prev) => {
      const next = [...prev];
      data.forEach((cells, k) => {
        const ri = r0 + k;
        while (next.length <= ri) next.push({});
        const row = { ...next[ri] };
        cells.forEach((v, j) => { const key = keys[j]; if (key) row[key] = v.trim(); });
        next[ri] = row;
      });
      return withTrailingBlanks(next);
    });
    const ignored = hm ? hm.filter((k) => !k).length : Math.max(0, matrix[0].length - (columns.length - c0));
    toast(`${data.length} satır yapıştırıldı${hm ? ' · sütunlar başlıklara göre eşleştirildi' : ''}${ignored ? ` · ${ignored} sütun yok sayıldı` : ''}.`, 'info');
  }, [columns, toast]);

  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text || !/[\t\n]/.test(text.replace(/\s+$/, ''))) return; // tek hücre: normal yapıştırma
    e.preventDefault();
    const t = e.target as HTMLElement;
    applyPaste(text, Number(t.dataset.row ?? firstBlankRow()), Number(t.dataset.col ?? 0));
  };
  const firstBlankRow = () => { const i = rows.findIndex(isBlankRow); return i < 0 ? rows.length : i; };
  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { toast('Pano boş görünüyor.', 'error'); return; }
      applyPaste(text, firstBlankRow(), 0);
    } catch {
      toast('Tarayıcı panoya erişime izin vermedi. Bir hücreye tıklayıp Ctrl+V (⌘V) ile yapıştırın.', 'error');
    }
  };

  const setCell = (ri: number, key: string, value: string) =>
    setRows((prev) => withTrailingBlanks(prev.map((r, i) => (i === ri ? { ...r, [key]: value } : r))));
  const removeRow = (ri: number) => setRows((prev) => withTrailingBlanks(prev.filter((_, i) => i !== ri)));
  const focusCell = (ri: number, ci: number) => {
    const el = gridRef.current?.querySelector<HTMLInputElement>(`input[data-row="${ri}"][data-col="${ci}"]`);
    if (el) { el.focus(); el.select(); return; }
    const pos = visible.indexOf(ri);
    if (pos >= 0) { setPage(Math.floor(pos / PAGE)); setTimeout(() => focusCell(ri, ci), 30); }
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, ri: number, ci: number) => {
    const step = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const pos = visible.indexOf(ri) + step;
    if (pos >= 0 && pos < visible.length) focusCell(visible[pos], ci);
  };

  // ---------------- Dosya ----------------
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { toast('Dosya 10 MB sınırını aşıyor.', 'error'); return; }
    setBusy(true);
    try {
      const parsed = await parseFile(f, entity);
      if (parsed.rows.length === 0) throw new Error('Başlık satırının altında veri bulunamadı.');
      const used = new Set<string>();
      setMapping(parsed.headers.map((h) => {
        const k = matchHeader(h, columns);
        if (!k || used.has(k)) return '';
        used.add(k); return k;
      }));
      setFile({ ...parsed, name: f.name });
      setStep('map');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Dosya okunamadı.', 'error');
    } finally { setBusy(false); }
  };
  const setMap = (i: number, key: string) => setMapping((m) => m.map((x, j) => (j === i ? key : x === key && key ? '' : x)));
  const missingRequired = columns.filter((c) => c.required && !mapping.includes(c.key));
  const applyMapping = () => {
    if (!file) return;
    setRows(withTrailingBlanks(file.rows.map((cells) => {
      const r: RawRow = {};
      cells.forEach((v, i) => { if (mapping[i]) r[mapping[i]] = v; });
      return r;
    }).filter((r) => !isBlankRow(r))));
    setPage(0); setOnlyProblems(false);
    setStep('review');
  };

  // ---------------- Kaydet ----------------
  const save = async () => {
    if (stats.ready === 0) { toast('Kaydedilecek geçerli satır yok.', 'error'); return; }
    const skipped = stats.total - stats.ready;
    if (skipped > 0 && !(await confirm({
      title: `${stats.ready} kayıt eklensin mi?`,
      message: <>{stats.errors > 0 && <>{stats.errors} hatalı satır </>}{stats.errors > 0 && skipDup && stats.dups > 0 && 've '}{skipDup && stats.dups > 0 && <>{stats.dups} {isPkg ? 'mevcut paket' : 'mükerrer satır'} </>}atlanacak. Hatalı satırları düzeltmek için vazgeçip kırmızı hücrelere bakabilirsiniz.</>,
      confirmText: `${stats.ready} kaydı ekle`,
    }))) return;
    const ok = results.filter((r): r is NonNullable<typeof r> => !!r && !r.hasError && !(skipDup && r.duplicate));
    if (isPkg) {
      const r = actions.bulkUpsertPackages(ok.map((x) => x.pkg!), mode);
      setDone({ added: r.added, updated: r.updated, skipped });
      setStep('done');
      toast(`${r.added} paket eklendi${r.updated ? `, ${r.updated} paket güncellendi` : ''}.`);
      return;
    }
    const added = entity === 'customers' ? actions.bulkAddCustomers(ok.map((r) => r.customer!), mode)
      : entity === 'leads' ? actions.bulkAddLeads(ok.map((r) => r.lead!), mode)
      : entity === 'invoices' ? actions.bulkAddInvoices(ok.map((r) => r.invoice!), mode)
      : actions.bulkAddReceipts(ok.map((r) => r.receipt!), mode);
    setDone({ added, skipped, amount: stats.amount });
    setStep('done');
    toast(`${added} ${label.singular} eklendi.`);
  };

  const reset = () => { setRows(mode === 'bulk' ? blankRows(10) : []); setFile(null); setDone(null); setStep(mode === 'bulk' ? 'review' : 'upload'); };

  const templates = (
    <>
      <button type="button" className="btn btn-secondary" onClick={() => downloadXlsxTemplate(entity, ctx).catch(() => toast('Şablon oluşturulamadı.', 'error'))}>
        <FileSpreadsheet size={16} /> Excel şablonu
      </button>
      <button type="button" className="btn btn-secondary" onClick={() => downloadCsvTemplate(entity, ctx)}><FileText size={16} /> CSV şablonu</button>
    </>
  );

  return (
    <>
      <PageHeader
        back={{ to: listHref(base), label: label.plural }}
        crumbs={<><Link to={listHref(base)}>{label.plural}</Link> / <span>{mode === 'bulk' ? 'Toplu Ekle' : 'İçe Aktar'}</span></>}
        title={mode === 'bulk' ? `Toplu Ekle · ${label.plural}` : `İçe Aktar · ${label.plural}`}
        description={mode === 'bulk'
          ? 'Excel veya Google Sheets’ten satırları kopyalayıp tabloya yapıştırın ya da doğrudan yazın. Hatalı hücreler anında işaretlenir.'
          : 'Excel (.xlsx) veya CSV dosyanızı yükleyin, sütunları eşleştirin, kontrol edip kaydedin.'}
        actions={<>
          {templates}
          <Link to={`${base}/${mode === 'bulk' ? 'import' : 'bulk'}`} className="btn btn-ghost">
            {mode === 'bulk' ? <><Upload size={16} /> Dosyadan içe aktar</> : <><Rows3 size={16} /> Toplu ekle</>}
          </Link>
        </>}
      />

      {mode === 'import' && step !== 'done' && (
        <div className="steps">
          {(['upload', 'map', 'review'] as const).map((s, i) => (
            <div key={s} className={cx('steps__item', step === s && 'active', ['upload', 'map', 'review'].indexOf(step) > i && 'done')}>
              <span className="steps__n">{['upload', 'map', 'review'].indexOf(step) > i ? <CheckCircle2 size={14} /> : i + 1}</span>
              {['Dosya seç', 'Sütunları eşleştir', 'Kontrol et & kaydet'][i]}
            </div>
          ))}
        </div>
      )}

      {step === 'upload' && (
        <div className="grid grid-main">
          <label className={cx('dropzone', busy && 'busy')}
            onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
            onDragLeave={(e) => e.currentTarget.classList.remove('over')}
            onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); void onFile(e.dataTransfer.files[0]); }}>
            <input type="file" accept=".xlsx,.csv,.txt,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden
              onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <span className="dropzone__icon"><Upload size={26} /></span>
            <span className="dropzone__title">{busy ? 'Dosya okunuyor…' : 'Dosyayı sürükleyip bırakın veya seçmek için tıklayın'}</span>
            <span className="subtle">Excel (.xlsx) veya CSV (; , ya da sekme ile ayrılmış) · en fazla 10 MB</span>
          </label>
          <div className="card">
            <div className="card__head"><h3>Hatasız içe aktarma için</h3></div>
            <div className="card__body stack" style={{ gap: 10, fontSize: 13.5 }}>
              {isFinance ? (
                <div>1. {entity === 'invoices'
                  ? <>e-Fatura portalından aldığınız <b>Giden Faturalar</b> Excel’ini doğrudan yükleyebilir ya da şablonu kullanabilirsiniz. Sütunlar: Alıcı Adı, Fatura Numarası, Fatura Tarihi, Oluşturma Tarihi, Senaryo, Tutar.</>
                  : <><b>Firma ödemeleri takibi</b> Excel’inizi doğrudan yükleyebilir ya da şablonu kullanabilirsiniz. Sütunlar: Firma, Miktar, Ödeme tarihi, Ödenen hesap. Dosyada birden çok sayfa varsa doğru sayfa otomatik seçilir.</>}</div>
              ) : isPkg ? (
                <div>1. <b>Şablonu indirin.</b> Fiyat sütunları ₺ biçimli, durum açılır listedir; mevcut paketleriniz ve fiyatları “Listeler” sayfasındadır.</div>
              ) : entity === 'leads' ? (
                <div>1. <b>Şablonu indirin.</b> Sütunlar “Potansiyel Müşteriler” Excel’inizle aynı sıradadır; Durum, Planlama, İl ve Evet/Hayır soruları açılır listedir.</div>
              ) : (
                <div>1. <b>Şablonu indirin.</b> Excel şablonunda şehir, periyot, durum gibi alanlar açılır liste olarak gelir; paket ve sertifika kodları “Listeler” sayfasındadır.</div>
              )}
              {isFinance && <div className="callout tone-info" style={{ padding: '8px 10px' }}>Firma adları kayıtlı müşterilerle otomatik eşleşir; kısaltmalar da tanınır (örn. “İSBA” → “İSBA Tarım… A.Ş.”). Eşleşmeyenler alıcı adıyla ayrı cari olarak tutulur, Cari Bakiye sayfasından müşteriye bağlanabilir.</div>}
              {isPkg && <div className="callout tone-info" style={{ padding: '8px 10px' }}>Sistemde kayıtlı bir <b>paket kodu</b> yazarsanız o paket güncellenir (boş hücreler mevcut değeri korur); yeni kod yeni paket oluşturur. Fiyat değişikliği mevcut müşterilerin kayıtlı fiyatlarını etkilemez.</div>}
              <div>2. İlk satırdaki <b>ÖRNEK</b> kaydı silin, başlıkları değiştirmeyin.</div>
              <div>3. Zorunlu sütunlar: {columns.filter((c) => c.required).map((c) => <span key={c.key} className="tag">{c.header}</span>)}</div>
              <div className="subtle">Kendi dosyanızı da yükleyebilirsiniz; başlıklar otomatik tanınır, tanınmayanları bir sonraki adımda eşleştirirsiniz.</div>
              <div className="row wrap gap-sm">{templates}</div>
            </div>
          </div>
        </div>
      )}

      {step === 'map' && file && (
        <div className="card">
          <div className="card__head">
            <div><h3>Sütunları eşleştir</h3><div className="subtle">{file.name}{file.sheetName ? ` · “${file.sheetName}” sayfası` : ''} · {file.rows.length} satır</div></div>
          </div>
          {missingRequired.length > 0 && (
            <div className="callout tone-warning" style={{ margin: '0 20px 14px' }}>
              <AlertTriangle size={16} /> Zorunlu alanlar eşleşmedi: <b>{missingRequired.map((c) => c.header).join(', ')}</b>. Devam edebilirsiniz; bu satırlar hatalı görünecek ve tabloda doldurabileceksiniz.
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Dosyadaki sütun</th><th>Örnek değerler</th><th style={{ width: 260 }}>CRM alanı</th></tr></thead>
              <tbody>
                {file.headers.map((h, i) => (
                  <tr key={i}>
                    <td className="strong nowrap">{h}</td>
                    <td className="subtle" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {file.rows.map((r) => r[i]).filter(Boolean).slice(0, 3).join(' · ') || '—'}
                    </td>
                    <td>
                      <select className={cx('select', mapping[i] ? 'mapped' : '')} value={mapping[i] ?? ''} onChange={(e) => setMap(i, e.target.value)}>
                        <option value="">— Yok say —</option>
                        {columns.map((c) => <option key={c.key} value={c.key}>{c.header}{c.required ? ' *' : ''}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row-between" style={{ padding: 16, borderTop: '1px solid var(--border)' }}>
            <button className="btn btn-secondary" onClick={() => setStep('upload')}><ArrowLeft size={16} /> Başka dosya</button>
            <button className="btn btn-primary" onClick={applyMapping}>Devam: {file.rows.length} satırı kontrol et <ArrowRight size={16} /></button>
          </div>
        </div>
      )}

      {step === 'review' && (
        <div className="card">
          <div className="bulk-toolbar">
            <div className="bulk-stats">
              <span className="bulk-stat"><b>{stats.total}</b> satır</span>
              <span className="bulk-stat tone-success"><CheckCircle2 size={14} /><b>{stats.ready}</b> {isPkg ? 'kaydedilecek' : 'eklenecek'}</span>
              {stats.errors > 0 && <span className="bulk-stat tone-danger"><AlertCircle size={14} /><b>{stats.errors}</b> hatalı</span>}
              {isFinance && stats.ready > 0 && <span className="bulk-stat"><b>{fmtMoney(stats.amount, true)}</b> toplam</span>}
              {stats.dups > 0 && <span className="bulk-stat tone-warning"><AlertTriangle size={14} /><b>{stats.dups}</b> {isPkg ? (skipDup ? 'mevcut (atlanacak)' : 'güncellenecek') : 'mükerrer'}</span>}
            </div>
            <div className="row wrap gap-sm bulk-actions">
              <label className="row gap-sm" style={{ fontSize: 13 }}><Switch checked={onlyProblems} onChange={(v) => { setOnlyProblems(v); setPage(0); }} /> Yalnızca sorunlu satırlar</label>
              {isPkg
                ? <label className="row gap-sm" style={{ fontSize: 13 }}><Switch checked={!skipDup} onChange={(v) => setSkipDup(!v)} /> Mevcut kodları güncelle</label>
                : <label className="row gap-sm" style={{ fontSize: 13 }}><Switch checked={skipDup} onChange={setSkipDup} /> Mükerrerleri atla</label>}
              <button className="btn btn-secondary btn-sm" onClick={pasteFromClipboard}><ClipboardPaste size={15} /> Panodan yapıştır</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setRows((r) => [...r, ...blankRows(10)])}><Plus size={15} /> 10 satır</button>
              <button className="btn btn-ghost btn-sm" onClick={async () => {
                if (stats.total === 0 || await confirm({ title: 'Tablo temizlensin mi?', message: 'Girilen tüm satırlar silinecek.', confirmText: 'Temizle', danger: true })) { setRows(blankRows(10)); setPage(0); }
              }}><Trash2 size={15} /> Temizle</button>
            </div>
          </div>

          <div className="paste-hint">
            <ClipboardPaste size={16} />
            <span><b>Akıllı yapıştırma:</b> Excel’den satırları kopyalayıp herhangi bir hücreye <kbd>Ctrl</kbd>+<kbd>V</kbd> (<kbd>⌘</kbd>+<kbd>V</kbd>) yapın. Başlık satırını da kopyalarsanız sütunlar otomatik eşleşir; başlıksız yapıştırırsanız tıkladığınız sütundan itibaren sırayla doldurulur.</span>
          </div>

          <div className="bulk-grid-wrap" ref={gridRef} onPaste={onPaste}>
            <table className="bulk-grid">
              <thead>
                <tr>
                  <th className="bg-idx">#</th>
                  <th className="bg-status" aria-label="Durum" />
                  {columns.map((c) => (
                    <th key={c.key} style={{ minWidth: c.width }} title={c.hint}>
                      {c.header}{c.required && <span className="req-star">*</span>}
                    </th>
                  ))}
                  <th className="bg-del" aria-label="Sil" />
                </tr>
              </thead>
              <tbody>
                {pageRows.map((ri) => {
                  const r = rows[ri]; const res = results[ri];
                  const tone = !res ? '' : res.hasError ? 'row-error' : res.duplicate ? (skipDup ? 'row-skip' : isPkg ? 'row-ok' : 'row-warning') : 'row-ok';
                  const firstIssue = res && Object.entries(res.issues).sort((a, b) => (a[1].level === 'error' ? -1 : 1) - (b[1].level === 'error' ? -1 : 1))[0];
                  return (
                    <tr key={ri} className={tone}>
                      <td className="bg-idx">{ri + 1}</td>
                      <td className="bg-status" title={firstIssue ? firstIssue[1].msg : res ? 'Hazır' : ''}>
                        {res && (res.hasError ? <AlertCircle size={15} className="text-danger" /> : res.duplicate ? <AlertTriangle size={15} className="text-warning" /> : <CheckCircle2 size={15} className="text-success" />)}
                      </td>
                      {columns.map((c, ci) => {
                        const issue = res?.issues[c.key];
                        return (
                          <td key={c.key} className={cx(issue && `cell-${issue.level}`)} title={issue?.msg}>
                            <input value={r[c.key] ?? ''} data-row={ri} data-col={ci} list={c.options ? `bulk-${entity}-${c.key}` : undefined}
                              placeholder={ri === pageRows[0] && isBlankRow(r) ? c.example : undefined}
                              aria-label={`${ri + 1}. satır ${c.header}`} aria-invalid={issue?.level === 'error' || undefined}
                              onChange={(e) => setCell(ri, c.key, e.target.value)} onKeyDown={(e) => onKeyDown(e, ri, ci)} />
                          </td>
                        );
                      })}
                      <td className="bg-del">
                        {!isBlankRow(r) && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => removeRow(ri)} aria-label="Satırı sil"><Trash2 size={14} /></button>}
                      </td>
                    </tr>
                  );
                })}
                {pageRows.length === 0 && <tr><td colSpan={columns.length + 3} className="subtle" style={{ padding: 24, textAlign: 'center' }}>Sorunlu satır yok.</td></tr>}
              </tbody>
            </table>
            {columns.filter((c) => c.options).map((c) => (
              <datalist key={c.key} id={`bulk-${entity}-${c.key}`}>{c.options!(ctx).map((o) => <option key={o} value={o} />)}</datalist>
            ))}
          </div>

          {pages > 1 && (
            <div className="row-between" style={{ padding: '10px 16px', borderTop: '1px solid var(--border)', fontSize: 13 }}>
              <span className="subtle">{curPage * PAGE + 1}–{Math.min(visible.length, (curPage + 1) * PAGE)} / {visible.length} satır</span>
              <div className="row gap-sm">
                <button className="btn btn-secondary btn-sm" disabled={curPage === 0} onClick={() => setPage(curPage - 1)}>Önceki</button>
                <button className="btn btn-secondary btn-sm" disabled={curPage >= pages - 1} onClick={() => setPage(curPage + 1)}>Sonraki</button>
              </div>
            </div>
          )}

          <IssueList results={results} columns={columns} onFocus={focusCell} />

          <div className="bulk-footer">
            {mode === 'import'
              ? <button className="btn btn-secondary" onClick={() => setStep(file ? 'map' : 'upload')}><ArrowLeft size={16} /> Geri</button>
              : <button className="btn btn-secondary" onClick={() => navigate(base)}>Vazgeç</button>}
            <button className="btn btn-primary" disabled={stats.ready === 0} onClick={save}>
              <CheckCircle2 size={16} /> {stats.ready > 0 ? (isPkg && !skipDup && stats.dups > 0 ? `${stats.ready} paketi kaydet` : `${stats.ready} ${label.singular} ekle`) : 'Eklenecek kayıt yok'}
            </button>
          </div>
        </div>
      )}

      {step === 'done' && done && (
        <div className="card">
          <div className="bulk-done">
            <span className="bulk-done__icon"><CheckCircle2 size={34} /></span>
            <h2>{done.added} {label.singular} eklendi{done.updated ? `, ${done.updated} güncellendi` : ''}</h2>
            <p className="muted">
              {entity === 'customers' ? 'Her müşteri için ödeme planı oluşturuldu. ' : ''}
              {isFinance ? `Toplam ${fmtMoney(done.amount ?? 0, true)} cari hesaplara işlendi. ` : ''}
              {isPkg ? 'Yeni fiyatlar sonraki müşteri kayıtlarında kullanılır; mevcut müşterilerin fiyatları değişmez. ' : ''}
              {done.skipped > 0 ? `${done.skipped} satır (hatalı veya mükerrer) atlandı.` : 'Atlanan satır yok.'}
            </p>
            <div className="row wrap" style={{ justifyContent: 'center' }}>
              {isFinance && <Link to="/finance" className="btn btn-primary">Cari bakiyeleri gör</Link>}
              <Link to={base} className={cx('btn', isFinance ? 'btn-secondary' : 'btn-primary')}>{label.plural} listesine git</Link>
              <button className="btn btn-secondary" onClick={reset}>{mode === 'bulk' ? 'Yeni toplu ekleme' : 'Başka dosya içe aktar'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function IssueList({ results, columns, onFocus }: {
  results: ReturnType<typeof validateRows>; columns: ReturnType<typeof columnsFor>; onFocus: (row: number, col: number) => void;
}) {
  const [open, setOpen] = useState(true);
  const items = useMemo(() => results.flatMap((r, ri) => (r ? Object.entries(r.issues).map(([key, issue]) => ({ ri, key, issue })) : []))
    .sort((a, b) => (a.issue.level === b.issue.level ? a.ri - b.ri : a.issue.level === 'error' ? -1 : 1)), [results]);
  if (items.length === 0) return null;
  const errors = items.filter((i) => i.issue.level === 'error').length;
  return (
    <div className="issue-list">
      <button className="issue-list__head" onClick={() => setOpen((o) => !o)}>
        <AlertCircle size={15} className={errors ? 'text-danger' : 'text-warning'} />
        <b>{errors} hata</b>{items.length - errors > 0 && <span className="subtle">· {items.length - errors} uyarı</span>}
        <span className="subtle" style={{ marginLeft: 'auto' }}>{open ? 'Gizle' : 'Göster'}</span>
      </button>
      {open && (
        <ul>
          {items.slice(0, 60).map(({ ri, key, issue }) => {
            const ci = columns.findIndex((c) => c.key === key);
            return (
              <li key={`${ri}-${key}`}>
                <button onClick={() => onFocus(ri, Math.max(0, ci))}>
                  {issue.level === 'error' ? <AlertCircle size={13} className="text-danger" /> : <AlertTriangle size={13} className="text-warning" />}
                  <span className="strong nowrap">Satır {ri + 1} · {columns[ci]?.header}</span>
                  <span className="muted">{issue.msg}</span>
                </button>
              </li>
            );
          })}
          {items.length > 60 && <li className="subtle" style={{ padding: '6px 10px' }}>… ve {items.length - 60} sorun daha. “Yalnızca sorunlu satırlar” ile filtreleyin.</li>}
        </ul>
      )}
    </div>
  );
}
