import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const jsonPath = path.join(root, 'src', 'lib', 'translations.json');
const xlsxPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'ARC_Library_System_Arabic_Language_Dictionary.xlsx');

const existing = JSON.parse(readFileSync(jsonPath, 'utf8'));
const existingMap = new Map(existing.map(e => [e.key, e]));

const wb = XLSX.readFile(xlsxPath);
const sheetName = wb.SheetNames[0];
const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });

const seen = new Set();
const errors = [];
const updatedMap = new Map();

for (let i = 0; i < rows.length; i++) {
  const rowNum = i + 2;
  const key = String(rows[i]['Translation Key'] ?? '').trim();
  const ar = String(rows[i]['Arabic Text'] ?? '').trim();
  const en = String(rows[i]['English Text'] ?? '').trim();

  if (!key) {
    errors.push(`Row ${rowNum}: Missing Translation Key.`);
    continue;
  }
  if (seen.has(key)) {
    errors.push(`Row ${rowNum}: Duplicate Translation Key "${key}".`);
    continue;
  }
  seen.add(key);

  if (!ar) errors.push(`Row ${rowNum} (${key}): Arabic Text cannot be empty.`);
  if (!en) errors.push(`Row ${rowNum} (${key}): English Text cannot be empty.`);

  const orig = existingMap.get(key);
  if (!orig) {
    errors.push(`Row ${rowNum}: Unknown key "${key}" not used by application.`);
    continue;
  }

  updatedMap.set(key, {
    key,
    ar: orig.editable ? ar : orig.ar,
    en: orig.editable ? en : orig.en,
    page: String(rows[i]['Page / Component'] || orig.page).trim(),
    context: String(rows[i]['Context / Description'] || orig.context).trim(),
    type: String(rows[i]['Text Type'] || orig.type).trim(),
    editable: orig.editable,
    notes: String(rows[i]['Notes'] ?? orig.notes ?? '').trim(),
  });
}

for (const orig of existing) {
  if (!updatedMap.has(orig.key)) {
    errors.push(`Missing required application key "${orig.key}" in Excel workbook.`);
  }
}

if (errors.length) {
  console.error('Translation sync failed with validation errors:');
  for (const err of errors) console.error(' -', err);
  process.exit(1);
}

const nextEntries = existing.map(orig => updatedMap.get(orig.key));
writeFileSync(jsonPath, JSON.stringify(nextEntries, null, 2) + '\n', 'utf8');
console.log(`Successfully synchronized ${nextEntries.length} translation keys into src/lib/translations.json`);
