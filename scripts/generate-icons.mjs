import { mkdirSync, cpSync, copyFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source=resolve(root,'public/icon.svg');
const output=resolve(root,'output/透明图标生成');
const icons=resolve(root,'src-tauri/icons');
mkdirSync(output,{recursive:true});mkdirSync(icons,{recursive:true});
const cli=resolve(root,'node_modules/@tauri-apps/cli/tauri.js');
for(const options of [[],['--png','64','--png','256']]) {
  const result=spawnSync(process.execPath,[cli,'icon',source,'--output',output,...options],{stdio:'inherit',cwd:root});
  if(result.status!==0)process.exit(result.status??1);
}
// Include mobile/store assets as well; desktop formats retain the source alpha.
cpSync(output,icons,{recursive:true});
copyFileSync(resolve(output,'256x256.png'),resolve(root,'public/icon.png'));
console.log('All application icons now derive from public/icon.svg.');
