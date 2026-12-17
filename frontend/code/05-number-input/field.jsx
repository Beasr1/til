// Three ways to control the same number input. react-sync.mjs bundles this and types "12-44" into each.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

window.formValues = {};

// 1. Reads only .value: text it can't parse looks empty, so it becomes null.
function EmptyAsNull() {
  const [v, setV] = useState(null);
  window.formValues['empty-as-null'] = v;
  return (
    <input id="empty-as-null" type="number" value={v ?? ''}
      onChange={(e) => setV(e.target.value === '' ? null : Number(e.target.value))} />
  );
}

// 2. Stores NaN for bad input, but hands NaN straight back to React.
function NanRaw() {
  const [v, setV] = useState(null);
  window.formValues['nan-raw'] = v;
  return (
    <input id="nan-raw" type="number" value={v ?? ''}
      onChange={(e) => setV(e.target.validity.badInput ? NaN : e.target.value === '' ? null : Number(e.target.value))} />
  );
}

// 3. Stores NaN for bad input, and renders it as '', which is what the box reports.
function NanMasked() {
  const [v, setV] = useState(null);
  window.formValues['nan-masked'] = v;
  return (
    <input id="nan-masked" type="number" value={Number.isNaN(v) ? '' : (v ?? '')}
      onChange={(e) => setV(e.target.validity.badInput ? NaN : e.target.value === '' ? null : Number(e.target.value))} />
  );
}

createRoot(document.getElementById('root')).render(<><EmptyAsNull /><NanRaw /><NanMasked /></>);
