/**
 * Rebuilds the static system splash icon from the owner's launch artwork
 * (assets/splash/splash-final-frame.png, the last frame of the launch video).
 * The app launcher icons are maintained separately as the approved
 * light-background brand artwork and must not be overwritten by this script.
 *
 * The artwork is a dark-blue field with the EPE LAWA logo in the middle. The
 * splash output crops the logo square, fades its edges into #0A1C3D, and pads
 * the logo inside Android 12+'s system-splash safe area:
 *   splash-icon.png   logo 52% of the width (2/3 of the icon)
 *
 * Run from the repository root:
 *   node frontend/apps/mobile/scripts/build-launch-icons.cjs
 */
const path = require("node:path");
const { createRequire } = require("node:module");

const sharp = createRequire(path.join(__dirname, "../../../packages/image-optimizer/package.json"))("sharp");

const ASSETS = path.join(__dirname, "..", "assets");
const SOURCE = path.join(ASSETS, "splash", "splash-final-frame.png");
const FIELD = "#0A1C3D";
// Logo bounds measured on the 1080x1920 artwork: x 131-949, y 736-1164.
const LOGO = { left: 131, right: 949, top: 736, bottom: 1164 };
const CROP = 1080;
const LOGO_SHARE_OF_CROP = (LOGO.right - LOGO.left + 1) / CROP;

async function fadedLogoSquare() {
  const centerY = Math.round((LOGO.top + LOGO.bottom) / 2);
  const crop = await sharp(SOURCE)
    .extract({ left: 0, top: centerY - CROP / 2, width: CROP, height: CROP })
    .png()
    .toBuffer();
  // Fully opaque out to 87% of the half-width (the logo corners sit at about 85%),
  // then fade to transparent at the edge so the crop melts into the plain field.
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CROP}" height="${CROP}">
      <defs><radialGradient id="g" cx="50%" cy="50%" r="50%">
        <stop offset="87%" stop-color="#fff" stop-opacity="1"/>
        <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
      </radialGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
    </svg>`,
  );
  return sharp(crop).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

async function render(file, size, logoShare) {
  const logo = await fadedLogoSquare();
  const width = Math.round((size * logoShare) / LOGO_SHARE_OF_CROP);
  const scaled = await sharp(logo).resize(width, width).png().toBuffer();
  const offset = Math.round((size - width) / 2);
  await sharp({ create: { width: size, height: size, channels: 3, background: FIELD } })
    .composite([{ input: scaled, left: offset, top: offset }])
    .flatten({ background: FIELD })
    .png({ compressionLevel: 9 })
    .toFile(path.join(ASSETS, file));
  console.log(`${file}: ${size}x${size}, logo ${Math.round(logoShare * 100)}% wide`);
}

(async () => {
  await render("splash-icon.png", 1024, 0.52);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
