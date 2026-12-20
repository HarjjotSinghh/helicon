import { ArrowClockwiseIcon, ArrowLeftIcon, ArrowLineDownIcon, ArrowSquareOutIcon, ArrowsClockwiseIcon, CheckCircleIcon, MinusIcon, PencilSimpleIcon, PlusIcon, ScrollIcon, SignInIcon, TrashIcon, WarningIcon } from "../ui/icons.js";
import { Switch } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import { useApp, useController, useNow } from "../../app/context.js";
import { useOverlayDragProps } from "../../app/frame.js";
import { modelDisplayName } from "../../model/format.js";
import type { HeliconController } from "../../model/controller.js";
import { CODE_THEMES, ZOOM_MAX, ZOOM_MIN, type AccountLoginState, type CodeTheme, type GroupBy, type ThemePref } from "../../model/store.js";
import type { AccountView, ApprovalMode, ReasoningEffort } from "../../types.js";
import { LEVELS, MODES } from "../composer/Composer.js";
import { CODE_THEME_LABELS, updateSummary } from "../sidebar/Sidebar.js";
import { Modal } from "../ui/overlays.js";
import { TopBar } from "../chrome.js";
import { Button, IconButton, MOD, cn } from "../ui/primitives.js";
import { LOCALES, t, type MsgKey } from "../../i18n/index.js";

/** A row's control: one choice out of a few. Scrolls sideways when the row is too narrow to wrap. */
function Pick<T extends string | null>(props: {
  value: T;
  options: readonly { value: T; label: string; hint?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex max-w-full min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain rounded-lg bg-sunken p-0.5 [scrollbar-width:thin]">
      {props.options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          title={option.hint}
          aria-pressed={props.value === option.value}
          disabled={props.disabled}
          onClick={() => props.onChange(option.value)}
          className={cn(
            "h-7 shrink-0 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-40",
            props.value === option.value ? "bg-raised text-fg shadow-btn" : "text-muted hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Toggle(props: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Switch.Root
      checked={props.checked}
      onCheckedChange={props.onChange}
      disabled={props.disabled}
      aria-label={props.label}
      className="relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full bg-line-strong outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent"
    >
      <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.3)] transition-transform duration-150 ease-out data-[state=checked]:translate-x-4" />
    </Switch.Root>
  );
}

function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-2xs font-semibold tracking-wide text-subtle uppercase">{props.title}</h2>
      <div className="overflow-hidden rounded-2xl bg-raised shadow-card">{props.children}</div>
    </section>
  );
}

function Row(props: { label: ReactNode; description?: string; descriptionClassName?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0">
      {/* A floor on the label, or a wide row of choices squeezes it to one word per line instead of wrapping. */}
      <div className="min-w-[13rem] flex-1 basis-64">
        <p className="text-sm text-fg">{props.label}</p>
        {props.description ? (
          <p className={cn("mt-0.5 text-xs text-pretty", props.descriptionClassName ?? "text-muted")}>{props.description}</p>
        ) : null}
      </div>
      {props.children ? <div className="min-w-0 w-full @min-[520px]:w-auto">{props.children}</div> : null}
    </div>
  );
}

/** A fact about the install rather than a setting: shown so the answer is here and not in a tooltip. */
function Fact(props: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0">
      <p className="text-sm text-muted">{props.label}</p>
      <p className="min-w-0 font-mono text-xs break-all text-fg">{props.value}</p>
    </div>
  );
}

const THEMES: readonly { value: ThemePref; labelKey: MsgKey }[] = [
  { value: "system", labelKey: "settings.theme.system" },
  { value: "light", labelKey: "settings.theme.light" },
  { value: "dark", labelKey: "settings.theme.dark" },
];

const GROUPS: readonly { value: GroupBy; labelKey: MsgKey }[] = [
  { value: "project", labelKey: "settings.groupBy.project" },
  { value: "status", labelKey: "settings.groupBy.status" },
];

