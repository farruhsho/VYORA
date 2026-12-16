// Exact path geometry for logo construction: cut, join, expand strokes. Curves stay curves.
// Engine: Skia PathOps, from the CanvasKit build inside the Flutter SDK (the mobile app needs that SDK anyway).
//
//   node pathops.mjs subtract A B... [--out x.svg]     A minus B (cut a seam, a notch, a counter)
//   node pathops.mjs union A B...                      join letters into one outline
//   node pathops.mjs intersect A B | xor A B
//   node pathops.mjs stroke A --width 14 [--cap butt|round|square] [--join miter|round|bevel]
//   node pathops.mjs transform A --matrix a,b,c,d,e,f
//   node pathops.mjs simplify A | bounds A
//
// A and B are path data ("M0 0H10V90Z"), file.svg (all its paths) or file.svg#id (one path or group).
// In a build script:  import { pathops } from '../../tools/pathops.mjs';  const P = await pathops();  P.subtract(v, seam)
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

function canvasKitDir() {
  const sub = 'bin/cache/flutter_web_sdk/canvaskit'
  const roots = [process.env.FLUTTER_ROOT]
  try {
    const found = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['flutter'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    roots.push(...found.split(/\r?\n/).filter(Boolean).map((f) => path.dirname(path.dirname(fs.realpathSync(f)))))
  } catch {}
  const dirs = [process.env.CANVASKIT_DIR, ...roots.filter(Boolean).map((r) => path.join(r, sub))].filter(Boolean)
  const dir = dirs.find((d) => fs.existsSync(path.join(d, 'canvaskit.wasm')))
  if (!dir) throw new Error(`CanvasKit not found (looked in: ${dirs.join(', ') || 'nowhere'}). Put flutter on PATH and run "flutter precache --web", or set CANVASKIT_DIR.`)
  return dir
}

const n3 = (n) => Math.round(n * 1000) / 1000 || 0

export async function pathops() {
  const dir = canvasKitDir()
  globalThis.window ??= globalThis // this build only checks that a window exists
  const { default: init } = await import(pathToFileURL(path.join(dir, 'canvaskit.js')))
  const CK = await init({
    locateFile: (f) => path.join(dir, f),
    instantiateWasm: (imports, done) => {
      WebAssembly.instantiate(fs.readFileSync(path.join(dir, 'canvaskit.wasm')), imports).then((r) => done(r.instance, r.module))
      return {}
    },
  })
  const parse = (d) => {
    const p = CK.Path.MakeFromSVGString(d)
    if (!p) throw new Error(`Not valid path data: ${d.slice(0, 80)}`)
    return p
  }
  // Own serialiser: Skia writes every arc as dozens of tiny quads; here an arc of up to 90 degrees is one cubic.
  const write = (path) => {
    const out = []
    let cur = [0, 0], start = [0, 0]
    const put = (cmd, ...pts) => { out.push(cmd + pts.map(n3).join(' ')); cur = pts.slice(-2) }
    for (const [verb, ...a] of commands(path)) {
      if (verb === CK.MOVE_VERB) { put('M', ...a.slice(-2)); start = cur }
      else if (verb === CK.LINE_VERB) put('L', ...a.slice(-2))
      else if (verb === CK.QUAD_VERB) put('Q', ...a.slice(-4))
      else if (verb === CK.CUBIC_VERB) put('C', ...a.slice(-6))
      else if (verb === CK.CONIC_VERB) {
        const [x1, y1, x2, y2, w] = a.slice(-5), k = (4 / 3) * (w / (1 + w))
        put('C', cur[0] + k * (x1 - cur[0]), cur[1] + k * (y1 - cur[1]), x2 + k * (x1 - x2), y2 + k * (y1 - y2), x2, y2)
      } else if (verb === CK.CLOSE_VERB) {
        if (out.at(-1)?.[0] === 'L' && Math.hypot(cur[0] - start[0], cur[1] - start[1]) < 0.0015) out.pop() // Z already draws it
        out.push('Z'); cur = start
      }
    }
    return out.join('')
  }
  // toCmds() is one flat array: verb, then its numbers
  const size = new Map([[CK.MOVE_VERB, 2], [CK.LINE_VERB, 2], [CK.QUAD_VERB, 4], [CK.CONIC_VERB, 5], [CK.CUBIC_VERB, 6], [CK.CLOSE_VERB, 0]])
  function* commands(p) { const c = p.toCmds(); for (let i = 0; i < c.length; ) { const n = size.get(c[i]); yield c.slice(i, i + n + 1); i += n + 1 } }
  // even-odd results are rewound so they also render correctly with the default nonzero fill
  const done = (p) => write(p.makeAsWinding() ?? p)
  const reduce = (op) => (first, ...rest) => {
    const p = parse(first)
    for (const d of rest) if (!p.op(parse(d), CK.PathOp[op])) throw new Error(`${op} failed: simplify the inputs first`)
    return done(p)
  }
  return {
    union: (...ds) => (ds.length > 1 ? reduce('Union')(...ds) : reduce('Union')(ds[0], ds[0])),
    subtract: reduce('Difference'),
    intersect: reduce('Intersect'),
    xor: reduce('XOR'),
    simplify(d) { const p = parse(d); if (!p.simplify()) throw new Error('simplify failed'); return done(p) },
    stroke(d, { width, cap = 'butt', join = 'miter', miter = 10 } = {}) {
      const cased = (s) => s[0].toUpperCase() + s.slice(1)
      const p = parse(d).stroke({ width, cap: CK.StrokeCap[cased(cap)], join: CK.StrokeJoin[cased(join)], miter_limit: miter, precision: 4 })
      p.simplify()
      return done(p)
    },
    /** [a,b,c,d,e,f] as in SVG matrix() */
    transform(d, [a, b, c, e, tx, ty]) { return write(parse(d).transform([a, c, tx, b, e, ty, 0, 0, 1])) },
    /** [x0, y0, x1, y1] of the ink */
    bounds: (d) => [...parse(d).computeTightBounds()].map(n3),
  }
}

/** Path data of a whole SVG file, or of one path or <g> by id. Ignores transforms: keep masters transform-free. */
export function readPath(ref) {
  if (!/\.svg(#|$)/i.test(ref)) return ref
  const [file, id] = ref.split('#')
  let svg = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '')
  if (id) {
    const at = svg.search(new RegExp(`<(path|g)\\b[^>]*\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`))
    if (at < 0) throw new Error(`${file} has no <path> or <g> with id "${id}"`)
    svg = svg.slice(at)
    svg = svg.startsWith('<path') ? svg.slice(0, svg.indexOf('>') + 1) : svg.slice(0, svg.indexOf('</g>'))
  }
  if (/\stransform=/.test(svg)) console.error(`warning: ${ref} contains a transform, which is ignored`)
  const ds = [...svg.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1])
  if (!ds.length) throw new Error(`${ref}: no <path> found (convert shapes to paths)`)
  return ds.join('')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [op, ...args] = process.argv.slice(2)
  const P = await pathops()
  if (op === 'simplify-json') {
    process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(0, 'utf8')).map((d) => (d ? P.simplify(d) : d))))
  } else {
    const opts = {}, refs = []
    for (let i = 0; i < args.length; i++) args[i].startsWith('--') ? (opts[args[i].slice(2)] = args[++i]) : refs.push(args[i])
    if (!P[op] || !refs.length) throw new Error('usage: node pathops.mjs union|subtract|intersect|xor|simplify|stroke|transform|bounds A [B...] [--out file.svg]')
    const ds = refs.map(readPath)
    if (op === 'stroke' && !(Number(opts.width) > 0)) throw new Error('stroke needs --width')
    const out = op === 'stroke' ? P.stroke(ds[0], { ...opts, width: Number(opts.width), miter: Number(opts.miter ?? 10) })
      : op === 'transform' ? P.transform(ds[0], opts.matrix.split(',').map(Number))
      : P[op](...ds)
    if (op === 'bounds') console.log(out.join(' '))
    else if (opts.out) {
      const [x0, y0, x1, y1] = P.bounds(out)
      fs.writeFileSync(opts.out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x0, y0, x1 - x0, y1 - y0].map(n3).join(' ')}">\n  <path fill="${opts.fill ?? '#0A0C10'}" d="${out}"/>\n</svg>\n`)
      console.log(opts.out)
    } else console.log(out)
  }
}
