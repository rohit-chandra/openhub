#!/usr/bin/env python3
"""Pictures for a pull request: before/after panels, synced GIFs, marks, frame strips, numbers as
bars, and a check of the body. Needs Python 3.9 and Pillow 10.1 or newer, nothing else.

  shots.py pair before.png after.png -o hero.png [--before-note T] [--after-note T] [--mark x,y,w,h]
  shots.py pair frames-before/ frames-after/ -o flow.gif --fps 12.5 [--slow 5]
  shots.py gif frames/ -o new-flow.gif --fps 12.5 [--note T] [--slow 5] [--mark x,y,w,h]
  shots.py mark new.png -o marked.png --mark x,y,w,h [--mark ...]
  shots.py strip frames/ -o strip.png --ms 16 [--range 0:12]
  shots.py numbers -o speed.png --title "Time to open" --row "2,000 messages|1800|120|ms" [--row ...]
  shots.py check body.md            shots.py check --pr 123 [-R owner/repo]

Marks and crops are x,y,width,height in pixels of the captured picture.
"""
import argparse
import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFont
except ImportError:
    Image = None

THEMES = {
    "dark": dict(page="#22262f", edge="#444b5a", text="#e8eaf0", soft="#b4bac8", off="#5b6374"),
    "light": dict(page="#eceff3", edge="#c5ccd6", text="#1c2230", soft="#4b5563", off="#667085"),
}
GREEN = "#1f7a3f"
ORANGE = "#ff9f1c"
FONTS = {
    False: ["C:/Windows/Fonts/segoeui.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf", "/usr/share/fonts/opentype/inter/Inter-Regular.otf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DejaVuSans.ttf"],
    True: ["C:/Windows/Fonts/segoeuib.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/usr/share/fonts/opentype/inter/Inter-Bold.otf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DejaVuSans-Bold.ttf"],
}
MAX_STILL, MAX_GIF, SHOWN = 1800, 1000, 900
BIG = 5 * 1024 * 1024


def fail(text):
    sys.exit(f"error: {text}")


def font(size, bold=False):
    for name in FONTS[bold]:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def box(text):
    try:
        x, y, w, h = (int(float(v)) for v in text.split(","))
    except ValueError:
        raise argparse.ArgumentTypeError(f"'{text}' is not x,y,width,height")
    if x < 0 or y < 0 or w <= 0 or h <= 0:
        raise argparse.ArgumentTypeError(f"'{text}' needs a width and height above 0")
    return x, y, w, h


def frames_of(folder):
    files = sorted(Path(folder).glob("*.png"))
    return files or fail(f"no .png frames in {folder}")


def load(path, crop=None, zoom=1):
    try:
        im = Image.open(path).convert("RGBA")
    except (OSError, ValueError) as e:
        fail(f"cannot read {path}: {e}")
    im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
    if crop:
        x, y, w, h = crop
        if x + w > im.width or y + h > im.height:
            fail(f"the crop {x},{y},{w},{h} does not fit into {path} ({im.width}x{im.height})")
        im = im.crop((x, y, x + w, y + h))
    # Hard pixels on purpose: a smooth zoom would hide what it is meant to show.
    return im.resize((im.width * zoom, im.height * zoom), Image.NEAREST) if zoom > 1 else im


def moved(marks, crop, zoom):
    """Marks in pixels of the capture, to pixels of the cropped and zoomed picture."""
    cx, cy = crop[:2] if crop else (0, 0)
    return [((x - cx) * zoom, (y - cy) * zoom, w * zoom, h * zoom) for x, y, w, h in marks]


def wrap(draw, text, f, width):
    lines, line = [], ""
    for word in text.split():
        longer = f"{line} {word}".strip()
        if line and draw.textlength(longer, font=f) > width:
            lines.append(line)
            line = word
        else:
            line = longer
    return lines + [line] if line else lines


def dark(im):
    return im.convert("L").resize((1, 1), Image.BOX).getpixel((0, 0)) < 128


