/**
 * Builds the demo video from the storyboard frames: paper-coloured canvas,
 * the phone screen on the right, captions on the left, a burnt-in subtitle
 * track and a music bed.
 *
 *   node tools/build-video.mjs
 */
import { execFileSync as execFileSyncRaw } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// libass resolves font names through fontconfig; point it at the container's
// font set so captions render instead of silently disappearing.
const FONTCONFIG = process.env.FONTCONFIG_FILE || '/workspace/.config/fontconfig/fonts.conf';
const execFileSync = (cmd, args) => execFileSyncRaw(cmd, args, { env: { ...process.env, FONTCONFIG_FILE: FONTCONFIG } });

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const frames = path.join(root, 'storyboard');
const work = path.join(root, '.video');
const out = path.join(root, 'assets', 'binlint-demo.mp4');

const FPS = 30;
const W = 1280;
const H = 720;

/** One card per storyboard frame, in order. */
const CARDS = [
  { frame: '01-check', seconds: 10, kicker: 'THE PROBLEM', title: 'Every item is a question', lines: ['The right answer depends on the city,', 'the material — and how clean it is.'] },
  { frame: '02-search', seconds: 8, kicker: 'FIND IT', title: 'One search, one photo', lines: ['Type the item, or photograph it.', 'No account. No upload.'] },
  { frame: '03-verdict-seoul', seconds: 12, kicker: 'SEOUL', title: 'A greasy pizza box', lines: ['Not recycling: the pay-as-you-throw bag.', 'Binlint says why, and the mistake it prevents.'] },
  { frame: '04-same-item-sf', seconds: 12, kicker: 'SAN FRANCISCO', title: 'The same box is compost', lines: ['Rules are local. Binlint applies the one', 'that governs the bin in front of you.'] },
  { frame: '05-question', seconds: 11, kicker: 'ADAPTIVE', title: 'One question, when it matters', lines: ['Clean or greasy changes the bin.', 'Nothing else is asked.'] },
  { frame: '06-answered', seconds: 9, kicker: 'ADAPTIVE', title: 'And the answer moves', lines: ['The question was chosen because it', 'maximises the change in the verdict.'] },
  { frame: '07-scanning', seconds: 9, kicker: 'ON DEVICE', title: 'Recognition in the browser', lines: ['CLIP runs in this tab.', 'The photo never leaves the device.'] },
  { frame: '08-photo-verdict', seconds: 13, kicker: 'ON DEVICE', title: 'No server. No account.', lines: ['63 MB model, cached after the first scan.', 'Then about half a second per item.'] },
  { frame: '09-log', seconds: 11, kicker: 'MEASURED', title: 'Contamination, counted', lines: ['Diverted mass, contamination caught,', 'recoveries — every check, on the device.'] },
  { frame: '10-about', seconds: 11, kicker: 'THE RULES', title: 'Cited data, not advice', lines: ['92 rules, five cities, every one traceable.', 'A linter runs on the rules themselves.'] },
];

const INTRO = { seconds: 8, title: 'Binlint', subtitle: 'A linter for the bin', note: 'Arbiter Hacks V1 — Theme Track, Rethinking Waste' };
const OUTRO = { seconds: 10, title: 'Binlint', lines: ['tlschs10038.github.io/binlint', 'github.com/tlschs10038/tlschs10038.github.io'], note: 'MIT. Rules cited to their source, with the date retrieved.' };

await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });
await mkdir(path.dirname(out), { recursive: true });

/* ---------------- video clips ---------------- */

const clips = [];
let t = 0;
const events = [];

function assTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = (seconds % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${s}`;
}

function textEvents(start, end, blocks) {
  // blocks: [{text, style, x, y}]
  for (const block of blocks) {
    const lines = block.text.split('\n').join('\\N');
    events.push(
      `Dialogue: 0,${assTime(start)},${assTime(end)},${block.style},,0,0,0,,{\\pos(${block.x},${block.y})}${lines}`
    );
  }
}

function buildClip(name, { seconds, image, fade = 0.5 }) {
  const file = path.join(work, `${name}.mp4`);
  const dur = seconds;
  const common = ['-hide_banner', '-loglevel', 'error', '-y'];
  if (!image) {
    execFileSync('ffmpeg', [
      ...common,
      '-f', 'lavfi', '-i', `color=c=0xf7f5ef:s=${W}x${H}:r=${FPS}:d=${dur}`,
      '-vf', `fade=t=in:st=0:d=${fade}:color=0xf7f5ef,fade=t=out:st=${dur - fade}:d=${fade}:color=0xf7f5ef`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
      file,
    ]);
  } else {
    const filter = [
      `[0:v]scale=-2:${H * 2},zoompan=z='min(zoom+0.00012,1.045)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${dur * FPS}:s=302x656:fps=${FPS}[ph]`,
      `[1:v][ph]overlay=x=${W - 302 - 76}:y=(H-656)/2:format=auto[base]`,
      `[base]fade=t=in:st=0:d=${fade}:color=0xf7f5ef,fade=t=out:st=${dur - fade}:d=${fade}:color=0xf7f5ef[v]`,
    ].join(';');
    execFileSync('ffmpeg', [
      ...common,
      '-loop', '1', '-t', String(dur), '-i', image,
      '-f', 'lavfi', '-t', String(dur), '-i', `color=c=0xf7f5ef:s=${W}x${H}:r=${FPS}`,
      '-filter_complex', filter,
      '-map', '[v]',
      '-t', String(dur), '-r', String(FPS),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
      file,
    ]);
  }
  clips.push(file);
  const start = t;
  t += dur;
  return { start, end: start + dur };
}

