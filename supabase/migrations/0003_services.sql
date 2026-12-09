-- Hizmet kataloğu revizyonu: 17 hizmet çeşidi. Fiyatlar örnek değerlerdir; panelden veya içe aktarmayla güncellenir.
-- Eski paketler (ITH, IHR, ANT, DTD, BLG) silinmez, mevcut aboneliklerin bozulmaması için pasife alınır.
insert into packages (code, name, description, monthly_price, yearly_price, color, features) values
  ('DIIB', 'DİİB', 'Dahilde İşleme İzin Belgesi başvurusu, revizyonu, takibi ve kapatma işlemleri.', 9500, 102000, '#2563eb', array['Belge başvurusu ve revizyon','İhracat taahhüdü takibi','Belge kapatma işlemleri']),
  ('YYS', 'YYS', 'Yetkilendirilmiş Yükümlü Sertifikası (AEO) başvuru hazırlığı ve süreç yönetimi.', 15000, 162000, '#1d4ed8', array['Ön değerlendirme','Başvuru dosyası hazırlığı','Denetim süreci desteği']),
  ('IZG', 'İzinli Gönderici', 'İzinli gönderici statüsü başvurusu ve transit işlemlerin yürütülmesi.', 8500, 91800, '#7c3aed', array['Statü başvurusu','Transit (NCTS) işlemleri','Teminat yönetimi']),
  ('YFR', 'YFR', 'YFR başvuru ve süreç danışmanlığı.', 7500, 81000, '#9333ea', array['Başvuru hazırlığı','Süreç takibi']),
  ('OKSB', 'OKSB', 'Onaylanmış Kişi Statü Belgesi başvurusu ve süreç takibi.', 8000, 86400, '#0891b2', array['Başvuru dosyası','Mevzuat uyum kontrolü','Süreç takibi']),
  ('SKNT', 'Sonradan Kontrol', 'Gümrük sonradan kontrol ve denetim süreçlerinde firma adına destek.', 10000, 108000, '#dc2626', array['Ön risk analizi','Denetim sürecinde temsil','Savunma ve itiraz hazırlığı']),
  ('GDAV', 'Gümrük Danışmanlığı / Davası', 'Gümrük mevzuatı danışmanlığı, idari itiraz ve dava süreçlerinin takibi.', 12000, 129600, '#b45309', array['Mevzuat danışmanlığı','İdari itiraz dilekçeleri','Dava süreci takibi']),
  ('GMUS', 'Gümrük Müşavirliği', 'İthalat, ihracat ve transit beyannamelerinin hazırlanması ve gümrük işlemleri.', 12500, 135000, '#0d9488', array['Beyanname işlemleri','GTİP ve tarife tespiti','Vergi hesaplamaları']),
  ('YGM', 'YGM', 'Yetkilendirilmiş Gümrük Müşaviri hizmetleri ve tespit işlemleri.', 11000, 118800, '#0f766e', array['Tespit ve onay işlemleri','Raporlama','Süreç danışmanlığı']),
  ('IHTS', 'İhracat Teşvikleri', 'İhracata yönelik devlet destekleri ve teşviklerin başvuru ve takibi.', 6500, 70200, '#16a34a', array['Destek analizi','Başvuru hazırlığı','Hak ediş takibi']),
  ('YTS', 'Yatırım Teşvik', 'Yatırım teşvik belgesi başvurusu, revizyonu ve kapatma işlemleri.', 9000, 97200, '#15803d', array['Belge başvurusu','Revizyon işlemleri','Tamamlama vizesi']),
  ('KSGB', 'KOSGEB', 'KOSGEB destek programlarına başvuru ve proje takibi.', 5000, 54000, '#ea580c', array['Program uygunluk analizi','Başvuru hazırlığı','Proje raporlama']),
  ('TKNT', 'Tarife Kontenjanı', 'Tarife kontenjanı başvuruları ve tahsis süreçlerinin takibi.', 6000, 64800, '#ca8a04', array['Kontenjan başvurusu','Tahsis takibi','Kullanım raporlaması']),
  ('TRQ', 'Turquality', 'Turquality destek programı başvuru ve süreç danışmanlığı.', 14000, 151200, '#db2777', array['Ön değerlendirme','Başvuru dosyası','Harcama ve destek takibi']),
  ('YSD', 'Yeşil Dönüşüm', 'Yeşil dönüşüm ve sınırda karbon düzenlemesi uyum süreçleri.', 8500, 91800, '#65a30d', array['Uyum analizi','Raporlama desteği','Destek programı başvuruları']),
  ('NKUL', 'Nihai Kullanım', 'Nihai kullanım izni kapsamında ithalat süreçlerinin yönetimi.', 7000, 75600, '#4f46e5', array['İzin başvurusu','Kullanım takibi','Hesap kapatma']),
  ('KAJ', 'Kalkınma Ajansı', 'Kalkınma ajansı destek ve hibe programı başvuruları.', 5500, 59400, '#0284c7', array['Program takibi','Proje başvurusu','Uygulama ve raporlama'])
on conflict (code) do update set
  name = excluded.name, description = excluded.description, features = excluded.features, color = excluded.color, active = true;

update packages set active = false where code in ('ITH', 'IHR', 'ANT', 'DTD', 'BLG');
