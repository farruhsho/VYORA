// Renders an SVG that contains live text (Lato) to PNG: node render-live.mjs in.svg out.png width height
import fs from 'node:fs'
import { chromium } from 'playwright-core'
const [i,o,w,h]=process.argv.slice(2);const b=await chromium.launch({channel:'chrome'});const p=await b.newPage({viewport:{width:+w,height:+h}})
const font=fs.readFileSync('brand/fonts/lato/Lato-Regular.ttf').toString('base64'),bold=fs.readFileSync('brand/fonts/lato/Lato-Bold.ttf').toString('base64')
await p.setContent(`<style>@font-face{font-family:Lato;src:url(data:font/ttf;base64,${font})}@font-face{font-family:Lato;font-weight:700;src:url(data:font/ttf;base64,${bold})}body{margin:0}svg{width:${w}px;height:${h}px;display:block}</style>`+fs.readFileSync(i,'utf8'));await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:o});await b.close()
