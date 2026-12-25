import { StringDecoder } from 'node:string_decoder';
import { maskOutput } from '../shared/secretOutput';
import type { OutputOptions } from '../shared/secretOutput';
import type { SecretMatch } from '../shared/secretScan';

/** Text that comes in pieces, masked line by line. A private key is held until its last line. */
export class MaskedStream {
  private readonly decoder = new StringDecoder('utf8');
  private rest = '';
  /** Not text (a picture, an archive): passed on as it is from here. */
  private binary = false;
  private begun = false;

  constructor(private readonly options: OutputOptions, private readonly out: (data: string | Buffer) => void, private readonly found: (m: SecretMatch) => void = () => undefined) {}

  push(chunk: Buffer): void {
    // An MCP server that Claude Code starts through the same prefix: its protocol must arrive untouched.
    if (!this.begun && /^\s*\{[^\n]{0,80}"jsonrpc"/.test(chunk.toString('utf8', 0, 200))) this.binary = true;
    this.begun = true;
    if (!this.binary && !this.rest && chunk.includes(0)) this.binary = true;
    if (this.binary) return this.out(chunk);
    this.rest += this.decoder.write(chunk);
    const end = this.rest.lastIndexOf('\n') + 1;
    if (!end) {
      // One line without an end (a bundle, a progress bar): not kept for ever.
      if (this.rest.length > 1_000_000) this.flush();
      return;
    }
    const open = this.openKey(this.rest.slice(0, end));
    const upTo = open >= 0 && this.rest.length - open < 20_000 ? open : end;
    if (upTo) this.emit(this.rest.slice(0, upTo));
    this.rest = this.rest.slice(upTo);
  }

  /** What is there now, although its line has not ended: a question that waits for an answer. A key that has begun waits for `end`. */
  flush(): void {
    if (!this.rest || this.openKey(this.rest) >= 0) return;
    this.emit(this.rest);
    this.rest = '';
  }

  get waiting(): boolean {
    return this.rest.length > 0;
  }

  end(): void {
    this.rest += this.decoder.end();
    if (this.rest) this.emit(this.rest);
    this.rest = '';
  }

  private openKey(text: string): number {
    const at = text.lastIndexOf('-----BEGIN ');
    return at >= 0 && /^-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY/.test(text.slice(at, at + 60)) && !/-----END /.test(text.slice(at)) ? at : -1;
  }

  private emit(text: string): void {
    const r = maskOutput(text, this.options);
    r.matches.forEach(this.found);
    this.out(r.text);
  }
}
