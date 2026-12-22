declare module '*.css';
/** Another entry point, bundled and minified, as text (see `bundledText` in `scripts/build.mjs`). */
declare module 'bundled-text:*' {
  const source: string;
  export default source;
}
