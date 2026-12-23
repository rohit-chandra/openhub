import * as vscode from 'vscode';
import type { AgentsView, HostToWebview, WebviewToHost } from '../shared/protocol';
import { tabHtml } from './tabHtml';

/** "Open large" on the agents of a turn: an editor tab with the flow, and the picked agent beside it. */
export class AgentsTab implements vscode.Disposable {
  static readonly panelType = 'opencodeHub.agents';
  private panel: vscode.WebviewPanel | undefined;
  private view: AgentsView | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly handle: (msg: WebviewToHost) => void,
    /** Whether the chat itself is an editor tab: this one then opens beside it. */
    private readonly chatInEditor: () => boolean,
  ) {}

  /** Returns whether the tab is open. */
  show(view: AgentsView, reveal = false): boolean {
    if (!this.panel) {
      if (!reveal) return false;
      const panel = vscode.window.createWebviewPanel(AgentsTab.panelType, 'Agents', this.chatInEditor() ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist')] });
      panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png');
      panel.webview.onDidReceiveMessage((msg: WebviewToHost) => {
        if (msg?.type !== 'ready') this.handle(msg);
        else if (this.view) void panel.webview.postMessage({ type: 'agentsTab', view: this.view } satisfies HostToWebview);
      });
      panel.onDidDispose(() => {
        if (this.panel === panel) this.panel = undefined;
      });
      panel.webview.html = tabHtml(panel.webview, this.extensionUri, 'agents', 'Agents');
      this.panel = panel;
    } else if (reveal) this.panel.reveal();
    this.view = view;
    const t = view.title;
    this.panel.title = t ? `Agents · ${t.length > 30 ? `${t.slice(0, 30)}…` : t}` : 'Agents';
    void this.panel.webview.postMessage({ type: 'agentsTab', view } satisfies HostToWebview);
    return true;
  }

  dispose(): void {
    this.panel?.dispose();
  }
}
