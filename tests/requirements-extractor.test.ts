import {describe,expect,it} from 'vitest';
import {extractUserRequirements,extractRequirementsWithGoal,requirementSetFingerprint} from '../electron/requirements-extractor';

const features=[
 'Karakter hareket sistemi','Karakter animasyonları','Düşman yapay zekâsı','Boss savaşları',
 'Yetenek ağacı','Envanter sistemi','Ses efektleri','Kayıt sistemi','Menüler','Performans optimizasyonu',
 'Bölüm tasarımı','Harita editörü','Hikâye modu','Çok oyunculu mod','Sıralama sistemi','Başarımlar',
 'Görev günlüğü','Diyalog sistemi','Kamera sistemi','Fizik motoru','Parçacık efektleri','Gölgeler',
 'Gece gündüz döngüsü','Hava durumu','Araç kullanımı','Silah sistemleri','Zırh sistemleri','Büyü sistemi',
 'Kayıt noktaları','Otomatik kayıt','Ayarlar paneli','Klavye yeniden ataması','Gamepad desteği',
 'Erişilebilirlik seçenekleri','Yerelleştirme','Tutorial','İlk açılış sahnesi','Son savaş sahnesi',
 'Hata ayıklama paneli','Birim testleri','Entegrasyon testleri'
];

describe('requirements-extractor · PAKET 3',()=>{
 it('kırk ayrı özelliği benzersiz kimliklerle çıkarır ve metni korur',()=>{
  const goal='Profesyonel bir 2D oyun geliştir: '+features.join(', ')+'. Bütün testleri yaz.';
  const requirements=extractUserRequirements(goal);
  const texts=requirements.map(item=>item.text);
  for(const feature of features)expect(texts.some(text=>text.includes(feature))).toBe(true);
  expect(requirements.length).toBeGreaterThanOrEqual(40);
  expect(new Set(requirements.map(item=>item.id)).size).toBe(requirements.length);
  expect(new Set(requirements.map(item=>item.fingerprint)).size).toBe(requirements.length);
  expect(requirements[0]!.id).toBe('REQ-001');
  expect(requirements.at(-1)!.index).toBe(requirements.length);
 });

 it('kod bloklarını tek gereksinim olarak korur',()=>{
  const block='```ts\nconst health = 100;\n```';
  const requirements=extractUserRequirements('Oyun kur.\n'+block+'\nTestleri yaz.');
  expect(requirements.some(item=>item.text===block)).toBe(true);
 });

 it('orijinal hedefi kaydeder ve parmak izi aynı listede kararlıdır',()=>{
  const goal='Altyapı kur. Karakter hareket sistemi. Ses efektleri.';
  const first=extractRequirementsWithGoal(goal),second=extractRequirementsWithGoal(goal);
  expect(first.originalGoal).toBe(goal);
  expect(requirementSetFingerprint(first.requirements)).toBe(requirementSetFingerprint(second.requirements));
 });

 it('boş isteği reddeder',()=>{
  expect(()=>extractUserRequirements('   ')).toThrow(/boş/);
 });
});
