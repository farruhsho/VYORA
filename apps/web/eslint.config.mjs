import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@platform/contracts',
              allowTypeImports: true,
              message:
                'The root pulls 800+ routes and their schemas into the bundle. Import values from @platform/contracts/dist/<file>.',
            },
            {
              name: 'next/router',
              message: 'Use next/navigation.',
            },
          ],
        },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // A change of the session or of the language loads the page again on purpose: no old state survives.
      '@next/next/no-location-assign-relative-destination': 'off',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  globalIgnores([
    '.next/**',
    '.next-kit/**',
    '.kit-media/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'test-results/**',
  ]),
]);
