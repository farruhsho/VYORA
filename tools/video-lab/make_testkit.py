"""Generate the DASTOVIA video-lab standard test kit (all synthetic, no third-party rights).

Usage: python -I make_testkit.py <out_dir>
Produces: photos/photo_1..5.jpg (1080x1920), clips/clip_1..3.mp4 (mixed aspect ratios),
script.txt, audio/music.wav (40 s), audio/voiceover_sapi.wav (Windows SAPI), subtitles.srt, README.md
"""
import math
import random
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(sys.argv[1])
(OUT / "photos").mkdir(parents=True, exist_ok=True)
(OUT / "clips").mkdir(exist_ok=True)
(OUT / "audio").mkdir(exist_ok=True)
W, H = 1080, 1920
random.seed(7)


def font(size):
    for name in ("segoeuib.ttf", "arialbd.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def vgrad(c1, c2, w=W, h=H):
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / (h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3)))
    return img


def grain(img, amount=10):
    noise = Image.effect_noise(img.size, amount).convert("RGB")
    return Image.blend(img, noise, 0.06)


def photo_sunset():
    img = vgrad((255, 140, 60), (40, 20, 70))
    d = ImageDraw.Draw(img)
    d.ellipse([340, 700, 740, 1100], fill=(255, 210, 120))
    for i, (base, col) in enumerate([(1250, (60, 30, 70)), (1400, (35, 18, 45)), (1560, (18, 10, 25))]):
        pts = [(0, H)] + [(x, base - 140 * math.sin(x / (170 + 60 * i)) - random.randint(0, 60)) for x in range(0, W + 60, 60)] + [(W, H)]
        d.polygon(pts, fill=col)
    return grain(img.filter(ImageFilter.GaussianBlur(1.2)))


def photo_city():
    img = vgrad((10, 14, 40), (70, 30, 90))
    d = ImageDraw.Draw(img)
    for _ in range(140):
        d.point((random.randint(0, W), random.randint(0, 800)), fill=(255, 255, 255))
    x = 0
    while x < W:
        bw, bh = random.randint(70, 160), random.randint(500, 1200)
        d.rectangle([x, H - bh, x + bw, H], fill=(15, 15, 30))
        for wy in range(H - bh + 30, H - 20, 46):
            for wx in range(x + 12, x + bw - 18, 30):
                if random.random() < 0.45:
                    d.rectangle([wx, wy, wx + 14, wy + 22], fill=(255, 200, 110))
        x += bw + random.randint(4, 20)
    return grain(img)


def photo_product():
    img = vgrad((22, 22, 28), (5, 5, 8))
    d = ImageDraw.Draw(img)
    d.ellipse([190, 1350, 890, 1500], fill=(40, 40, 48))
    d.rounded_rectangle([370, 700, 710, 1420], radius=60, fill=(180, 40, 60))
    d.rounded_rectangle([470, 560, 610, 720], radius=20, fill=(210, 180, 120))
    d.rounded_rectangle([400, 760, 470, 1350], radius=30, fill=(230, 90, 110))
    d.text((W // 2, 1080), "NOVA", font=font(72), fill=(255, 235, 220), anchor="mm")
    return grain(img.filter(ImageFilter.GaussianBlur(0.8)))


def photo_portrait():
    img = vgrad((30, 70, 110), (200, 120, 90))
    d = ImageDraw.Draw(img)
    d.ellipse([360, 520, 720, 940], fill=(25, 20, 30))
    d.rounded_rectangle([230, 900, 850, 1920], radius=220, fill=(25, 20, 30))
    d.ellipse([180, 300, 900, 1020], outline=(255, 220, 180), width=6)
    return grain(img.filter(ImageFilter.GaussianBlur(2)))


def photo_ocean():
    img = vgrad((120, 190, 230), (0, 60, 110))
    d = ImageDraw.Draw(img)
    for i in range(26):
        y = 1000 + i * 36
        pts = [(x, y + 14 * math.sin(x / 50 + i)) for x in range(0, W + 20, 20)]
        d.line(pts, fill=(220, 240, 255), width=3)
    d.polygon([(700, 990), (760, 840), (820, 990)], fill=(250, 250, 250))
    d.rectangle([690, 990, 830, 1010], fill=(60, 40, 30))
    return grain(img)


for i, fn in enumerate([photo_sunset, photo_city, photo_product, photo_portrait, photo_ocean], 1):
    fn().save(OUT / "photos" / f"photo_{i}.jpg", quality=92)


def ff(*args):
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args], check=True)


# Clip 1: vertical 1080x1920, slow push-in over the city photo, with ambient noise, 6 s
ff("-loop", "1", "-i", str(OUT / "photos/photo_2.jpg"), "-f", "lavfi", "-i", "anoisesrc=color=brown:amplitude=0.05:d=6",
   "-filter_complex", "[0:v]scale=2160:3840,zoompan=z='min(zoom+0.0015,1.25)':d=180:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30,format=yuv420p[v]",
   "-map", "[v]", "-map", "1:a", "-t", "6", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "128k",
   str(OUT / "clips/clip_1_vertical_1080x1920.mp4"))