const INPUT_CLASS =
  "h-9 w-full rounded-lg border border-line bg-sunken px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";

function AddAccountModal(props: { open: boolean; onOpenChange: (open: boolean) => void; controller: HeliconController }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [seedFromDefault, setSeedFromDefault] = useState(false);

  async function submit() {
    const trimmedId = id.trim();
    if (!trimmedId) return;
    const ok = await props.controller.createAccount(trimmedId, name.trim() || undefined, seedFromDefault);
    if (ok) {
      setId("");
      setName("");
      setSeedFromDefault(false);
      props.onOpenChange(false);
    }
  }

  return (
    <Modal
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t("settings.account.add")}
      description={t("settings.account.addDescription")}
    >
      <div className="mt-4 flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted" htmlFor="account-add-id">
            {t("settings.account.idLabel")}
          </label>
          <input
            id="account-add-id"
            type="text"
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder="work"
            className={INPUT_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted" htmlFor="account-add-name">
            {t("settings.account.nameLabel")}
          </label>
          <input
            id="account-add-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("settings.account.namePlaceholder")}
            className={INPUT_CLASS}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-fg">{t("settings.account.copySettings")}</p>
          <Toggle checked={seedFromDefault} onChange={setSeedFromDefault} label={t("settings.account.copySettings")} />
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
          {t("settings.cancel")}
        </Button>
        <Button variant="primary" disabled={!id.trim()} onClick={() => void submit()}>
          {t("settings.account.add")}
        </Button>
      </div>
    </Modal>
  );
}

function RenameAccountModal(props: { account: AccountView | null; onOpenChange: (open: boolean) => void; controller: HeliconController }) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (props.account) setName(props.account.name);
  }, [props.account]);

  async function submit() {
    const account = props.account;
    if (!account) return;
    const ok = await props.controller.renameAccount(account.id, name);
    if (ok) props.onOpenChange(false);
  }

  return (
    <Modal open={props.account !== null} onOpenChange={props.onOpenChange} title={t("settings.account.renameTitle")}>
      <div className="mt-4 flex flex-col gap-1.5">
        <label className="text-xs font-medium text-muted" htmlFor="account-rename-name">
          {t("settings.account.nameLabel")}
        </label>
        <input
          id="account-rename-name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={INPUT_CLASS}
        />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
          {t("settings.cancel")}
        </Button>
        <Button variant="primary" disabled={!name.trim()} onClick={() => void submit()}>
          {t("settings.account.rename")}
        </Button>
      </div>
    </Modal>
  );
}

function RemoveAccountModal(props: { account: AccountView | null; onOpenChange: (open: boolean) => void; controller: HeliconController }) {
  async function submit() {
    const account = props.account;
    if (!account) return;
    const ok = await props.controller.removeAccount(account.id);
    if (ok) props.onOpenChange(false);
  }

  return (
    <Modal
      open={props.account !== null}
      onOpenChange={props.onOpenChange}
      title={t("settings.account.removeTitle")}
      description={t("settings.account.removeDescription")}
    >
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
          {t("settings.cancel")}
        </Button>
        <Button variant="danger" onClick={() => void submit()}>
          {t("settings.account.remove")}
        </Button>
      </div>
    </Modal>
  );
}

