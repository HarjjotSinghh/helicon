import { Command } from "cmdk";
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, ArrowsClockwiseIcon, FolderIcon, FolderPlusIcon, MagnifyingGlassIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, MonitorIcon, MoonIcon, NotePencilIcon, ShieldSlashIcon, SidebarSimpleIcon, StackIcon, SunIcon } from "../ui/icons.js";
import { useMemo, type ReactNode } from "react";
import { useApp, useController, useNow } from "../../app/context.js";
import { useImeGuard } from "../../app/ime.js";
import { t } from "../../i18n/index.js";
import { basename, relativeTime } from "../../model/format.js";
import { STATUS_LABEL, threadStatus } from "../../model/status.js";
import { Modal } from "../ui/overlays.js";
import { MOD, NEW_THREAD_KEYS, Shortcut } from "../ui/primitives.js";
import { StatusGlyph } from "../ui/StatusGlyph.js";

const GROUP =
  "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-subtle";
const ITEM =
  "flex h-9 cursor-default items-center gap-3 rounded-lg px-2.5 text-sm text-fg outline-none select-none data-[selected=true]:bg-hover";

function Item(props: { value: string; keywords?: string[]; onSelect: () => void; icon: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <Command.Item value={props.value} keywords={props.keywords} onSelect={props.onSelect} className={ITEM}>
      <span className="flex size-4 shrink-0 items-center justify-center text-muted">{props.icon}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">{props.children}</span>
      {props.hint ? <span className="shrink-0 text-xs text-subtle">{props.hint}</span> : null}
    </Command.Item>
  );
}

