import { closeNotice, dayOf, stillClosed } from '../shared/noticeRules';
import type { ClosedNotices, NoticesView } from '../shared/noticeRules';

const CLOSED_KEY = 'notices.closed';
const OFFER_KEY = 'notices.offer';

interface Store {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): unknown;
}

/** What was closed with ×, and the day's one offer: kept over a restart, for every project. */
export class NoticeMemory {
  constructor(private readonly store: Store) {}

  closed(key: string): boolean {
    return stillClosed(this.store.get<ClosedNotices>(CLOSED_KEY), key);
  }

  close(key: string): void {
    this.keep(CLOSED_KEY, closeNotice(this.store.get<ClosedNotices>(CLOSED_KEY), key));
  }

  view(): NoticesView {
    const offer = this.store.get<NoticesView['offer']>(OFFER_KEY);
    return offer ? { offer } : {};
  }

  offered(key: string): void {
    this.keep(OFFER_KEY, { key, day: dayOf() });
  }

  private keep(key: string, value: unknown): void {
    void Promise.resolve(this.store.update(key, value)).catch(() => undefined);
  }
}
