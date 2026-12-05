import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import sharp from 'sharp';
const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
for (const filename of await fs.readdir('extension/assets')) {
  const file = `extension/assets/${filename}`, buffer = await fs.readFile(file);
  if (buffer[0] === 0x1f && buffer[1] === 0x8b) await fs.writeFile(file, zlib.gunzipSync(buffer));
}
const ico = await fs.readFile('extension/assets/favicon.ico');
let largest;
for (let i = 0; i < ico.readUInt16LE(4); i++) {
  const offset = 6 + i * 16, length = ico.readUInt32LE(offset + 8), start = ico.readUInt32LE(offset + 12);
  const buffer = ico.subarray(start, start + length);
  if (buffer.subarray(0,4).toString('hex') === '89504e47') largest = buffer;
}
if (!largest) throw new Error('Favicon oficial sem imagem PNG.');
for (const size of [16,32,48,128]) await sharp(largest).resize(size,size).png().toFile(`extension/assets/icon-${size}.png`);
await fs.mkdir('extension/vendor/tesseract', {recursive:true});
for (const file of ['tesseract.min.js','worker.min.js']) await fs.copyFile(`node_modules/tesseract.js/dist/${file}`, `extension/vendor/tesseract/${file}`);
for (const file of ['tesseract.min.js.LICENSE.txt','worker.min.js.LICENSE.txt']) await fs.copyFile(`node_modules/tesseract.js/dist/${file}`, `extension/vendor/tesseract/${file}`);
for (const file of await fs.readdir('node_modules/tesseract.js-core')) if (/\.wasm(\.js)?$/.test(file)) await fs.copyFile(`node_modules/tesseract.js-core/${file}`, `extension/vendor/tesseract/${file}`);
await fs.copyFile('node_modules/tesseract.js/LICENSE.md', 'extension/vendor/TESSERACT-LICENSE.md');
await fs.copyFile('node_modules/tesseract.js-core/LICENSE', 'extension/vendor/TESSERACT-CORE-LICENSE');
await fs.copyFile('docs/THIRD_PARTY.md', 'extension/THIRD_PARTY.md');
const out = path.resolve('dist/infinity-nikki');
if (!out.startsWith(root + path.sep)) throw new Error('Destino fora do projeto.');
await fs.mkdir(out, {recursive:true});
await fs.rm(path.join(out, 'redeem-controller.js'), {force:true});
await fs.cp('extension', out, {recursive:true});
await fs.copyFile('docs/INSTALAR.md', `${out}/COMO-INSTALAR.txt`);
await fs.copyFile('docs/VALIDACAO.md', `${out}/VALIDACAO.txt`);
console.log(`Extensão pronta: ${out}`);