class Sheet:
    """Where everything goes, worked out once, so that every frame of a GIF is laid out alike."""

    def __init__(self, size, labels, side, theme, limit):
        self.colors, self.labels = THEMES[theme], labels
        n = len(labels)
        across = n if side else 1
        # Text is sized for how wide GitHub shows the finished picture, not for the capture.
        full = min(limit, max(640, size[0] * across + 60))
        unit = max(1.0, full / SHOWN)
        self.unit, self.pad = unit, round(18 * unit)
        room = (full - self.pad * (across + 1)) // across
        self.scale = min(1.0, room / size[0])
        self.shot = (round(size[0] * self.scale), round(size[1] * self.scale))
        self.pill, self.note = font(round(14 * unit), True), font(round(15 * unit))
        probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
        self.notes = [wrap(probe, note, self.note, room) for _, note, _ in labels]
        self.line = round(21 * unit)
        self.pill_h = round(26 * unit) if any(name for name, _, _ in labels) else 0
        rows = max(len(x) for x in self.notes)
        self.head = self.pill_h + (round(8 * unit) if self.pill_h and rows else 0) + rows * self.line
        self.head += round(12 * unit) if self.head else 0
        cell = self.head + self.shot[1]
        self.size = (full, self.pad * 2 + cell) if side else (full, self.pad + n * (cell + self.pad))
        self.spots = [(self.pad + i * (room + self.pad), self.pad) if side else (self.pad, self.pad + i * (cell + self.pad)) for i in range(n)]
        # Drawn twice as large and shrunk: smooth corners.
        r, big = round(10 * unit), Image.new("L", (self.shot[0] * 2, self.shot[1] * 2), 0)
        ImageDraw.Draw(big).rounded_rectangle((0, 0, big.width - 1, big.height - 1), r * 2, fill=255)
        self.mask, self.radius = big.resize(self.shot, Image.LANCZOS), r
        self.base = self.background()

    def background(self):
        im = Image.new("RGB", self.size, self.colors["page"])
        d = ImageDraw.Draw(im)
        for (x, y), (name, _, color), lines in zip(self.spots, self.labels, self.notes):
            if name:
                w = d.textlength(name, font=self.pill) + 22 * self.unit
                d.rounded_rectangle((x, y, x + w, y + self.pill_h), self.pill_h // 2, fill=color or self.colors["off"])
                d.text((x + w / 2, y + self.pill_h / 2), name, font=self.pill, fill="white", anchor="mm")
            top = y + (self.pill_h + 8 * self.unit if self.pill_h else 0)
            for i, text in enumerate(lines):
                d.text((x, top + i * self.line), text, font=self.note, fill=self.colors["soft"])
        return im

    def draw(self, shots, marks):
        im = self.base.copy()
        d = ImageDraw.Draw(im)
        for (x, y), shot, spots in zip(self.spots, shots, marks):
            y += self.head
            if shot.size != self.shot:
                shot = shot.resize(self.shot, Image.LANCZOS)
            im.paste(shot, (x, y), self.mask)
            d.rounded_rectangle((x - 1, y - 1, x + self.shot[0], y + self.shot[1]), self.radius, outline=self.colors["edge"], width=max(1, round(self.unit)))
            self.mark(d, x, y, spots)
        return im

    def mark(self, d, ox, oy, spots):
        gap, thick = 4 * self.unit, max(2, round(2.5 * self.unit))
        right, bottom = ox + self.shot[0] - 1, oy + self.shot[1] - 1
        for i, (x, y, w, h) in enumerate(spots, 1):
            a = (max(ox, ox + x * self.scale - gap), max(oy, oy + y * self.scale - gap))
            b = (min(right, ox + (x + w) * self.scale + gap), min(bottom, oy + (y + h) * self.scale + gap))
            if a[0] >= b[0] or a[1] >= b[1]:
                fail(f"the mark {i} lies outside the picture")
            d.rounded_rectangle((*a, *b), 7 * self.unit, outline=ORANGE, width=thick)
            if len(spots) > 1:
                r = 11 * self.unit
                # On the right edge, where words of a left-to-right screen rarely are.
                cx, cy = min(b[0], right - r), max(a[1], oy + r)
                d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=ORANGE)
                d.text((cx, cy), str(i), font=self.pill, fill="#1c2230", anchor="mm")


def same_size(a, b):
    """Puts the smaller of two captures on a canvas of the larger one, so that both keep one scale."""
    size = (max(a.width, b.width), max(a.height, b.height))
    out = []
    for im in (a, b):
        if im.size != size:
            canvas = Image.new("RGB", size, im.getpixel((im.width - 1, im.height - 1)))
            canvas.paste(im, (0, 0))
            im = canvas
        out.append(im)
    return out


