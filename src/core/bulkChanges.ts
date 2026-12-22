/**
 * Notices when many files of the workspace changed at once (a branch switch, a generator, an
 * install), from the editor's own file events. A few saved files are not worth any work: the
 * snapshot a message takes reads them in no time. Only a burst is reported, once it is over, and
 * not more often than every `everyMs`, so a watch task that writes all day costs next to nothing.
 */
export class BulkChanges {
  private count = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = -Infinity;

  constructor(
    private readonly report: () => void,
    private readonly limits = { files: 100, quietMs: 3000, everyMs: 60_000 },
    private readonly now: () => number = Date.now,
  ) {}

  /** A file was made, changed or removed. */
  note(): void {
    this.count++;
    // One timer per burst, started once it is one; it moves on by itself while files keep changing.
    if (this.count < this.limits.files || this.timer) return;
    this.wait(this.count);
  }

  private wait(seen: number): void {
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        if (this.count > seen) return this.wait(this.count);
        this.count = 0;
        this.last = this.now();
        this.report();
      },
      Math.max(this.limits.quietMs, this.last + this.limits.everyMs - this.now()),
    );
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
