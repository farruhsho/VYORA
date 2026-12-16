// Deterministic HTML/SVG animation -> MP4 (H.264, yuv420p), WebM with alpha, contact sheet, still.
// The page defines window.renderFrame(seconds), which draws exactly that moment (see templates/motion.html).
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { cli, withPage, write } from './lib.mjs'

const o = cli({
  usage: `node brand/tools/motion.mjs ANIMATION.html [--mp4 OUT.mp4] [--webm OUT.webm] [--sheet OUT.png] [--still OUT.png --at 1.2] [options]
  --size      1080x1920 (default), any even width x height
  --fps       30 (default), 24, 60 ...
  --duration  seconds (default: window.duration of the page)
  --crf       MP4 quality, lower is better and larger (default 18)
  --max-mb    fail if the MP4 is larger than this
  --sheet     contact sheet of 12 moments: look at it before you deliver
MP4 is opaque. In the WebM and with --alpha in stills, elements marked data-bg are hidden and the page is transparent.`,
  bools: ['alpha'],
})
const input = o._[0]
if (!input || !fs.existsSync(input)) throw new Error(`no such file: ${input}`)
if (!o.mp4 && !o.webm && !o.sheet && !o.still) throw new Error('say what to make: --mp4, --webm, --sheet or --still')
const [width, height] = (o.size ?? '1080x1920').split('x').map(Number)
const fps = Number(o.fps ?? 30)
if (!(width > 0 && height > 0) || width % 2 || height % 2) throw new Error('--size needs even numbers, e.g. 1080x1920 (yuv420p cannot store odd sizes)')
if (!(fps > 0 && fps <= 120)) throw new Error('--fps must be between 1 and 120')

/** ffmpeg that reads PNG frames from stdin. */
function encoder(args, out) {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
  const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-', ...args, out], { stdio: ['pipe', 'inherit', 'pipe'] })
  let log = ''
  p.stderr.on('data', (d) => (log += d))
  p.stdin.on('error', () => {}) // the exit code below says what went wrong
  const exit = new Promise((ok, no) => { p.on('error', no); p.on('close', (c) => (c ? no(new Error(`ffmpeg failed for ${out}:\n${log}`)) : ok())) })
  exit.catch(() => {})
  return {
    write: (png) => new Promise((ok, no) => { if (p.exitCode !== null) return no(new Error(`ffmpeg stopped early for ${out}:\n${log}`)); p.stdin.write(png) ? ok() : Promise.race([new Promise((r) => p.stdin.once('drain', r)), exit]).then(ok, no) }),
    end: () => { p.stdin.end(); return exit },
  }
}
const probe = (file, entries) => Object.fromEntries(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', entries, '-of', 'default=nw=1', file], { encoding: 'utf8' }).trim().split(/\r?\n/).map((l) => l.split('=')))
const mb = (f) => fs.statSync(f).size / 1048576

await withPage(async (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (r) => errors.push(`could not load ${r.url().slice(0, 120)}`))

  async function open(alpha) {
    await page.goto(`${pathToFileURL(path.resolve(input))}${alpha ? '?alpha=1' : ''}`)
    await page.addStyleTag({ content: `html,body{margin:0;overflow:hidden}${alpha ? 'html,body{background:transparent!important}[data-bg]{display:none!important}' : ''}` })
    await page.evaluate(async () => { await document.fonts.ready; await window.ready })
    if (await page.evaluate(() => typeof window.renderFrame !== 'function')) throw new Error(`${input} does not define window.renderFrame(seconds)${errors.length ? `\n${errors.join('\n')}` : ''}`)
  }
  const frame = async (t, alpha) => {
    await page.evaluate((s) => window.renderFrame(s), t)
    const png = await page.screenshot({ omitBackground: alpha })
    if (errors.length) throw new Error(`the page failed at ${t.toFixed(3)} s: ${errors[0]}`)
    return png
  }

  await open(false)
  const duration = Number(o.duration ?? (await page.evaluate(() => window.duration)))
  if (!(duration > 0)) throw new Error('give --duration, or set window.duration in the page')
  const count = Math.max(1, Math.round(duration * fps))

  // Same moment, reached from another one: must be pixel-identical, or the film depends on timing.
  const hash = (b) => createHash('sha256').update(b).digest('hex')
  const mid = Math.floor(count / 2) / fps, a = hash(await frame(mid, false))
  await frame(0, false)
  if (hash(await frame(mid, false)) !== a) throw new Error(`not deterministic: the frame at ${mid.toFixed(3)} s differs when drawn twice. Remove CSS transitions and animations, Date, Math.random and state kept between frames.`)

  if (o.still) console.log(write(o.still, (o.alpha && (await open(true)), await frame(Number(o.at ?? mid), Boolean(o.alpha)))))
  if (o.sheet) {
    if (o.alpha) await open(false)
    const cell = width > height ? 480 : 270
    const e = encoder(['-vf', `scale=${cell}:-2:flags=area,tile=${width > height ? '4x3' : '6x2'}:padding=8:color=0x808080`, '-frames:v', '1'], o.sheet)
    for (let i = 0; i < 12; i++) await e.write(await frame(Math.round((i / 11) * (count - 1)) / fps, false))
    await e.end()
    console.log(`${o.sheet}  12 moments from 0 to ${((count - 1) / fps).toFixed(2)} s`)
  }

  async function film(alpha, args, out) {
    await open(alpha)
    const e = encoder(args, out)
    for (let i = 0; i < count; i++) await e.write(await frame(i / fps, alpha))
    await e.end()
  }
  if (o.mp4) {
    await film(false, ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(o.crf ?? 18),
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-movflags', '+faststart'], o.mp4)
    const i = probe(o.mp4, 'stream=codec_name,pix_fmt,width,height,nb_read_packets')
    if (i.codec_name !== 'h264' || i.pix_fmt !== 'yuv420p' || Number(i.nb_read_packets) !== count) throw new Error(`${o.mp4}: unexpected result ${JSON.stringify(i)}`)
    console.log(`${o.mp4}  H.264 yuv420p ${i.width}x${i.height}, ${count} frames at ${fps} fps, ${mb(o.mp4).toFixed(2)} MB`)
    if (o['max-mb'] && mb(o.mp4) > Number(o['max-mb'])) throw new Error(`larger than ${o['max-mb']} MB: raise --crf (now ${o.crf ?? 18})`)
  }
  if (o.webm) {
    await film(true, ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '24', '-b:v', '0', '-auto-alt-ref', '0', '-row-mt', '1'], o.webm)
    const i = probe(o.webm, 'stream=codec_name,width,height,nb_read_packets:stream_tags=alpha_mode')
    if (!Object.entries(i).some(([k, v]) => /alpha_mode/i.test(k) && v === '1')) throw new Error(`${o.webm}: no alpha channel (${JSON.stringify(i)})`)
    console.log(`${o.webm}  VP9 with alpha ${i.width}x${i.height}, ${i.nb_read_packets} frames at ${fps} fps, ${mb(o.webm).toFixed(2)} MB`)
  }
}, { width, height })
