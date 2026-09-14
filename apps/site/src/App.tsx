import {
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  Apple,
  ChevronDown,
  Folder,
  Github,
  Monitor,
  Moon,
  Search,
  SquarePen,
  Sun,
} from "lucide-react";
import { Logo } from "./logo";
import threadShot from "../../../docs/assets/thread.png";
import homeShot from "../../../docs/assets/home.png";
import usageShot from "../../../docs/assets/usage.png";
import paletteShot from "../../../docs/assets/palette.png";
import settingsShot from "../../../docs/assets/settings.png";

const SOURCE = "https://github.com/HarjjotSinghh/helicon";
const RELEASES = "https://github.com/HarjjotSinghh/helicon/releases/latest";
const WIN =
  "https://github.com/HarjjotSinghh/helicon/releases/download/v0.10.1/Helicon_0.10.1_x64-setup.exe";
const MAC =
  "https://github.com/HarjjotSinghh/helicon/releases/download/v0.10.1/Helicon_0.10.1_universal.dmg";

const NAV = [
  { id: "install", label: "Install" },
  { id: "windows", label: "Windows" },
  { id: "macos", label: "macOS" },
  { id: "sessions", label: "Sessions" },
  { id: "approvals", label: "Approvals" },
  { id: "cost", label: "Cost" },
  { id: "protocol", label: "Protocol" },
  { id: "faq", label: "FAQ" },
] as const;

type NavId = (typeof NAV)[number]["id"];
type Theme = "system" | "light" | "dark";

function detectOs(): "windows" | "mac" | "other" {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "mac";
  return "other";
}

