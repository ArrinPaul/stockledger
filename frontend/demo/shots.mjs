// usage: node demo/shots.mjs <light|dark|both> page1 page2 ...   (pages are route paths without leading slash; "" = dashboard)
import {chromium} from 'playwright';
import fs from 'node:fs';
const d='C:/Users/Arrin Paul/AppData/Local/Temp/claude/s/409144190906/scratchpad/demo/';fs.mkdirSync(d,{recursive:true});
const [mode,...pages]=process.argv.slice(2);
const themes=mode==='both'?['light','dark']:[mode];
const b=await chromium.launch();
for(const t of themes){const c=await b.newContext({viewport:{width:1440,height:900}});await c.addInitScript(x=>localStorage.setItem('stockwell-theme',x),t);const p=await c.newPage();
 for(const pg of pages){await p.goto('http://localhost:5190/demo/index.html?path=/'+pg);await p.waitForTimeout(1500);await p.screenshot({path:`${d}${t}-${(pg||'dashboard').replace(/\//g,'_')}.png`,fullPage:process.env.FULL==='1'});}}
await b.close();
