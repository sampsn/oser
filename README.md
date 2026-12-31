# Open Systems Engineering Roadmap

[Open the Workshop](https://oser.cc/) · [Read the docs](https://oser.cc/guide/) · [Browse the Markdown](curriculum/README.md) · [Run locally](#getting-started) · [Contribute](CONTRIBUTING.md)

OSER is a project-based map of systems programming for CS students, junior developers and programmers moving closer to the machine. Start at the beginning, choose a specialization or look up the concept you need for a project of your own.

## How the map works

A **project** gives you something substantial to build. Each **mini-project** adds one piece. Its **concepts** explain what to learn and its **sources** point to specific readings.

For example, start with [Unix command-line utilities](curriculum/01-unix-tools/README.md). The [first mini-project](curriculum/01-unix-tools/01a.md) asks you to implement `echo`. Look at how C passes arguments to `main`, read the linked sections, and try printing a few arguments. By the final project you’ll be combining several commands into one program.

- **Never written C?** Start with [Basics](curriculum/first-programs/README.md). Four short projects go from your first line of code to pointers, memory and linked lists. No programming experience needed.
- **New to systems programming?** Check the [prerequisites](curriculum/prerequisites.md) and [development toolchain](curriculum/toolchain.md), then follow [Foundation](curriculum/README.md#foundation) in order.
- **Going deeper** — Explore operating systems, networking, distributed systems, performance, computer architecture, language runtimes or databases. [Career paths](knowledge/goals/) select exercises from the same map.
- **Looking something up** — Browse [concepts](https://oser.cc/topics/), [data structures and algorithms](curriculum/dsa.md), [techniques](curriculum/techniques.md) and [books](curriculum/books.md).

## Study your way

In the [Workshop](https://oser.cc/), keep an exercise open beside the editor. Run C, C++, Zig or Rust in your browser. Try the tests, step through C, C++ or Zig in the debugger, take notes or review missed questions. Some projects require your own operating system, tools or hardware.

Guest work stays on your device. Sign in to sync notes, code, files, progress and review history. PDFs you attach to book citations stay on that device. See [Privacy](PRIVACY.md).

Use the [reference pages](https://oser.cc/unix/echo/) with your own tools, or download the [single Markdown file](https://oser.cc/systems-engineering-roadmap.md) or [Obsidian ZIP](https://oser.cc/systems-engineering-roadmap.zip).

## Getting started

To run OSER locally on macOS, Linux or WSL, install **Git, Node.js 24, npm and Python 3**. You can also [edit a lesson on GitHub](CONTRIBUTING.md#edit-a-lesson) without installing anything.

### Clone and install

[Fork OSER](https://github.com/sampsn/oser/fork), then replace `YOUR-USERNAME` with your GitHub username. To try OSER without a fork, use `sampsn` instead.

```sh
git clone https://github.com/YOUR-USERNAME/oser.git
cd oser
git switch -c my-change
npm ci --ignore-scripts
```

### Run the Workshop

```sh
npm run workshop
```

Open [http://127.0.0.1:4334/](http://127.0.0.1:4334/). The first run downloads and verifies the compilers and manuals from oser.cc. No Cloudflare login is needed. Local test accounts disappear when you stop the server.

- **After a code change**, stop the server with Ctrl+C and rerun `npm run workshop` to rebuild.
- **Editing the curriculum?** Run `npm run dev` instead. Open the URL Astro prints for a live preview of the roadmap without the IDE.
- **Port 4334 busy?** Run `PORT=4335 npm run workshop` and open [port 4335](http://127.0.0.1:4335/).

See [local development](site/README.md#pick-a-preview) for other build options and [Workshop setup](lab/README.md#run-the-workshop) for download and cache details.

## Make a contribution

A clearer exercise, a corrected citation or a better quiz explanation is a good first change. For larger ideas, [open a proposal](https://github.com/sampsn/oser/issues/new?template=curriculum.yml) or [start a discussion](https://github.com/sampsn/oser/discussions).

Before submitting a pull request, stop the preview and run the same checks as GitHub Actions. Run them in order because the builds share `dist/`.

```sh
npm run check
npm test
npm run test:workshop
npm run compiler:check
```

Commit your changes, push your branch to your fork and open a pull request against `main` in `sampsn/oser`. Describe what changed and how you tested it.

See [Contributing](CONTRIBUTING.md) for checks and examples, [architecture](docs/architecture.md) for the folder map and [maintenance](docs/maintenance.md) for releases. Follow the [community guidelines](CODE_OF_CONDUCT.md) and [report security concerns privately](SECURITY.md).

## Credits and license

Created by Gabe Sampson and the OSER community. Robert Vandrovec develops the CORE compiler and editor used by the Workshop. Thanks to Deemonkey, Ben Kyd, Ashwin and everyone who has tried a project, spotted a mistake or helped in chat.

Original software and developer documentation use the [MIT License](LICENSE). Original learning material, including the curriculum, knowledge base and quizzes, uses [CC BY 4.0](LICENSES/CC-BY-4.0.txt). Credit Gabriel Sampson and OSER contributors, link to [OSER](https://oser.cc/) and identify changes when reusing material. Third-party software, manuals, books and comments retain their own terms. See the [bundled notices](src/ide/editor/markup.html).
