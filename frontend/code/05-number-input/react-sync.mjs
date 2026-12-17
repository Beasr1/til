// Types TEXT (default "12-44") into each input in field.jsx and reports what stayed on screen and what the form holds.
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { launch } from './browser.mjs';

const { outputFiles } = await build({
  entryPoints: [new URL('./field.jsx', import.meta.url).pathname],
  bundle: true, write: false, jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'error',
});
const text = process.env.TEXT ?? '12-44';
const reactVersion = createRequire(import.meta.url)('react/package.json').version;

const browser = await launch();
const page = await browser.newPage();
const consoleLines = new Set();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleLines.add(m.text().split('\n')[0]); });
await page.setContent('<div id="root"></div>');
await page.addScriptTag({ content: outputFiles[0].text });
await page.waitForSelector('#nan-masked');

const rows = [];
for (const id of ['empty-as-null', 'nan-raw', 'nan-masked']) {
  await page.focus(`#${id}`);
  await page.keyboard.type(text);
  rows.push(await page.$eval(`#${id}`, (el) => ({
    input: el.id,
    // a number input never exposes bad text, but badInput says whether some is still in the box
    'bad text still in box': el.validity.badInput,
    'value now': JSON.stringify(el.value),
    'form value': String(window.formValues[el.id]),
  })));
}
console.log(`React ${reactVersion}, typing ${JSON.stringify(text)} into each input:`);
console.table(rows);
console.log('Console errors and warnings:');
for (const line of consoleLines) console.log(`  ${line}`);
await browser.close();
