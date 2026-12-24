# helicon-find

Find files in a project from the terminal, with the same matching as Helicon's file finder.

```
$ helicon-find files panel
packages/ui/src/components/files/FilesPanel.tsx
landing/src/product/components/files/FilesPanel.tsx
```

This tool is optional. Helicon does not build, ship, call or test it, and you do not need Blood to work on Helicon. It is written in [Blood](https://github.com/anomalyco/blood), a pre-alpha language that changes from release to release, so `package.blood` pins the compiler to 0.0.21.

## Build

You need Blood 0.0.21, which runs on macOS 15 or later with Apple silicon and on Linux. helicon-find has only been tried on macOS.

```
cd tools/blood-find
blood build --release -o build/helicon-find
```

This takes a few seconds and leaves one program of about 330 KB. Copy it to a folder on your PATH if you want it everywhere.

## Use

```
helicon-find [-C DIR] [-n N] [--json | -0] QUERY...
helicon-find [-C DIR] [-n N] [--json | -0] --stdin
```

| Option | What it does |
| --- | --- |
| `-C`, `--root DIR` | The project folder. The default is the current one. |
| `-n`, `--limit N` | How many files to find. The default is 60. |
| `--stdin` | Reads one query per line and answers them all from one reading of the project. |
| `--json` | Prints `{"files":[{"name","path","kind","size","mtimeMs"}]}`, one line per query. |
| `-0`, `--null` | Ends each path with NUL, for `xargs -0`. |
| `--` | Takes everything after it as the query. |
| `-h`, `--help` and `--version` | Print the help or the version. |

A file matches when its path holds every word of the query, in any order and any case. Several arguments make one query. Files with the last word in their name come first, then shorter paths.

```
helicon-find -C ~/code/app session test
helicon-find -0 .css | xargs -0 wc -l --
printf 'session test\nfiles panel\n' | helicon-find -C ~/code/app --stdin
```

With `--stdin`, an empty line ends each query's files. With `-0`, an extra NUL does. Each answer is printed as soon as its line arrives, so an editor or a script can keep one process open and send queries as you type.

The exit status is 0 if a file matched, 1 if none did and 2 if something went wrong.

## Limits

- It passes over the same folders as the app: `.git`, `node_modules`, `.next`, `dist`, `build`, `target`, `.venv`, `venv`, `__pycache__`, `.turbo` and `.cache`. Neither reads `.gitignore`.
- Like the app, it stops opening folders after 20,000 entries. It says so on stderr.
- Like the app, it stops at the limit and then sorts what it has. A broad query in a large project can miss a better match further down, so add a word or raise `-n`.
- `--stdin` reads the project once. Files made later are not found until you start it again.
- Links are left out, so nothing outside the project is listed. A link given to `-C` is followed.
- File names that are not UTF-8 are left out. A query that is not UTF-8, or is longer than 65,536 bytes, is refused.

Names with control characters, or characters that reverse the reading direction, are printed as JSON strings so they cannot change your terminal. `--json` and `-0` keep the exact name.

It only reads folders, its arguments and stdin. `package.blood` lists those as its capabilities, and the compiler refuses code that opens a connection or starts a program.

## Check

```
npm run build --workspace @helicon/daemon --workspace @helicon/server
node tools/blood-find/check.mjs
```

This builds the program with your compiler, makes fixture projects in a temporary folder and compares the output with the app's own search byte for byte. It covers Unicode, links, unreadable folders, the entry limit and malformed input. Add `--prove` to break the program in seven ways and confirm that each break is caught. Set `BLOOD` if the compiler is not on your PATH.

`tables.blood` holds the Unicode lowercase tables. `node tables.mjs` writes it again from the Node you run it with.
