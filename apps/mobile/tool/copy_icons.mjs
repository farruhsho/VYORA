// Copies the app icon from brand/final/app-icon into the Android, iOS and web projects.
// Run after the brand files changed: node tool/copy_icons.mjs
import { cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const icons = join(app, '../../brand/final/app-icon');
if (!existsSync(icons)) throw new Error(`No icons at ${icons}`);

const copy = (from, to) => cpSync(join(icons, from), join(app, to), { recursive: true });
copy('android/res', 'android/app/src/main/res');
copy('ios/AppIcon.appiconset', 'ios/Runner/Assets.xcassets/AppIcon.appiconset');
copy('web/favicon-32.png', 'web/favicon.png');
copy('web/icon-192.png', 'web/icons/Icon-192.png');
copy('web/icon-512.png', 'web/icons/Icon-512.png');
copy('web/icon-maskable-192.png', 'web/icons/Icon-maskable-192.png');
copy('web/icon-maskable-512.png', 'web/icons/Icon-maskable-512.png');
console.log('Copied the app icon.');