def changed(a, b):
    """The box around what differs, or None, and which share of the picture differs."""
    r, g, b = ImageChops.difference(*same_size(a, b)).split()
    spots = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v > 8 else 0)
    return spots.getbbox(), spots.histogram()[255] / (spots.width * spots.height)


def same_warning(share, what):
    if share < 0.001:
        print(f"warning: {what} look {'almost ' if share else ''}the same. Did the capture show the change?", file=sys.stderr)


def save_gif(images, out, fps, slow, hold):
    # A GIF counts in hundredths of a second and browsers slow down below two of them. Frames are
    # dropped, not stretched, so that the speed stays true.
    kept, times, at = [], [], 0.0
    for im in images:
        now = round(at)
        if kept and im is kept[-1]:  # the same picture again: it only stays longer
            at += 100 * slow / fps
            continue
        if not kept or now - times[-1] >= 2:
            kept.append(im)
            times.append(now)
        else:
            kept[-1] = im
        at += 100 * slow / fps
    ends = times[1:] + [round(at)]
    waits = [max(2, e - t) for t, e in zip(times, ends)]
    waits[-1] += round(hold * 100)
    # One palette for all frames, so that still parts do not flicker.
    picks = [kept[round(i * (len(kept) - 1) / 7)] for i in range(8)] if len(kept) > 1 else kept
    w, h = kept[0].size
    sample = Image.new("RGB", (w, h * len(picks)))
    for i, im in enumerate(picks):
        sample.paste(im, (0, i * h))
    palette = sample.quantize(255, method=Image.Quantize.MAXCOVERAGE, kmeans=2)
    flat = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in kept]
    flat[0].save(out, save_all=True, append_images=flat[1:], duration=[v * 10 for v in waits], loop=0, disposal=1, optimize=False)
    return len(kept), sum(waits) / 100


def report(out, size, extra=""):
    n = Path(out).stat().st_size
    print(f"{out}: {size[0]}x{size[1]}, {n / 1024:.0f} KB{extra}")
    if n > BIG:
        print("warning: over 5 MB. Crop to the part that changes, show less time, or use a lower --fps.", file=sys.stderr)


def cmd_pair(a):
    crop, zoom = a.crop, a.zoom
    before, after = Path(a.before), Path(a.after)
    if before.is_dir() != after.is_dir():
        fail("give two pictures, or two folders of frames")
    motion = before.is_dir()
    if motion != a.out.lower().endswith(".gif"):
        fail("two folders make a .gif, two pictures make a .png")
    left = frames_of(before) if motion else [before]
    right = frames_of(after) if motion else [after]
    first = same_size(load(left[0], crop, zoom), load(right[0], crop, zoom))
    size = first[0].size
    side = a.layout == "side" or (a.layout == "auto" and size[0] <= size[1] * 1.35)
    theme = a.theme or ("dark" if dark(first[1]) else "light")
    labels = [(a.before_label, a.before_note, None), (a.after_label, a.after_note, GREEN)]
    sheet = Sheet(size, labels, side, theme, MAX_GIF if motion else MAX_STILL)
    marks = [moved(a.mark_before, crop, zoom), moved(a.mark, crop, zoom)]
    if not motion:
        where, share = changed(*first)
        sheet.draw(first, marks).save(a.out, optimize=False)
        report(a.out, sheet.size)
        if where:
            x, y, r, b = where
            print(f"differs in {x // zoom + (crop[0] if crop else 0)},{y // zoom + (crop[1] if crop else 0)},{(r - x) // zoom},{(b - y) // zoom} ({share:.1%} of the picture)")
        same_warning(share, "both pictures")
        return
    n = max(len(left), len(right))
    if len(left) != len(right):
        print(f"note: {len(left)} frames before, {len(right)} after; the shorter side holds its last one")
    images, most, best = [], 0.0, 0
    for i in range(n):
        shots = same_size(load(left[min(i, len(left) - 1)], crop, zoom), load(right[min(i, len(right) - 1)], crop, zoom))
        if shots[0].size != size:
            fail(f"frame {i} has another size than the first one")
        share = changed(*shots)[1]
        if share > most:
            most, best = share, i
        images.append(sheet.draw(shots, marks))
    kept, secs = save_gif(images, a.out, a.fps, a.slow, a.hold)
    report(a.out, sheet.size, f", {kept} frames, {secs:.1f} s")
    if most:
        print(f"differs most in frame {best} ({most:.1%} of the picture)")
    same_warning(most, "both sides")


