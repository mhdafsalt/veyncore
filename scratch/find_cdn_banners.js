const fs = require('fs');
const path = require('path');

const inputDir = process.argv[2] || process.env.SCRATCH_INPUT_DIR;
if (!inputDir) {
  console.error('Error: Please provide an HTML directory path. Usage: node scratch/find_cdn_banners.js <html-dir>');
  process.exit(1);
}

const resolvedDir = path.resolve(inputDir);
if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
  console.error(`Error: Input directory not found or is not a directory: ${resolvedDir}`);
  process.exit(1);
}

const htmlFiles = fs.readdirSync(resolvedDir).filter(f => f.endsWith('.html'));
const cdnBanners = [];
htmlFiles.forEach(f => {
  const content = fs.readFileSync(path.join(resolvedDir, f), 'utf8');
  const urls = content.match(/https?:\/\/[^\s\"'<>]+?\.(?:jpg|jpeg|png|webp)/gi) || [];
  urls.forEach(u => {
    if (u.toLowerCase().includes('banner') || u.toLowerCase().includes('hero') || u.toLowerCase().includes('campaign') || u.toLowerCase().includes('lookbook')) {
      cdnBanners.push(u);
    }
  });
});
console.log('Banner images in HTML:', [...new Set(cdnBanners)]);
