import * as vscode from 'vscode';
import { designUpdate } from '../shared/design';
import type { DesignView } from '../shared/design';
import type { HostToWebview, WebviewToHost } from '../shared/protocol';
import { tabHtml } from './tabHtml';

/**
 * The design canvas: an editor tab with the chat's own webview bundle, started in its design view
 * (`data-view="design"` on the root). It is sent the whole view once and then only what changed,
 * which while a design is being written is a few characters at a time.
 */
export class DesignTab implements vscode.Disposable {
  static readonly panelType = 'opencodeHub.design';
  private panel: vscode.WebviewPanel | undefined;
  private ready = false;
  private view: DesignView | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly handle: (msg: WebviewToHost) => void,
    /** Whether the chat itself is an editor tab: the canvas then opens beside it, not on top. */
    private readonly chatInEditor: () => boolean,
  ) {}

  /** `open`: opened by itself, so the keyboard stays where it is. `focus`: the user asked for it. */
  show(view: DesignView, reveal?: 'open' | 'focus'): boolean {
    if (!this.panel) {
      if (!reveal) return false;
      const viewColumn = this.chatInEditor() ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
      const panel = vscode.window.createWebviewPanel(DesignTab.panelType, 'Design', { viewColumn, preserveFocus: reveal === 'open' }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist')] });
      panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png');
      panel.webview.onDidReceiveMessage((msg: WebviewToHost) => {
        if (msg?.type !== 'ready') return this.handle(msg);
        this.ready = true;
        if (this.view) void panel.webview.postMessage({ type: 'designs', view: this.view } satisfies HostToWebview);
      });
      panel.onDidDispose(() => {
        if (this.panel !== panel) return;
        this.panel = undefined;
        this.ready = false;
        this.view = undefined;
      });
      panel.webview.html = tabHtml(panel.webview, this.extensionUri, 'design', 'Design');
      this.panel = panel;
    } else if (reveal && !(reveal === 'open' && this.panel.visible)) this.panel.reveal(undefined, reveal === 'open');
    const update = designUpdate(this.view, view);
    this.view = view;
    const title = view.docs.find((d) => d.key === view.focus?.key)?.title ?? view.docs.at(-1)?.title;
    const name = title ? `Design · ${title.length > 30 ? `${title.slice(0, 30)}…` : title}` : 'Design';
    if (this.panel.title !== name) this.panel.title = name;
    if (update && this.ready) void this.panel.webview.postMessage(update satisfies HostToWebview);
    return true;
  }

  dispose(): void {
    this.panel?.dispose();
  }
}
