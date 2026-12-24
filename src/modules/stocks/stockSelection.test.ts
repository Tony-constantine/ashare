import {describe,expect,it} from "vitest";
import {createStockSelection} from "./stockSelection";
describe("displayed stock selection",()=>{
 it("cycles every watch item, including items after the first three, and wraps",()=>{
  const selection=createStockSelection();selection.setItems(["sh1","sz2","sh3","sz4"]);
  expect(selection.getSnapshot()).toBe("sh1");
  const shown=[];for(let i=0;i<4;i++){selection.cycle();shown.push(selection.getSnapshot());}
  expect(shown).toEqual(["sz2","sh3","sz4","sh1"]);
 });
 it("preserves the selected identity through refresh and reordering",()=>{
  const selection=createStockSelection();selection.setItems(["sh1","sz2"]);selection.cycle();
  selection.setItems(["sz2","sh1","sh3"]);expect(selection.getSnapshot()).toBe("sz2");
  selection.cycle();expect(selection.getSnapshot()).toBe("sh1");
 });
 it("falls back when the selected stock is removed and safely handles empty lists",()=>{
  const selection=createStockSelection();selection.setItems(["sh1","sz2"]);selection.cycle();
  selection.setItems(["sh1","sh3"]);expect(selection.getSnapshot()).toBe("sh1");
  selection.cycle();expect(selection.getSnapshot()).toBe("sh3");
  selection.setItems([]);selection.cycle();expect(selection.getSnapshot()).toBeNull();
 });
 it("does not notify for repeated data refreshes or a single-item cycle",()=>{
  const selection=createStockSelection();let changes=0;const unsubscribe=selection.subscribe(()=>changes++);
  selection.setItems(["sh1"]);selection.setItems(["sh1"]);selection.cycle();expect(changes).toBe(1);
  unsubscribe();selection.setItems([]);expect(changes).toBe(1);
 });
 it("distinguishes stocks with the same code in different markets",()=>{
  const selection=createStockSelection();selection.setItems(["sh000001","sz000001"]);
  selection.cycle();expect(selection.getSnapshot()).toBe("sz000001");
 });
});
