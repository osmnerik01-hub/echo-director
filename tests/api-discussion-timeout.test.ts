import {afterEach,expect,it,vi} from 'vitest';
import {askApi} from '../electron/api-discussion';

vi.mock('node:timers/promises',()=>({setTimeout:async()=>{}}));

const config={endpoint:'https://example.invalid/v1/chat/completions',model:'test',key:''};

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});

function slowProvider(latency=180_000){
 vi.useFakeTimers();
 const deadlines=vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{
  const controller=new AbortController();
  setTimeout(()=>controller.abort(new DOMException('Timed out','TimeoutError')),ms);
  return controller.signal;
 });
 const fetchMock=vi.fn((_url:unknown,init?:RequestInit)=>new Promise<Response>((resolve,reject)=>{
  const timer=setTimeout(()=>resolve(new Response(JSON.stringify({choices:[{message:{content:'Source findings'}}]}))),latency);
  init!.signal!.addEventListener('abort',()=>{clearTimeout(timer);reject(init!.signal!.reason);},{once:true});
 }));
 vi.stubGlobal('fetch',fetchMock);
 return {deadlines,fetchMock};
}

it('lets a slow source-analysis request finish on the longer final attempt',async()=>{
 const {deadlines,fetchMock}=slowProvider();
 const answer=askApi(config,'Analyze source',new AbortController().signal);
 await vi.advanceTimersByTimeAsync(300_000);
 await expect(answer).resolves.toBe('Source findings');
 expect(deadlines.mock.calls).toEqual([[120_000],[240_000]]);
 expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('still cancels immediately during the longer final attempt',async()=>{
 const {fetchMock}=slowProvider();
 const controller=new AbortController();
 const answer=askApi(config,'Analyze source',controller.signal);
 const reason=new Error('User stopped analysis');
 const assertion=expect(answer).rejects.toBe(reason);
 await vi.advanceTimersByTimeAsync(120_000);
 controller.abort(reason);
 await assertion;
 expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('keeps the retry bounded when the provider misses both deadlines',async()=>{
 const {fetchMock}=slowProvider(300_000);
 const answer=askApi(config,'Analyze source',new AbortController().signal);
 const assertion=expect(answer).rejects.toThrow('Sağlayıcı zamanında yanıt vermedi.');
 await vi.advanceTimersByTimeAsync(360_000);
 await assertion;
 expect(fetchMock).toHaveBeenCalledTimes(2);
});
