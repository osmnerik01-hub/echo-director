import {it,expect,vi} from 'vitest';
import {ProjectOne} from '../electron/project-one';
import {WebDeliveryFailure} from '../electron/web-delivery-failure';

it('requests project repair for page rejection while keeping infrastructure failures blocked',async()=>{
 const task={id:'task',workflowId:'workflow',directWrite:true,criteria:['Page works'],results:[]};
 const run={current:0,webDelivery:true,deliveryVerified:false,stages:[{taskId:task.id}]};
 const verify=vi.fn();
 const manager={store:{state:{workflow:{id:'workflow',simulated:false},automatic:run},save:vi.fn()},setFlow:vi.fn(),verifyWebDelivery:verify};
 const review=()=> (ProjectOne.prototype as any).directorReview.call(manager,task);
 const evidence='1440 px: HTTP 200 · A tree hydrated but some attributes did not match. Görüntü: delivery-desktop.png';
 verify.mockRejectedValueOnce(new WebDeliveryFailure(evidence));
 const result=await review();
 expect(result.decision).toBe('REVISE');
 expect(result.repairInstruction).toContain(evidence);
 expect(result.criteria).toEqual([{criterion:'Page works',passed:false,evidence:result.summary}]);
 expect(run.deliveryVerified).toBe(false);
 verify.mockRejectedValueOnce(Error('Chrome unavailable'));
 expect(await review()).toMatchObject({decision:'BLOCKED',repairInstruction:''});
 expect(run.deliveryVerified).toBe(false);
});