def cmd_gif(a):
    """Something new has no "before": one side only."""
    if not a.out.lower().endswith(".gif"):
        fail("--out must end in .gif")
    shots = [load(f, a.crop, a.zoom) for f in frames_of(a.frames)]
    if len({s.size for s in shots}) > 1:
        fail("the frames have different sizes")
    sheet = Sheet(shots[0].size, [(a.label, a.note, GREEN)], False, a.theme or ("dark" if dark(shots[0]) else "light"), MAX_GIF)
    marks = [moved(a.mark, a.crop, a.zoom)]
    kept, secs = save_gif([sheet.draw([s], marks) for s in shots], a.out, a.fps, a.slow, a.hold)
    report(a.out, sheet.size, f", {kept} frames, {secs:.1f} s")
    if len(shots) > 1:
        same_warning(max(changed(shots[0], s)[1] for s in shots[1:]), "all frames")


def cmd_mark(a):
    im = load(a.picture, a.crop, a.zoom)
    sheet = Sheet(im.size, [(a.label, a.note, GREEN)], False, a.theme or ("dark" if dark(im) else "light"), MAX_STILL)
    sheet.draw([im], [moved(a.mark, a.crop, a.zoom)]).save(a.out)
    report(a.out, sheet.size)


def cmd_strip(a):
    files = frames_of(a.frames)
    try:
        cut = slice(*(int(v) if v else None for v in a.range.split(":")))
    except (ValueError, TypeError):
        fail("--range is first:last, for example 0:12")
    picks = list(range(len(files)))[cut] or fail("--range leaves no frames")
    shots = [load(files[i], a.crop, a.zoom) for i in picks]
    if len({s.size for s in shots}) > 1:
        fail("the frames have different sizes")
    c = THEMES[a.theme or ("dark" if dark(shots[0]) else "light")]
    # Tall frames six in a row, wide ones three: about 130 and 280 px each where GitHub shows the strip.
    cols = a.columns or min(len(shots), 6 if shots[0].width <= shots[0].height * 1.2 else 3)
    w = min(shots[0].width, (MAX_STILL - 24) // cols - 24)
    h = round(shots[0].height * w / shots[0].width)
    rows = -(-len(shots) // cols)
    width = 24 + cols * (w + 24)
    f = font(max(14, round(14 * width / SHOWN)))
    label = round(f.size * 1.9)
    im = Image.new("RGB", (width, 24 + rows * (h + label + 12)), c["page"])
    d = ImageDraw.Draw(im)
    for k, (i, shot) in enumerate(zip(picks, shots)):
        x, y = 24 + (k % cols) * (w + 24), 24 + (k // cols) * (h + label + 12)
        im.paste(shot if shot.width == w else shot.resize((w, h), Image.LANCZOS), (x, y))
        d.rectangle((x - 1, y - 1, x + w, y + h), outline=c["edge"])
        d.text((x + w / 2, y + h + label / 2), f"{(i - a.zero) * a.ms:g} ms", font=f, fill=c["text"], anchor="mm")
    im.save(a.out)
    report(a.out, im.size, f", {len(shots)} tiles")


def number_row(text):
    parts = [p.strip() for p in text.split("|")]
    try:
        if len(parts) not in (3, 4) or not parts[0]:
            raise ValueError
        before, after = (float(p.replace(",", "")) for p in parts[1:3])
        if not (0 <= before < float("inf") and 0 <= after < float("inf")):
            raise ValueError
    except ValueError:
        raise argparse.ArgumentTypeError(f"'{text}' is not name|before|after|unit, with numbers from 0 up")
    return parts[0], before, after, parts[3] if len(parts) == 4 else ""


def said(v, unit):
    shown = f"{v:,.0f}" if v == int(v) else f"{v:,.2f}".rstrip("0").rstrip(".")
    return f"{shown}{'' if unit in ('', '%') else ' '}{unit}"


def cmd_numbers(a):
    """Each row is a scale of its own: rows may have different units."""
    c, k = THEMES[a.theme or "dark"], 2
    pad, width = 28 * k, SHOWN * k
    big, name, value = font(20 * k, True), font(16 * k, True), font(15 * k)
    pill, small = font(13 * k, True), font(14 * k)
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    inner = width - 2 * pad
    title = wrap(probe, a.title, big, inner)
    note = wrap(probe, a.note, small, inner)
    top = pad + len(title) * 28 * k + len(note) * 21 * k + (14 * k if title or note else 0)
    step = 104 * k
    im = Image.new("RGB", (width, top + len(a.row) * step + pad - 14 * k), c["page"])
    d = ImageDraw.Draw(im)
    y = pad
    for text in title:
        d.text((pad, y), text, font=big, fill=c["text"])
        y += 28 * k
    for text in note:
        d.text((pad, y), text, font=small, fill=c["soft"])
        y += 21 * k
    # Room for the word before the bar and for the longest number after it.
    left = pad + 66 * k
    longest = max(d.textlength(said(v, u), font=name) for _, b, f, u in a.row for v in (b, f))
    room = width - pad - left - longest - 14 * k
    for i, (label, before, after, unit) in enumerate(a.row):
        y = top + i * step
        change = ""
        if before and after and before != after:
            times = max(before, after) / min(before, after)
            percent = f"{(after - before) / before:+.0%}".replace("-", "\u2212")
            change = f"{times:.0f}\u00d7 {'less' if after < before else 'more'}" if times >= 3 else percent
        elif before == after:
            change = "same"
        tag = d.textlength(change, font=pill) + 20 * k if change else 0
        lines = wrap(d, label, name, inner - tag - 12 * k)
        d.text((pad, y), lines[0] + ("\u2026" if len(lines) > 1 else ""), font=name, fill=c["text"])
        worse = before != after and (after > before) != a.higher_is_better
        fill = c["off"] if before == after else "#a33a1f" if worse else GREEN
        if change:
            d.rounded_rectangle((width - pad - tag, y - 1 * k, width - pad, y + 23 * k), 12 * k, fill=fill)
            d.text((width - pad - tag / 2, y + 11 * k), change, font=pill, fill="white", anchor="mm")
        for j, (word, v) in enumerate((("Before", before), ("After", after))):
            by, high = y + (31 + j * 28) * k, 20 * k
            d.text((pad, by + high / 2), word, font=value, fill=c["soft"], anchor="lm")
            length = max(3 * k, room * v / (max(before, after) or 1))
            d.rounded_rectangle((left, by, left + length, by + high), min(5 * k, length / 2), fill=fill if j else c["off"])
            d.text((left + length + 9 * k, by + high / 2), said(v, unit), font=name if j else value, fill=c["text"] if j else c["soft"], anchor="lm")
    im.save(a.out)
    report(a.out, im.size)


# ---------------------------------------------------------------------------------------------
# The body

IMAGE = re.compile(r"!\[([^\]]*)\]\(\s*<?([^)\s>]+)[^)]*\)")
TAG = re.compile(r"<img\b[^>]*>", re.I)


def images_in(text):
    found = [(m.start(), m.group(1), m.group(2)) for m in IMAGE.finditer(text)]
    for m in TAG.finditer(text):
        alt, src = (re.search(rf"""\b{k}\s*=\s*["']([^"']*)["']""", m.group(0), re.I) for k in ("alt", "src"))
        found.append((m.start(), alt.group(1) if alt else "", src.group(1) if src else ""))
    return [(alt, src) for _, alt, src in sorted(found)]


def problems(body, folder=None, posted=False):
    """What is wrong (errors) and what could be better (hints) in a body."""
    errors, hints = [], []
    text = re.sub(r"<!--.*?-->", "", body.replace("\r\n", "\n"), flags=re.S)
    if len(re.findall(r"^\s*```", text, re.M)) % 2:
        errors.append("a code block is not closed")
    text = re.sub(r"^(\s*)(`{3,}|~{3,})[^\n]*\n.*?^\s*\2`*\s*$", "", text, flags=re.S | re.M)
    if re.search(r"<(what|one|two|short|how|who|alt|the)\b[^>\n]*>", text, re.I):
        errors.append("text of the template is still in it, between < and >")
    for alt, src in images_in(text):
        if not alt.strip():
            errors.append(f"no alt text: {src}")
        if re.match(r"https?://", src):
            continue
        if posted:
            errors.append(f"was not uploaded: {src}")
        elif folder is not None:
            file = folder / urllib.parse.unquote(src)
            if not file.is_file():
                errors.append(f"file is missing: {src}")
            elif file.stat().st_size > BIG:
                hints.append(f"over 5 MB, slow to load: {src}")
    shown = re.sub(r"<details\b.*?</details>", "", text, flags=re.S | re.I)
    opening = re.split(r"^#{1,6}\s|^!\[|^\*\*Merge risk|^>", shown.strip(), maxsplit=1, flags=re.M)[0]
    count = lambda s: len(re.findall(r"[^\W_][\w'’.,-]*", re.sub(r"<[^>]+>", " ", IMAGE.sub("", s))))
    if not opening.strip():
        errors.append("it does not open with a sentence on what changed")
    elif count(opening) > 60:
        hints.append(f"the opening has {count(opening)} words; aim for 60")
    if count(shown) > 500:
        hints.append(f"{count(shown)} words are visible; aim for 400, fold or cut the rest")
    if not re.search(r"merge risk|one-way door|two-way|merge danger", shown, re.I):
        errors.append("nothing says how risky the merge is")
    for rows in re.findall(r"(?:^[ \t]*\|[^\n]*(?:\n|\Z))+", shown, re.M):
        lines = rows.strip().split("\n")
        cells = [[c.strip() for c in re.split(r"(?<!\\)\|", x.strip().strip("|"))] for x in lines]
        name = f"the table that starts with {lines[0].strip()[:50]}"
        if len(cells) < 2 or not all(re.fullmatch(r":?-+:?", c) for c in cells[1]):
            errors.append(f"{name} has no line of dashes under its heading, so GitHub shows it as text")
            continue
        if len(cells[0]) > 4 or len(cells) - 2 > 8:
            hints.append(f"{name} is large ({len(cells[0])} columns, {len(cells) - 2} rows); fold or cut it")
        for i in range(len(cells[0])):
            column = [row[i].strip("*") for row in cells[2:] if i < len(row)]
            if column and all(re.match(r"[\d.,]+\s*(ms|s|%|kB|KB|MB|GB)?$", v) for v in column) and not cells[1][i].endswith(":"):
                hints.append(f"{name}: align column {i + 1} right (--:), it holds numbers")
    if re.search(r"^!\[[^\n]*\n\s*!\[", shown, re.M):
        hints.append("two pictures follow each other with no words between them")
    return errors, hints


class Redirect(urllib.request.HTTPRedirectHandler):
    """GitHub sends pictures on to a storage host, which must not get the token."""

    def redirect_request(self, req, fp, code, msg, headers, url):
        new = super().redirect_request(req, fp, code, msg, headers, url)
        if new and urllib.parse.urlsplit(url).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.headers.pop("Authorization", None)
        return new


def loads(url, token):
    req = urllib.request.Request(url, headers={"User-Agent": "pr-showcase"})
    parts = urllib.parse.urlsplit(url)
    if token and parts.scheme == "https" and parts.netloc in ("github.com", "raw.githubusercontent.com"):
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.build_opener(Redirect).open(req, timeout=30) as r:
            kind = r.headers.get("Content-Type", "")
            return None if re.match(r"image/|video/|application/octet-stream", kind) else f"is {kind or 'of no known type'}, not a picture"
    except urllib.error.HTTPError as e:
        return f"HTTP {e.code}"
    except (OSError, ValueError) as e:
        return str(e)


def gh(*args):
    try:
        r = subprocess.run(["gh", *args], capture_output=True, text=True, encoding="utf-8")
    except FileNotFoundError:
        fail("gh, GitHub's command line, is not installed")
    return r.stdout.strip() if r.returncode == 0 else fail(r.stderr.strip() or "gh failed")


def cmd_check(a):
    if bool(a.body) == bool(a.pr):
        fail("give a body file, or --pr with a number")
    if a.pr:
        body = json.loads(gh("pr", "view", str(a.pr), "--json", "body", *(["-R", a.repo] if a.repo else [])))["body"]
        errors, hints = problems(body, posted=True)
        token = gh("auth", "token")
        for src in dict.fromkeys(src for _, src in images_in(body) if src.startswith("http")):
            why = loads(src, token)
            if why:
                errors.append(f"does not load ({why}): {src}")
    else:
        path = Path(a.body)
        if not path.is_file():
            fail(f"no file {path}")
        errors, hints = problems(path.read_text(encoding="utf-8"), path.resolve().parent)
    for e in errors:
        print(f"error: {e}")
    for h in hints:
        print(f"hint: {h}")
    if errors:
        sys.exit(1)
    print("ok")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(s):
        s.add_argument("-o", "--out", required=True)
        s.add_argument("--crop", type=box)
        s.add_argument("--zoom", type=int, default=1, choices=range(1, 9), metavar="1-8")
        s.add_argument("--theme", choices=list(THEMES), help="default: like the capture")

    s = sub.add_parser("pair", help="before and after, as a picture or a GIF")
    s.add_argument("before")
    s.add_argument("after")
    common(s)
    s.add_argument("--before-label", default="Before")
    s.add_argument("--after-label", default="After")
    s.add_argument("--before-note", default="")
    s.add_argument("--after-note", default="")
    s.add_argument("--mark", type=box, action="append", default=[], help="on the after side; repeat for more")
    s.add_argument("--mark-before", type=box, action="append", default=[])
    s.add_argument("--layout", choices=["auto", "side", "stack"], default="auto")
    s.add_argument("--fps", type=float, default=12.5, help="how many frames a second were captured")
    s.add_argument("--slow", type=float, default=1, help="5 plays five times slower")
    s.add_argument("--hold", type=float, default=1.5, help="seconds the last frame stays")
    s.set_defaults(run=cmd_pair)

    s = sub.add_parser("gif", help="one folder of frames as a GIF, for something new")
    s.add_argument("frames")
    common(s)
    s.add_argument("--label", default="")
    s.add_argument("--note", default="")
    s.add_argument("--mark", type=box, action="append", default=[])
    s.add_argument("--fps", type=float, default=12.5, help="how many frames a second were captured")
    s.add_argument("--slow", type=float, default=1, help="5 plays five times slower")
    s.add_argument("--hold", type=float, default=1.5, help="seconds the last frame stays")
    s.set_defaults(run=cmd_gif)

    s = sub.add_parser("mark", help="one picture with marks")
    s.add_argument("picture")
    common(s)
    s.add_argument("--mark", type=box, action="append", default=[])
    s.add_argument("--label", default="")
    s.add_argument("--note", default="")
    s.set_defaults(run=cmd_mark)

    s = sub.add_parser("strip", help="frames in a row, with their times")
    s.add_argument("frames")
    common(s)
    s.add_argument("--ms", type=float, required=True, help="time between two frames")
    s.add_argument("--range", default=":", help="first:last, like 0:12")
    s.add_argument("--zero", type=int, default=0, help="the frame that is 0 ms")
    s.add_argument("--columns", type=int)
    s.set_defaults(run=cmd_strip)

    s = sub.add_parser("numbers", help="before and after as bars")
    s.add_argument("-o", "--out", required=True)
    s.add_argument("--row", type=number_row, action="append", required=True, help="name|before|after|unit; repeat for more")
    s.add_argument("--title", default="")
    s.add_argument("--note", default="", help="how it was measured")
    s.add_argument("--higher-is-better", action="store_true")
    s.add_argument("--theme", choices=list(THEMES), help="default: dark")
    s.set_defaults(run=cmd_numbers)

    s = sub.add_parser("check", help="a body file, or a posted pull request")
    s.add_argument("body", nargs="?")
    s.add_argument("--pr", type=int)
    s.add_argument("-R", "--repo")
    s.set_defaults(run=cmd_check)

    a = p.parse_args()
    if a.cmd != "check" and Image is None:
        fail("Pillow is missing: python -m pip install Pillow")
    if getattr(a, "fps", 1) <= 0 or getattr(a, "slow", 1) <= 0:
        fail("--fps and --slow must be above 0")
    if getattr(a, "columns", None) is not None and a.columns < 1:
        fail("--columns must be above 0")
    a.run(a)


if __name__ == "__main__":
    main()
