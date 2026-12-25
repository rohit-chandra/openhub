import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { SecretStore } from '../core/engine';

/** What is kept for one server, in Secret Storage. */
interface Kept {
  tokens?: OAuthTokens;
  client?: OAuthClientInformationMixed;
  /** The address the client was registered with. */
  redirect?: string;
}

const PATH = '/mcp/callback';

/** Waits on this computer for the browser to come back with the code of one sign-in. */
export class Callback {
  readonly state = randomBytes(24).toString('hex');
  readonly code: Promise<string>;
  private settle!: { ok(code: string): void; no(err: Error): void };
  private server: http.Server | undefined;
  redirect = '';

  constructor(private readonly name: string) {
    this.code = new Promise((ok, no) => (this.settle = { ok, no }));
    this.code.catch(() => undefined);
  }

  /** @param was the address used before: servers that know the client by it want the same one */
  async open(was?: string): Promise<void> {
    const port = was ? Number(new URL(was).port) : 0;
    await this.listen(port).catch(() => this.listen(0));
    this.redirect = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}${PATH}`;
  }

  private listen(port: number): Promise<void> {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== PATH) return void res.writeHead(404).end();
      const state = Buffer.from(url.searchParams.get('state') ?? ''), mine = Buffer.from(this.state);
      const code = url.searchParams.get('code'), error = url.searchParams.get('error');
      const known = state.length === mine.length && timingSafeEqual(state, mine);
      const good = known && !!code;
      res.writeHead(good ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
      res.end(`<!doctype html><meta charset="utf-8"><title>OpenHub</title><body style="font:16px system-ui;text-align:center;margin-top:20vh"><h2>${good ? 'Signed in' : 'Not signed in'}</h2><p>${good ? 'You can close this tab and go back to VS Code.' : 'Go back to VS Code and try again.'}</p>`);
      // A request with another state is not the answer to this sign-in: keep waiting.
      if (!known) return;
      if (code) this.settle.ok(code);
      else this.settle.no(new Error(url.searchParams.get('error_description') || error || `${this.name} sent no code.`));
    });
    return new Promise((ok, no) => {
      server.once('error', no);
      server.listen(port, '127.0.0.1', () => ((this.server = server), ok()));
    });
  }

  fail(err: Error): void {
    this.settle.no(err);
  }

  close(): void {
    this.server?.close();
    this.server?.closeAllConnections();
  }
}

/**
 * A server's sign-in as the MCP SDK wants it. Without a `callback` it only uses and renews what is
 * there: a server that wants a new sign-in is then reported as such, and no browser opens by itself.
 */
export class ServerSignIn implements OAuthClientProvider {
  private verifier = '';

  constructor(
    private readonly secrets: SecretStore,
    private readonly key: string,
    private readonly callback?: Callback,
    private readonly page?: (url: string) => void,
  ) {}

  static key(name: string, url: string): string {
    return `opencodeHub.mcp.signIn.${name}|${url}`;
  }

  async kept(): Promise<Kept> {
    try {
      return JSON.parse((await this.secrets.get(this.key)) ?? '{}') as Kept;
    } catch {
      return {};
    }
  }

  private async keep(change: Kept): Promise<void> {
    await this.secrets.set(this.key, JSON.stringify({ ...(await this.kept()), ...change }));
  }

  get redirectUrl(): string {
    return this.callback?.redirect ?? `http://127.0.0.1${PATH}`;
  }

  get clientMetadata(): OAuthClientMetadata {
    return { client_name: 'OpenHub', redirect_uris: [this.redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
  }

  state(): string {
    return this.callback?.state ?? '';
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const k = await this.kept();
    // Registered for another address: a new sign-in registers again.
    return this.callback && k.redirect !== this.callback.redirect ? undefined : k.client;
  }

  async saveClientInformation(client: OAuthClientInformationMixed): Promise<void> {
    // Without a sign-in going on, a registration would only leave the server with a client nobody uses.
    if (this.callback) await this.keep({ client, redirect: this.callback.redirect });
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    return (await this.kept()).tokens;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await this.keep({ tokens });
  }

  redirectToAuthorization(url: URL): void {
    this.page?.(url.href);
  }

  saveCodeVerifier(v: string): void {
    this.verifier = v;
  }

  codeVerifier(): string {
    return this.verifier;
  }

  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): Promise<void> {
    if (scope === 'all') await this.secrets.delete(this.key);
    else if (scope === 'tokens') await this.keep({ tokens: undefined });
    else if (scope === 'client') await this.keep({ client: undefined, redirect: undefined });
  }
}
