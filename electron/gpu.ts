import type { GpuStatus } from '../src/shared.js';
export function gpuStatus(enabled:boolean,features:Record<string,string>,info:any):GpuStatus {
 const device=info?.gpuDevice?.find((d:any)=>d.active)??info?.gpuDevice?.[0];
 const adapter=String(device?.deviceString??info?.auxAttributes?.glRenderer??(device?`GPU ${device.vendorId}:${device.deviceId}`:'GPU bilgisi alınamadı'));
 const software=info?.auxAttributes?.softwareRendering===true||/swiftshader|llvmpipe|software renderer|Microsoft Basic Render/i.test(adapter);
 const accelerated=enabled&&!software&&/^enabled/.test(features.gpu_compositing??'');
 return {preference:'high-performance',state:accelerated?'hardware':software?'software':enabled?'pending':'unavailable',enabled,adapter,features,updatedAt:new Date().toISOString(),detail:accelerated?'Arayüzde donanım hızlandırmalı GPU birleştirmesi etkin.':software?'Chromium yazılımsal çizim kullanıyor; donanım GPU kullanımı doğrulanmadı.':'GPU durumu henüz doğrulanmadı. Grafik sürücüsü ve Windows GPU tercihleri etkili olabilir.'};
}