function applyTheme(theme: Theme) {
  const dark =
    theme === "dark" ||
    (theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function App() {
  const [os, setOs] = useState<"windows" | "mac" | "other">("other");
  const [active, setActive] = useState<NavId>("install");
  const [theme, setTheme] = useState<Theme>("system");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState<number | null>(0);

  useEffect(() => {
    setOs(detectOs());
    try {
      const stored = localStorage.getItem("helicon.site.theme") as Theme | null;
      if (stored === "light" || stored === "dark" || stored === "system") {
        setTheme(stored);
        applyTheme(stored);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem("helicon.site.theme", theme);
    } catch {
      /* ignore */
    }
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    const ids = NAV.map((n) => n.id);
    const nodes = ids
      .map((id) => document.getElementById(id))
      .filter((n): n is HTMLElement => Boolean(n));
    if (!nodes.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target.id) setActive(visible.target.id as NavId);
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: [0.15, 0.4] },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const primary = os === "mac" ? "mac" : "windows";

  return (
    <div className="flex min-h-[100dvh] bg-bg text-fg">
      <a
        href="#install"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg"
      >
        Skip to content
      </a>

      {sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-[55] bg-[oklch(0.1_0.02_255/0.45)] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-[56] flex w-[284px] shrink-0 flex-col border-r border-line bg-sidebar transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-10 items-center gap-2 px-3.5">
          <Logo size={20} />
          <span className="text-[14px] font-semibold tracking-[-0.01em]">Helicon</span>
        </div>
        <div className="flex flex-col gap-px px-2 pb-2">
          <a
            href="#install"
            className="flex h-8 items-center gap-2 rounded-lg px-2 text-[13px] text-fg hover:bg-hover"
          >
            <SquarePen size={15} strokeWidth={1.75} />
            New thread
          </a>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-8 items-center gap-2 rounded-lg px-2 text-[13px] text-muted hover:bg-hover hover:text-fg"
          >
            <Search size={15} strokeWidth={1.75} />
            Search
            <kbd className="ml-auto rounded-md bg-sunken px-1.5 py-0.5 text-[10px] text-subtle">
              {os === "mac" ? "Cmd" : "Ctrl"} K
            </kbd>
          </button>
        </div>
        <p className="px-4 pb-1 text-[11px] text-subtle">Projects</p>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" aria-label="Page">
          <div className="mb-1 flex items-center gap-1.5 px-2 py-1 text-[13px] text-muted">
            <Folder size={14} strokeWidth={1.75} />
            helicon
          </div>
          {NAV.map((item) => {
            const on = active === item.id;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={() => setSidebarOpen(false)}
                className={`flex h-8 items-center rounded-lg px-2 pl-7 text-[13px] ${
                  on ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
        <div className="flex items-center gap-1 border-t border-line px-2 py-1.5 text-[12px] text-muted">
          <span className="mx-1.5 size-1.5 rounded-full bg-ok" aria-hidden="true" />
          Unofficial
          <span className="flex-1" />
          <ThemeCycle theme={theme} onChange={setTheme} />
          <a
            href={SOURCE}
            className="grid size-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-fg"
            aria-label="GitHub repository"
          >
            <Github size={15} strokeWidth={1.75} />
          </a>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 lg:px-4">
          <button
            type="button"
            className="grid size-9 place-items-center rounded-lg hover:bg-hover lg:hidden"
            aria-label="Open navigation"
            onClick={() => setSidebarOpen(true)}
          >
            <Logo size={18} />
          </button>
          <p className="min-w-0 truncate text-[13px] text-muted">
            Muse Code, without living in the terminal
          </p>
          <span className="flex-1" />
          <a
            href={SOURCE}
            className="hidden h-8 items-center rounded-lg px-2.5 text-[13px] text-muted hover:bg-hover hover:text-fg sm:flex"
          >
            Source
          </a>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[776px] px-4 pb-36 pt-10 sm:px-6 sm:pt-14">
            <section id="install" className="scroll-mt-8">
              <h1 className="max-w-[18ch] font-display text-[clamp(2.15rem,5vw,3.35rem)] leading-[1.12] tracking-[-0.03em] text-pretty">
                Muse Code, without living in the terminal.
              </h1>
              <p className="mt-4 max-w-[36ch] text-[1.0625rem] leading-relaxed text-muted text-pretty">
                Same Muse Code. Same subscription. Better interface.
              </p>
              <div className="mt-7 flex flex-wrap gap-2">
                <DownloadButton
                  href={primary === "mac" ? MAC : WIN}
                  label={primary === "mac" ? "Download for macOS" : "Download for Windows"}
                  primary
                />
                <DownloadButton
                  href={primary === "mac" ? WIN : MAC}
                  label={primary === "mac" ? "Download for Windows" : "Download for macOS"}
                />
              </div>
            </section>

            <figure className="mt-12">
              <Shot
                src={threadShot}
                alt="Helicon thread view: projects in a sidebar, the agent reply, and what the turn cost"
              />
              <figcaption className="mt-3 text-[13px] text-subtle">
                A thread in Helicon. Projects down the side, the work in the middle, cost on
                the turn.
              </figcaption>
            </figure>

            <section id="windows" className="mt-20 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] text-pretty">
                Windows that actually opens.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.65] text-muted text-pretty">
                Muse Code has no native Windows build. It runs inside WSL2 Ubuntu. Helicon
                ships a signed installer that starts a sidecar, routes through{" "}
                <code className="text-fg">wsl -d Ubuntu -- muse serve</code>, translates
                paths, and updates itself from GitHub Releases. You still need Node 22+
                and <code className="text-fg">muse login</code> in that Ubuntu.
              </p>
            </section>

            <section id="macos" className="mt-16 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] text-pretty">
                One DMG. Both chips.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.65] text-muted text-pretty">
                macOS gets one universal build for Apple Silicon and Intel, with auto-update.
                The builds are not Apple-notarized yet, so the first launch needs a
                right-click, then Open. Helicon finds Node through your shell, including fnm,
                nvm, Volta, mise, and Homebrew.
              </p>
            </section>

            <section id="sessions" className="mt-16 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] text-pretty">
                Every thread, under the folder it ran in.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.65] text-muted text-pretty">
                Sidebar of projects grouped by working directory, including git worktrees.
                Full history. One-click resume, including sessions you started from the
                terminal TUI. Inline file diffs. Model and reasoning-effort pickers, slash
                commands, command palette.
              </p>
              <div className="mt-8 grid gap-4">
                <Shot
                  src={homeShot}
                  alt="Helicon home: start a thread in a project, recent work listed under the composer"
                />
                <Shot
                  src={paletteShot}
                  alt="Helicon command palette listing threads, projects, and actions"
                />
              </div>
            </section>

            <section id="approvals" className="mt-16 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] text-pretty">
                Approvals stay in the room.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.65] text-muted text-pretty">
                Agent approvals surface honestly and are never bypassed. They sit above the
                composer with a warm ring, keyboard shortcuts 1 to 9, and a plain-language
                title such as "Muse wants to run a shell command."
              </p>
              <div className="mt-6 rounded-[16px] bg-warn-soft p-4 shadow-[0_0_0_1px_var(--warn)]">
                <p className="text-[13px] font-medium text-warn-text">
                  Muse wants to run a shell command
                </p>
                <p className="mt-1 font-mono text-[12px] text-fg">wsl -d Ubuntu -- muse serve</p>
                <p className="mt-3 text-[12px] text-muted">
                  Helicon does not auto-approve. You do, or you do not.
                </p>
              </div>
              <figure className="mt-6">
                <Shot
                  src={settingsShot}
                  alt="Helicon settings: theme, default model, permission mode, reasoning effort"
                />
              </figure>
            </section>

            <section id="cost" className="mt-16 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] text-pretty">
                What the thread would have cost.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.65] text-muted text-pretty">
                Usage shows what threads would cost at published API rates, by day, by model,
                and by thread. Your Meta plan still pays. Helicon does not add a second bill.
              </p>
              <figure className="mt-8">
                <Shot
                  src={usageShot}
                  alt="Helicon usage page: cost at API rates, tokens, cache savings, cost by day and by model"
                />
              </figure>
            </section>

            <section id="protocol" className="mt-16 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] text-pretty">
                MSP. Not a scraped terminal.
              </h2>
              <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.65] text-muted text-pretty">
                A local daemon spawns one <code className="text-fg">muse serve</code> host
                per workspace and speaks the Muse Session Protocol through Meta's official
                MIT <code className="text-fg">@muse-code/sdk</code>. Auth is your own{" "}
                <code className="text-fg">muse login</code>. Helicon never stores
                credentials. State is local SQLite. The same React UI ships as a Tauri
                desktop app and as a web app that can point at a remote daemon.
              </p>
              <dl className="mt-8 grid gap-6 sm:grid-cols-2">
                <Fact k="Auth" v="muse login on this machine. Nothing copied into Helicon." />
                <Fact k="State" v="~/.helicon/helicon.db. Projects, sessions, turns." />
                <Fact k="Windows sidecar" v="WSL2 Ubuntu, with path translation." />
                <Fact k="License" v="MIT. Unofficial community project." />
              </dl>
            </section>

            <section id="faq" className="mt-16 scroll-mt-8">
              <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em]">
                Straight answers
              </h2>
              <div className="mt-6 divide-y divide-line border-y border-line">
                {FAQ.map((item, i) => {
                  const open = faqOpen === i;
                  return (
                    <div key={item.q}>
                      <button
                        type="button"
                        aria-expanded={open}
                        className="flex w-full items-start justify-between gap-4 py-4 text-left"
                        onClick={() => setFaqOpen(open ? null : i)}
                      >
                        <span className="text-[15px] font-medium">{item.q}</span>
                        <ChevronDown
                          size={16}
                          className={`mt-1 shrink-0 text-subtle transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                            open ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                      {open ? (
                        <p className="max-w-[62ch] pb-4 text-[14px] leading-[1.65] text-muted text-pretty">
                          {item.a}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>

            <footer className="mt-20 border-t border-line pt-6 text-[12px] leading-relaxed text-subtle">
              <p>
                Unofficial community project. Not made, endorsed, or supported by Meta.
                "Muse" and "Muse Code" are trademarks of Meta, used here only to describe
                what this client connects to.
              </p>
              <p className="mt-2">
                <a href={SOURCE} className="text-muted underline-offset-2 hover:text-fg hover:underline">
                  Source
                </a>
                {"  "}
                <a href={RELEASES} className="text-muted underline-offset-2 hover:text-fg hover:underline">
                  Releases
                </a>
                {"  "}
                <a
                  href={`${SOURCE}/blob/prod/LICENSE`}
                  className="text-muted underline-offset-2 hover:text-fg hover:underline"
                >
                  MIT
                </a>
              </p>
            </footer>
          </div>
        </main>

        <div className="sticky bottom-0 z-[10] border-t border-line bg-bg/92 px-3 py-3 backdrop-blur-md sm:px-4">
          <div className="mx-auto flex max-w-[776px] flex-col gap-2 rounded-[16px] bg-raised px-3 py-2.5 shadow-[var(--elev-card)] sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1 truncate text-[13px] text-muted">
              Download Helicon. Keep the Muse plan you already pay for.
            </p>
            <div className="flex flex-wrap gap-2">
              <DownloadButton href={WIN} label="Windows" icon={<Monitor size={14} />} primary={primary === "windows"} compact />
              <DownloadButton href={MAC} label="macOS" icon={<Apple size={14} />} primary={primary === "mac"} compact />
              <a
                href={SOURCE}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] text-muted hover:bg-hover hover:text-fg"
              >
                <Github size={14} />
                Source
              </a>
            </div>
          </div>
        </div>
      </div>

      {paletteOpen ? (
        <Palette
          onClose={() => setPaletteOpen(false)}
          onGo={(id) => {
            setPaletteOpen(false);
            document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
          }}
        />
      ) : null}
    </div>
  );
}

const FAQ = [
  {
    q: "Is this official?",
    a: "No. Helicon is an unofficial community project. It is not made, endorsed, or supported by Meta.",
  },
  {
    q: "Does Helicon bill me separately?",
    a: "No. Auth is your own muse login. Helicon never stores credentials. You keep the Muse subscription you already have. Switch-harness tools that route Muse through their own billing are a different product.",
  },
  {
    q: "macOS says the app is damaged or blocked.",
    a: "Builds are not Apple-notarized yet. Right-click the app, then Open. After that, Gatekeeper remembers it.",
  },
  {
    q: "Linux installer?",
    a: "Not published yet. Run from source. Node 22+ and a logged-in muse CLI.",
  },
  {
    q: "I already use a VS Code extension.",
    a: "Keep it if the editor is home. Helicon is the standalone workbench: every project, every thread, including ones started in the TUI, without putting Muse behind someone else's bill.",
  },
];

function Shot(props: { src: string; alt: string }) {
  return (
    <img
      src={props.src}
      alt={props.alt}
      className="w-full rounded-[12px] outline outline-1 outline-[oklch(0_0_0/0.1)] dark:outline-[oklch(1_0_0/0.1)]"
      loading="lazy"
    />
  );
}

function Fact(props: { k: string; v: string }) {
  return (
    <div>
      <dt className="font-mono text-[11px] text-subtle">{props.k}</dt>
      <dd className="mt-1 text-[14px] leading-relaxed text-fg text-pretty">{props.v}</dd>
    </div>
  );
}

function DownloadButton(props: {
  href: string;
  label: string;
  primary?: boolean;
  compact?: boolean;
  icon?: ReactNode;
}) {
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium active:scale-[0.96] transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]";
  const size = props.compact ? "h-9 px-3" : "h-10 px-4";
  const look = props.primary
    ? "bg-accent text-accent-fg hover:bg-accent-hover"
    : "bg-raised text-fg shadow-[var(--elev-btn)] hover:bg-hover";
  return (
    <a href={props.href} className={`${base} ${size} ${look} whitespace-nowrap`}>
      {props.icon}
      {props.label}
    </a>
  );
}

function ThemeCycle(props: { theme: Theme; onChange: (t: Theme) => void }) {
  const next: Theme = props.theme === "system" ? "light" : props.theme === "light" ? "dark" : "system";
  const Icon = props.theme === "dark" ? Moon : props.theme === "light" ? Sun : Monitor;
  return (
    <button
      type="button"
      className="grid size-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-fg"
      aria-label={`Theme: ${props.theme}. Click for ${next}.`}
      onClick={() => props.onChange(next)}
    >
      <Icon size={15} strokeWidth={1.75} />
    </button>
  );
}

function Palette(props: { onClose: () => void; onGo: (id: string) => void }) {
  const [q, setQ] = useState("");
  const items = useMemo(() => {
    const n = q.trim().toLowerCase();
    return NAV.filter((i) => !n || i.label.toLowerCase().includes(n));
  }, [q]);

  return (
    <div className="fixed inset-0 z-[70] grid place-items-start justify-center px-4 pt-[12vh]">
      <button
        type="button"
        className="absolute inset-0 bg-[oklch(0.12_0.02_255/0.5)]"
        aria-label="Close command palette"
        onClick={props.onClose}
      />
      <div
        role="dialog"
        aria-label="Command palette"
        className="relative w-full max-w-[520px] overflow-hidden rounded-[12px] bg-raised shadow-[var(--elev-card)]"
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={15} className="text-subtle" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search threads, projects and actions"
            className="h-11 w-full bg-transparent text-[14px] outline-none placeholder:text-subtle"
          />
        </div>
        <ul className="max-h-[320px] overflow-y-auto p-1.5">
          {items.map((item, i) => (
            <li key={item.id}>
              <button
                type="button"
                className={`flex h-9 w-full items-center rounded-lg px-2 text-[13px] ${
                  i === 0 ? "bg-active" : "hover:bg-hover"
                }`}
                onClick={() => props.onGo(item.id)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
