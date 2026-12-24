// @vitest-environment jsdom
import {beforeEach,expect,it,vi} from "vitest";
import {installShortcutEvents} from "./shortcuts";
import {listen} from "@tauri-apps/api/event";
vi.mock("@tauri-apps/api/event",()=>({listen:vi.fn()}));
beforeEach(()=>{vi.clearAllMocks();Object.assign(window,{__TAURI_INTERNALS__:{}});});
it("routes native cycle/visibility events and unregisters both on disposal",async()=>{
 const stopCycle=vi.fn();const stopVisibility=vi.fn();
 vi.mocked(listen).mockResolvedValueOnce(stopCycle).mockResolvedValueOnce(stopVisibility);
 const cycle=vi.fn();const visible=vi.fn();const dispose=await installShortcutEvents(cycle,visible);
 const callbacks=vi.mocked(listen).mock.calls;
 expect(callbacks.map(call=>call[0])).toEqual(['app://cycle-module','app://visibility']);
 callbacks[0][1]({event:'app://cycle-module',id:1,payload:null});
 callbacks[1][1]({event:'app://visibility',id:2,payload:false});
 expect(cycle).toHaveBeenCalledTimes(1);expect(visible).toHaveBeenCalledWith(false);
 dispose();expect(stopCycle).toHaveBeenCalledTimes(1);expect(stopVisibility).toHaveBeenCalledTimes(1);
});
it("cleans up a partially installed shortcut listener on failure",async()=>{
 const stop=vi.fn();vi.mocked(listen).mockResolvedValueOnce(stop).mockRejectedValueOnce(Error('listener failed'));
 await expect(installShortcutEvents(vi.fn(),vi.fn())).rejects.toThrow('listener failed');expect(stop).toHaveBeenCalledTimes(1);
});

it("routes the optional stock-cycle event without emitting a visibility or module change",async()=>{
 const stopCycle=vi.fn(),stopVisibility=vi.fn(),stopStock=vi.fn();
 vi.mocked(listen).mockResolvedValueOnce(stopCycle).mockResolvedValueOnce(stopVisibility).mockResolvedValueOnce(stopStock);
 const cycle=vi.fn(),visibility=vi.fn(),stock=vi.fn();
 const dispose=await installShortcutEvents(cycle,visibility,stock);
 const stockRegistration=vi.mocked(listen).mock.calls.find(call=>call[0]==='app://cycle-stock');
 expect(stockRegistration).toBeDefined();
 stockRegistration![1]({event:'app://cycle-stock',id:3,payload:null});
 expect(stock).toHaveBeenCalledTimes(1);expect(cycle).not.toHaveBeenCalled();expect(visibility).not.toHaveBeenCalled();
 dispose();expect(stopStock).toHaveBeenCalledTimes(1);expect(stopCycle).toHaveBeenCalledTimes(1);expect(stopVisibility).toHaveBeenCalledTimes(1);
});
it("removes both earlier listeners if stock-cycle listener installation fails",async()=>{
 const stopCycle=vi.fn(),stopVisibility=vi.fn();
 vi.mocked(listen).mockResolvedValueOnce(stopCycle).mockResolvedValueOnce(stopVisibility).mockRejectedValueOnce(Error('stock listener failed'));
 await expect(installShortcutEvents(vi.fn(),vi.fn(),vi.fn())).rejects.toThrow('stock listener failed');
 expect(stopCycle).toHaveBeenCalledTimes(1);expect(stopVisibility).toHaveBeenCalledTimes(1);
});


it("routes Alt+S presentation events independently and disposes every installed listener",async()=>{
 const stops=[vi.fn(),vi.fn(),vi.fn(),vi.fn()];
 for(const stop of stops)vi.mocked(listen).mockResolvedValueOnce(stop);
 const cycle=vi.fn(),visibility=vi.fn(),stock=vi.fn(),presentation=vi.fn();
 const dispose=await installShortcutEvents(cycle,visibility,stock,presentation);
 expect(vi.mocked(listen).mock.calls.map(call=>call[0])).toEqual(['app://cycle-module','app://visibility','app://cycle-stock','app://cycle-presentation']);
 const callback=vi.mocked(listen).mock.calls[3]?.[1];
 expect(callback).toBeDefined();callback!({event:'app://cycle-presentation',id:4,payload:null});
 expect(presentation).toHaveBeenCalledTimes(1);
 expect(cycle).not.toHaveBeenCalled();expect(visibility).not.toHaveBeenCalled();expect(stock).not.toHaveBeenCalled();
 dispose();for(const stop of stops)expect(stop).toHaveBeenCalledTimes(1);
});
it("supports presentation cycles without an optional stock-cycle listener",async()=>{
 const stops=[vi.fn(),vi.fn(),vi.fn()];
 for(const stop of stops)vi.mocked(listen).mockResolvedValueOnce(stop);
 const presentation=vi.fn();const dispose=await installShortcutEvents(vi.fn(),vi.fn(),undefined,presentation);
 expect(vi.mocked(listen).mock.calls.map(call=>call[0])).toEqual(['app://cycle-module','app://visibility','app://cycle-presentation']);
 dispose();for(const stop of stops)expect(stop).toHaveBeenCalledTimes(1);
});
it("cleans every earlier listener if presentation-cycle installation fails",async()=>{
 const stops=[vi.fn(),vi.fn(),vi.fn()];
 for(const stop of stops)vi.mocked(listen).mockResolvedValueOnce(stop);
 vi.mocked(listen).mockRejectedValueOnce(Error('presentation listener failed'));
 await expect(installShortcutEvents(vi.fn(),vi.fn(),vi.fn(),vi.fn())).rejects.toThrow('presentation listener failed');
 for(const stop of stops)expect(stop).toHaveBeenCalledTimes(1);
});
it("routes native Alt+Q attachment recovery separately from a free visibility toggle",async()=>{
 const stops=[vi.fn(),vi.fn(),vi.fn()];for(const stop of stops)vi.mocked(listen).mockResolvedValueOnce(stop);
 const visibility=vi.fn(),recover=vi.fn();
 const dispose=await installShortcutEvents(vi.fn(),visibility,undefined,undefined,recover);
 const registration=vi.mocked(listen).mock.calls.find(call=>call[0]==='app://recover-detached');
 expect(registration).toBeDefined();
 registration![1]({event:'app://recover-detached',id:5,payload:null});
 expect(recover).toHaveBeenCalledTimes(1);expect(visibility).not.toHaveBeenCalled();
 dispose();for(const stop of stops)expect(stop).toHaveBeenCalledTimes(1);
});
