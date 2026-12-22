import {chromium} from 'playwright';
const d='C:/Users/Arrin Paul/AppData/Local/Temp/claude/s/409144190906/scratchpad/demo/';
const pages=process.argv.slice(2);const b=await chromium.launch();
for(const t of ['light','dark']){const c=await b.newContext({viewport:{width:390,height:844}});await c.addInitScript(x=>localStorage.setItem('stockwell-theme',x),t);
const p=await c.newPage();
for(const pg of pages){await p.goto('http://localhost:5190/demo/index.html?path=/'+pg);await p.waitForTimeout(1500);await p.screenshot({path:`${d}m-${t}-${pg.replace(/\//g,'_')||'dash'}.png`,fullPage:true});}}
await b.close();
