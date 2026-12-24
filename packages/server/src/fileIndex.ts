import type { BigIntStats } from "node:fs";
import { lstat, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { FileError, SEARCH_SKIP, SEARCH_VISIT_CAP, rankMatches, searchProjectFiles, searchWords, type FileEntry } from "./files.js";

/**
 * Remembers each project's file names between searches, so typing in the file finder does not read the whole project
 * from disk on every key.
 *
 * Nothing is served on trust. Creating, deleting or renaming anything changes the timestamps of the folder it is in,
 * so every search first checks each known folder's identity and timestamps, and reads again only the folders that
 * changed. That is one `lstat` per folder instead of a listing plus one `stat` per match. It needs no file watchers,
 * which on Linux would cost one per folder and elsewhere report a change some time after it happened.
 */

/** More files than this in one project are not kept in memory; those projects are walked on every search. */
const MAX_FILES = 50_000;
/** Projects remembered at once. The one searched longest ago goes first. */
const MAX_PROJECTS = 4;
/** An index nobody has searched for this long is let go. */
const IDLE_MS = 5 * 60_000;
/** Everything is read again this often, for a file system whose folder timestamps cannot be relied on. */
const FULL_READ_MS = 60_000;
/**
 * A folder changed this recently is read again next time: a second change could carry the same timestamp, and macOS
 * can rewrite an accented name in its other Unicode form a couple of seconds after the file is made.
 */
const SETTLE_MS = 5_000;
/** FAT, exFAT and older network file systems keep times this coarse (10 ms), and Windows leaves a FAT folder's alone. */
const COARSE_NS = 10_000_000n;
/** Folders checked at the same time. Node's file work runs on four threads that the rest of the server shares. */
const BATCH = 32;
const MAX_DISK_JOBS = 2;

interface Folder {
  /** Relative to the project root with forward slashes; empty for the root itself. */
  rel: string;
  /** Null when the folder could not be read or its timestamps cannot be relied on: it is read again next time. */
  stamp: BigIntStats | null;
  /** Everything the listing held, which is what the visit cap counts. */
  visited: number;
  subfolders: string[];
  names: string[];
  /** Each file's path from the root, lowercased, in the order of `names`. */
  haystacks: string[];
}

interface Project {
  folders: Map<string, Folder>;
  /** When every folder was last read rather than checked. */
  readAt: number;
  usedAt: number;
  tooLarge: boolean;
  running: Promise<Folder[] | null> | null;
  waiting: Promise<Folder[] | null> | null;
}

export interface FileIndexOptions {
  maxFiles?: number;
  maxProjects?: number;
  idleMs?: number;
  settleMs?: number;
  now?: () => number;
}

function sameStamp(a: BigIntStats, b: BigIntStats): boolean {
  // The inode catches two folders trading names, and ctime catches a timestamp that was set back by hand.
  return a.ino === b.ino && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && a.dev === b.dev;
}

/** Whether a folder's timestamps are old enough, and fine enough, that any later change must alter them. */
export function canTrust(info: { mtimeNs: bigint; ctimeNs: bigint }, nowMs: number, settleMs = SETTLE_MS): boolean {
  const changed = info.mtimeNs > info.ctimeNs ? info.mtimeNs : info.ctimeNs;
  const settled = changed < BigInt(Math.trunc(nowMs) - settleMs) * 1_000_000n;
  const coarse = info.mtimeNs % COARSE_NS === 0n && info.ctimeNs % COARSE_NS === 0n;
  return settled && !coarse;
}

export class FileIndex {
  private readonly projects = new Map<string, Project>();
  // A cache eviction must not let a second refresh of the same root bypass the first.
  private readonly refreshing = new Map<string, Project>();
  private diskJobs = 0;
  private readonly queue: Array<() => void> = [];
  private readonly maxFiles: number;
  private readonly maxProjects: number;
  private readonly idleMs: number;
  private readonly settleMs: number;
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(options: FileIndexOptions = {}) {
    this.maxFiles = options.maxFiles ?? MAX_FILES;
    this.maxProjects = options.maxProjects ?? MAX_PROJECTS;
    this.idleMs = options.idleMs ?? IDLE_MS;
    this.settleMs = options.settleMs ?? SETTLE_MS;
    this.now = options.now ?? Date.now;
  }

  /** Same answer as `searchProjectFiles`, from memory where that is safe. */
  async search(root: string, query: string, limit = 60): Promise<FileEntry[]> {
    const words = searchWords(query);
    if (words.length === 0) {
      return [];
    }
    const realRoot = await realpath(root).catch(() => {
      throw new FileError(404, "This project's folder is not there anymore.");
    });
    const folders = this.closed ? null : await this.fresh(realRoot);
    if (!folders) {
      return this.onDisk(() => searchProjectFiles(realRoot, query, limit));
    }
    const hits: { name: string; path: string }[] = [];
    search: for (const folder of folders) {
      for (let i = 0; i < folder.haystacks.length; i += 1) {
        const haystack = folder.haystacks[i] as string;
        if (words.every((word) => haystack.includes(word))) {
          const name = folder.names[i] as string;
          hits.push({ name, path: folder.rel ? `${folder.rel}/${name}` : name });
          if (hits.length >= limit) {
            break search;
          }
        }
      }
    }
    // Sizes and times are read now, so an edit shows without the folder having changed.
    const found = await this.onDisk(() => Promise.all(
      hits.map(async ({ name, path }): Promise<FileEntry> => {
        const info = await lstat(join(realRoot, path)).catch(() => null);
        const file = info?.isFile() ? info : null;
        return { name, path, kind: "file", size: file?.size ?? 0, mtimeMs: Math.round(file?.mtimeMs ?? 0) };
      }),
    ));
    return rankMatches(found, words);
  }

  /** Lets go of every index and stops the timer. A search after this walks the disk. */
  close(): void {
    this.closed = true;
    this.projects.clear();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Share one FIFO limit across refreshes, hit metadata and uncached walks, even after eviction. */
  private async onDisk<T>(work: () => Promise<T>): Promise<T> {
    if (this.diskJobs < MAX_DISK_JOBS) {
      this.diskJobs += 1;
    } else {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    try {
      return await work();
    } finally {
      const next = this.queue.shift();
      if (next) {
        next(); // Pass the slot directly to the oldest waiter.
      } else {
        this.diskJobs -= 1;
      }
    }
  }

  /** The project's folders as they are on disk now, in walk order, or null when it is too large to keep. */
  private fresh(root: string): Promise<Folder[] | null> {
    const project = this.open(root);
    if (project.tooLarge) {
      return Promise.resolve(null);
    }
    // A check already under way may have passed a folder that changed since, so a search that arrives now waits for
    // the next one. However many arrive, they share it: at most one check runs and one waits per project.
    if (project.waiting) {
      return project.waiting;
    }
    if (!project.running) {
      return this.run(root, project);
    }
    project.waiting = project.running
      .catch(() => null)
      .then(() => {
        project.waiting = null;
        return this.run(root, project);
      });
    return project.waiting;
  }

  private run(root: string, project: Project): Promise<Folder[] | null> {
    if (project.tooLarge) {
      this.refreshing.delete(root);
      return Promise.resolve(null);
    }
    this.refreshing.set(root, project);
    const done = this.onDisk(() => this.check(root, project)).finally(() => {
      project.running = null;
      if (!project.waiting) {
        this.refreshing.delete(root);
      }
    });
    project.running = done;
    return done;
  }

  /** Breadth first, like the walk, so the visit cap and the result limit cut off at the same file. */
  private async check(root: string, project: Project): Promise<Folder[] | null> {
    const started = this.now();
    const readAll = started - project.readAt >= FULL_READ_MS || started < project.readAt;
    const kept = new Map<string, Folder>();
    const ordered: Folder[] = [];
    let level = [""];
    let visited = 0;
    let files = 0;
    while (level.length > 0 && visited < SEARCH_VISIT_CAP) {
      const next: string[] = [];
      for (let at = 0; at < level.length && visited < SEARCH_VISIT_CAP; at += BATCH) {
        const batch = level.slice(at, at + BATCH);
        for (const folder of await Promise.all(batch.map((rel) => this.look(root, rel, readAll ? undefined : project.folders.get(rel))))) {
          if (visited >= SEARCH_VISIT_CAP) {
            break;
          }
          visited += folder.visited;
          files += folder.names.length;
          kept.set(folder.rel, folder);
          ordered.push(folder);
          for (const name of folder.subfolders) {
            next.push(name);
          }
        }
        if (files > this.maxFiles) {
          project.tooLarge = true;
          project.folders = new Map();
          return null;
        }
      }
      level = next;
    }
    // Replaced whole, so folders that are gone, renamed or now past the cap do not linger.
    project.folders = kept;
    if (readAll) {
      project.readAt = started;
    }
    return ordered;
  }

  /** What is in one folder: `known` if it has not changed, or a new listing. */
  private async look(root: string, rel: string, known: Folder | undefined): Promise<Folder> {
    const abs = join(root, rel);
    const at = this.now();
    // lstat, so a folder replaced by a symlink is not followed out of the project.
    const info = await lstat(abs, { bigint: true }).catch(() => null);
    if (known?.stamp && info && sameStamp(known.stamp, info)) {
      return known;
    }
    const folder: Folder = { rel, stamp: null, visited: 0, subfolders: [], names: [], haystacks: [] };
    if (!info?.isDirectory()) {
      return folder;
    }
    const entries = await readdir(abs, { withFileTypes: true }).catch(() => null);
    if (!entries) {
      return folder;
    }
    const prefix = rel ? `${rel}/` : "";
    folder.visited = entries.length;
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SEARCH_SKIP.has(entry.name)) {
          folder.subfolders.push(prefix + entry.name);
        }
      } else if (entry.isFile()) {
        folder.names.push(entry.name);
        folder.haystacks.push((prefix + entry.name).toLowerCase());
      }
    }
    folder.stamp = canTrust(info, at, this.settleMs) ? info : null;
    return folder;
  }

  private open(root: string): Project {
    const found = this.projects.get(root) ?? this.refreshing.get(root);
    const project = found ?? { folders: new Map(), readAt: -Infinity, usedAt: 0, tooLarge: false, running: null, waiting: null };
    project.usedAt = this.now();
    // Re-inserted, so the map runs from the project searched longest ago to the latest.
    this.projects.delete(root);
    this.projects.set(root, project);
    for (const oldest of this.projects.keys()) {
      if (this.projects.size <= this.maxProjects) {
        break;
      }
      this.projects.delete(oldest);
    }
    this.scheduleRelease();
    return project;
  }

  private scheduleRelease(): void {
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      const now = this.now();
      for (const [root, project] of this.projects) {
        if (now - project.usedAt >= this.idleMs) {
          this.projects.delete(root);
        }
      }
      if (this.projects.size > 0) {
        this.scheduleRelease();
      }
    }, this.idleMs);
    this.timer.unref();
  }
}
