import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { providerBrand } from '../../src/shared/providerColors';
import { ENGINE_LABELS } from '../../src/shared/types';
import { AgentMapPanel } from './components/AgentMap';
import { OPEN_AGENTS, openAgent, showAgentInChat } from './agentOpen';
import { attachDrop, chooseFiles } from './attach';
import { Composer } from './components/Composer';
import { CacheOffNotice, SignInEndsSoon } from './components/Advice';
import { NewerModel } from './components/Learning';
import { McpSignInNotice } from './components/McpSignIn';
import { OpenElsewhere } from './components/Elsewhere';
import { LocalModelsSheet } from './components/LocalModels';
import { MessageList } from './components/Messages';
import { AsideSheet } from './components/Aside';
import { ChangesPanel } from './components/Changes';
import { PeekView } from './components/Peek';
import { FeedbackPanel, McpPanel, ModelDetailsSheet, SessionsPanel, UsagePanel, BookmarksPanel } from './components/Panels';
import { AgentHelpersSheet } from './components/AgentHelpers';
import { SkillDraftSheet } from './components/SkillOffer';
import type { PanelName } from './components/Panels';
import { AttentionLine, AttentionMark, NotificationsPanel, historyCount, useChime, waitingElsewhere } from './components/Attention';
import { Menu } from './components/Menu';
import { useConversationSpeaker } from './components/Say';
import { Requests } from './components/Requests';
import { SavedSecretsPanel, VaultAsks } from './components/Secrets';
import { SecretCheckPanel, UncheckedAsks } from './components/SecretCheck';
import { EnvNoticeLine, OPEN_PROTECTED, ProtectedPanel } from './components/Guard';
import { Roamer } from './components/Roamer';
import { CallYou } from './components/CallYou';
import { DictationCard, DictationOffer, DictationSheet } from './components/Dictation';
import { GitSheet } from './components/GitAttribution';
import { AgentSetupOffer, AgentSetupSheet } from './components/AgentSetup';
import { PromptSizeSheet } from './components/PromptSize';
import { commandInFront } from '../../src/shared/background';
import { SetupCard, needOf } from './components/Setup';
import { SmallCard } from './components/SmallCard';
import { NoticeStack } from './components/NoticeStack';
import { useWinter } from './components/Snow';
import { StartScene, useStart } from './components/StartScene';
import { BackgroundTray, CARD_AFTER_MS, useTrayAgents } from './components/Background';
import { isWaitingKind, statusElapsed } from '../../src/shared/turnStatus';
import { Scheduled } from './components/Scheduled';
import { Queue } from './components/Queue';
import { BudgetPopupHost, WorkflowCards } from './components/Workflow';
import { shortAge } from './format';
import { WAITING_GAZE, deriveMood, moodDeadline, statusLine, useAgents, useFileDrag, useFitMenus, useDue, useStore, useTick, useTightTitle } from './hooks';
import { IconAgent, IconAwake, IconBranch, IconChevron, IconClock, IconClose, IconHistory, IconHourglass, IconKey, IconPlus, IconUser } from './icons';
import type { AttentionItem } from '../../src/shared/attention';
import type { ViewState } from '../../src/shared/protocol';
import type { ModelRef, SessionInfo } from '../../src/shared/types';
import { setLiveVisuals, setPreviews } from './markdown';
import { sliced } from './slice';
import { send, store } from './store';

/*
 * What is around the conversation is drawn again when the data it shows changes, not with every
 * word of a reply (see `slice.ts`).
 */
const Slice = {
  Composer: sliced(Composer, () => [store.quote]),
  Aside: sliced(AsideSheet, () => [store.asides, store.asideQuote]),
  VaultAsks: sliced(VaultAsks),
  AttentionLine: sliced(AttentionLine),
  Notices: sliced(NoticeStack),
  Unchecked: sliced(UncheckedAsks),
  Scheduled: sliced(Scheduled),
  Queue: sliced(Queue),
  BackgroundTray: sliced(BackgroundTray),
  DictationCard: sliced(DictationCard),
  BudgetPopup: sliced(BudgetPopupHost),
  Sessions: sliced(SessionsPanel as FunctionComponent<{ s: ViewState; onClose: () => void; minute: number }>),
  Mcp: sliced(McpPanel),
  Notifications: sliced(NotificationsPanel),
  Secrets: sliced(SavedSecretsPanel as FunctionComponent<{ s: ViewState; onClose: () => void; minute: number }>),
  Protected: sliced(ProtectedPanel),
  Dictation: sliced(DictationSheet),
  Git: sliced(GitSheet),
  AgentSetup: sliced(AgentSetupSheet),
};

