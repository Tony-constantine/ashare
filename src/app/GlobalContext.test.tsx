// @vitest-environment jsdom
import {act} from "react";
import {createRoot} from "react-dom/client";
import {expect,it,vi} from "vitest";
import {GlobalProvider,useGlobal} from "./GlobalContext";
import {WINDOW_TOPMOST_RECOVERED_EVENT,setFreeAlwaysOnTop} from "./window";
vi.mock("./window",()=>({isTauri:()=>true,WINDOW_TOPMOST_RECOVERED_EVENT:"ashare:topmost-recovered",setFreeAlwaysOnTop:vi.fn().mockResolvedValue(undefined)}));
it("reflects Alt+Q rescue pinning and lets one pin click unpin the recovered window",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 localStorage.clear();localStorage.setItem("ashare-codex:always-on-top:v1","0");
 const host=document.createElement("div");const root=createRoot(host);
 function Probe(){const {alwaysOnTop,toggleAlwaysOnTop}=useGlobal();return <button aria-pressed={alwaysOnTop} onClick={()=>void toggleAlwaysOnTop()}>Pin</button>;}
 try{
  await act(async()=>root.render(<GlobalProvider><Probe/></GlobalProvider>));
  expect(host.querySelector("button")?.getAttribute("aria-pressed")).toBe("false");
  localStorage.setItem("ashare-codex:always-on-top:v1","1");
  await act(async()=>window.dispatchEvent(new Event(WINDOW_TOPMOST_RECOVERED_EVENT)));
  expect(host.querySelector("button")?.getAttribute("aria-pressed")).toBe("true");
  await act(async()=>host.querySelector("button")!.click());
  expect(setFreeAlwaysOnTop).toHaveBeenLastCalledWith(false);
  expect(host.querySelector("button")?.getAttribute("aria-pressed")).toBe("false");
  expect(localStorage.getItem("ashare-codex:always-on-top:v1")).toBe("0");
 }finally{await act(async()=>root.unmount());}
});
