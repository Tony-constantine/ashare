// @vitest-environment jsdom
import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {beforeEach,afterEach,expect,it,vi} from "vitest";
import DockFeedback from "./DockFeedback";
import {emitDockFeedback} from "./dockMotion";
vi.mock('./GlobalContext',()=>({useGlobal:()=>({language:'zh'})}));
let root:Root;let host:HTMLDivElement;
beforeEach(async()=>{vi.useFakeTimers();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});host=document.createElement('div');root=createRoot(host);await act(async()=>root.render(<DockFeedback style={{}}/>));});
afterEach(async()=>{await act(async()=>root.unmount());vi.useRealTimers();});
it('clears candidate feedback on release even if native landing subsequently fails',async()=>{
 await act(async()=>emitDockFeedback({phase:'near',edges:['left'],kind:'window',title:'Test host',side:'right'}));
 expect(host.querySelector('.dock-feedback')?.getAttribute('data-phase')).toBe('near');
 await act(async()=>window.dispatchEvent(new Event('pointerup')));
 expect(host.querySelector('.dock-feedback')?.getAttribute('data-phase')).toBe('idle');
 expect(host.querySelector('.dock-caption')?.textContent).toBe('');
});
it('briefly confirms landing and lets a fresh candidate replace that confirmation',async()=>{
 await act(async()=>emitDockFeedback({phase:'docked',edges:['left'],kind:'screen'}));
 await act(async()=>vi.advanceTimersByTime(500));
 await act(async()=>emitDockFeedback({phase:'near',edges:['right'],kind:'screen',side:'left'}));
 await act(async()=>vi.advanceTimersByTime(600));
 expect(host.querySelector('.dock-feedback')?.getAttribute('data-phase')).toBe('near');
 await act(async()=>emitDockFeedback({phase:'docked',edges:['left'],kind:'screen'}));
 await act(async()=>vi.advanceTimersByTime(901));
 expect(host.querySelector('.dock-feedback')?.getAttribute('data-phase')).toBe('idle');
});
it('clears a cancelled drag without requiring an attachment choice',async()=>{
 await act(async()=>emitDockFeedback({phase:'dragging',edges:[]}));
 await act(async()=>window.dispatchEvent(new Event('pointercancel')));
 expect(host.querySelector('.dock-feedback')?.getAttribute('data-phase')).toBe('idle');
});
