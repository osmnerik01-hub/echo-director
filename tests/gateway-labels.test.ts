import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {GatewaySettings,OpenCodeProviders} from '../src/opencode-settings';
import {ManagementPanel} from '../src/management-panel';
import type {GatewayView,Snapshot} from '../src/shared';

const quota={rpm:60,tpm:null,rpd:null,tpd:null,concurrent:null,inputTokens:null,outputTokens:null,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'model-capabilities' as const,reservationSource:'unknown' as const};
const model={id:'gateway-model-1',name:'Gemini',provider:'Google Gemini (OpenAI uyumlu)',upstream:'google/gemini-3.8-flash',protocol:null,compatibility:null,inferenceApproved:true,
 capabilities:{contextWindow:32768,maxOutput:8192,toolCalling:true,vision:null,reasoning:null,streaming:null,batch:null,coding:null,longText:null,jsonReliability:'unverified' as const},quota};
const gateway=(status:'connected'|'disconnected'):GatewayView=>({enabled:true,status,baseUrl:'http://127.0.0.1:4310',client:'director',models:[model],quotaNote:'yerel kayıt'});
const snapshot=(status:'connected'|'disconnected')=>({project:{path:'D:/demo',exists:true},state:{settings:{},tasks:[],chat:[],memories:{}},gateway:gateway(status)} as unknown as Snapshot);
const action=async()=>{};

describe('Echo Manipulator kaynak etiketi',()=>{
 it('bağlıyken sağlayıcı adını ve Echo Manipulator kaynağını gösterir',()=>{
  const html=renderToStaticMarkup(createElement(GatewaySettings,{data:snapshot('connected'),action,busy:false}));
  expect(html).toContain('Google Gemini (OpenAI uyumlu)');
  expect(html).toContain('Echo Manipulator’dan geldi');
  expect(html).toContain('Gemini · Google Gemini (OpenAI uyumlu) · Echo Manipulator’dan');
 });
 it('bağlı değilken kaynak etiketi eklemez',()=>{
  const html=renderToStaticMarkup(createElement(GatewaySettings,{data:snapshot('disconnected'),action,busy:false}));
  expect(html).not.toContain('Echo Manipulator’dan');
  expect(html).toContain('google/gemini-3.8-flash');
 });
 it('yönetim panelinde bağlı modelleri Echo Manipulator kaynağıyla işaretler',()=>{
  const html=renderToStaticMarkup(createElement(ManagementPanel,{data:snapshot('connected')}));
  expect(html).toContain('Google Gemini (OpenAI uyumlu) · Kullanılabilir · Echo Manipulator’dan');
 });
 it('OpenCode sağlayıcı panelinde manuel kaldırma düğmelerini sunar',()=>{
  const html=renderToStaticMarkup(createElement(OpenCodeProviders,{action,busy:false,running:false,onChanged:()=>{}}));
  expect(html).toContain('Echo Manipulator bağlantılarını kaldır');
  expect(html).toContain('Tüm bağlantıları kaldır');
  expect(html).toContain('tek tek veya topluca kaldırılabilir');
 });
});
