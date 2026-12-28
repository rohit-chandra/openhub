#!/usr/bin/env python3
"""An animated architecture diagram: boxes, and a dot that walks from one to the next, step by step.
Needs shots.py beside it, and Pillow.

  flow.py flow.json -o flow.gif [--theme light] [--still flow.png]

{
  "title": "What happens when you send a message",
  "columns": [["chat"], ["host", "gate"], ["engine"]],
  "nodes": {"chat": "Chat view | what you see", "gate": "Secret check | new here"},
  "new": ["gate"],
  "steps": [["chat", "host", "sends the text"], ["host", "gate", "is there a key in it?"]]
}

"columns" places the boxes, left to right and top to bottom. "nodes" gives a box its name and, after
a |, a second line; without an entry the id is the name. "new" boxes are green and say so.
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shots  # noqa: E402
from shots import GREEN, ORANGE, THEMES, fail, font, report, wrap  # noqa: E402

if shots.Image is None:
    fail("Pillow is missing: python -m pip install Pillow")
from PIL import Image, ImageDraw  # noqa: E402

K = 2  # drawn twice as large, then shrunk: smooth lines
WIDTH, PAD, HIGH, FPS = 1000, 28, 66, 12.5
MOVE, REST = 9, 13  # frames a dot is on its way, and frames to read the words


def read(path):
    try:
        spec = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        fail(f"cannot read {path}: {e}")
    if not isinstance(spec, dict) or not spec.get("columns") or not spec.get("steps"):
        fail('the file needs "columns" and "steps"')
    ids = [n for column in spec["columns"] for n in column]
    if len(ids) != len(set(ids)):
        fail("a box is in the columns twice")
    if len(spec["columns"]) > 5 or max(len(c) for c in spec["columns"]) > 5:
        fail("at most five columns of five boxes; show less, or make two diagrams")
    if len(spec["steps"]) > 12:
        fail("at most twelve steps; nobody follows more")
    for step in spec["steps"]:
        if len(step) != 3 or step[0] == step[1]:
            fail(f"a step is [from, to, words] between two boxes: {step}")
    for n in [*(n for s in spec["steps"] for n in s[:2]), *spec.get("new", []), *spec.get("nodes", {})]:
        if n not in ids:
            fail(f'"{n}" is not in the columns')
    return spec


def curve(a, b, bend):
    """Points from a to b; `bend` pushes the middle to the side."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    far = max(1.0, (dx * dx + dy * dy) ** 0.5)
    mx, my = (a[0] + b[0]) / 2 - dy / far * bend * 2, (a[1] + b[1]) / 2 + dx / far * bend * 2
    out = []
    for i in range(61):
        t = i / 60
        out.append(((1 - t) ** 2 * a[0] + 2 * t * (1 - t) * mx + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * my + t * t * b[1]))
    return out


def inside(p, r, gap=0):
    return r[0] - gap < p[0] < r[2] + gap and r[1] - gap < p[1] < r[3] + gap


