import { checkText, surprise } from '../shared/secretCheck';
import type { CheckOptions } from '../shared/secretCheck';
import { labelKind } from '../shared/secretScan';
import type { Box } from './image';

/** A word the reader found, in the pixels of the picture it was given. */
export interface Word extends Box {
  text: string;
  line: number;
  /** 0 to 100. */
  sure: number;
}

/** The words of Tesseract's TSV table. */
export function wordsOf(tsv: string): Word[] {
  const out: Word[] = [];
  for (const row of tsv.split('\n')) {
    const c = row.split('\t');
    if (c[0] !== '5' || c.length < 12 || !c[11].trim()) continue;
    out.push({ line: Number(c[2]) * 1_000_000 + Number(c[3]) * 1000 + Number(c[4]), x: Number(c[6]), y: Number(c[7]), w: Number(c[8]), h: Number(c[9]), sure: Number(c[10]), text: c[11].trim() });
  }
  return out;
}

const LABEL = /(?<![a-z])(?:pass(?:word|wd|phrase|code)|pwd|secret|token|api[ _-]?key|access[ _-]?key|(?:secret|private|auth|client)[ _-]?(?:key|secret))(?![a-z])/i;

/** "Пароль" the way a reader of English letters sees it. */
const PAROL = /^[MN]{1,2}apo[a-z]{1,2}b[:;.]?$/i;

/**
 * The reader knows English letters, so a label in another script comes out as a few letters it is
 * itself not sure of ("Rk:" for the Japanese one). Behind such a label only a value that can hardly
 * be anything but a password counts: names, versions, dates, addresses and paths stay out.
 */
export function unreadLabel(words: readonly Word[]): boolean {
  if (!words.length || words.length > 6) return false;
  if (PAROL.test(words[words.length - 1].text)) return true;
  return words.reduce((n, w) => n + w.sure, 0) / words.length < 60 && !words.some((w) => w.sure >= 85 && /[A-Za-z]{3}/.test(w.text));
}

export function passwordShaped(v: string): boolean {
  if (v.length < 8 || v.length > 40 || !/\d/.test(v) || !/[a-z]/i.test(v)) return false;
  // An address, a path, a call, a setting, a file, a size, a color, a number with a unit or a ticket.
  if (/[\\/<>(){}[\]"'`,;:=…]|\.[a-z]{2,}(?:$|\W)|\d+x\d+|^#|^[$€£+~@-]|\.{2}/i.test(v)) return false;
  // `package@1.2.3`, `repo#505`, `Issue#505`.
  if (/@v?\d+(?:\.\d+)+$|^[a-z._-]+#\d+$/.test(v) || /^(?:issue|pr|bug|ticket|case|order|room|build|run|task|user|guest|step|page|item|no)[#@]\d+$/i.test(v)) return false;
  if (/[!@#$^]/.test(v.slice(0, -1)) || /\d!$/.test(v)) return true;
  if (/[%&*?~+|]/.test(v.slice(0, -1)) && surprise(v) >= 4) return true;
  return v.length >= 10 && /[a-z]/.test(v) && /[A-Z]/.test(v) && /^[A-Za-z0-9]+$/.test(v) && surprise(v) >= 4.8;
}

/**
 * The secrets among the words, as boxes. The reader confuses letters that look alike, so beside
 * what the check finds, a value counts that stands behind its label in the same line and has the
 * shape of a key or password.
 */
export function secretsIn(words: readonly Word[], options: CheckOptions): { kind: string; box: Box }[] {
  const spans: { from: number; to: number; word: Word }[] = [];
  let text = '';
  words.forEach((w, i) => {
    if (i) text += words[i - 1].line === w.line ? ' ' : '\n';
    spans.push({ from: text.length, to: text.length + w.text.length, word: w });
    text += w.text;
  });
  const found: { from: number; to: number; kind: string }[] = checkText(text, options).map((m) => ({ from: m.start, to: m.end, kind: m.kind }));
  let at = 0;
  for (const line of text.split('\n')) {
    const label = LABEL.exec(line);
    if (label) {
      const rest = line.slice(label.index + label[0].length);
      for (const m of rest.matchAll(/[^\s"'`,;]{6,}/g)) {
        const v = m[0].replace(/^[:=]+/, '');
        const from = at + label.index + label[0].length + m.index + (m[0].length - v.length);
        const mixed = /\d/.test(v) && /[A-Za-z]/.test(v) && (/[^A-Za-z0-9]/.test(v) || v.length >= 12 || /[A-Z]/.test(v));
        if (mixed && !/^(?:https?:|\/|v?\d+\.\d)/.test(v) && !found.some((f) => from < f.to && from + v.length > f.from)) found.push({ from, to: from + v.length, kind: labelKind(label[0]).kind });
      }
    }
    at += line.length + 1;
  }
  const lines = new Map<number, typeof spans>();
  for (const s of spans) lines.set(s.word.line, [...(lines.get(s.word.line) ?? []), s]);
  for (const line of lines.values()) {
    // The label stands before the value; in Arabic, Hebrew and the like behind it.
    for (const [s, label] of [[line[line.length - 1], line.slice(0, -1)], [line[0], line.slice(1)]] as const) {
      if (!passwordShaped(s.word.text) || !unreadLabel(label.map((o) => o.word)) || found.some((f) => s.from < f.to && s.to > f.from)) continue;
      found.push({ from: s.from, to: s.to, kind: 'password' });
    }
  }
  return found.flatMap((f) => {
    const on = spans.filter((s) => s.from < f.to && s.to > f.from);
    // One box for each line it runs over.
    return [...new Set(on.map((s) => s.word.line))].map((line, i) => {
      const w = on.filter((s) => s.word.line === line).map((s) => s.word);
      // Only the part of a word that is the secret (`API_TOKEN=…` keeps its name), with a little to spare: letters are not all as wide.
      const first = on.find((s) => s.word.line === line)!;
      const skip = i === 0 && f.from > first.from ? (f.from - first.from) / (first.to - first.from) : 0;
      const x = first.word.x + first.word.w * Math.max(0, skip - 0.06);
      const y = Math.min(...w.map((b) => b.y));
      const right = Math.max(...w.map((b) => b.x + b.w));
      return { kind: i ? '' : f.kind, box: { x, y, w: right - x, h: Math.max(...w.map((b) => b.y + b.h)) - y } };
    });
  });
}
