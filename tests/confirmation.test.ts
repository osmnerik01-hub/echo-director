import {describe,it,expect,vi} from 'vitest';
import {ConfirmationQueue} from '../electron/confirmation';
describe('uygulama içi onaylar',()=>{
 it('yalnızca doğru istek ve seçenek yanıtı işi devam ettirir',async()=>{const changed=vi.fn(),queue=new ConfirmationQueue(changed);const pending=queue.ask('Geliştirme','Somut kapsam',['Vazgeç','İncele','Geliştir']);expect(()=>queue.answer('eski',2)).toThrow();expect(()=>queue.answer(queue.current!.id,3)).toThrow();queue.answer(queue.current!.id,2);expect(await pending).toBe(2);expect(queue.current).toBeNull();expect(changed).toHaveBeenCalledTimes(2);});
 it('aynı anda ikinci onay açılamaz; kapatma ret olarak çözülür',async()=>{const queue=new ConfirmationQueue(()=>{}),pending=queue.ask('Görev','Ayrıntılar',['Vazgeç','Onayla']);expect(()=>queue.ask('Diğer','',['Ret'])).toThrow();queue.cancel();expect(await pending).toBe(0);});
});