class Diagram:
    def __init__(self, spec, theme):
        self.spec, self.c = spec, THEMES[theme]
        self.card = "#2d323e" if theme == "dark" else "#ffffff"
        self.name, self.small, self.head = font(16 * K, True), font(13 * K), font(20 * K, True)
        self.tag, self.words = font(11 * K, True), font(17 * K, True)
        probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
        self.title = wrap(probe, spec.get("title", ""), self.head, (WIDTH - 2 * PAD) * K)
        top = PAD + len(self.title) * 28 + (16 if self.title else 0)
        columns = spec["columns"]
        rows = max(len(c) for c in columns)
        gap = 74 if len(columns) > 1 else 0
        wide = min(230, (WIDTH - 2 * PAD - gap * (len(columns) - 1)) / len(columns))
        gap = (WIDTH - 2 * PAD - wide * len(columns)) / max(1, len(columns) - 1)
        space = 46
        self.stage = rows * HIGH + (rows - 1) * space + 44  # 22 above and below, for lines that go round
        self.bar = top + self.stage + 10
        self.size = (WIDTH, int(self.bar + 62))
        self.rect, self.text = {}, {}
        for i, column in enumerate(columns):
            x = PAD + i * (wide + gap) if len(columns) > 1 else (WIDTH - wide) / 2
            high = len(column) * HIGH + (len(column) - 1) * space
            for j, n in enumerate(column):
                y = top + (self.stage - high) / 2 + j * (HIGH + space)
                self.rect[n] = (x, y, x + wide, y + HIGH)
                label, _, more = (p.strip() for p in spec.get("nodes", {}).get(n, n).partition("|"))
                for text, f in ((label, self.name), (more, self.small)):
                    if probe.textlength(text, font=f) > (wide - 20) * K:
                        fail(f'"{text}" is too long for its box; use fewer words or fewer columns')
                self.text[n] = (label, more)
        self.paths = {}
        for a, b, _ in spec["steps"]:
            if (a, b) not in self.paths:
                self.paths[a, b] = self.path(a, b)

    def path(self, a, b):
        """The straightest line between two boxes that touches no other box."""
        ra, rb = self.rect[a], self.rect[b]
        middle = lambda r: ((r[0] + r[2]) / 2, (r[1] + r[3]) / 2)
        others = [r for n, r in self.rect.items() if n not in (a, b)]
        # There and back between the same two boxes: two lines beside each other.
        both = any(s[0] == b and s[1] == a for s in self.spec["steps"])
        top = min(r[1] for r in self.rect.values()) - 20
        low = max(r[3] for r in self.rect.values()) + 20
        best = None
        for bend in (12, 40, -40, 70, -70, 100, -100, 140, -140) if both else (0, 40, -40, 70, -70, 100, -100, 140, -140):
            points = curve(middle(ra), middle(rb), bend)
            points = [p for p in points if not inside(p, ra, 3) and not inside(p, rb, 7)]
            if len(points) < 4:
                continue
            hits = sum(inside(p, r, 6) for p in points for r in others) + sum(not (0 < p[0] < WIDTH and top - 24 < p[1] < low + 24) for p in points)
            if best is None or hits < best[0]:
                best = (hits, points)
            if not hits:
                break
        if best is None:
            fail(f'no room for a line from "{a}" to "{b}"')
        if best[0]:
            print(f'warning: the line from "{a}" to "{b}" crosses another box; put them in other columns', file=sys.stderr)
        return best[1]

    def line(self, d, points, color, width):
        # A straight line is one piece: many short ones, each rounded to pixels, look frayed.
        (ax, ay), (bx, by), (mx, my) = points[0], points[-1], points[len(points) // 2]
        off = abs((bx - ax) * (ay - my) - (ax - mx) * (by - ay)) / max(1.0, ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5)
        pieces = [points[0], points[-1]] if off < 1 else [*points[:-1:3], points[-1]]
        d.line([(x * K, y * K) for x, y in pieces], fill=color, width=round(width * K), joint="curve")
        (x0, y0), (x1, y1) = points[-4], points[-1]
        far = max(0.1, ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5)
        ux, uy, s = (x1 - x0) / far, (y1 - y0) / far, 5 + width
        tip = (x1 + ux * 4, y1 + uy * 4)
        d.polygon([(tip[0] * K, tip[1] * K)] + [((tip[0] - ux * s * 1.7 + q * uy * s) * K, (tip[1] - uy * s * 1.7 - q * ux * s) * K) for q in (1, -1)], fill=color)

    def frame(self, at, t):
        """Step `at`, its dot at `t` from 0 to 1. at = -1: the still picture, every line the same."""
        c, steps = self.c, self.spec["steps"]
        im = Image.new("RGB", (self.size[0] * K, self.size[1] * K), c["page"])
        d = ImageDraw.Draw(im)
        for i, text in enumerate(self.title):
            d.text((PAD * K, (PAD + i * 28) * K), text, font=self.head, fill=c["text"])
        now = steps[at] if at >= 0 else None
        done = {(a, b) for a, b, _ in steps[:max(0, at)]}
        for key, points in self.paths.items():
            if now is None or key != tuple(now[:2]):
                self.line(d, points, c["soft"] if now is None or key in done else c["edge"], 2)
        if now:
            self.line(d, self.paths[tuple(now[:2])], ORANGE, 3)
        for n, (x0, y0, x1, y1) in self.rect.items():
            new = n in self.spec.get("new", [])
            lit = now is not None and (n == now[0] and t < 1 or n == now[1] and t >= 1)
            edge = ORANGE if lit else GREEN if new else c["edge"]
            d.rounded_rectangle((x0 * K, y0 * K, x1 * K, y1 * K), 10 * K, fill=self.card, outline=edge, width=(3 if lit or new else 1) * K)
            label, more = self.text[n]
            mid = (x0 + x1) / 2 * K
            d.text((mid, (y0 + (HIGH / 2 if not more else 24)) * K), label, font=self.name, fill=c["text"], anchor="mm")
            if more:
                d.text((mid, (y0 + 45) * K), more, font=self.small, fill=c["soft"], anchor="mm")
            if new:
                w = d.textlength("NEW", font=self.tag) / K + 14
                d.rounded_rectangle(((x1 - w - 8) * K, (y0 - 9) * K, (x1 - 8) * K, (y0 + 9) * K), 9 * K, fill=GREEN)
                d.text(((x1 - w / 2 - 8) * K, y0 * K), "NEW", font=self.tag, fill="white", anchor="mm")
        if now:
            points = self.paths[tuple(now[:2])]
            if t < 1:
                x, y = points[round((t * t * (3 - 2 * t)) * (len(points) - 1))]
                d.ellipse(((x - 8) * K, (y - 8) * K, (x + 8) * K, (y + 8) * K), fill=ORANGE, outline=c["page"], width=2 * K)
            self.say(d, at)
        return im.resize(self.size, Image.LANCZOS)

    def say(self, d, at):
        a, b, words = self.spec["steps"][at]
        y, r = self.bar + 22, 13
        d.ellipse((PAD * K, (y - r) * K, (PAD + 2 * r) * K, (y + r) * K), fill=ORANGE)
        d.text(((PAD + r) * K, y * K), str(at + 1), font=self.tag, fill="#1c2230", anchor="mm")
        x = (PAD + 2 * r + 12) * K
        who = f"{self.text[a][0]} \u2192 {self.text[b][0]}"
        d.text((x, y * K), who, font=self.words, fill=self.c["text"], anchor="lm")
        d.text((x + d.textlength(who, font=self.words) + 14 * K, y * K), words, font=self.small if len(words) > 60 else font(16 * K), fill=self.c["soft"], anchor="lm")
        end = x + d.textlength(who, font=self.words) + 14 * K + d.textlength(words, font=self.small if len(words) > 60 else font(16 * K))
        if end > (WIDTH - PAD) * K:
            fail(f'the words of step {at + 1} are too long: "{words}"')
        wide = (WIDTH - 2 * PAD) / len(self.spec["steps"])
        for i in range(len(self.spec["steps"])):
            left = PAD + i * wide
            d.rounded_rectangle((left * K, (self.bar + 46) * K, (left + wide - 5) * K, (self.bar + 49) * K), K, fill=ORANGE if i <= at else self.c["edge"])


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("spec")
    p.add_argument("-o", "--out", required=True, help="a .gif")
    p.add_argument("--still", help="also a .png with every step, for print")
    p.add_argument("--theme", choices=list(THEMES), default="dark")
    a = p.parse_args()
    if not a.out.lower().endswith(".gif"):
        fail("--out must end in .gif")
    diagram = Diagram(read(a.spec), a.theme)
    frames = []
    for i in range(len(diagram.spec["steps"])):
        frames += [diagram.frame(i, k / MOVE) for k in range(MOVE)]
        frames += [diagram.frame(i, 1)] * REST
    kept, secs = shots.save_gif(frames, a.out, FPS, 1, 1.5)
    report(a.out, diagram.size, f", {kept} frames, {secs:.1f} s")
    if a.still:
        im = diagram.frame(-1, 0).crop((0, 0, WIDTH, int(diagram.bar + 8)))
        im.save(a.still)
        report(a.still, im.size)


if __name__ == "__main__":
    main()
