// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async()=>()=>{})}));
vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(async()=>({userVisible:true,visible:false}))}));
import {installNativeVisibilitySync,isPageVisible,resetNativeVisibility} from './activity';
afterEach(()=>resetNativeVisibility());
it('uses user visibility intent when a host temporarily hides its attached card',async()=>{
 Object.assign(window,{__TAURI_INTERNALS__:{}});
 Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
 const stop=await installNativeVisibilitySync();expect(isPageVisible()).toBe(true);stop?.();
});
