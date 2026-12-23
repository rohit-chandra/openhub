declare module '*.css';
/** A picture as a data: URL. */
declare module '*.webp' {
  const url: string;
  export default url;
}
/** The dictionary's two files, as text (the loader is in `scripts/build.mjs`). */
declare module '*.aff' {
  const text: string;
  export default text;
}
declare module '*.dic' {
  const text: string;
  export default text;
}
/** Another entry point, bundled and minified, as text (see `bundledText` in `scripts/build.mjs`). */
declare module 'bundled-text:*' {
  const source: string;
  export default source;
}
