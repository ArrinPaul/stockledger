import {chromium} from 'playwright';
const d='C:/Users/Arrin Paul/AppData/Local/Temp/claude/s/409144190906/scratchpad/demo/';
const b=await chromium.launch();
for(const t of ['light','dark']){const c=await b.newContext({viewport:{width:1440,height:900}});await c.addInitScript(x=>localStorage.setItem('stockwell-theme',x),t);const p=await c.newPage();
for(const pg of ['forgot-password','verify-email','reset-password','home']){await p.goto('http://localhost:5173/'+pg);await p.waitForTimeout(1500);await p.screenshot({path:`${d}p-${t}-${pg}.png`});}}
await b.close();
