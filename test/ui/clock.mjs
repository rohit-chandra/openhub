// UI_DATE=2030-06-15 npm run test:ui: as if today were that day, in the tests and in the page. Finds
// tests that pass only until some date.
/** Runs in the page too, so it uses nothing from around it. */
export function moveClock(ms) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...a) {
      super(...(a.length ? a : [Real.now() + ms]));
    }
    static now() {
      return Real.now() + ms;
    }
  };
}

export const shift = process.env.UI_DATE ? new Date(`${process.env.UI_DATE}T12:00:00`).getTime() - Date.now() : 0;
if (shift) moveClock(shift);