# Clip 2: LANDSCAPE 1920x1080 (tests vertical reframing), mandelbrot motion, with a tone, 8 s
ff("-f", "lavfi", "-i", "mandelbrot=s=1920x1080:rate=30", "-f", "lavfi", "-i", "sine=frequency=220:duration=8",
   "-t", "8", "-vf", "format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "128k",
   str(OUT / "clips/clip_2_landscape_1920x1080.mp4"))
# Clip 3: 720x1280 vertical at 25 fps (tests fps/resolution normalisation), cellular automaton, silent, 7 s
ff("-f", "lavfi", "-i", "life=s=180x320:mold=10:r=25:ratio=0.1:death_color=#1a1030:life_color=#ff7a59,scale=720:1280:flags=neighbor",
   "-t", "7", "-vf", "format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-an",
   str(OUT / "clips/clip_3_vertical_720x1280_25fps_silent.mp4"))

SCRIPT = [
    (0.0, 4.5, "Some stories are too big for one screen."),
    (4.5, 9.5, "DASTOVIA brings you cinematic short dramas, made for your phone."),
    (9.5, 15.0, "Swipe into love, mystery and revenge, one minute at a time."),
    (15.0, 21.0, "Watch the first ten episodes free. No sign-up needed."),
    (21.0, 27.5, "Unlock the rest with coins, rewards or Premium."),
    (27.5, 33.0, "In your language, wherever you are."),
    (33.0, 38.0, "DASTOVIA. Stories without limits. Download now."),
]
(OUT / "script.txt").write_text(
    "DASTOVIA app promo. Vertical 9:16, 35-40 s, energetic and cinematic.\n\nVOICE-OVER:\n"
    + "\n".join(t for _, _, t in SCRIPT)
    + "\n\nVISUAL NOTES: open on the city night shot, cut on the beat, use all 5 photos and 3 clips, "
    "end card with the DASTOVIA wordmark and 'Download now'.\n",
    encoding="utf-8",
)


def ts(t):
    h, rem = divmod(t, 3600)
    m, s = divmod(rem, 60)
    return f"{int(h):02}:{int(m):02}:{int(s):02},{int(round((s - int(s)) * 1000)):03}"


(OUT / "subtitles.srt").write_text(
    "\n".join(f"{i}\n{ts(a)} --> {ts(b)}\n{t}\n" for i, (a, b, t) in enumerate(SCRIPT, 1)), encoding="utf-8"
)

# Music bed: 40 s synthetic chord progression at 120 BPM with a kick on each beat
chords = [(220.0, 277.18, 329.63), (174.61, 220.0, 261.63), (261.63, 329.63, 392.0), (196.0, 246.94, 293.66)]
parts = []
for ci, (a, b, c) in enumerate(chords):
    parts.append(f"if(between(mod(t,8),{ci*2},{ci*2+2}),0.12*(sin(2*PI*{a}*t)+sin(2*PI*{b}*t)+sin(2*PI*{c}*t)),0)")
pad = "+".join(parts)
kick = "0.5*sin(2*PI*55*t)*exp(-12*mod(t,0.5))"
ff("-f", "lavfi", "-i", f"aevalsrc='({pad})+{kick}':s=44100:d=40", "-af", "afade=t=in:d=1,afade=t=out:st=37:d=3,alimiter=limit=0.9",
   "-ac", "2", str(OUT / "audio/music.wav"))

# Voice-over reference: Windows SAPI (System.Speech), one line per script sentence, as a convenience input
ps = (
    "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
    f"$s.SetOutputToWaveFile('{(OUT / 'audio/voiceover_sapi.wav').as_posix()}'); $s.Rate = 0; "
    + " ".join(f"$s.Speak('{t}');" for _, _, t in SCRIPT)
    + " $s.Dispose()"
)
subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)

(OUT / "README.md").write_text(
    "# DASTOVIA video-lab standard test kit\n\nAll assets were generated synthetically on 2026-12-16 by `make_testkit.py` "
    "(PIL drawings, FFmpeg lavfi sources, Windows SAPI speech). There are no third-party rights.\n\n"
    "- photos/photo_1..5.jpg: 1080×1920 stills (sunset, city at night, product, portrait silhouette, ocean)\n"
    "- clips/clip_1: 1080×1920, 30 fps, 6 s, ambient audio · clip_2: **1920×1080 landscape**, 30 fps, 8 s, tone · "
    "clip_3: 720×1280, **25 fps**, 7 s, **silent**\n"
    "- script.txt: a 7-line VO script for a DASTOVIA app promo (35–40 s)\n"
    "- audio/music.wav: a 40 s synthetic 120 BPM music bed · audio/voiceover_sapi.wav: Windows SAPI reference VO\n"
    "- subtitles.srt: timed to the script\n\n"
    "Task for every tool: a 30–45 s vertical 1080×1920 promo with music, voice-over, subtitles, transitions and dynamic cutting, delivered as a final MP4.\n",
    encoding="utf-8",
)
print("test kit written to", OUT)
