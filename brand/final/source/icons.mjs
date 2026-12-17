// App icons and favicons from svg/: runs brand/tools/icons.mjs, then replaces the favicons with the drawing made for each size
// and adds the iOS 18 set (one 1024 px picture per appearance: default, dark, tinted). node brand/final/source/icons.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'
import { ico, readSvg, write } from '../../tools/lib.mjs'
const F = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), S = path.join(F, 'svg'), OUT = path.join(F, 'app-icon')
fs.rmSync(OUT, { recursive: true, force: true })
process.stdout.write(execFileSync('node', [path.join(F, '../tools/icons.mjs'), '--symbol', `${S}/symbol/symbol-transparent-on-light.svg`, '--bg', '#F59E1F', '--master', `${S}/app-icon/app-icon.svg`, '--favicon', `${S}/favicon/favicon-32.svg`, '--mono', `${S}/symbol/symbol-mono-white.svg`, '--out', OUT]))
const png = (f, n) => sharp(Buffer.from(readSvg(f).text), { density: 72 * 4 }).resize(n, n).png({ compressionLevel: 9 }).toBuffer()
const exact = (f) => sharp(Buffer.from(readSvg(f).text.replace('<svg ', `<svg width="${readSvg(f).width}" height="${readSvg(f).height}" `))).png().toBuffer()
const favs = []
for (const n of [16, 24, 32, 48]) { const b = await exact(`${S}/favicon/favicon-${n}.svg`); favs.push({ size: n, png: b }); write(`${OUT}/web/favicon-${n}.png`, b) }
write(`${OUT}/web/favicon.ico`, ico(favs))
const set = `${OUT}/ios/AppIcon-appearances.appiconset`, one = (filename, value) => ({ filename, idiom: 'universal', platform: 'ios', size: '1024x1024', ...(value && { appearances: [{ appearance: 'luminosity', value }] }) })
for (const [f, name] of [['app-icon', 'any'], ['ios-dark', 'dark'], ['ios-tinted', 'tinted']]) write(`${set}/${name}-1024.png`, await sharp(await png(`${S}/app-icon/${f}.svg`, 1024)).flatten({ background: '#000' }).removeAlpha().png({ compressionLevel: 9 }).toBuffer())
write(`${set}/Contents.json`, JSON.stringify({ images: [one('any-1024.png'), one('dark-1024.png', 'dark'), one('tinted-1024.png', 'tinted')], info: { author: 'xcode', version: 1 } }, null, 2) + '\n')
// adaptive background as a picture too, for tools that want two layers of the same size
for (const n of [432]) { write(`${OUT}/android/layers/background-${n}.png`, await png(`${S}/app-icon/android-background.svg`, n)); write(`${OUT}/android/layers/foreground-${n}.png`, await png(`${S}/app-icon/android-foreground.svg`, n)); write(`${OUT}/android/layers/monochrome-${n}.png`, await png(`${S}/app-icon/android-monochrome.svg`, n)) }
for (const a of ['nero', 'travertine', 'velvet']) write(`${OUT}/alternatives/app-icon-${a}-1024.png`, await png(`${S}/app-icon/app-icon-${a}.svg`, 1024))
console.log('favicons 16, 24, 32, 48 drawn separately; iOS appearances; 3 alternative masters')
