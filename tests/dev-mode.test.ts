import {afterEach,expect,it} from 'vitest';
import {devUrl,isDevMode} from '../electron/dev-mode';

const keys=['ECHO_DIRECTOR_DEV','ECHO_DIRECTOR_DEV_URL'];
const original=new Map(keys.map(key=>[key,process.env[key]]));
afterEach(()=>{for(const key of keys){const value=original.get(key);if(value===undefined)delete process.env[key];else process.env[key]=value;}});

it('accepts only local development URLs',()=>{
 delete process.env.ECHO_DIRECTOR_DEV_URL;
 expect(devUrl()).toBeUndefined();
 process.env.ECHO_DIRECTOR_DEV_URL='http://127.0.0.1:5173/';
 expect(devUrl()).toBe('http://127.0.0.1:5173/');
 process.env.ECHO_DIRECTOR_DEV_URL='http://localhost:4173';
 expect(devUrl()).toBe('http://localhost:4173/');
 for(const value of ['https://127.0.0.1:5173/','http://example.com:5173/','http://127.0.0.1/','http://user@127.0.0.1:5173/']){
  process.env.ECHO_DIRECTOR_DEV_URL=value;
  expect(devUrl(),value).toBeUndefined();
 }
});

it('detects the development flag',()=>{
 delete process.env.ECHO_DIRECTOR_DEV;
 expect(isDevMode()).toBe(false);
 process.env.ECHO_DIRECTOR_DEV='1';
 expect(isDevMode()).toBe(true);
 process.env.ECHO_DIRECTOR_DEV='true';
 expect(isDevMode()).toBe(false);
});
