import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { panelTitle } from '../shared/attention';
import { clearedAsNull } from '../shared/protocol';
import type { HostToWebview, WebviewToHost } from '../shared/protocol';
import type { ChatController } from './controller';
import { SurfaceFeed } from './surfaceFeed';

/**
 * Hosts the chat webview. The same chat can be shown in two places at once: the side bar
 * view (left or right, wherever the user docked it) and an editor tab. Every surface
 * mirrors the same controller state.
 */
export class ChatViewProvider implements vscode.WebviewViewProvider, vscode.WebviewPanelSerializer {
  static readonly viewId = 'opencodeHub.chat';
  static readonly panelType = 'opencodeHub.chatPanel';
  static readonly planType = 'opencodeHub.planPanel';
  private view: vscode.WebviewView | undefined;
  private panel: vscode.WebviewPanel | undefined;
  private surfaces = new Set<vscode.Webview>();
  private readonly feed = new SurfaceFeed<vscode.Webview>();
  /** The plan document's tab: a surface of its own that shows only the plan (see `openPlan`). */
  private planPanel: vscode.WebviewPanel | undefined;
  private planView: vscode.Webview | undefined;
  private queue: HostToWebview[] = [];
  /** Sessions that need the user, for the badge and the editor tab's title (see `setAttention`). */
  private attention = { count: 0, needs: 0, tooltip: undefined as string | undefined, waiting: 0 };
  controller: ChatController | undefined;
  /** Called when the chat comes on screen or leaves it (the status bar item goes and comes with it). */
  onVisibility: (() => void) | undefined;

