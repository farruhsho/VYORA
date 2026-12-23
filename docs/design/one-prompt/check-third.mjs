// node check-third.mjs   the draft rules on the third set: order and number of shots, side of the camera, sure or not
import { readFileSync } from 'node:fs'; import { splitPrompt } from './split.mjs';
const clean=(s)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(); const {prompts}=JSON.parse(readFileSync(new URL('./third.json',import.meta.url)));
for(const p of prompts){const o=splitPrompt(p.prompt); if(!p.ideal){console.log(p.id,'one shot asked, draft made',o.shots.length);continue;}
 const at=p.ideal.shots.map((s)=>s.anchor===null?o.shots.findIndex((x)=>x.addedBy==='studio'):o.shots.findIndex((x)=>x.addedBy!=='studio'&&(clean((x.src??'').replace(/[⟪⟫]/gu,'')).includes(clean(s.anchor))||clean(x.line??'').includes(clean(s.anchor)))));
 const order=at.every((x,i)=>x>=0&&(!i||x>at[i-1])); const sides=p.ideal.shots.filter((s,i)=>at[i]>=0&&o.shots[at[i]].side!==s.side).length; const extra=JSON.stringify(o.addedByStudio)!==JSON.stringify(p.ideal.addedByStudio);
 console.log(p.id,o.sure?'SURE':'unsure',order?(at.length===o.shots.length?'exact':'extra-cuts'):'lost-or-merged','wrong sides',sides,extra?'studio shot wrong':'','|',p.note);}
