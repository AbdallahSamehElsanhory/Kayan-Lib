import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const jsonPath = path.join(root, 'src', 'lib', 'translations.json');
const outPath = path.join(root, 'ARC_Library_System_Arabic_Language_Dictionary.xlsx');

const entries = JSON.parse(readFileSync(jsonPath, 'utf8'));

const rows = entries.map(e => ({
  'Translation Key': e.key,
  'Arabic Text': e.ar,
  'English Text': e.en,
  'Page / Component': e.page,
  'Context / Description': e.context,
  'Text Type': e.type,
  'Editable': e.editable ? 'Yes' : 'No',
  'Notes': e.notes || '',
}));

const ws = XLSX.utils.json_to_sheet(rows);
ws['!cols'] = [
  { wch: 30 },
  { wch: 48 },
  { wch: 44 },
  { wch: 22 },
  { wch: 30 },
  { wch: 15 },
  { wch: 10 },
  { wch: 32 },
];

const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'Arabic Dictionary');
XLSX.writeFile(wb, outPath);

console.log(`Exported ${rows.length} translation keys to ${outPath}`);