/** How many sessions the welcome screen lists. */
const RECENT_SESSIONS = 5;
/** Of those, how many that wait for the user are listed before "and 2 more need you". */
const MAX_WAITING_ROWS = 3;
const needWord = (i: AttentionItem) => (i.event === 'approval' ? 'Approval' : i.event === 'failed' ? 'Stopped' : 'Question');

/** What "Review 4 changed files" puts in the message box, for the user to send. */
const REVIEW_CHANGES = 'Review the uncommitted changes in this folder, new files included. Look for bugs, cases that were missed and leftovers, and list what you find with file and line. Do not change anything yet.';

/** The welcome screen's way back in: the latest session of this project, whichever engine it ran on, the changes that wait for a review, and the sessions before it. */
function Recent({ s, onShowAll }: { s: ViewState; onShowAll: () => void }) {
  const marks = new Map(s.attention.map((i) => [`${i.engine}|${i.sessionId}`, i]));
  const all = [...s.sessions, ...(s.otherSessions ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  // Sessions that wait for the user come first, however old they are: on this screen their row is the notice.
  const needs = new Map(waitingElsewhere(s).map((i) => [`${i.engine}|${i.sessionId}`, i]));
  const waiting = all.filter((x) => needs.has(`${x.engine}|${x.id}`));
  const top = waiting.length ? waiting.slice(0, MAX_WAITING_ROWS) : all.slice(0, 1);
  /** Waiting ones without a row here: more than fit, or of an engine whose history is not read yet. */
  const unlisted = needs.size - Math.min(waiting.length, MAX_WAITING_ROWS);
  const rest = all.filter((x) => !top.includes(x) && !waiting.includes(x)).slice(0, Math.max(0, RECENT_SESSIONS - top.length));
  const row = (x: SessionInfo) => (
    <li key={`${x.engine}|${x.id}`}>
      <button type="button" class="recent-row" title={x.engine === s.engine ? x.title : `${x.title} (opens in ${ENGINE_LABELS[x.engine]})`} onClick={() => send(x.engine === s.engine ? { type: 'switchSession', sessionId: x.id } : { type: 'switchSession', sessionId: x.id, engine: x.engine })}>
        <AttentionMark item={marks.get(`${x.engine}|${x.id}`)} />
        <span class="recent-title" dir="auto">{x.title}</span>
        {needs.has(`${x.engine}|${x.id}`) ? <span class="recent-time needs">{needWord(needs.get(`${x.engine}|${x.id}`)!)}</span> : <span class="recent-time">{shortAge(x.updatedAt)}</span>}
      </button>
    </li>
  );
  const changed = s.workspaceChanges;
  return (
    <>
      {top.length > 0 ? (
        <nav class="recent" aria-label="Continue, and recent sessions">
          <h2>Continue</h2>
          <ul>
            {top.map(row)}
            {unlisted > 0 && (
              <li key="waiting">
                <button type="button" class="recent-row recent-waiting" onClick={onShowAll}>
                  <span class="recent-title">{waiting.length ? `and ${unlisted} more need you` : unlisted === 1 ? '1 session needs you' : `${unlisted} sessions need you`}</span>
                </button>
              </li>
            )}
            {changed && (
              <li key="changes">
                <button type="button" class="recent-row recent-changes" title="Changes in this folder that are not committed. Puts a request to review them in the message box; nothing is sent." onClick={() => store.receive({ type: 'insertText', text: REVIEW_CHANGES, once: true })}>
                  <span class="recent-title">
                    Review {changed.files.toLocaleString()} changed {changed.files === 1 ? 'file' : 'files'}
                  </span>
                  {!!((changed.added ?? 0) + (changed.removed ?? 0)) && (
                    <span class="recent-time" aria-label={`${changed.added} lines added, ${changed.removed} removed`}>
                      +{changed.added!.toLocaleString()} −{changed.removed!.toLocaleString()}
                    </span>
                  )}
                </button>
              </li>
            )}
          </ul>
          {rest.length > 0 && (
            <>
              <h2>Recent sessions</h2>
              <ul>{rest.map(row)}</ul>
            </>
          )}
        </nav>
      ) : (
        <p class="welcome-line">
          Type <kbd>/</kbd> for commands or <kbd>@</kbd> to attach a file.
        </p>
      )}
      {s.auth?.signedIn && (
        <button type="button" class="account-chip" title="Sign-in options" onClick={() => send({ type: 'accountMenu' })}>
          {s.auth.billing === 'apiKey' ? <IconKey size={12} /> : <IconUser size={12} />}
          <span>{s.auth.label ?? 'Signed in'}</span>
          <span class="account-change">Change</span>
        </button>
      )}
    </>
  );
}

export function App() {
  const s = useStore();
  useConversationSpeaker();
  useFitMenus();
  const [panel, setPanel] = useState<PanelName>('none');
  // The "+" menu of the header (New session, New session in a worktree), where worktrees can be made.
  const [newMenu, setNewMenu] = useState(false);
  useEffect(() => {
    if (!newMenu) return;
    const close = (e: MouseEvent) => {
      if (!e.composedPath().some((el) => el instanceof HTMLElement && el.classList.contains('new-anchor'))) setNewMenu(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setNewMenu(false);
    window.addEventListener('click', close);
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('click', close), window.removeEventListener('keydown', esc));
  }, [newMenu]);
  const [toast, setToast] = useState<typeof s.notice>();
  const [openModels, setOpenModels] = useState(0);
  const [detail, setDetail] = useState<ModelRef>();
  const busy = s.activity !== 'idle';
  // Moods such as "speaking" depend on elapsed time, so re-evaluate while they can change.
  useTick(busy || s.loading, 300);
  const [, settle] = useState(0);
  const info = deriveMood(s);
  const { work } = info;
  /** He jumps and throws confetti for a few seconds: the new year's wish on the start screen. */
  const [cheering, setCheering] = useState(false);
  useEffect(() => {
    if (!cheering) return;
    const t = setTimeout(() => setCheering(false), 3600);
    return () => clearTimeout(t);
  }, [cheering]);
  const mood = cheering && !busy ? 'excited' : info.mood;
  // What is going on, said in one line above the message box, and only while there is something to say.
  // The last chat is on screen while the engine starts: the top bar says so, and the line keeps quiet.
  const startingUp = s.loading && s.trusted && s.messages.length > 0 && s.activity === 'idle';
  const status = startingUp ? undefined : statusLine(info, s);
  const now = Date.now();
  // The turn only waits for a background command or its agents: the line says that, and the card over the message box what for.
  const waitingFor = info.status && isWaitingKind(info.status.kind) ? info.status : undefined;
  // Timed moods (celebrating, listening, dozing off) end on their own: re-render exactly then.
  useEffect(() => {
    const wait = moodDeadline();
    if (wait === undefined) return;
    const id = setTimeout(() => settle((n) => n + 1), wait + 30);
    return () => clearTimeout(id);
  });
  useEffect(() => {
    document.documentElement.style.setProperty('--oh-zoom', String(s.zoom || 1));
  }, [s.zoom]);
  // Applies to replies drawn from now on; what is on screen keeps its form.
  setPreviews(s.htmlPreview !== false);
  setLiveVisuals(s.liveVisuals !== false);
  // The frame takes the colour of the model's maker, so the provider is visible at a glance.
  const brand = s.providerColors ? providerBrand(s.engine, s.model) : undefined;
  useEffect(() => {
    const root = document.documentElement;
    if (brand) root.style.setProperty('--oh-provider', brand.color);
    else root.style.removeProperty('--oh-provider');
  }, [brand?.color]);

  useEffect(() => {
    if (!s.panel.nonce) return;
    // The model picker is a popup of the message box now, not a panel.
    if (s.panel.name === 'models') return setOpenModels((n) => n + 1);
    setDetail(undefined);
    setPanel(s.panel.name);
  }, [s.panel.nonce]);
  // "Protected files…" on a Blocked card.
  useEffect(() => {
    const on = () => (setDetail(undefined), setPanel('protected'));
    window.addEventListener(OPEN_PROTECTED, on);
    return () => window.removeEventListener(OPEN_PROTECTED, on);
  }, []);
  // From the agents' own editor tab.
  useEffect(
    () =>
      store.onHostMessage((m) => {
        if (m.type !== 'openAgent') return;
        if (m.what !== 'chat') return openAgent(m.id, m.what);
        setPanel('none');
        const at = store.state.messages.find((x) => x.parts.some((p) => p.id === m.id));
        if (at) showAgentInChat(m.id, at.id);
      }),
    [],
  );
  // An agent's line in a reply asks for its transcript: the map opens on it.
  useEffect(() => {
    const on = () => (setDetail(undefined), setPanel('agents'));
    window.addEventListener(OPEN_AGENTS, on);
    return () => window.removeEventListener(OPEN_AGENTS, on);
  }, []);
  // `/attach` and the command of VS Code open the same file window as the + menu.
  useEffect(() => store.onHostMessage((m) => m.type === 'openFileWindow' && chooseFiles()), []);
  useEffect(() => {
    if (!s.notice) return;
    setToast(s.notice);
    const id = setTimeout(() => setToast(undefined), s.notice.level === 'error' ? 9000 : 4000);
    return () => clearTimeout(id);
  }, [s.notice?.nonce]);

  const need = needOf(s);
  const session = s.sessions.find((x) => x.id === s.sessionId);
  const worktree = s.sessionId ? s.worktrees.list.find((w) => w.engine === s.engine && w.sessionId === s.sessionId) : undefined;
  const agentWorktrees = s.compare.runs.filter((r) => r.kind === 'agents' && !r.kept && !r.discarded).reduce((n, r) => n + r.sides.filter((x) => x.worktree).length, 0);
  const empty = s.messages.length === 0 && s.compare.runs.length === 0;
  const drag = useFileDrag(s.sessionId);
  // A command that has its own card says there how long it runs: no second line about it.
  const front = busy ? commandInFront(s.messages, s.capabilities.background) : undefined;
  const frontCard = useDue(front?.startedAt && front.startedAt + CARD_AFTER_MS);
  const winterDays = useWinter(s.winterLook);
  const start = useStart(s.livingStart && empty && !s.peek, s.weather, s.engine, s.yourName.name);
  const title = useRef<HTMLHeadingElement>(null);
  const heading = start?.greeting.text ?? 'OpenHub';
  useTightTitle(title, empty ? heading : '');
  const snowing = !!start && !start.still && start.scene.weather === 'snow';
  /** Snow asks for the hat at any time of the year: his snowballs are made with the mittens. An outfit he was given goes before it. */
  const winter = !s.avatar.outfit && (winterDays || (s.winterLook && snowing));
  const agents = useAgents(s);
  const trayAgents = useTrayAgents(agents);
  // The message box shows how many there are and how many still run, not what each is doing.
  const pill = useMemo(() => agents, [agents.running, agents.agents.length]);
  // Lists that say "5m ago" are drawn again when that can have changed.
  const minute = Math.floor(now / 60_000);
  const showSessions = () => (setDetail(undefined), setPanel('sessions'));
  useChime();
  const waiting = historyCount(s);
  // One place says that a session waits: its row on the start screen, or the line in a chat. The button counts the rest.
  const said = panel === 'none' && !detail && waiting > 0 && waiting === waitingElsewhere(s).length;
  const toggle = (name: PanelName) => setPanel((p) => (p === name ? 'none' : name));

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    drag.end();
    if (e.dataTransfer) attachDrop(e.dataTransfer);
  };

  // A session of another project is open to read: it takes the whole view, and the chat is untouched underneath.
  if (s.peek) return <PeekView s={s} brand={brand?.id} />;

  return (
    <div
      class={`app ${empty ? 'is-empty' : 'has-messages'} ${start && !start.still ? 'living' : ''} ${s.avatar.enabled ? 'with-avatar' : 'no-avatar'} ${brand ? 'branded' : ''} ${s.capabilities.forkAt || s.capabilities.rewind ? '' : 'no-rewind'}`}
      data-provider={brand?.id}
      onDragOver={drag.over}
      onDragLeave={drag.leave}
      onDrop={onDrop}
    >
      <header class="topbar">
        <button type="button" class="session-btn" title="Switch or rename the session" aria-haspopup="dialog" onClick={() => toggle('sessions')}>
          <span class="session-title" dir="auto">{session?.title ?? 'New session'}</span>
          <IconChevron size={12} />
        </button>
        {worktree ? (
          <span class="branch-chip" tabIndex={0} title={`This session works in its own git worktree: ${worktree.path}, branch ${worktree.branch} (from ${worktree.base}). Your project folder is not touched.`}>
            <IconBranch size={12} />
            <span class="branch-name">{worktree.branch.replace(/^openhub\//, '')}</span>
          </span>
        ) : (
          !s.sessionId &&
          s.worktrees.next && (
            <span class="branch-chip next" title="The first message makes a git worktree on a new branch for this session.">
              <IconBranch size={12} />
              <span class="branch-name">new worktree</span>
              <button type="button" class="icon-btn" aria-label="Start in the project folder instead" title="Start in the project folder instead" onClick={() => send({ type: 'worktreeNext', on: false })}>
                <IconClose size={10} />
              </button>
            </span>
          )
        )}
        {agentWorktrees > 0 && (
          <span class="branch-chip" title={`${agentWorktrees} agents of a comparison are working in worktrees of their own.`}>
            <IconBranch size={12} />
            <span class="branch-name">{agentWorktrees} worktrees</span>
          </span>
        )}
        <span class="spacer" />
        {startingUp && (
          <span class="starting-note">
            {ENGINE_LABELS[s.engine]} is starting
          </span>
        )}
        {(s.keepAwake.holding || s.keepAwake.note) && (
          <span
            class={`awake-chip ${s.keepAwake.holding ? '' : 'off'}`}
            tabIndex={0}
            title={s.keepAwake.holding ? `Keeping this computer from sleeping while the work runs${s.keepAwake.screen ? ', with the screen on' : ''}. The screen ${s.keepAwake.screen ? 'stays on' : 'can still turn off'}. Change it in the "/" menu, Keep computer awake.` : s.keepAwake.note}
          >
            <IconAwake size={12} />
            <span>{s.keepAwake.holding ? 'Awake' : 'May sleep'}</span>
          </span>
        )}
        <button type="button" class={`icon-btn history-btn ${panel === 'sessions' ? 'on' : ''} ${waiting ? 'has-count' : ''} ${said ? 'said' : ''}`} title={waiting ? `History: ${waiting === 1 ? '1 session' : `${waiting} sessions`} to look at` : 'History'} aria-label={waiting ? `History, ${waiting} to look at` : 'History'} onClick={() => toggle('sessions')}>
          <IconHistory />
          {waiting > 0 && <span class="count-badge">{waiting}</span>}
        </button>
        <span class="menu-anchor new-anchor">
          <button
            type="button"
            class={`icon-btn ${newMenu ? 'on' : ''}`}
            title="New session"
            aria-label="New session"
            aria-haspopup={s.worktrees.available ? 'menu' : undefined}
            aria-expanded={s.worktrees.available ? newMenu : undefined}
            onClick={() => {
              setPanel('none');
              if (s.worktrees.available) return setNewMenu(!newMenu);
              send({ type: 'newSession' });
            }}
          >
            <IconPlus />
          </button>
          {newMenu && (
            <Menu class="new-menu" label="New session" onClose={() => setNewMenu(false)}>
              <button type="button" role="menuitem" data-nav class="menu-item" onClick={() => (setNewMenu(false), send({ type: 'worktreeNext', on: false }), send({ type: 'newSession' }))}>
                <IconPlus size={13} />
                <span class="menu-text">
                  <span class="menu-label">New session</span>
                </span>
              </button>
              <button type="button" role="menuitem" data-nav class="menu-item two-line new-worktree" onClick={() => (setNewMenu(false), send({ type: 'newSession' }), send({ type: 'worktreeNext', on: true }))}>
                <IconBranch size={13} />
                <span class="menu-text">
                  <span class="menu-label">New session in a worktree</span>
                  <span class="menu-desc">Its own branch and folder, so two agents can edit at once</span>
                </span>
              </button>
            </Menu>
          )}
        </span>
      </header>

      <div class="body">
        {s.livingStart && <StartScene start={start} covered={panel !== 'none' || !!detail} focused={s.windowFocused} talks={s.avatar.enabled && s.avatar.remarks !== false} memes={s.avatar.memes === true} cheer={() => setCheering(true)} />}
        {empty ? (
          <div class="welcome">
            <div class={`brand-mark ${start && s.yourName.name ? 'named' : ''}`}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="round" aria-hidden="true">
                <path d="M12 3a9 9 0 0 1 9 9" stroke="#D97757" />
                <path d="M21 12a9 9 0 0 1-9 9" stroke="#E8C547" />
                <path d="M12 21a9 9 0 0 1-8-13" stroke="#22d3ee" />
              </svg>
              <span class="moon-slot" aria-hidden="true" />
              <h1 ref={title}>{heading}</h1>
            </div>
            {!s.trusted ? (
              <SmallCard label="Workspace not trusted" tone="warn" title="Workspace not trusted" note="Agents can read files and run tools here, so chat is off." primary={{ label: 'Trust…', title: 'Opens VS Code’s own page for it', on: () => send({ type: 'hostPage', page: 'trust' }) }} />
            ) : need && need.kind !== 'free' ? (
              <>
                <SetupCard s={s} need={need} />
                <Recent s={s} onShowAll={showSessions} />
              </>
            ) : (
              <>
                {need && <SetupCard s={s} need={need} />}
                <EnvNoticeLine />
                <Recent s={s} onShowAll={showSessions} />
                {/* One thing at a time: the offers wait for the answer. */}
                {start && !need && s.yourName.ask ? (
                  <CallYou found={s.yourName.name} />
                ) : (
                  <>
                    <DictationOffer s={s} />
                    <AgentSetupOffer s={s} />
                  </>
                )}
              </>
            )}
          </div>
        ) : (
          <MessageList messages={s.messages} busy={busy} canRetry={s.canRetry} steered={s.steered} steering={s.steering.filter((m) => m.sessionId === s.sessionId)} marks={s.backgroundMarks} copied={s.elsewhere.copied} />
        )}

        {status && !frontCard && (
            <div class={`status-line ${mood === 'sad' ? 'bad' : ''} ${info.status?.note ? 'with-note' : ''}`} data-kind={info.status?.kind}>
              {/* One icon per state: only what is being computed spins. */}
              {info.status ? (
                info.status.icon === 'spinner' ? (
                  <span class="spinner status-icon" />
                ) : info.status.icon === 'clock' ? (
                  <IconClock size={13} class="status-icon" />
                ) : info.status.icon === 'agents' ? (
                  <IconAgent size={13} class="status-icon" />
                ) : (
                  <IconHourglass size={13} class="status-icon" />
                )
              ) : (
                busy && mood !== 'waiting' && <span class="spinner" />
              )}
              <span class="status-text">
                {waitingFor ? (waitingFor.kind === 'agents' ? 'Waiting for agents' : waitingFor.text) : info.status ? info.status.text : status}
              </span>
              {info.status?.code && !waitingFor && <code class="status-code">{info.status.code}</code>}
              {info.status?.detail && <span class="status-detail">· {info.status.detail}</span>}
              {/* Counts from when this state began. It changes every second, so it is not read out. */}
              {info.status && statusElapsed(info.status, now) && (
                <span class="status-time" aria-hidden="true">
                  · {statusElapsed(info.status, now)}
                </span>
              )}
              {info.status?.note && <span class="status-note">{info.status.note}</span>}
            </div>
        )}

        {panel === 'sessions' && <Slice.Sessions s={s} minute={minute} onClose={() => setPanel('none')} />}
        {detail && <ModelDetailsSheet s={s} model={detail} onClose={() => setDetail(undefined)} onBack={() => (setDetail(undefined), setOpenModels((n) => n + 1))} />}
        {panel === 'mcp' && <Slice.Mcp s={s} onClose={() => setPanel('none')} />}
        {panel === 'usage' && <UsagePanel s={s} onClose={() => setPanel('none')} />}
        {panel === 'feedback' && <FeedbackPanel key={s.panel.nonce} s={s} onClose={() => setPanel('none')} />}
        {panel === 'bookmarks' && <BookmarksPanel s={s} onClose={() => setPanel('none')} />}
        {panel === 'agents' && <AgentMapPanel s={s} turn={agents} onClose={() => setPanel('none')} />}
        {panel === 'notifications' && <Slice.Notifications s={s} onClose={() => setPanel('none')} />}
        {panel === 'changes' && <ChangesPanel s={s} onClose={() => setPanel('none')} />}
        {panel === 'secrets' && <Slice.Secrets s={s} minute={minute} onClose={() => setPanel('none')} />}
        {panel === 'secretCheck' && <SecretCheckPanel s={s} onClose={() => setPanel('none')} />}
        {panel === 'protected' && <Slice.Protected s={s} onClose={() => setPanel('none')} />}
        {panel === 'dictation' && <Slice.Dictation s={s} onClose={() => setPanel('none')} />}
        {panel === 'git' && <Slice.Git s={s} onClose={() => setPanel('none')} />}
        {panel === 'agentSetup' && <Slice.AgentSetup s={s} onClose={() => setPanel('none')} />}
        {panel === 'helpers' && <AgentHelpersSheet s={s} onClose={() => setPanel('none')} />}
        {panel === 'skillDraft' && <SkillDraftSheet s={s} onClose={() => setPanel('none')} />}
        {panel === 'localModels' && <LocalModelsSheet s={s} onClose={() => setPanel('none')} />}
        {panel === 'promptSize' && <PromptSizeSheet s={s} onClose={() => setPanel('none')} />}
        <Slice.Aside s={s} />
        <Slice.BudgetPopup s={s} />

        {toast && (
          <div class={`toast ${toast.level}`}>
            <span>{toast.text}</span>
            <button type="button" class="icon-btn" aria-label="Dismiss" onClick={() => setToast(undefined)}>
              <IconClose size={12} />
            </button>
          </div>
        )}
        {drag.dragging && <div class="drop-hint">{drag.count > 1 ? `Let go to attach ${drag.count} files` : 'Let go to attach'}</div>}
      </div>

      {s.avatar.enabled && <Roamer status={info.status} mood={mood} work={work} style={s.avatar.style} accent={brand?.color} hidden={panel !== 'none' || !!detail} gaze={info.gazeHeld ? WAITING_GAZE : undefined} moves={s.avatar.moves} winter={winter} outfit={s.avatar.outfit} hold={start?.still ? undefined : start?.greeting.hold} snowing={snowing} windy={!start?.still && start?.scene.weather === 'wind'} />}
      <Requests permissions={s.permissions} questions={s.questions} plan={s.plan} />
      <Slice.VaultAsks s={s} />
      {panel === 'none' && !detail && <Slice.AttentionLine s={s} onShowAll={showSessions} />}
      <Slice.Scheduled s={s} />
      <Slice.Queue s={s} />
      {!empty && s.trusted && need && need.kind !== 'free' && need.kind !== 'failed' && <SetupCard s={s} need={need} inChat />}
      {!need && <SignInEndsSoon s={s} />}
      {!need && <McpSignInNotice s={s} />}
      {!need && <NewerModel s={s} />}
      {!empty && !busy && <OpenElsewhere s={s} />}
      {empty && (s.workflow.testCard || s.workflow.budgetCard) && <WorkflowCards />}
      {empty && <CacheOffNotice />}
      <Slice.DictationCard s={s} />
      <Slice.Unchecked s={s} />
      <Slice.BackgroundTray s={s} agents={trayAgents} waiting={!!waitingFor} />
      {panel === 'none' && !detail && <Slice.Notices s={s} />}
      <Slice.Composer s={s} agents={pill} waiting={waitingFor?.kind} teamRuns={busy && agents.running > 0} openModels={openModels} onOpenPanel={(p) => (setDetail(undefined), setPanel((now) => (p === 'agents' && now === 'agents' ? 'none' : p)))} onModelDetails={(ref) => (setPanel('none'), setDetail(ref))} />
    </div>
  );
}