/** A button styled like `Button` `variant="primary" size="md"`, as an anchor so opening the device page is a real navigation. */
function OpenLinkButton(props: { href: string; children: ReactNode }) {
  return (
    <a
      href={props.href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-lg bg-inverse px-3 text-sm font-medium whitespace-nowrap text-inverse-fg transition-[background-color,color,opacity,transform] duration-150 ease-out hover:opacity-90 active:scale-[0.97]"
    >
      {props.children}
    </a>
  );
}

/** The device-code sign-in modal: a code to enter on Meta's own page, or a fallback message under WSL. */
function DeviceLoginModal(props: { login: AccountLoginState | null; controller: HeliconController }) {
  const login = props.login;
  const isFallback = login !== null && "fallback" in login;
  const isDone = login !== null && "status" in login && login.status === "done";

  useEffect(() => {
    if (!isDone) return;
    const handle = setTimeout(() => props.controller.cancelLogin(), 1500);
    return () => clearTimeout(handle);
  }, [isDone, props.controller]);

  return (
    <Modal
      open={login !== null}
      onOpenChange={(open) => !open && props.controller.cancelLogin()}
      title={isDone ? t("settings.deviceLogin.signedInTitle") : t("settings.deviceLogin.title")}
    >
      {login && isFallback ? (
        <>
          <p className="mt-4 text-sm text-fg">{login.fallback}</p>
          <div className="mt-6 flex justify-end">
            <Button variant="secondary" onClick={() => props.controller.cancelLogin()}>
              {t("settings.close")}
            </Button>
          </div>
        </>
      ) : null}
      {login && !isFallback && "status" in login ? (
        isDone ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-fg">
            <CheckCircleIcon size={16} className="text-ok-text" /> {t("settings.deviceLogin.signedIn")}
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {login.code ? (
              <code className="self-start rounded-lg bg-sunken px-3 py-2 font-mono text-lg tabular-nums text-fg">{login.code}</code>
            ) : (
              <p className="text-sm text-subtle">{t("settings.deviceLogin.waiting")}</p>
            )}
            <p className="text-sm text-muted">{t("settings.deviceLogin.enterCode")}</p>
            <p className="text-xs text-subtle">{t("settings.deviceLogin.autoUpdate")}</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => props.controller.cancelLogin()}>
                {t("settings.close")}
              </Button>
              {login.url ? (
                <OpenLinkButton href={login.url}>
                  <ArrowSquareOutIcon size={14} /> {t("settings.deviceLogin.openPage")}
                </OpenLinkButton>
              ) : null}
            </div>
          </div>
        )
      ) : null}
    </Modal>
  );
}

