// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Every picture of the mark (the radio that listens), from the drawing in this file:
//   node sm00z/make-icons.mjs [../android]
// static/img: icon.svg, the icons, the link preview's card; with the app's folder also its launcher picture. The pages'
// own mark is drawn in them (class brand-mark, static/js/mark.js), with the theme's colors (static/css/tokens.css).
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = new URL("..", import.meta.url).pathname, img = join(root, "static/img"), app = process.argv[2];
const INK = "#0d3b61", BODY = "#1769aa", FACE = "#e8f4fd", HI = "#ffb347", SKY = "#cfe7f8";
const band = `<path d="M20 64V56a40 40 0 0 1 80 0v8" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><path d="M80 34V17" stroke="${HI}" stroke-width="8" stroke-linecap="round" transform="rotate(14 80 34)"/><rect x="27" y="30" width="66" height="84" rx="16" fill="${BODY}"/>`;
const ears = `<rect x="11" y="54" width="18" height="30" rx="9" fill="${INK}"/><rect x="91" y="54" width="18" height="30" rx="9" fill="${INK}"/>`;
const mark = `${band}<rect x="35" y="38" width="50" height="34" rx="9" fill="${FACE}"/><circle cx="50" cy="51" r="5" fill="${INK}"/><circle cx="70" cy="51" r="5" fill="${INK}"/><path d="M51 60q9 8 18 0" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M44 79H76M47 84.5H73" stroke="${HI}" stroke-width="3" stroke-linecap="round"/><path d="M38 90h12v6H38zM54 90h12v6H54zM70 90h12v6H70zM38 99h12v6H38zM54 99h12v6H54z" fill="${FACE}"/><path d="M70 99h12v6H70z" fill="${HI}"/>${ears}`;
// for 32 pixels and less: a bigger face, no keys
const small = `${band}<rect x="33" y="37" width="54" height="42" rx="11" fill="${FACE}"/><circle cx="49" cy="54" r="6.5" fill="${INK}"/><circle cx="71" cy="54" r="6.5" fill="${INK}"/><path d="M50 66q10 8 20 0" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><rect x="37" y="89" width="46" height="6" rx="3" fill="${HI}"/><rect x="37" y="101" width="46" height="6" rx="3" fill="${HI}"/>${ears}`;
const svg = (body, scale, plate = true, size = 120) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${size}" height="${size}">${plate ? `<rect width="120" height="120" rx="${plate === "full" ? 0 : 27}" fill="${SKY}"/>` : ""}<g transform="translate(${60 - 60 * scale} ${60 - 62 * scale}) scale(${scale})">${body}</g></svg>`;
writeFileSync(join(img, "icon.svg"), svg(mark, 0.8).replace(/ width="120" height="120">/, ">") + "\n");
const browser = await chromium.launch({ args: ["--no-sandbox"] });
async function draw(html, w, h, path, type = "png") {
	const p = await browser.newPage({ viewport: { width: w, height: h } });
	await p.setContent(`<style>*{margin:0;box-sizing:border-box}svg{display:block}</style>${html}`);
	await p.evaluate(() => document.fonts.ready);
	await p.screenshot({ path, omitBackground: true, type, ...(type === "jpeg" ? { quality: 90 } : {}) });
	await p.close();
}
for (const n of [16, 24, 32]) await draw(svg(small, 0.92, true, n), n, n, join(img, `icon-${n}.png`));
for (const n of [48, 96, 144, 192, 512]) await draw(svg(mark, 0.8, true, n), n, n, join(img, `icon-${n}.png`));
await draw(svg(mark, 0.8, "full", 180), 180, 180, join(img, "apple-touch-icon.png"));	// (iOS cuts the corners itself)
const uri = (f, t) => `data:${t};base64,${readFileSync(join(root, f)).toString("base64")}`;
const screens = readFileSync(join(root, "index.html"), "utf8").match(/<img[^>]*class="hs-[^>]*>/g).map((x) => [x.match(/hs-(main|left|right)/)[1], x.match(/src="([^"?]+)/)[1]]);
const shot = (k) => uri(screens.find((x) => x[0] === k)[1], screens[0][1].endsWith("png") ? "image/png" : "image/webp");
await draw(`<style>@font-face{font-family:Figtree;font-weight:400 800;src:url(${uri("static/fonts/figtree-latin.woff2", "font/woff2")})}
body{width:1200px;height:630px;background:#d6ebf9;color:#12303f;font-family:Figtree;position:relative;overflow:hidden}.n{position:absolute;left:70px;top:64px;display:flex;align-items:center;gap:18px;font-size:54px;font-weight:800;letter-spacing:-.03em}
h1{position:absolute;left:70px;top:210px;width:620px;font-size:82px;line-height:1.02;letter-spacing:-.035em;font-weight:800}p{position:absolute;left:70px;top:500px;width:600px;font-size:30px;color:#33525f}
img{position:absolute;border-radius:20px;image-rendering:pixelated;box-shadow:0 0 0 7px #0c151d}.main{width:270px;left:790px;top:130px;z-index:2}.left{width:200px;left:680px;top:200px;transform:rotate(-7deg)}.right{width:200px;left:970px;top:200px;transform:rotate(7deg)}</style>
<div class="n">${svg(mark, 1, false, 92)}sm00Z</div><h1>Turn the <span style="white-space:nowrap">DM-32UV</span> into a scanner.</h1><p>Free and listen-only: P25 and DMR trunking, priorities, call recordings.</p>
<img class="left" src="${shot("left")}"><img class="right" src="${shot("right")}"><img class="main" src="${shot("main")}">`, 1200, 630, join(img, "og-card.jpg"), "jpeg");
if (app) await draw(svg(mark, 0.56, false, 432), 432, 432, join(app, "app/src/main/res/drawable-xxxhdpi/ic_launcher_foreground.png"));
await browser.close();