// intro
{
  const { start, end } = buildClip('00-intro', { seconds: INTRO.seconds });
  textEvents(start + 0.3, end, [
    { text: INTRO.title, style: 'TitleBig', x: 100, y: 250 },
    { text: INTRO.subtitle, style: 'SubBig', x: 100, y: 360 },
    { text: INTRO.note, style: 'Kicker', x: 100, y: 420 },
  ]);
}

for (const card of CARDS) {
  const image = path.join(frames, `${card.frame}.png`);
  const { start, end } = buildClip(card.frame, { seconds: card.seconds, image });
  textEvents(start + 0.3, end - 0.1, [
    { text: card.kicker, style: 'Kicker', x: 92, y: 236 },
    { text: card.title, style: 'Title', x: 92, y: 272 },
    { text: card.lines.join('\n'), style: 'Body', x: 92, y: 356 },
  ]);
}

// outro
{
  const { start, end } = buildClip('11-outro', { seconds: OUTRO.seconds });
  textEvents(start + 0.3, end, [
    { text: OUTRO.title, style: 'TitleBig', x: 100, y: 230 },
    { text: OUTRO.lines.join('\n'), style: 'SubBig', x: 100, y: 340 },
    { text: OUTRO.note, style: 'Kicker', x: 100, y: 440 },
  ]);
}

/* ---------------- concat ---------------- */

const listFile = path.join(work, 'list.txt');
await writeFile(listFile, clips.map((c) => `file '${c}'`).join('\n'));
const silent = path.join(work, 'silent.mp4');
execFileSync('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'concat', '-safe', '0', '-i', listFile,
  '-c', 'copy', silent,
]);

/* ---------------- subtitles ---------------- */

const total = t;
const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title, Liberation Serif, 52, &H0017191A, &H000000FF, &H00FFFFFF, &H00000000, 0, 0, 0, 0, 100, 100, 0, 0, 1, 0, 0, 7, 0, 0, 0, 1
Style: TitleBig, Liberation Serif, 96, &H0017191A, &H000000FF, &H00FFFFFF, &H00000000, 0, 0, 0, 0, 100, 100, 0, 0, 1, 0, 0, 7, 0, 0, 0, 1
Style: SubBig, Liberation Sans, 34, &H004A4B45, &H000000FF, &H00FFFFFF, &H00000000, 0, 0, 0, 0, 100, 100, 0, 0, 1, 0, 0, 7, 0, 0, 0, 1
Style: Kicker, Liberation Sans, 19, &H006F6E66, &H000000FF, &H00FFFFFF, &H00000000, 0, 0, 0, 0, 100, 100, 2.5, 0, 1, 0, 0, 7, 0, 0, 0, 1
Style: Body, Liberation Sans, 27, &H004A4B45, &H000000FF, &H00FFFFFF, &H00000000, 0, 0, 0, 0, 100, 100, 0, 0, 1, 0, 0, 7, 0, 0, 0, 1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
const assFile = path.join(work, 'captions.ass');
await writeFile(assFile, ass);

/* ---------------- final mux ---------------- */

const music = path.join(root, 'assets', 'music.mp3');
execFileSync('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-i', silent,
  '-stream_loop', '-1', '-i', music,
  '-vf', `ass=${assFile}`,
  '-af', `volume=0.16,afade=t=in:st=0:d=2,afade=t=out:st=${Math.max(0, total - 3)}:d=3`,
  '-t', String(total),
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-preset', 'medium',
  '-c:a', 'aac', '-b:a', '128k',
  '-movflags', '+faststart',
  out,
]);

console.log(`video ${path.relative(root, out)} — ${total.toFixed(1)}s, ${clips.length} cards`);