export function CommandPalette() {
  const ime = useImeGuard();
  const controller = useController();
  const open = useApp((s) => s.paletteOpen);
  const sessions = useApp((s) => s.sessions);
  const projects = useApp((s) => s.projects);
  const threads = useApp((s) => s.threads);
  const baseline = useApp((s) => s.prefs.baseline);
  const lastSeen = useApp((s) => s.prefs.lastSeen);
  const groupBy = useApp((s) => s.prefs.groupBy);
  const updates = useApp((s) => s.updates);
  const now = useNow(60_000, open);

  const sorted = useMemo(
    () =>
      Object.values(sessions).sort((a, b) =>
        a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.activityAt < b.activityAt ? 1 : -1,
      ),
    [sessions],
  );

  const run = (action: () => void) => {
    controller.setPaletteOpen(false);
    action();
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => controller.setPaletteOpen(next)}
      title={t("palette.searchLabel")}
      hideTitle
      bare
      className="top-[12%] w-[min(620px,calc(100%-16px))] overflow-hidden"
    >
      <Command loop label={t("palette.searchLabel")}>
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <MagnifyingGlassIcon size={16} className="shrink-0 text-subtle" />
          <Command.Input
            onCompositionStart={ime.onCompositionStart}
            onCompositionEnd={ime.onCompositionEnd}
            onKeyUp={ime.onKeyUp}
            onKeyDown={(event) => {
              // cmdk selects on Enter after compositionend in WebKit; stop IME keys before its root handler.
              if (ime.isImeKey(event)) {
                event.stopPropagation();
              }
            }}
            placeholder={t("palette.searchLabel")}
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-subtle"
          />
        </div>
        <Command.List className="max-h-[min(440px,62vh)] overflow-y-auto p-1.5">
          <Command.Empty className="px-3 py-10 text-center text-sm text-muted">{t("palette.nothingMatches")}</Command.Empty>
          <Command.Group heading={t("palette.actions")} className={GROUP}>
            <Item value={t("palette.newThread")} icon={<NotePencilIcon size={15} />} onSelect={() => run(() => controller.newThread())} hint={<Shortcut keys={NEW_THREAD_KEYS} />}>
              {t("palette.newThread")}
            </Item>
            <Item value={t("palette.addProjectValue")} icon={<FolderPlusIcon size={15} />} onSelect={() => run(() => controller.setAddProjectOpen(true))}>
              {t("palette.addProject")}
            </Item>
            <Item value={t("palette.refreshThreads")} icon={<ArrowsClockwiseIcon size={15} />} onSelect={() => run(() => void controller.discoverAll())}>
              {t("palette.refreshThreads")}
            </Item>
            <Item
              value={groupBy === "project" ? t("palette.groupByStatus") : t("palette.groupByProject")}
              icon={<StackIcon size={15} />}
              onSelect={() => run(() => controller.setGroupBy(groupBy === "project" ? "status" : "project"))}
            >
              {groupBy === "project" ? t("palette.groupByStatus") : t("palette.groupByProject")}
            </Item>
            <Item value={t("palette.toggleSidebar")} icon={<SidebarSimpleIcon size={15} />} onSelect={() => run(() => controller.toggleSidebar())} hint={<Shortcut keys={[MOD, "B"]} />}>
              {t("palette.toggleSidebar")}
            </Item>
            <Item value={t("palette.themeSystemValue")} keywords={["appearance"]} icon={<MonitorIcon size={15} />} onSelect={() => run(() => controller.setTheme("system"))}>
              {t("palette.useSystemTheme")}
            </Item>
            <Item value={t("palette.themeLightValue")} keywords={["appearance"]} icon={<SunIcon size={15} />} onSelect={() => run(() => controller.setTheme("light"))}>
              {t("palette.useLightTheme")}
            </Item>
            <Item value={t("palette.themeDarkValue")} keywords={["appearance"]} icon={<MoonIcon size={15} />} onSelect={() => run(() => controller.setTheme("dark"))}>
              {t("palette.useDarkTheme")}
            </Item>
            <Item value={t("palette.zoomIn")} keywords={["appearance", "bigger", "font size"]} icon={<MagnifyingGlassPlusIcon size={15} />} onSelect={() => run(() => controller.zoomIn())} hint={<Shortcut keys={[MOD, "+"]} />}>
              {t("palette.zoomIn")}
            </Item>
            <Item value={t("palette.zoomOut")} keywords={["appearance", "smaller", "font size"]} icon={<MagnifyingGlassMinusIcon size={15} />} onSelect={() => run(() => controller.zoomOut())} hint={<Shortcut keys={[MOD, "-"]} />}>
              {t("palette.zoomOut")}
            </Item>
            <Item value={t("palette.resetZoom")} keywords={["appearance", "100%"]} icon={<ArrowCounterClockwiseIcon size={15} />} onSelect={() => run(() => controller.resetZoom())} hint={<Shortcut keys={[MOD, "0"]} />}>
              {t("palette.resetZoom")}
            </Item>
            {updates?.status === "ready" ? (
              <Item value={t("palette.restartToUpdate")} keywords={["update", "install", "version"]} icon={<ArrowClockwiseIcon size={15} />} onSelect={() => run(() => controller.restartToUpdate())}>
                {t("palette.restartInstall", { version: updates.update?.version ?? "" })}
              </Item>
            ) : null}
            {updates ? (
              <Item value={t("palette.checkUpdates")} keywords={["update", "version"]} icon={<ArrowsClockwiseIcon size={15} />} onSelect={() => run(() => controller.checkForUpdates())}>
                {t("palette.checkUpdates")}
              </Item>
            ) : null}
          </Command.Group>
          {sorted.length > 0 ? (
            <Command.Group heading={t("palette.threads")} className={GROUP}>
              {sorted.map((session) => {
                const status = threadStatus(session, {
                  fold: threads[session.sessionId]?.fold ?? null,
                  lastSeen: lastSeen[session.sessionId] ?? null,
                  baseline,
                  active: false,
                });
                return (
                  <Item
                    key={session.sessionId}
                    value={`${session.title} ${session.sessionId}`}
                    keywords={[basename(session.cwd)]}
                    icon={status === "idle" ? <span aria-hidden="true" className="size-[7px] rounded-full bg-line-strong" /> : <StatusGlyph status={status} />}
                    onSelect={() => run(() => controller.openThread(session.sessionId))}
                    hint={relativeTime(session.activityAt, now)}
                  >
                    <span className="truncate">{session.title}</span>
                    <span className="sr-only">, {STATUS_LABEL[status]}</span>
                    {session.sandboxDisabled === true ? (
                      <span title={t("palette.sandboxOffTitle")} className="flex shrink-0 items-center gap-1 text-warn-text">
                        <ShieldSlashIcon size={12} aria-hidden="true" />
                        <span className="sr-only">{t("palette.sandboxOffSr")}</span>
                      </span>
                    ) : null}
                    <span className="shrink-0 truncate text-xs text-subtle">{basename(session.cwd)}</span>
                  </Item>
                );
              })}
            </Command.Group>
          ) : null}
          {projects.length > 0 ? (
            <Command.Group heading={t("palette.projects")} className={GROUP}>
              {projects.map((project) => (
                <Item
                  key={project.cwd}
                  value={`${t("palette.newThreadIn", { name: project.displayName })} ${project.cwd}`}
                  icon={<FolderIcon size={15} />}
                  onSelect={() => run(() => controller.newThread(project.cwd))}
                >
                  <span className="truncate">{t("palette.newThreadIn", { name: project.displayName })}</span>
                  <span className="truncate text-xs text-subtle">{project.cwd}</span>
                </Item>
              ))}
            </Command.Group>
          ) : null}
        </Command.List>
      </Command>
    </Modal>
  );
}
