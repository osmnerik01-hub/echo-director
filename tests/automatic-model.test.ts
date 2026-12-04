import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {AutomaticPanel} from '../src/automatic-panel';
import {defaultDevelopmentModel,developmentModelOptions,isDevelopmentQuotaError,isModelAccessError,isProviderUnavailableError,normalizeDevelopmentModel} from '../src/development-quota';
import type {Snapshot} from '../src/shared';

function snapshot(settings:Record<string,unknown>={}){
 return {
  project:{path:'D:/demo',exists:true},
  state:{settings,tasks:[],chat:[],memories:{}}
 } as unknown as Snapshot;
}

describe('automatic development model settings',()=>{
 it('adds provider keys through OpenCode without storing them in Echo Director',()=>{
  const html=renderToStaticMarkup(createElement(AutomaticPanel,{data:snapshot(),action:async()=>{},busy:false}));
  // Anahtar formu yalnız sağlayıcı seçilince açılır; ilk görünümde parola alanı yok.
  expect(html).not.toContain('type="password"');
  expect(html).not.toContain('Anahtarı kaydet');
  expect(html).toContain('Tüm yapay zekâ modelleri OpenCode üzerinden kullanılır');
  expect(html).toContain('Echo Director anahtar istemez');
  expect(html).toContain('OpenCode’a eklenir; Echo Director’da saklanmaz');
  expect(html).toContain('OpenCode üzerinden');
 });

 it('keeps the saved OpenCode model in the single model list',()=>{
  const html=renderToStaticMarkup(createElement(AutomaticPanel,{data:snapshot({openCodeModel:'opencode/gemini-3.8-flash'}),action:async()=>{},busy:false}));
  expect(html).toContain('<optgroup label="OpenCode">');
  expect(html).toContain('value="opencode/gemini-3.8-flash"');
  expect(html).not.toContain('Gemini · Google');
 });

 it('lists every OpenCode provider model including OpenRouter',()=>{
  expect(developmentModelOptions(['opencode/big-pickle','openrouter/google/gemini-3.1-flash-lite','google/gemini-3.1-flash-lite','google/gemini-3.8-flash','opencode/big-pickle'])).toEqual(['opencode/big-pickle','openrouter/google/gemini-3.1-flash-lite','google/gemini-3.1-flash-lite','google/gemini-3.8-flash']);
  expect(normalizeDevelopmentModel('openrouter/google/gemini-3.1-flash-lite')).toBe('openrouter/google/gemini-3.1-flash-lite');
  expect(normalizeDevelopmentModel('google/gemini-3.1-flash-lite')).toBe('google/gemini-3.1-flash-lite');
  expect(normalizeDevelopmentModel('opencode/big-pickle')).toBe('opencode/big-pickle');
  expect(normalizeDevelopmentModel('geçersiz model')).toBe(defaultDevelopmentModel);
  expect(normalizeDevelopmentModel('')).toBeUndefined();
 });

 it('keeps a saved Gemini 3.1 Flash Lite model in the selector and shows its free tier',()=>{
  const html=renderToStaticMarkup(createElement(AutomaticPanel,{data:snapshot({openCodeModel:'google/gemini-3.1-flash-lite'}),action:async()=>{},busy:false}));
  expect(html).toContain('value="google/gemini-3.1-flash-lite"');
  expect(html).toContain('Ücretsiz katman · 15 RPM · 250.000 TPM · 500 RPD');
 });

 it('separates provider access failures from code failures',()=>{
  expect(isModelAccessError('OpenCode turu tamamlanamadı. {"type":"provider.auth","status":403}')).toBe(true);
  expect(isModelAccessError('Key limit exceeded (total limit). $0.00 of $0.00 used; does not reset.')).toBe(true);
  expect(isModelAccessError('Unresolved test failure in src/app.test.ts')).toBe(false);
 });

 it('separates 502/provider unavailability from quota and access errors',()=>{
  const detail='{"message":"PROVIDER_UNAVAILABLE","type":"gateway_error","status":502}';
  expect(isProviderUnavailableError(detail)).toBe(true);
  expect(isDevelopmentQuotaError(detail)).toBe(false);
  expect(isModelAccessError(detail)).toBe(false);
 });

 it('keeps Codex as the default option',()=>{
  const html=renderToStaticMarkup(createElement(AutomaticPanel,{data:snapshot({modelId:'gpt-5.2-codex'}),action:async()=>{},busy:false}));
  expect(html).toContain('Codex · gpt-5.2-codex');
 });

 it('shows the free tier limits of the selected OpenCode model',()=>{
  const html=renderToStaticMarkup(createElement(AutomaticPanel,{data:snapshot({openCodeModel:'opencode/gemini-3.8-flash'}),action:async()=>{},busy:false}));
  expect(html).toContain('Ücretsiz katman · 5 RPM · 250.000 TPM · 20 RPD');
  expect(html).toContain('dakikalık sınıra takılan turu otomatik sürdürür');
  expect(html).not.toContain('Ücretsiz katman · 15 RPM');
 });

 it('does not invent a free tier for models without published limits',()=>{
  const html=renderToStaticMarkup(createElement(AutomaticPanel,{data:snapshot({openCodeModel:'opencode/big-pickle'}),action:async()=>{},busy:false}));
  expect(html).not.toContain('Ücretsiz katman ·');
 });
});
