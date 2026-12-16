// sRGB colour of a black-body lamp at a given temperature, brightest channel = 255. Planck's law with the analytic
// CIE 1931 colour matching functions of Wyman, Sloan and Shirley (JCGT 2013).   node temperature.mjs 3200 5600
const g = (x, m, s1, s2) => Math.exp(-0.5 * ((x - m) * (x < m ? s1 : s2)) ** 2)
const cmf = (w) => [
  1.056 * g(w, 599.8, 0.0264, 0.0323) + 0.362 * g(w, 442.0, 0.0624, 0.0374) - 0.065 * g(w, 501.1, 0.0490, 0.0382),
  0.821 * g(w, 568.8, 0.0213, 0.0247) + 0.286 * g(w, 530.9, 0.0613, 0.0322),
  1.217 * g(w, 437.0, 0.0845, 0.0278) + 0.681 * g(w, 459.0, 0.0385, 0.0725)]
export function lamp(T) {
  let [X, Y, Z] = [0, 0, 0]
  for (let w = 380; w <= 780; w++) { const B = w ** -5 / (Math.exp(14387768.8 / (w * T)) - 1), c = cmf(w); X += B * c[0]; Y += B * c[1]; Z += B * c[2] }
  const lin = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) => Math.max(0, v))
  const max = Math.max(...lin)
  return '#' + lin.map((v) => { const u = v / max, s = u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055; return Math.round(s * 255).toString(16).padStart(2, '0') }).join('').toUpperCase()
}
export const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0)
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
if (process.argv[1]?.endsWith('temperature.mjs')) for (const T of process.argv.slice(2)) console.log(T + ' K', lamp(+T), 'on Ink 950', contrast(lamp(+T), '#0A0C10').toFixed(2))
