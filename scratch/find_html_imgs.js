const fs = require('fs');
const path = require('path');

const inputFile = process.argv[2] || process.env.SCRATCH_INPUT_FILE;
if (!inputFile) {
  console.error('Error: Please provide an HTML file path. Usage: node scratch/find_html_imgs.js <html-file>');
  process.exit(1);
}

const resolvedFile = path.resolve(inputFile);
if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
  console.error(`Error: Input file not found or is not a file: ${resolvedFile}`);
  process.exit(1);
}

const content = fs.readFileSync(resolvedFile, 'utf8');
const urls = content.match(/https?:\/\/[^\s\"'<>]+?\.(?:jpg|jpeg|png|webp)/gi) || [];
const unique = [...new Set(urls)];
console.log('unique urls count in html:', unique.length);
unique.forEach(u => console.log(u));
