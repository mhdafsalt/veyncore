const fs = require('fs');
const path = require('path');

const inputFile = process.argv[2] || process.env.SCRATCH_INPUT_FILE;
const filterTerm = (process.argv[3] || process.env.SCRATCH_ASSET_FILTER || '').trim().toLowerCase();

if (!inputFile) {
  console.error('Error: Please provide an HTML file path. Usage: node scratch/find_asset_urls.js <html-file> [filter]');
  process.exit(1);
}

const resolvedFile = path.resolve(inputFile);
if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
  console.error(`Error: Input file not found or is not a file: ${resolvedFile}`);
  process.exit(1);
}

const content = fs.readFileSync(resolvedFile, 'utf8');
const matches = content.match(/(?:https?:)?\/\/[^\s\"'<>()?&]+?\.(?:avif|css|gif|ico|jpeg|jpg|js|json|mov|mp4|otf|pdf|png|svg|ttf|webm|webp|woff|woff2)(?=[\s\"'<>()?&]|$)/gi) || [];
const filtered = filterTerm
  ? matches.filter(u => u.toLowerCase().includes(filterTerm))
  : matches;
const unique = [...new Set(filtered)];
console.log('unique asset urls:', unique.length);
unique.forEach(u => console.log(u));
