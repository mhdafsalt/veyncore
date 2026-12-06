const fs = require('fs');
const path = require('path');

const inputFile = process.argv[2] || process.env.SCRATCH_INPUT_FILE;
if (!inputFile) {
  console.error('Error: Please provide an HTML file path. Usage: node scratch/find_banners.js <html-file>');
  process.exit(1);
}

const resolvedFile = path.resolve(inputFile);
if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
  console.error(`Error: Input file not found or is not a file: ${resolvedFile}`);
  process.exit(1);
}

const content = fs.readFileSync(resolvedFile, 'utf8');
const bannerMatches = content.match(/<[^>]*banner[^>]*>/gi);
console.log('banner tag matches:', bannerMatches ? bannerMatches.slice(0, 10) : 'none');
const imgMatches = content.match(/https?:\/\/[^\s\"'<>]+?\.(?:jpg|jpeg|png|webp)/gi);
const uniqueImgs = [...new Set(imgMatches || [])];
console.log('unique images count:', uniqueImgs.length);
console.log('sample images:', uniqueImgs.slice(0, 10));