  constructor(private readonly extensionUri: vscode.Uri, private readonly log: vscode.LogOutputChannel) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const webview = view.webview;
    this.attach(webview);
    this.applyAttention();
    view.onDidChangeVisibility(() => {
      if (this.view === view) this.shown(webview, view.visible);
      if (this.view === view) void webview.postMessage({ type: 'visible', visible: view.visible } satisfies HostToWebview);
      if (this.view === view && view.visible) this.controller?.onShown();
      if (this.view === view) this.controller?.presenceChanged();
      if (this.view === view) this.visibilityChanged();
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
      this.detach(webview);
      this.visibilityChanged();
    });
  }

  /** Open (or reveal) the chat as an editor tab, which can be resized, split or moved to its own window. */
  openPanel(): void {
    if (this.panel) return this.panel.reveal();
    const panel = vscode.window.createWebviewPanel(ChatViewProvider.panelType, 'OpenHub', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: this.roots() });
    this.adopt(panel);
  }

  /** Restores the editor tab after a window reload. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    if (this.panel) return panel.dispose();
    this.adopt(panel);
  }

  private adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    // Keep our own reference: `panel.webview` throws once the panel is disposed.
    const webview = panel.webview;
    this.attach(webview);
    this.applyAttention();
    panel.onDidChangeViewState(() => {
      if (this.panel === panel) this.shown(webview, panel.visible);
      if (this.panel === panel) void webview.postMessage({ type: 'visible', visible: panel.visible } satisfies HostToWebview);
      if (this.panel === panel && panel.visible) this.controller?.onShown();
      if (this.panel === panel) this.controller?.presenceChanged();
      if (this.panel === panel) this.visibilityChanged();
    });
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined;
      this.detach(webview);
      this.visibilityChanged();
    });
  }

  /**
   * Open (or bring forward) the plan document: the same webview bundle in an editor tab of its
   * own, drawn as the plan only (`data-surface="plan"`). It mirrors the same controller state.
   */
  openPlan(title: string): void {
    if (this.planPanel) {
      this.planPanel.title = title;
      return this.planPanel.reveal();
    }
    const column = this.panel?.visible ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
    const panel = vscode.window.createWebviewPanel(ChatViewProvider.planType, title, { viewColumn: column, preserveFocus: false }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: this.roots() });
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png');
    this.planPanel = panel;
    const webview = panel.webview;
    this.planView = webview;
    this.attach(webview, 'plan');
    panel.onDidDispose(() => {
      if (this.planPanel === panel) this.planPanel = undefined;
      if (this.planView === webview) this.planView = undefined;
      this.surfaces.delete(webview);
      this.feed.remove(webview);
    });
  }

  private roots(): vscode.Uri[] {
    return [vscode.Uri.joinPath(this.extensionUri, 'dist'), vscode.Uri.joinPath(this.extensionUri, 'media')];
  }

  private attach(webview: vscode.Webview, surface: 'chat' | 'plan' = 'chat'): void {
    webview.options = { enableScripts: true, localResourceRoots: this.roots() };
    this.surfaces.add(webview);
    this.feed.add(webview, surface);
    webview.onDidReceiveMessage((msg: WebviewToHost) => {
      this.controller?.handleMessage(msg).catch((err) => this.log.error(`Failed to handle ${msg?.type}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`));
    });
    webview.html = this.html(webview, surface);
    for (const m of this.queue.splice(0)) void webview.postMessage(m);
  }

  /** A chat that comes back into view is brought up to date with one whole state (see `SurfaceFeed`). */
  private shown(webview: vscode.Webview, visible: boolean): void {
    // What still waits to be sent goes out first, while this one counts as hidden: it is in the state already.
    if (visible) this.controller?.sendWaiting();
    if (this.feed.setVisible(webview, visible) && this.controller) void webview.postMessage({ type: 'state', state: this.controller.viewState } satisfies HostToWebview);
  }

  private detach(webview: vscode.Webview): void {
    this.surfaces.delete(webview);
    this.feed.remove(webview);
    // The plan's tab alone is not the chat: the chat is gone when its last chat surface closes.
    if (this.surfaceCount === 0) this.controller?.webviewDisposed();
  }

  post(message: HostToWebview): void {
    if (this.surfaces.size === 0) {
      if (message.type === 'insertText' || message.type === 'focusInput') this.queue.push(message);
      return;
    }
    for (const webview of this.surfaces) {
      const mine = this.feed.route(webview, message);
      if (mine) void webview.postMessage(mine.type === 'patch' ? { ...mine, patch: clearedAsNull(mine.patch) } : mine);
    }
  }

  /**
   * `count` sessions to look at, `needs` of them waiting for an answer: a number on the chat's
   * icon, and the editor tab says so in its title and icon.
   */
  /** `waiting`: how many sessions' turns are open only for background work (a command, agents). */
  setAttention(count: number, needs: number, tooltip: string | undefined, waiting = 0): void {
    this.attention = { count, needs, tooltip, waiting };
    this.applyAttention();
  }

  private visibilityChanged(): void {
    this.applyAttention();
    this.onVisibility?.();
  }

  private applyAttention(): void {
    const { count, needs, tooltip, waiting } = this.attention;
    // While the chat is on screen it says so itself, once: no number on its icon too.
    if (this.view) this.view.badge = count && !this.visible ? { value: count, tooltip: tooltip ?? `${count} sessions to look at` } : undefined;
    if (this.panel) {
      // "waiting" is not "needs you": no badge and no attention icon, only the word in the tab's title.
      const calls = this.panel.visible ? 0 : needs;
      this.panel.title = panelTitle(calls, waiting);
      this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', calls ? 'icon-attention.png' : 'icon.png');
    }
  }

  get visible(): boolean {
    return !!this.view?.visible || !!this.panel?.visible;
  }

  /** The chat is open as an editor tab and on screen there. */
  get inEditor(): boolean {
    return this.panel?.visible === true;
  }

  /** True when the chat is only open as an editor tab (so "focus" should reveal that tab). */
  get panelOnly(): boolean {
    return !!this.panel && !this.view?.visible;
  }

  revealPanel(): void {
    this.panel?.reveal();
  }

  get hasPanel(): boolean {
    return !!this.panel;
  }

  closePanel(): void {
    this.panel?.dispose();
  }

  /** Number of places the chat is currently shown in. */
  get surfaceCount(): number {
    return this.surfaces.size - (this.planView && this.surfaces.has(this.planView) ? 1 : 0);
  }

  private html(webview: vscode.Webview, surface: 'chat' | 'plan'): string {
    const nonce = randomBytes(16).toString('base64');
    const asset = (...p: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...p)).toString();
    // No remote content of any kind: scripts and styles come from the extension, images only from data/blob URLs.
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} data: blob:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      // The spelling dictionary runs in a worker, made from the extension's own file (see `webview/src/spelling.ts`).
      `worker-src blob:`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="${asset('dist', 'webview.css')}" />
<title>${surface === 'plan' ? 'Plan' : 'OpenHub'}</title>
</head>
<body>
<div id="root" data-surface="${surface}" data-avatar-src="${asset('dist', 'avatar.js')}" data-mermaid-src="${asset('dist', 'mermaid.js')}" data-katex-src="${asset('dist', 'katex.js')}" data-visual-src="${asset('dist', 'visual.js')}" data-three-src="${asset('dist', 'visualThree.js')}" data-spell-src="${asset('dist', 'spell.js')}" data-start-src="${asset('dist', 'start.js')}"></div>
<script nonce="${nonce}" src="${asset('dist', 'webview.js')}"></script>
</body>
</html>`;
  }
}

