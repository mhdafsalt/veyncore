const fs = require('fs');
const path = require('path');

const inputDir = process.argv[2] || process.env.SCRATCH_INPUT_DIR;
if (!inputDir) {
  console.error('Error: Please provide an HTML directory path. Usage: node scratch/find_all_banners.js <html-dir>');
  process.exit(1);
}

const resolvedDir = path.resolve(inputDir);
if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
  console.error(`Error: Input directory not found or is not a directory: ${resolvedDir}`);
  process.exit(1);
}

const htmlFiles = fs.readdirSync(resolvedDir).filter(f => f.endsWith('.html'));
htmlFiles.forEach(f => {
  const content = fs.readFileSync(path.join(resolvedDir, f), 'utf8');
  const banners = content.match(/class="[^"]*(?:banner|image-with-text|hero|featured-image)[^"]*"/gi);
  if (banners) {
    console.log(f, 'has banner classes:', banners.slice(0, 5));
  }
});
