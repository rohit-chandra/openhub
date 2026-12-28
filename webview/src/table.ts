import { TABLE_COLUMNS, TABLE_ROWS, numberColumns, parseCsv, rowsNote, rowsWord, toHtmlTable, toTsv } from '../../src/shared/csv';
import { readTextTable } from '../../src/shared/textTable';
import { barMenu, hangMenu, menuRow } from './barMenu';
import { tableToggle } from './markdown';
import { done } from './pictureMenu';
import type { WebviewToHost } from '../../src/shared/protocol';
import { send } from './store';
import './styles/table.css';

/** Every cell of a CSV block or of a table written as text, also those a long table does not draw. */
function cellsOf(block: HTMLElement): string[][] {
  const text = block.querySelector('code')?.textContent ?? '';
  return block.dataset.table === 'text' ? (readTextTable(text) ?? []) : parseCsv(text, block.dataset.table === 'tsv' ? '\t' : undefined);
}

/** Draw a CSV block, or a table written as text, into `host`; false when there is nothing to draw. */
export function mountTable(host: HTMLElement, block: HTMLElement): boolean {
  const [head, ...body] = cellsOf(block);
  if (!head) return false;
  const shown = body.slice(0, TABLE_ROWS);
  const width = Math.min(TABLE_COLUMNS, Math.max(head.length, ...shown.map((r) => r.length)));
  const numbers = numberColumns(shown, width);
  // What a model wrote to be read wraps, like a table in Markdown; a line of data stays one line.
  const prose = block.dataset.table === 'text';
  const line = (cells: string[], tag: 'th' | 'td') => {
    const tr = document.createElement('tr');
    for (let i = 0; i < width; i++) {
      const cell = document.createElement(tag);
      cell.textContent = cells[i] ?? '';
      // Cut at the end of a wide column: the whole text on pointing at it.
      if (!prose && cell.textContent.length > 40) cell.title = cell.textContent;
      if (prose && cell.textContent.length <= 16) cell.classList.add('short');
      if (numbers[i]) cell.classList.add('num');
      tr.append(cell);
    }
    return tr;
  };
  const table = document.createElement('table');
  table.createTHead().append(line(head, 'th'));
  table.createTBody().append(...shown.map((r) => line(r, 'td')));
  const box = document.createElement('div');
  box.className = `table-scroll ${prose ? 'prose' : 'data'}`;
  box.tabIndex = 0;
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', `Table, ${rowsWord(body.length)}`);
  box.append(table);
  const card = document.createElement('div');
  card.className = 'table-card';
  // Its buttons are those of the block, which stand over it (see `table.css`).
  const top = document.createElement('div');
  top.className = 'table-head';
  top.innerHTML = tableToggle(rowsNote(shown.length, body.length), head.join(', '));
  card.append(top, box);
  host.replaceChildren(card);
  return true;
}

/** Fold a table to its head, or open it. */
function fold(card: Element, folded: boolean): void {
  card.classList.toggle('folded', folded);
  card.closest('.code')?.classList.toggle('table-folded', folded);
  card.querySelector('.table-toggle')?.setAttribute('aria-expanded', String(!folded));
}

/** For the search: open the table a match is in, and bring its cell into the table's own box. */
export function showInTable(node: Node): void {
  const cell = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.table-scroll :is(th, td)');
  const box = cell?.closest<HTMLElement>('.table-scroll');
  if (!cell || !box) return;
  const card = box.closest('.table-card.folded');
  if (card) fold(card, false);
  const [c, b] = [cell.getBoundingClientRect(), box.getBoundingClientRect()];
  const names = box.querySelector('thead')?.getBoundingClientRect().height ?? 0;
  if (cell.tagName === 'TD' && (c.top < b.top + names || c.bottom > b.bottom)) box.scrollTop += c.top - b.top - (b.height + names - c.height) / 2;
  if (c.left < b.left || c.right > b.right) box.scrollLeft += c.left - b.left - Math.max(0, (b.width - c.width) / 2);
}

/** Cells for the clipboard: a table for programs that take one, and text with tabs for the others. */
export async function copyCells(rows: readonly (readonly string[])[], button: HTMLElement, word = 'Copied'): Promise<void> {
  const text = toTsv(rows);
  try {
    if (typeof ClipboardItem === 'undefined') throw new Error('no ClipboardItem');
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([toHtmlTable(rows)], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
  } catch {
    // Where the chat may not use the clipboard, VS Code copies the text: spreadsheets take that into cells too.
    send({ type: 'copy', text });
  }
  done(button, word);
}

/** The cells of the table a button stands over. */
function cellsAt(button: HTMLElement): string[][] {
  const block = button.closest<HTMLElement>('.code[data-table]');
  const table = button.closest('.md-table')?.querySelector('table');
  return block ? cellsOf(block) : table ? [...table.rows].map((r) => [...r.cells].map((c) => c.innerText.trim())) : [];
}

/** The menu behind Download: as which kind of file. */
export function downloadMenu(button: HTMLElement, what: () => Pick<Extract<WebviewToHost, { type: 'saveTable' }>, 'rows' | 'file'>): void {
  const menu = barMenu(button, 'Download the table');
  if (!menu) return;
  const save = (format: 'csv' | 'xlsx') => () => {
    send({ type: 'saveTable', format, ...what() });
    end(true);
  };
  menu.append(menuRow('CSV file', save('csv')), menuRow('Excel file', save('xlsx')));
  const { end } = hangMenu(button, menu, button.closest<HTMLElement>('.code, .md-table'));
}

// Tables are drawn in replies, in side answers and in the preview of a file: one listener for all.
document.addEventListener('click', (e) => {
  const toggle = (e.target as Element | null)?.closest?.('.table-toggle');
  const card = toggle?.closest('.table-card');
  if (card) return fold(card, !card.classList.contains('folded'));
  const button = (e.target as Element | null)?.closest?.<HTMLElement>('[data-action="copy-table"], [data-action="download-table"]');
  const rows = button ? cellsAt(button) : [];
  if (!button || !rows.length) return;
  if (button.dataset.action === 'copy-table') void copyCells(rows, button);
  else downloadMenu(button, () => ({ rows }));
});
