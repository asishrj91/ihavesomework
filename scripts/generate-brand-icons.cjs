// Raster counterparts of public/logo.svg, generated with the existing Jimp dependency.
const Jimp = require('jimp');
const path = require('node:path');
async function main() {
  const size = 512;
  const image = new Jimp(size, size, 0x7638dbff);
  const inside = (x, y, left, top, right, bottom) =>
    x >= left && x < right && y >= top && y < bottom;
  const distance = (x, y, ax, ay, bx, by) => {
    const t = Math.max(
      0,
      Math.min(
        1,
        ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
          ((bx - ax) ** 2 + (by - ay) ** 2)
      )
    );
    return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
  };
  image.scan(0, 0, size, size, function (px, py) {
    const x = (px + 0.5) / 8;
    const y = (py + 0.5) / 8;
    let color = 0x7638dbff;
    if (
      inside(x, y, 17, 21, 29, 33) ||
      inside(x, y, 35, 21, 47, 33) ||
      inside(x, y, 17, 39, 47, 44)
    )
      color = 0xffffffff;
    if (
      distance(x, y, 21, 26, 24, 29) < 1.5 ||
      distance(x, y, 24, 29, 30, 21) < 1.5
    )
      color = 0x7638dbff;
    this.setPixelColor(color, px, py);
  });
  for (const [name, width] of [
    ['web-app-manifest-512x512.png', 512],
    ['web-app-manifest-192x192.png', 192],
    ['apple-touch-icon.png', 180],
    ['favicon-96x96.png', 96]
  ])
    await image
      .clone()
      .resize(width, width)
      .writeAsync(path.join(__dirname, '../public', name));
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
