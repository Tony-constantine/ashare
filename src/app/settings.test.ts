// @vitest-environment jsdom
import {beforeEach,expect,it} from 'vitest';
import {readPresentation,writePresentation} from './settings';
beforeEach(()=>localStorage.clear());
it('defaults attached modules to mini and keeps module choices independent',()=>{
 expect(readPresentation('codex')).toBe('mini');writePresentation('codex','mini');
 expect(readPresentation('codex')).toBe('mini');expect(readPresentation('stocks')).toBe('mini');
 writePresentation('stocks','card');expect(readPresentation('stocks')).toBe('card');
});
it('ignores invalid stored density without storing window handles',()=>{
 localStorage.setItem('ashare-codex:presentation:v1',JSON.stringify({codex:'detail',stocks:'mini'}));
 expect(readPresentation('codex')).toBe('mini');expect(readPresentation('stocks')).toBe('mini');
});

it('migrates legacy pill preferences to mini while preserving saved cards',()=>{
 localStorage.setItem('ashare-codex:presentation:v1',JSON.stringify({codex:'pill',stocks:'card'}));
 expect(readPresentation('codex')).toBe('mini');expect(readPresentation('stocks')).toBe('card');
 writePresentation('codex','mini');
 expect(JSON.parse(localStorage.getItem('ashare-codex:presentation:v1')!)).toEqual({codex:'mini',stocks:'card'});
});
it('recovers malformed saved preferences with mini for both modules',()=>{
 localStorage.setItem('ashare-codex:presentation:v1','{');
 expect(readPresentation('codex')).toBe('mini');expect(readPresentation('stocks')).toBe('mini');
 writePresentation('stocks','card');expect(readPresentation('stocks')).toBe('card');
});

it('uses the supplied free default only when no explicit module preference exists',()=>{
 expect(readPresentation('codex','card')).toBe('card');expect(readPresentation('codex')).toBe('mini');
 writePresentation('codex','mini');expect(readPresentation('codex','card')).toBe('mini');
 writePresentation('stocks','card');expect(readPresentation('stocks','mini')).toBe('card');
 localStorage.setItem('ashare-codex:presentation:v1',JSON.stringify({codex:'pill'}));
 expect(readPresentation('codex','card')).toBe('mini');
});
