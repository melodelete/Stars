const MAX_PARALLEL = 6;

/**
 * Warm the currently visible Library's artwork URLs in small decoded batches.
 * Keeping the decoded Image objects alive lets DOM images paint from the
 * already-decoded cover instead of creating a placeholder on tab switches.
 * Call `dispose()` when leaving the Library route to release the bitmaps.
 */
export class ArtworkPreloader {
  private images = new Map<string, HTMLImageElement>();
  private seen = new Set<string>();
  private queue: string[] = [];
  private active = 0;
  private timer: number | null = null;
  private disposed = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

  enqueue(urls: Iterable<string>): void {
    if (this.disposed) return;
    for (const url of urls) {
      if (!url || this.seen.has(url)) continue;
      this.seen.add(url);
      this.queue.push(url);
    }
    if (this.queue.length > 0) this.schedule();
  }

  private schedule(delay = 0): void {
    if (this.disposed || this.timer !== null || this.queue.length === 0) {
      return;
    }
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.pump();
    }, delay);
  }

  private pump(): void {
    if (this.disposed) return;
    while (this.active < MAX_PARALLEL && this.queue.length > 0) {
      this.load(this.queue.shift()!);
    }
    if (this.queue.length > 0) this.schedule(16);
  }

  private load(url: string): void {
    this.active += 1;
    const image = new Image();
    this.images.set(url, image);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      this.active -= 1;
      if (this.disposed) return;
      if (this.queue.length > 0) this.schedule();
    };
    image.decoding = "async";
    image.onload = () => {
      if (typeof image.decode === "function") {
        void image
          .decode()
          .catch(() => {})
          .finally(finish);
      } else {
        finish();
      }
    };
    image.onerror = finish;
    image.src = url;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.queue = [];
    for (const image of this.images.values()) {
      image.onload = null;
      image.onerror = null;
      image.src = "";
    }
    this.images.clear();
    this.seen.clear();
  }
}
