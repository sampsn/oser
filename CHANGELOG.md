# Changes

## C from the beginning

- Start with [Basics](curriculum/README.md#basics), four projects for people who have never written C or never programmed. Its exercises go from a first greeting to a linked list that keeps itself in order, each with tests in the Workshop.
- First visits now open the first Basics exercise. Returning visitors keep their place.

## Editor and debugger update

- Set breakpoints, step through C, C++ and Zig, and inspect memory, variables and threads. The debugger replaces the C memory visualizer. Rust keeps Run, Check and diagnostics.
- Preview renames, find references, apply quick fixes and expand parameter documentation. The command palette now includes examples.
- Choose from eight Vim presets and configure relative line numbers. See the [shortcut changes](lab/README.md#vim-shortcuts), including the new binding for OSER search.
- Adjust output scrolling, check for a trailing newline and use the updated settings and console controls on smaller screens.
- Improved the [beginner prerequisites](curriculum/prerequisites.md) with clearer checkpoints in [PR #8](https://github.com/sampsn/oser/pull/8).

## Workshop launch

- Open the roadmap alongside a browser editor for C, C++, Zig and Rust. Read the same exercises as standalone docs or download the Markdown.
- Follow Foundation, seven specializations, language practice and career paths. Concepts, sources and quizzes link back to shared material.
- Use Daily Review, history, notes, tests, snapshots, memory traces, linked man pages and a device-local PDF reader.
- Sync files, notes, progress and review history across signed-in devices. Existing account and discussion IDs carry over.
- Run the full Workshop locally from a clean checkout with `npm run workshop`. CI checks both the Directory and Workshop.

## Accounts and exercise comments

- Sign in with an existing OSER account or register with a username and password. You can change your password, sign out and delete your account.
- Read public comments on each exercise. Signed-in readers can post, report comments and remove their own posts. Moderators can remove comments.
- Earlier discussion IDs and account records are preserved. At that point, progress sync and scheduled review were paused.

## Astro and Svelte

- Astro builds the static pages and offline downloads. Svelte renders the project lists and navigation at build time. The Directory keeps its layout, URLs and Markdown curriculum.

## Static Directory

- Lessons, review questions and references now live together in [curriculum](curriculum/README.md). Edit any page on GitHub directly from the site.
- OSER uses simple HTML, a light and dark mode, native disclosure lists and downloadable Markdown and ZIP editions.
- The interactive Workspace, accounts, sync, scheduled review and comments are paused. Existing account records are retained separately. See [privacy](PRIVACY.md).
- Project links in the guide, books, techniques and DSA indexes use relative Markdown paths. Older shared exercise links resolve to the new pages.
