import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(__dirname, '../public');
const svg = readFileSync(resolve(publicDir, 'favicon.svg'));

const sizes = [
  { name: 'apple-touch-icon.png', size: 180 },
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
];

for (const { name, size } of sizes) {
  await sharp(svg, { density: 300 })
    .resize(size, size)
    .png()
    .toFile(resolve(publicDir, name));
  console.log(`Wrote public/${name} (${size}×${size})`);
}

// Mac app icon: macOS icons sit inside a 1024 canvas with ~10% transparent margin.
{
  const size = 1024;
  const inner = 824;
  const art = await sharp(svg, { density: 2400 }).resize(inner, inner).png().toBuffer();
  const buildDir = resolve(__dirname, '../build');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(buildDir, { recursive: true });
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: art, left: (size - inner) / 2, top: (size - inner) / 2 }])
    .png()
    .toFile(resolve(buildDir, 'icon.png'));
  console.log('Wrote build/icon.png (1024×1024)');
}
