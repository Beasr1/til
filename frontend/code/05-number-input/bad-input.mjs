// What a number input hands you: type or paste each string into a box with min="1" max="100",
// then read .value and .validity.
import { launch } from './browser.mjs';

const browser = await launch();
const page = await browser.newPage();
await page.setContent('<input id="n" type="number" min="1" max="100">');

const read = () => page.$eval('#n', (el) => ({
  value: JSON.stringify(el.value),
  badInput: el.validity.badInput,
  rangeUnderflow: el.validity.rangeUnderflow,
  rangeOverflow: el.validity.rangeOverflow,
}));
const clear = () => page.$eval('#n', (el) => { el.value = ''; });

const rows = [];
for (const text of ['', '   ', 'abc', 'abc5', ' 85 ', '1e3', '-5', '150', '12-44']) {
  await clear(); await page.focus('#n'); await page.keyboard.type(text);
  rows.push({ how: 'typed', text: JSON.stringify(text), ...(await read()) });
  await clear(); await page.focus('#n'); await page.keyboard.insertText(text);
  rows.push({ how: 'pasted', text: JSON.stringify(text), ...(await read()) });
}
console.table(rows);

// min and max: the arrow keys stop at the bound; typing doesn't.
await page.$eval('#n', (el) => { el.value = '100'; });
await page.focus('#n'); await page.keyboard.press('ArrowUp');
console.log(`ArrowUp at 100 with max="100" leaves ${await page.$eval('#n', (el) => JSON.stringify(el.value))}`);

await browser.close();
