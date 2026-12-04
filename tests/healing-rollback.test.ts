import {expect,it} from 'vitest';
import {isDirectorRollbackRequest} from '../electron/healing-rollback';

it('routes explicit Director rollback requests to the saved build',()=>{
 expect(isDirectorRollbackRequest('önceki haline getir çok kötü oldu bu renkler')).toBe(true);
 expect(isDirectorRollbackRequest('Eski haline geri getir')).toBe(true);
 expect(isDirectorRollbackRequest('Önceki sürüme dön')).toBe(true);
 expect(isDirectorRollbackRequest('Önceki hatayı gider')).toBe(false);
 expect(isDirectorRollbackRequest('Önceki sürüme dön düğmesi ekle')).toBe(false);
});
