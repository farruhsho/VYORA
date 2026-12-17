import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';

const root = dirname(fileURLToPath(import.meta.url));
/** Layer per module (ARCHITECTURE section 3.3). */
const LAYERS = JSON.parse(readFileSync(resolve(root, 'module-layers.json'), 'utf8'));

/** `auth` for src/modules/auth/…, `kernel` for the shared folders, null for everything else. */
function moduleOf(file) {
  const [src, top, name] = relative(root, file).split(sep);
  if (src !== 'src') return null;
  if (top === 'modules') return name ?? null;
  return ['kernel', 'common', 'config', 'prisma'].includes(top) ? 'kernel' : null;
}

/** A module imports only modules of a lower layer, so the graph cannot have a cycle. */
const layers = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      unknown: 'Module "{{name}}" has no layer. Add it to module-layers.json and ARCHITECTURE section 3.3.',
      upward:
        '"{{from}}" (layer {{fromLayer}}) must not import "{{to}}" (layer {{toLayer}}). Use a registry, a port or a domain event.',
    },
  },
  create(context) {
    const from = moduleOf(context.filename);
    if (from === null) return {};
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source !== 'string' || !source.startsWith('.')) return;
      const to = moduleOf(resolve(dirname(context.filename), source));
      if (to === null || to === from) return;
      for (const name of [from, to]) {
        if (!(name in LAYERS)) {
          context.report({ node, messageId: 'unknown', data: { name } });
          return;
        }
      }
      if (LAYERS[to] >= LAYERS[from]) {
        const data = { from, to, fromLayer: LAYERS[from], toLayer: LAYERS[to] };
        context.report({ node, messageId: 'upward', data });
      }
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
  },
};

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  ...tseslint.configs.recommended,
  {
    plugins: { platform: { rules: { layers } } },
    rules: {
      'platform/layers': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'axios', message: 'Use SafeHttpClient: it blocks private addresses (ARCHITECTURE 4.8).' },
            {
              name: 'node-fetch',
              message: 'Use SafeHttpClient: it blocks private addresses (ARCHITECTURE 4.8).',
            },
          ],
        },
      ],
    },
  },
);