/** Everything Helicon lets you set, in one place: the menus around the app are shortcuts into this. */
export function SettingsPage() {
  const controller = useController();
  const prefs = useApp((s) => s.prefs);
  const models = useApp((s) => s.models);
  const accounts = useApp((s) => s.accounts);
  const metaApiKeyInherited = useApp((s) => s.metaApiKeyInherited);
  const accountLogin = useApp((s) => s.accountLogin);
  const titleSettings = useApp((s) => s.titleSettings);
  const sandboxSettings = useApp((s) => s.sandboxSettings);
  const feedSettings = useApp((s) => s.feedSettings);
  const env = useApp((s) => s.env);
  const updates = useApp((s) => s.updates);
  const bypassAll = useApp((s) => s.bypassAll);
  const armedThreads = useApp((s) => s.bypassThreads.length);
  const [confirmBypass, setConfirmBypass] = useState(false);
  const yoloSettings = useApp((s) => s.yoloSettings);
  const [confirmSandbox, setConfirmSandbox] = useState(false);
  const [confirmYolo, setConfirmYolo] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [renaming, setRenaming] = useState<AccountView | null>(null);
  const [removing, setRemoving] = useState<AccountView | null>(null);
  const now = useNow(60_000);
  const busy = updates?.status === "checking" || updates?.status === "downloading" || updates?.status === "installing";
  const drag = useOverlayDragProps();
  const collapsed = useApp((s) => s.prefs.sidebarCollapsed);

  useEffect(() => {
    void controller.loadAccounts();
  }, [controller]);

  return (
    <div className="@container flex h-full min-w-0 flex-col">
      {collapsed ? <TopBar /> : null}
      <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
      <header {...drag} className="mx-auto flex w-full max-w-[720px] shrink-0 items-center gap-3 px-4 pt-8 pb-1 @min-[520px]:px-6">
        <Button size="sm" variant="ghost" onClick={() => controller.goBack()}>
          <ArrowLeftIcon size={14} /> {t("settings.back")}
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-fg">{t("settings.title")}</h1>
          <p className="text-xs text-muted">{t("settings.subtitle")}</p>
        </div>
      </header>

      <div className="mx-auto w-full min-w-0 max-w-[720px] px-4 pb-16 @min-[520px]:px-6">
        <Section title={t("settings.section.appearance")}>
          <Row label={t("settings.theme.label")} description={t("settings.theme.description")}>
            <Pick value={prefs.theme} options={THEMES.map((option) => ({ value: option.value, label: t(option.labelKey) }))} onChange={(value) => controller.setTheme(value)} />
          </Row>
          <Row label={t("settings.language.label")} description={t("settings.language.description")}>
            <Pick
              value={prefs.language}
              options={LOCALES.map((l) => ({ value: l.value, label: l.label }))}
              onChange={(value) => controller.setLanguage(value)}
            />
          </Row>
          <Row label={t("settings.code.label")} description={t("settings.code.description")}>
            <Pick
              value={prefs.codeTheme}
              options={CODE_THEMES.map((name) => ({ value: name as CodeTheme, label: CODE_THEME_LABELS[name] }))}
              onChange={(value) => controller.setCodeTheme(value)}
            />
          </Row>
          <Row
            label={t("settings.zoom.label")}
            description={t("settings.zoom.description", { mod: MOD })}
          >
            <div className="flex items-center gap-1">
              <IconButton label={t("settings.zoom.out")} size="xs" onClick={() => controller.zoomOut()} disabled={prefs.zoom <= ZOOM_MIN}>
                <MinusIcon size={14} />
              </IconButton>
              <button
                type="button"
                title={t("settings.zoom.reset")}
                onClick={() => controller.resetZoom()}
                className="h-6 min-w-11 rounded-md px-1.5 text-xs text-muted tabular-nums transition-colors duration-100 hover:bg-hover hover:text-fg"
              >
                {Math.round(prefs.zoom * 100)}%
              </button>
              <IconButton label={t("settings.zoom.in")} size="xs" onClick={() => controller.zoomIn()} disabled={prefs.zoom >= ZOOM_MAX}>
                <PlusIcon size={14} />
              </IconButton>
            </div>
          </Row>
          <Row
            label={t("settings.telemetry.label")}
            description={t("settings.telemetry.description")}
          >
            <Toggle
              checked={prefs.showTelemetry}
              label={t("settings.telemetry.label")}
              onChange={(on) => controller.setPrefs({ showTelemetry: on })}
            />
          </Row>
          <Row
            label={t("settings.expandWork.label")}
            description={t("settings.expandWork.description")}
          >
            <Toggle checked={prefs.expandWork} label={t("settings.expandWork.label")} onChange={(on) => controller.setPrefs({ expandWork: on })} />
          </Row>
        </Section>

        <Section title={t("settings.section.newThreads")}>
          <Row label={t("settings.model.label")} description={t("settings.model.description")}>
            {models.length === 0 ? (
              <p className="text-xs text-subtle">{t("settings.noModels")}</p>
            ) : (
              <Pick
                value={prefs.defaultModelId}
                options={models.map((model) => ({
                  value: model.modelId,
                  // The contributor variants share a display name, so without this the list offers the same
                  // word twice and there is no way to tell which button is which.
                  label: model.contributor ? t("settings.model.contributorLabel", { name: modelDisplayName(model.modelId) }) : modelDisplayName(model.modelId),
                  hint: model.contributor ? t("settings.model.contributorHint") : undefined,
                }))}
                onChange={(value) => void controller.setModel(value as string)}
              />
            )}
          </Row>
          <Row label={t("settings.permissions.label")} description={t("settings.permissions.description")}>
            <div className="flex min-w-0 w-full flex-col items-end gap-1 @min-[520px]:w-auto">
              <Pick
                value={prefs.defaultMode}
                options={MODES.map((mode) => ({ value: mode.value as ApprovalMode, label: mode.label, hint: mode.description }))}
                onChange={(value) => void controller.setMode(value as ApprovalMode)}
                disabled={yoloSettings?.enabled === true}
              />
              {yoloSettings?.enabled ? (
                <p className="text-xs text-subtle">{t("settings.permissions.yoloNote")}</p>
              ) : null}
            </div>
          </Row>
          <Row label={t("settings.effort.label")} description={t("settings.effort.description")}>
            <Pick<ReasoningEffort | null>
              value={prefs.effort}
              options={[
                { value: null, label: t("settings.effort.auto"), hint: t("settings.effort.autoHint") },
                ...LEVELS.map((level) => ({ value: level.value, label: level.label, hint: level.description })),
              ]}
              onChange={(value) => controller.setEffort(value)}
            />
          </Row>
        </Section>

        <Section title={t("settings.section.accounts")}>
          {metaApiKeyInherited ? (
            <Row
              label={
                <span className="inline-flex items-center gap-1.5">
                  <WarningIcon size={14} className="text-warn-text" />
                  {t("settings.accountsShared.label")}
                </span>
              }
              description={t("settings.accountsShared.description")}
              descriptionClassName="text-warn-text"
            />
          ) : null}
          <Row label={t("settings.account.add")} description={t("settings.account.addDescription")}>
            {accounts === null ? (
              <p className="text-xs text-subtle">{t("settings.loading")}</p>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
                <PlusIcon size={13} /> {t("settings.account.add")}
              </Button>
            )}
          </Row>
          {accounts?.map((account) => (
            <Row key={account.id} label={account.name} description={account.hasLogin ? (account.email ?? t("settings.account.signedIn")) : t("settings.account.notSignedIn")}>
              <div className="flex items-center gap-2">
                {!account.hasLogin ? (
                  <Button size="sm" variant="secondary" onClick={() => void controller.beginLogin(account.id)}>
                    <SignInIcon size={13} /> {t("settings.account.logIn")}
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" onClick={() => setRenaming(account)}>
                  <PencilSimpleIcon size={13} /> {t("settings.account.rename")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(account)}>
                  <TrashIcon size={13} /> {t("settings.account.remove")}
                </Button>
              </div>
            </Row>
          ))}
        </Section>

        <Section title={t("settings.section.threadsList")}>
          <Row label={t("settings.groupBy.label")} description={t("settings.groupBy.description")}>
            <Pick value={prefs.groupBy} options={GROUPS.map((option) => ({ value: option.value, label: t(option.labelKey) }))} onChange={(value) => controller.setGroupBy(value)} />
          </Row>
        </Section>

        <Section title={t("settings.section.composer")}>
          <Row
            label={t("settings.steer.label")}
            description={t("settings.steer.description", { mod: MOD })}
          >
            <Toggle
              checked={prefs.steerByDefault}
              label={t("settings.steer.label")}
              onChange={(on) => controller.setPrefs({ steerByDefault: on })}
            />
          </Row>
        </Section>

        <Section title={t("settings.section.threadTitles")}>
          <Row
            label={t("settings.titleGen.label")}
            description={t("settings.titleGen.description")}
          >
            {titleSettings ? (
              <Toggle
                checked={titleSettings.enabled}
                label={t("settings.titleGen.label")}
                onChange={(on) => void controller.setTitleEnabled(on)}
              />
            ) : (
              <p className="text-xs text-subtle">{t("settings.loading")}</p>
            )}
          </Row>
          {titleSettings?.enabled ? (
            <Row label={t("settings.titleModel.label")} description={t("settings.titleModel.description")}>
              {models.length === 0 ? (
                <p className="text-xs text-subtle">{t("settings.noModels")}</p>
              ) : (
                <Pick<string | null>
                  value={titleSettings.modelId}
                  options={[
                    { value: null, label: t("settings.titleModel.default") },
                    ...models.map((model) => ({
                      value: model.modelId as string | null,
                      label: model.contributor ? t("settings.model.contributorLabel", { name: modelDisplayName(model.modelId) }) : modelDisplayName(model.modelId),
                      hint: model.contributor ? t("settings.model.contributorHint") : undefined,
                    })),
                  ]}
                  onChange={(value) => void controller.setTitleModel(value)}
                />
              )}
            </Row>
          ) : null}
        </Section>

        <Section title={t("settings.section.liveUpdates")}>
          <Row
            label={t("settings.catchUp.label")}
            description={t("settings.catchUp.description")}
          >
            {feedSettings ? (
              <Toggle
                checked={feedSettings.catchUp}
                label={t("settings.catchUp.label")}
                onChange={(on) => void controller.setCatchUp(on)}
              />
            ) : (
              <p className="text-xs text-subtle">{t("settings.loading")}</p>
            )}
          </Row>
        </Section>

        <Section title={t("settings.section.approvals")}>
          <Row
            label={t("settings.approvals.label")}
            description={
              bypassAll ? t("settings.approvals.descriptionActive") : t("settings.approvals.descriptionInactive")
            }
          >
            <Toggle
              checked={bypassAll}
              label={t("settings.approvals.label")}
              onChange={(on) => (on ? setConfirmBypass(true) : controller.setBypassAll(false))}
            />
          </Row>
          {armedThreads > 0 ? (
            <Row label={armedThreads === 1 ? t("settings.approvals.armed.one", { count: armedThreads }) : t("settings.approvals.armed.other", { count: armedThreads })} description={t("settings.approvals.armedDescription")}>
              <Button size="sm" variant="secondary" onClick={() => controller.clearThreadBypass()}>
                {t("settings.approvals.askAgain")}
              </Button>
            </Row>
          ) : null}
        </Section>

        <Section title={t("settings.section.yolo")}>
          <Row
            label={t("settings.section.yolo")}
            description={t("settings.yolo.description")}
          >
            {yoloSettings ? (
              <Toggle
                checked={yoloSettings.enabled}
                label={t("settings.section.yolo")}
                onChange={(on) => (on ? setConfirmYolo(true) : void controller.setYoloEnabled(false))}
              />
            ) : (
              <p className="text-xs text-subtle">{t("settings.loading")}</p>
            )}
          </Row>
        </Section>

        <Section title={t("settings.section.sandbox")}>
          <Row
            label={t("settings.sandbox.label")}
            description={
              yoloSettings?.enabled ? t("settings.sandbox.descriptionYolo") : t("settings.sandbox.descriptionNormal")
            }
          >
            {sandboxSettings ? (
              <Toggle
                checked={sandboxSettings.disabled}
                label={t("settings.sandbox.label")}
                disabled={yoloSettings?.enabled === true}
                onChange={(on) => (on ? setConfirmSandbox(true) : void controller.setSandboxDisabled(false))}
              />
            ) : (
              <p className="text-xs text-subtle">{t("settings.loading")}</p>
            )}
          </Row>
        </Section>

        <Section title={t("settings.section.notifications")}>
          <Row
            label={t("settings.notifications.label")}
            description={t("settings.notifications.description")}
          >
            <Toggle
              checked={prefs.notifications}
              label={t("settings.section.notifications")}
              // Switching on has to ask, and a browser only grants permission from a real press.
              onChange={(on) => (on ? void controller.askToNotify() : controller.setPrefs({ notifications: false }))}
            />
          </Row>
        </Section>

        {updates ? (
          <Section title={t("settings.section.updates")}>
            <Row label={t("settings.updates.current", { version: updates.currentVersion ?? "" })} description={updateSummary(updates, prefs.autoUpdate, prefs.updatesPaused, now)}>
              <div className="flex flex-wrap items-center gap-2">
                {updates.status === "ready" ? (
                  <Button size="sm" variant="primary" onClick={() => controller.restartToUpdate()}>
                    <ArrowClockwiseIcon size={13} /> {t("settings.updates.restart")}
                  </Button>
                ) : null}
                {updates.status === "available" ? (
                  <Button size="sm" variant="secondary" onClick={() => controller.downloadUpdate()}>
                    <ArrowLineDownIcon size={13} /> {t("settings.updates.download")}
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => controller.checkForUpdates()}>
                  <ArrowsClockwiseIcon size={13} className={cn(updates.status === "checking" && "animate-spin")} /> {t("settings.updates.checkNow")}
                </Button>
              </div>
            </Row>
            {updates.error ? <Row label={t("settings.updates.lastError")} description={updates.error} /> : null}
            <Row label={t("settings.autoUpdate.label")} description={t("settings.autoUpdate.description")}>
              <Toggle checked={prefs.autoUpdate} label={t("settings.autoUpdate.label")} onChange={(on) => controller.setAutoUpdate(on)} />
            </Row>
            <Row label={t("settings.pauseUpdates.label")} description={t("settings.pauseUpdates.description")}>
              <Toggle checked={prefs.updatesPaused} label={t("settings.pauseUpdates.label")} onChange={(on) => controller.setUpdatesPaused(on)} />
            </Row>
          </Section>
        ) : null}

        <Section title={t("settings.section.environment")}>
          <Row label={t("settings.whatsNew.label")} description={t("settings.whatsNew.description")}>
            <Button size="sm" variant="secondary" onClick={() => controller.setWhatsNewOpen(true)}>
              <ScrollIcon size={13} /> {t("settings.whatsNew.read")}
            </Button>
          </Row>
          <Fact label="Helicon" value={env?.version ?? t("settings.env.unknown")} />
          <Fact label={t("settings.env.platform")} value={env?.platform ?? t("settings.env.unknown")} />
          {env?.platform === "win32" ? (
            <Fact
              label={t("settings.env.museRuns")}
              value={env.runtime === "native" ? t("settings.env.nativeWindows") : env.wslAvailable && env.defaultDistro ? t("settings.env.inWslDistro", { distro: env.defaultDistro }) : t("settings.env.inWsl")}
            />
          ) : null}
          <Fact label="Muse" value={env?.musePath ?? (env?.museFound ? t("settings.env.found") : t("settings.env.notFound"))} />
          <Fact label={t("settings.env.sessions")} value={env?.persistent ? t("settings.env.keptOnDisk") : t("settings.env.inMemory")} />
        </Section>
      </div>
      </div>

      <Modal
        open={confirmBypass}
        onOpenChange={setConfirmBypass}
        title={t("settings.confirmBypass.title")}
        description={t("settings.confirmBypass.description")}
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmBypass(false)}>
            {t("settings.keepAsking")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmBypass(false);
              controller.setBypassAll(true);
            }}
          >
            {t("settings.confirmBypass.confirm")}
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmYolo}
        onOpenChange={setConfirmYolo}
        title={t("settings.confirmYolo.title")}
        description={t("settings.confirmYolo.description")}
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmYolo(false)}>
            {t("settings.keepAsking")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmYolo(false);
              void controller.setYoloEnabled(true);
            }}
          >
            {t("settings.confirmYolo.confirm")}
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmSandbox}
        onOpenChange={setConfirmSandbox}
        title={t("settings.confirmSandbox.title")}
        description={t("settings.confirmSandbox.description")}
      >
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmSandbox(false)}>
            {t("settings.confirmSandbox.keep")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmSandbox(false);
              void controller.setSandboxDisabled(true);
            }}
          >
            {t("settings.sandbox.label")}
          </Button>
        </div>
      </Modal>

      <AddAccountModal open={addOpen} onOpenChange={setAddOpen} controller={controller} />
      <RenameAccountModal account={renaming} onOpenChange={(open) => !open && setRenaming(null)} controller={controller} />
      <RemoveAccountModal account={removing} onOpenChange={(open) => !open && setRemoving(null)} controller={controller} />
      <DeviceLoginModal login={accountLogin} controller={controller} />
    </div>
  );
}
