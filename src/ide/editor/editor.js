import CM from "codemirror";
import "codemirror/mode/clike/clike.js";
import "codemirror/addon/edit/matchbrackets.js";
import "codemirror/addon/edit/closebrackets.js";
import "codemirror/addon/selection/active-line.js";
import "codemirror/addon/comment/comment.js";
import "codemirror/addon/dialog/dialog.js";
import "codemirror/addon/search/searchcursor.js";
import "codemirror/addon/search/search.js";
import "codemirror/addon/hint/show-hint.js";
import "codemirror/addon/fold/foldcode.js";
import "codemirror/addon/fold/brace-fold.js";
import "codemirror/addon/fold/foldgutter.js";
import "codemirror/addon/mode/simple.js";
import "codemirror/mode/rust/rust.js";
import "codemirror/keymap/vim.js";
import { rustCompiler } from "../../../lab/rust/client.js";
import { rustLanguage } from "../../../lab/rust/language.js";
import { starters } from "../../../lab/workspaces.js";
import {
  samples,
  examples,
  exampleGroups,
  safetySections,
} from "./examples.js";
import { attachManual } from "./manual.js";

export async function startEditor({
  editorPrefs,
  workspaces,
  lessonApp,
  render,
}) {
  const bridgeURL = "/playground.js";
  const $ = (id) => document.getElementById(id);
  function input(id) {
    const element = $(id);
    if (!(element instanceof HTMLTextAreaElement))
      throw new Error("Missing editor input " + id);
    return element;
  }
  const {
    Playground,
    readScalar,
    viewLayout,
    bufferText,
    characterType,
    SIGNALS,
    C_STANDARDS,
    DEFAULT_C_STANDARD,
    CPP_STANDARDS,
    DEFAULT_CPP_STANDARD,
    DEFAULT_INLAY_HINTS,
  } = await import(/* @vite-ignore */ bridgeURL);
  const playground = new Playground({
    wasmURL: new URL("/playground.wasm", location.href),
    sessionKey: undefined,
  });
  const interactive = playground.supportsThreads();
  const stdin = input("stdin");
  const build = {
    tab: $("buildTab"),
    log: $("build"),
    badge: $("buildStatus"),
  };
  const output = { tab: $("outputTab"), log: $("output"), badge: $("status") };
  const compactStatus = {
    "Loading compiler…": "Loading…",
    "Preparing compiler…": "Init…",
    "Starting compiler…": "Start…",
    "Preparing libraries…": "Libs…",
    "Compiling…": "Compile…",
    "LLVM code generation…": "LLVM…",
    "Using cached build…": "Cached",
    "Loading debugger…": "Debug…",
    "Load failed": "Load error",
    "Checking…": "Check…",
    "Check passed": "Checked",
    "Check failed": "Check fail",
    Succeeded: "Built",
    "Build failed": "Failed",
    "Waiting for input": "Input…",
    "Comptime replay": "Replay",
    "Trace complete": "Traced",
  };
  let activeConsole = build;
  const programArgs = input("programArgs");
  function standardMenu(id, choices, initial) {
    const menu = $(id);
    for (const value of choices)
      menu.add(
        new Option(
          value === "c2y" ? "C2y" : value.toUpperCase(),
          value,
          value === initial,
        ),
      );
    menu.value = initial;
    return menu;
  }
  const previewStandards = new Set(["c2y", "c++26"]);
  const standards = {
    c: standardMenu("cStandard", C_STANDARDS, DEFAULT_C_STANDARD),
    cpp: standardMenu("cppStandard", CPP_STANDARDS, DEFAULT_CPP_STANDARD),
  };
  const runButton = $("run");
  let compilerTask,
    loadFailed = false;
  function preloadCompiler() {
    if (compilerTask) return compilerTask;
    const retry = loadFailed;
    loadFailed = false;
    runButton.disabled = $("check").disabled = true;
    const progress = $("loadProgress"),
      label = $("loadLabel");
    progress.removeAttribute("value");
    label.textContent = "Loading…";
    status(build, "Loading compiler…", "busy");
    const task = playground
      .preload({
        onEvent({ loaded, total }) {
          if (task !== compilerTask) return;
          if (total) {
            const percent = Math.min(100, Math.floor((100 * loaded) / total));
            if (progress.position >= 0 && progress.value === percent) return;
            progress.value = percent;
            label.textContent = percent + "%";
            if (percent === 100) status(build, "Preparing compiler…", "busy");
          } else {
            const text = (loaded / 1048576).toFixed(1) + " MiB";
            if (label.textContent !== text) label.textContent = text;
          }
        },
      })
      .then(
        () => {
          if (task !== compilerTask) return false;
          status(build, "Ready");
          if (retry) scheduleInlays(true);
          return true;
        },
        (error) => {
          if (task !== compilerTask) return false;
          loadFailed = true;
          status(build, "Load failed", "bad");
          selectConsole(build);
          notify("Compiler download failed. " + error.message);
          return false;
        },
      )
      .finally(() => {
        if (task !== compilerTask) return;
        compilerTask = null;
        runButton.disabled = false;
        $("runLabel").textContent = loadFailed ? "Retry" : "Run";
        runButton.title = loadFailed
          ? "Retry compiler download"
          : shortcutTitle("Compile and run", "run");
        $("check").disabled = loadFailed;
      });
    compilerTask = task;
    return task;
  }
  preloadCompiler();

  // Rust uses the same file API without selecting an unsupported CORE
  // language. This in-memory tree never starts a compiler or a worker.
  const rustFiles = new Playground();
  const rust = rustCompiler(rustFiles);
  let fileStore;
  const compiler = () => (language === "rs" ? rust : playground);
  const tests = { tab: $("testsTab"), log: $("tests") };
  tests.tab.onclick = () => {
    if (activeConsole !== tests) bridge.showTests();
  };
  $("exampleToggle").onclick = () => {
    const open = $("sidebar").classList.toggle("showExamples");
    $("exampleToggle").setAttribute("aria-expanded", String(open));
  };

  const mains = new Map();
  let language,
    example = null,
    busy = false,
    waitingForInput = false;
  let debugging = false,
    debugState,
    debugHighlight,
    debugSnapshot,
    debugRunLines;
  let debugStale = false,
    restartEdited = false;
  let sourceDoc,
    filePath = "",
    previewPath = "",
    binary = false,
    library = null;
  const workspace = $("workspace");
  if (!workspace) throw new Error("Missing editor workspace");
  const mobile = matchMedia(
    "(max-width:880px),(pointer:coarse) and (max-height:520px)",
  );
  const stackedIO = matchMedia(
    "(width < 560px),(max-width:640px) and (height > 520px)",
  );

  function words(list) {
    return Object.fromEntries(list.split(/\s+/).map((w) => [w, true]));
  }
  const zigKeywords =
    "addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while";
  const zigTypes =
    "anyerror anyopaque bool comptime_float comptime_int f16 f32 f64 f80 f128 i8 i16 i32 i64 i128 isize noreturn type u8 u16 u32 u64 u128 usize void";
  const zigMode = {
    name: "clike",
    keywords: words(zigKeywords),
    types: words(zigTypes),
    atoms: words("true false null undefined"),
    defKeywords: words("fn"),
    indentStatements: false,
    number:
      /^(?:0x[\da-f_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:e[-+]?\d+)?)/i,
    hooks: {
      "@": (stream) => {
        stream.eatWhile(/\w/);
        return "builtin";
      },
      "\\": (stream) => {
        if (!stream.eat("\\")) return false;
        stream.skipToEnd();
        return "string";
      },
      token(stream, state, style) {
        if (style !== "variable") return;
        if (/^[iu]\d+$/.test(stream.current())) return "type";
        if (stream.match(/^\s*\(/, false)) return "function";
        if (stream.current() === "std") return "variable-2";
      },
    },
  };
  // Keep depth in the tokenizer's per-document state. Brackets inside strings,
  // comments and preprocessor directives are already accounted for by clike.
  CM.defineMode("source", (config, spec) => {
    const mode = CM.getMode(config, spec.base);
    const tokenize = mode.token;
    mode.token = (stream, state) => {
      const style = tokenize(stream, state);
      if (style) return style;
      const text = stream.current();
      if (text.length !== 1) return style;
      if ("([{".includes(text)) {
        state.depth = (state.depth || 0) + 1;
        return "nest" + ((state.depth - 1) % 3);
      }
      if (")]}".includes(text)) {
        state.depth = Math.max(0, (state.depth || 0) - 1);
        return "nest" + (state.depth % 3);
      }
      return style;
    };
    return mode;
  });
  const sourceMode = (base) => ({ name: "source", base });
  const modes = {
    zig: sourceMode(zigMode),
    c: sourceMode("text/x-csrc"),
    cpp: sourceMode("text/x-c++src"),
  };
  modes.h = modes.c;
  modes.hpp = modes.cpp;
  const cWords =
    "printf fprintf sprintf snprintf puts putchar getchar scanf fscanf sscanf fgets getline fflush stdin stdout stderr FILE EOF fopen fread fwrite fclose fseek ftell rewind fputs perror remove rename size_t int32_t uint32_t int64_t uint64_t malloc calloc realloc free exit abort atoi strtol strlen strcpy strncpy strcmp strstr memcpy memset memcmp assert abs sqrt pow sin cos time rand srand pthread_create pthread_join pthread_mutex_t pthread_mutex_lock pthread_mutex_unlock pthread_t atomic_int atomic_load atomic_store atomic_fetch_add true false nullptr constexpr bool typeof";
  modes.rs = "text/x-rustsrc";
  const cppWords =
    "cout cin cerr endl string string_view vector array map unordered_map set pair tuple optional variant unique_ptr shared_ptr make_unique make_shared move swap forward sort find min max size begin end thread jthread mutex lock_guard atomic filesystem ifstream ofstream getline format runtime_error exception chrono";
  const builtins = {
    zig: (
      zigKeywords +
      " " +
      zigTypes +
      " true false null undefined std @import @as @intCast @floatCast @bitCast @ptrCast @panic @sizeOf @TypeOf @This @memcpy @memset @divTrunc @mod @splat @min @max @truncate @intFromFloat"
    ).split(" "),
    c: cWords.split(" "),
    cpp: ("std " + cppWords + " " + cWords).split(" "),
  };
  for (const lang of ["c", "cpp"]) {
    const mode = CM.resolveMode(modes[lang].base);
    builtins[lang].push(
      ...Object.keys(mode.keywords),
      ...Object.keys(mode.types || {}),
    );
  }
  const members = {
    "std.":
      "debug mem fmt math heap io Io process Thread atomic ArrayList testing ascii time fs sort",
    "std.debug.": "print assert panic",
    "std.mem.": "eql splitScalar tokenizeScalar indexOf Allocator zeroes",
    "std.math.": "maxInt minInt sqrt pow pi inf nan",
    "std.Thread.": "spawn Mutex Condition",
    "std::": cppWords,
  };
  function localHints(cm) {
    const to = cm.getCursor(),
      line = cm.getLine(to.line).slice(0, to.ch);
    const prefix = line.match(/@?\w*$/)[0],
      from = CM.Pos(to.line, to.ch - prefix.length);
    const access = line
      .slice(0, from.ch)
      .match(/std(?:::\s*|(?:\.\w+)*\.)$/)?.[0];
    const local = new Set();
    for (
      let i = Math.max(0, to.line - 120);
      i <= Math.min(cm.lastLine(), to.line + 60);
      ++i
    ) {
      for (const word of cm.getLine(i).match(/[a-zA-Z_]\w*/g) || [])
        local.add(word);
    }
    const lang = filePath ? filePath.split(".").pop().toLowerCase() : language;
    const list = [
      ...new Set(
        members[access]
          ? members[access].split(" ")
          : [
              ...local,
              ...(Object.hasOwn(builtins, lang)
                ? builtins[lang]
                : lang === "h"
                  ? builtins.c
                  : lang === "hpp"
                    ? builtins.cpp
                    : []),
            ],
      ),
    ];
    return {
      from,
      to,
      list: list.filter((w) => w.startsWith(prefix) && w !== prefix),
    };
  }
  // CodeMirror indexes its list items directly for keyboard navigation and
  // picking. Keep all labels, and build the richer rows near the viewport.
  function showHintDetails(menu, list) {
    const height = menu.firstElementChild.offsetHeight || 27;
    const draw = () => {
      const first = Math.floor(menu.scrollTop / height);
      const end = Math.min(
        list.length,
        first + Math.ceil(menu.clientHeight / height) + 10,
      );
      for (let i = Math.max(0, first - 10); i < end; i++) {
        const row = menu.children[i];
        if (!row.firstElementChild) list[i].draw(row);
      }
    };
    menu.addEventListener("scroll", draw, { passive: true });
    draw();
  }
  // CodeMirror and language queries use zero-based UTF-16 offsets. Compiler messages
  // have a separate, one-based byte-column conversion in sourcePosition().
  const cmPosition = (pos) => CM.Pos(pos.line, pos.character);
  const projectSource = (path) =>
    language === "zig"
      ? /\.zig$/i.test(path)
      : /\.(?:[ch](?:pp|xx|[ch])?|inc|inl|tpp)$/i.test(path);
  const canQuery = () =>
    library
      ? language === "zig" && !library.page && !library.book
      : !filePath || (language !== "rs" && !binary && projectSource(filePath));
  // Treat the prefix and both colons of std::vector as part of the same
  // hover target. Clang needs the identifier's position to resolve the type.
  function cppSymbolColumn(line, ch) {
    const start = line.lastIndexOf("std::", ch);
    if (
      start < 0 ||
      ch >= start + 5 ||
      (start && /[\p{ID_Continue}$]/u.test(line[start - 1]))
    )
      return ch;
    const path = line.slice(start).match(/^std::(?:\w+::)*[a-zA-Z_]\w*/)?.[0];
    return path ? start + path.lastIndexOf("::") + 2 : ch;
  }
  let latestQuery = 0;
  async function languageQuery(method, pos, extra = {}) {
    const id = ++latestQuery,
      doc = editor.getDoc();
    if (language === "cpp" && (method === "hover" || method === "definition"))
      pos = CM.Pos(pos.line, cppSymbolColumn(doc.getLine(pos.line), pos.ch));
    // The first parse of a large C++ header can take several seconds.
    const timer = setTimeout(() => {
      if (id === latestQuery && doc === editor.getDoc())
        $("toolchain").setAttribute("aria-busy", "true");
    }, 400);
    try {
      if (language === "rs")
        return await rustLanguage(method, sourceDoc.getValue(), {
          line: pos.line,
          character: pos.ch,
        });
      saveFile();
      const uri = filePath
        ? "file:///project/" +
          filePath.split("/").map(encodeURIComponent).join("/")
        : library?.uri;
      return await playground.lsp({
        ...buildOptions(),
        method,
        source: sourceDoc.getValue(),
        uri,
        ...extra,
        snippets: method === "completion" && completionOptions().snippets,
        position: { line: pos.line, character: pos.ch },
      });
    } finally {
      clearTimeout(timer);
      if (id === latestQuery) $("toolchain").removeAttribute("aria-busy");
    }
  }
  // ZLS and Clang emit numbered tab stops, optional defaults and escaped
  // literals. Keep positions in the same UTF-16 units as CodeMirror.
  function parseSnippet(source, indent) {
    const fields = new Map();
    let text = "",
      last = 0;
    source = source.replaceAll("\n", "\n" + indent);
    for (const match of source.matchAll(
      /\\([\\$}])|\$(?:(\d+)|\{(\d+)(?::((?:\\.|[^\\}])*))?\})/g,
    )) {
      text += source.slice(last, match.index);
      last = match.index + match[0].length;
      if (match[1]) {
        text += match[1];
        continue;
      }
      const id = Number(match[2] ?? match[3]);
      const start = text.length;
      const field = fields.get(id) ?? [];
      text += field.length
        ? text.slice(...field[0])
        : (match[4] ?? "").replace(/\\([\\$}])/g, "$1");
      field.push([start, text.length]);
      fields.set(id, field);
    }
    text += source.slice(last);
    const end = fields.get(0) ?? [[text.length, text.length]];
    fields.delete(0);
    const stops = Array.from(fields.keys())
      .sort((a, b) => a - b)
      .map((id) => fields.get(id));
    stops.push(end);
    const lines = text.split("\n");
    const middle = lines.some((line) => line.trim() === "} else {")
      ? " … } else { … "
      : " … ";
    const preview =
      lines.length === 1 ? text : lines[0] + middle + lines.at(-1).trim();
    return { text, stops, preview };
  }

  let activeSnippet;
  function finishSnippet() {
    if (!activeSnippet) return;
    const { fields } = activeSnippet;
    activeSnippet = null;
    for (const group of fields) for (const mark of group) mark.clear();
    if (touchEditor) updateTouchTools();
  }
  function moveField(step) {
    if (!activeSnippet) return false;
    const { fields, index } = activeSnippet;
    const next = Math.max(0, index + step);
    const ranges = fields[next].map((mark) => mark.find());
    if (ranges.some((r) => !r)) {
      finishSnippet();
      return false;
    }
    activeSnippet.index = next;
    const { from } = ranges[0];
    activeSnippet.body = !editor.getLine(from.line).slice(0, from.ch).trim();
    // Repeated tab stops (such as i in a counted loop) edit together.
    editor.setSelections(
      ranges.map(({ from, to }) => ({ anchor: from, head: to })),
      0,
    );
    if (next === fields.length - 1) finishSnippet();
    else if (touchEditor) updateTouchTools();
    return true;
  }
  function insertSnippet(cm, { text, stops }, from, to) {
    finishSnippet();
    const base = cm.indexFromPos(from);
    cm.replaceRange(text, from, to, "complete");
    const pos = (i) => cm.posFromIndex(base + i);
    const fields = stops.map((group, i) =>
      group.map(([a, b]) =>
        cm.markText(pos(a), pos(b), {
          inclusiveLeft: true,
          inclusiveRight: true,
          clearWhenEmpty: false,
          className: "snippetField",
          attributes: touchEditor ? { "data-field": i } : undefined,
        }),
      ),
    );
    activeSnippet = { fields, index: 0 };
    moveField(0);
  }

  // A Tab preview is a decoration. It never writes an include, changes the
  // draft sent to the compiler or adds an undo step.
  function completionMenu(cm, data) {
    if (touchEditor)
      CM.on(data, "shown", () => {
        signaturePopup.hidden = true;
        placePopup(touchHints, cm.getCursor());
      });
    if (!completionOptions().cycle) return data;
    let active,
      mark,
      cycling = false;
    const clear = () => {
      mark?.clear();
      mark = null;
    };
    function preview() {
      clear();
      const from = active.from ?? data.from,
        to = active.to ?? data.to;
      const text = active.preview ?? active.text ?? active;
      const typed = cm.getRange(from, to);
      if (text.startsWith(typed)) {
        const widget = el(
          "span",
          text.slice(typed.length),
          "completionPreview",
        );
        if (widget.textContent)
          mark = cm.setBookmark(to, { widget, insertLeft: true });
      } else {
        mark = cm.markText(from, to, {
          replacedWith: el("span", text, "completionPreview"),
        });
      }
    }
    CM.on(data, "select", (entry) => {
      active = entry;
      if (cycling) preview();
    });
    for (const event of ["close", "update", "pick"]) CM.on(data, event, clear);
    data.cycle = (menu, step) => {
      if (cycling) return menu.moveFocus(step);
      if (step < 0) menu.moveFocus(step);
      cycling = true;
      preview();
    };
    return data;
  }

  let completion;
  async function hints(cm) {
    if (library || cm.getOption("readOnly")) return;
    if (!canQuery() || compilerTask || loadFailed)
      return completionMenu(cm, localHints(cm));
    const doc = cm.getDoc(),
      version = revision,
      to = cm.getCursor();
    const typed = cm
      .getLine(to.line)
      .slice(0, to.ch)
      .match(/[\p{ID_Continue}$]*$/u)[0];
    const prefix = typed.toLowerCase(),
      from = CM.Pos(to.line, to.ch - typed.length);
    const current = () =>
      doc === cm.getDoc() &&
      version === revision &&
      CM.cmpPos(to, cm.getCursor()) === 0;
    // Avoid queuing a full Clang parse for every keystroke during a cold load.
    if (language !== "zig" && completion) {
      await completion.catch(() => {});
      if (!current()) return;
    }
    const task = (completion = languageQuery("completion", to));
    try {
      const items = await task;
      if (!current()) return;
      const seen = new Set(),
        indent = cm.getLine(to.line).match(/^\s*/)[0];
      const inText = /string|comment/.test(cm.getTokenTypeAt(to));
      const matches = items
        .filter((item) => {
          if (!(item.filterText || item.label).toLowerCase().startsWith(prefix))
            return false;
          if (item.insertTextFormat !== 2) return true;
          if (inText) return false;
          const text = item.textEdit?.newText ?? item.insertText;
          if (seen.has(text)) return false;
          seen.add(text);
          return true;
        })
        .sort(
          (a, b) =>
            Number(b.label === typed) - Number(a.label === typed) ||
            (a.sortText || a.label).localeCompare(b.sortText || b.label),
        );
      const large = matches.length > 150;
      let menu;
      const list = matches.map((item) => {
        const edit = item.textEdit;
        const range = edit?.replace ?? edit?.range;
        const include = language !== "zig" && item.additionalTextEdits?.[0];
        const text = edit?.newText ?? item.insertText ?? item.label;
        const snippet =
          item.insertTextFormat === 2 ? parseSnippet(text, indent) : null;
        return {
          text: snippet?.text ?? text,
          preview: snippet?.preview,
          from: range ? cmPosition(range.start) : from,
          to: range ? cmPosition(range.end) : to,
          displayText: item.label,
          className: snippet ? "languageHint snippetHint" : "languageHint",
          // CodeMirror groups the pick into a single undo step. Apply the
          // later edit first so the include cannot shift the token's range.
          hint: snippet
            ? (cm, data, entry) => {
                if (current()) insertSnippet(cm, snippet, entry.from, entry.to);
              }
            : include
              ? (cm, data, entry) => {
                  if (!current()) return;
                  cm.replaceRange(entry.text, entry.from, entry.to, "complete");
                  cm.replaceRange(
                    include.newText,
                    cmPosition(include.range.start),
                    cmPosition(include.range.end),
                    "complete",
                  );
                }
              : undefined,
          render(node) {
            if (!large) return this.draw(node);
            if (!menu) {
              menu = node.parentElement;
              menu.classList.add("largeMenu");
            }
            node.textContent = item.label;
          },
          draw(node) {
            node.replaceChildren(el("span", snippet?.preview ?? item.label));
            if (include)
              node.append(
                el("span", "+ " + include.newText.trim(), "includeHint"),
              );
            if (snippet) node.append(el("small", "Snippet"));
            else if (item.detail) node.append(el("small", item.detail));
            if (item.documentation?.value)
              node.title =
                language === "zig"
                  ? zigSummary(item.documentation.value)
                  : item.documentation.value;
            else if (snippet) node.title = snippet.text;
          },
        };
      });
      const result = { from, to, list };
      // Completion can finish after the enclosing call's parameter help.
      CM.on(result, "shown", () => {
        if (menu) showHintDetails(menu, list);
        positionSignature();
      });
      return completionMenu(cm, result);
    } catch {
      if (current()) return completionMenu(cm, localHints(cm));
    } finally {
      if (completion === task) completion = null;
    }
  }
  // The overview handles vertical scrolling. Keep CodeMirror's horizontal bar.
  CM.scrollbarModel.overview = class extends CM.scrollbarModel.native {
    update(measure) {
      return super.update({ ...measure, scrollHeight: 0 });
    }
  };
  const touchEditor =
    matchMedia("(pointer:coarse)").matches ||
    CM.defaults.inputStyle === "contenteditable";
  const touchHints = $("touchHints");
  document.documentElement.classList.toggle("touchEditor", touchEditor);
  const editor = CM($("editor"), {
    // CodeMirror's mobile contenteditable input blurs and refocuses to end
    // composition. Keep one stable input while bracket bindings move the caret.
    inputStyle: "textarea",
    scrollbarStyle: "overview",
    theme: "workbench",
    lineNumbers: true,
    indentUnit: 4,
    tabSize: 4,
    matchBrackets: true,
    selectionsMayTouch: true,
    gutters: ["debugGutter", "CodeMirror-linenumbers", "CodeMirror-foldgutter"],
    foldGutter: { foldOnChangeTimeSpan: 180 },
    foldOptions: {
      widget: "…",
      rangeFinder: (cm, pos) =>
        cm.getMode().name === "source" && CM.fold.brace(cm, pos),
    },
    autoCloseBrackets: true,
    styleActiveLine: true,
    dragDrop: false,
    screenReaderLabel: "Source code",
    hintOptions: {
      hint: hints,
      completeSingle: false,
      container: touchEditor ? touchHints : null,
      moveOnOverlap: !touchEditor,
      paddingForScrollbar: !touchEditor,
      updateOnCursorActivity: !touchEditor,
      extraKeys: {
        Tab: (cm, menu) =>
          menu.data.cycle ? menu.data.cycle(menu, 1) : menu.pick(),
        "Shift-Tab": (cm, menu) =>
          menu.data.cycle ? menu.data.cycle(menu, -1) : CM.Pass,
      },
    },
    extraKeys: {
      // Prevent built-in fallbacks from resurrecting an unassigned command.
      "Ctrl-F": false,
      "Cmd-F": false,
      "Ctrl-G": false,
      "Cmd-G": false,
      "Shift-Ctrl-G": false,
      "Shift-Cmd-G": false,
      "Ctrl-D": false,
      "Cmd-D": false,
      "Ctrl-S": false,
      "Cmd-S": false,
      "Shift-Ctrl-F": false,
      "Shift-Cmd-F": false,
      "Shift-Ctrl-R": false,
      "Ctrl-Enter": false,
      "Cmd-Enter": false,
      F3: false,
      "Shift-F3": false,
      Tab: (cm) => {
        if (moveField(1)) return;
        if (cm.somethingSelected()) cm.indentSelection("add");
        else cm.execCommand("insertSoftTab");
      },
      "Shift-Tab": (cm) => {
        if (!moveField(-1)) cm.execCommand("indentLess");
      },
    },
  });
  editor.getInputField().id = "editorInput";
  if (touchEditor) {
    const field = editor.getInputField();
    const pairing = () =>
      editor.getOption("autoCloseBrackets") && !editor.getOption("readOnly");
    // Soft keyboards can send beforeinput without a usable keydown/keypress.
    // Reuse the editor's pair, skip, delete and indent bindings. Leave IME
    // replacements, paste and unhandled characters to the native textarea.
    field.addEventListener("beforeinput", (event) => {
      if (!event.cancelable || event.isComposing || !pairing()) return;
      const key = {
        target: event.target,
        preventDefault: () => event.preventDefault(),
      };
      if (
        event.inputType === "insertText" &&
        /^[()[\]{}'"]$/.test(event.data)
      ) {
        editor.triggerOnKeyPress({
          ...key,
          type: "keypress",
          charCode: event.data.charCodeAt(0),
        });
      } else if (event.inputType === "deleteContentBackward") {
        editor.triggerOnKeyDown({ ...key, type: "keydown", keyCode: 8 });
      } else if (
        event.inputType === "insertLineBreak" ||
        event.inputType === "insertParagraph"
      ) {
        editor.closeHint();
        editor.triggerOnKeyDown({ ...key, type: "keydown", keyCode: 13 });
      }
    });
    // Firefox can deliver even a single bracket as non-cancelable composition
    // text. Only pair a committed insertion at the original caret. Never
    // rewrite a word being composed, a replacement or a selection.
    let start;
    field.addEventListener("compositionstart", () => {
      start =
        editor.somethingSelected() || editor.listSelections().length !== 1
          ? null
          : editor.getCursor();
    });
    field.addEventListener("compositionend", ({ data }) => {
      const from = start,
        pos = editor.getCursor();
      start = null;
      if (
        !from ||
        !pairing() ||
        !editor.hasFocus() ||
        data?.length !== 1 ||
        from.line !== pos.line ||
        from.ch + 1 !== pos.ch ||
        editor.getRange(from, pos) !== data
      )
        return;
      const next = editor.getLine(pos.line).charAt(pos.ch);
      const close = { "(": ")", "[": "]", "{": "}" }[data];
      if (")]}'\"".includes(data) && data === next) {
        editor.replaceRange("", pos, CM.Pos(pos.line, pos.ch + 1), "*compose");
      } else if (close && (!next || /[\s)\]}'":;>]/.test(next))) {
        editor.operation(() => {
          editor.replaceRange(close, pos, pos, "*compose");
          editor.setCursor(pos);
        });
      }
    });
  }
  editor.on("swapDoc", finishSnippet);
  editor.on("changes", (cm, changes) => {
    if (
      activeSnippet &&
      changes.some((c) => ["undo", "redo", "setValue"].includes(c.origin))
    )
      finishSnippet();
  });
  editor.on("cursorActivity", (cm) => {
    if (!activeSnippet) return;
    const marks = activeSnippet.fields[activeSnippet.index];
    const selections = cm.listSelections();
    if (
      selections.length !== marks.length ||
      selections.some((selection, i) => {
        const range = marks[i].find();
        return (
          !range ||
          CM.cmpPos(selection.from(), range.from) < 0 ||
          CM.cmpPos(selection.to(), range.to) > 0
        );
      })
    )
      finishSnippet();
  });

  const baseKeys = editor.getOption("extraKeys");
  const settings = $("settingsForm").elements;
  let vimEnabled = false;
  function updateBrackets() {
    // The bracket addon would consume Normal-mode motions such as { and }.
    const typing = !vimEnabled || editor.getOption("keyMap") === "vim-insert";
    editor.setOption(
      "autoCloseBrackets",
      typing && editor.getMode().name !== "null",
    );
  }
  editor.on("vim-mode-change", ({ mode, subMode }) => {
    const badge = $("vimMode");
    badge.dataset.mode = mode;
    badge.textContent =
      subMode === "linewise"
        ? "VISUAL LINE"
        : subMode === "blockwise"
          ? "VISUAL BLOCK"
          : mode.toUpperCase();
    if (mode !== "insert") {
      editor.closeHint();
      finishSnippet();
    }
    updateBrackets();
    updateVimHint();
  });
  function normalMode() {
    if (vimEnabled) CM.Vim.handleKey(editor, "<Esc>");
  }
  // CodeMirror has no yank event. At the register write the operator still
  // has its exact selection, including separate ranges for a Visual block.
  function setupYankHighlight() {
    const registers = CM.Vim.getRegisterController(),
      push = registers.pushText;
    let marks = [],
      timer;
    function clear() {
      if (!marks.length) return;
      clearTimeout(timer);
      editor.operation(() => {
        for (const mark of marks) mark.clear();
      });
      marks = [];
    }
    registers.pushText = function (name, action, ...args) {
      const result = push.call(this, name, action, ...args);
      if (action !== "yank" || !vimEnabled) return result;
      clear();
      for (const range of editor.listSelections()) {
        let from = range.from(),
          to = range.to();
        // :yank copies a line without selecting it first.
        if (range.empty()) {
          from = CM.Pos(from.line, 0);
          to = CM.Pos(from.line, editor.getLine(from.line).length);
        }
        if (CM.cmpPos(from, to) < 0)
          marks.push(editor.markText(from, to, { className: "yankHighlight" }));
      }
      timer = setTimeout(clear, 180);
      return result;
    };
    editor.on("change", clear);
    editor.on("swapDoc", clear);
  }
  setupYankHighlight();
  function setBindings(vim) {
    if (vim === vimEnabled) return;
    finishSnippet();
    editor.closeHint();
    normalMode();
    lessonApp.vim = vimEnabled = vim;
    // The completion widget installs these only for the lifetime of its list.
    const keys = editor.getOption("hintOptions").extraKeys;
    if (vim) {
      keys["Ctrl-N"] = "Down";
      keys["Ctrl-P"] = "Up";
    } else {
      delete keys["Ctrl-N"];
      delete keys["Ctrl-P"];
    }
    editor.setOption("keyMap", vim ? "vim" : "default");
    $("vimMode").hidden = !vim;
    updateBrackets();
    library?.web?.selection(false);
  }
  // Playground actions have one entry for the keyboard, command palette and guide.
  // A missing Vim default follows Standard unless the user opts out. An explicit
  // Vim list always takes precedence, including an empty list for native keys.
  const actions = [];
  const actionById = new Map();
  const modesForKeys = ["standard", "vim"];
  const modeName = (mode) => (mode === "vim" ? "Vim" : "Standard");
  const keyList = (keys) => (keys ? keys.split("|") : []);
  function command(
    group,
    id,
    label,
    invoke,
    standard = "",
    vim,
    scope = "global",
    unavailable = () => "",
    note = "",
  ) {
    const action = {
      group,
      id,
      label,
      invoke,
      standard: keyList(standard),
      vim: vim === undefined ? null : keyList(vim),
      scope,
      unavailable,
      note,
    };
    actions.push(action);
    actionById.set(id, action);
  }
  const click = (id) => () => $(id).click();
  const idle = () => (busy ? "Stop the current run first" : "");
  const writable = () =>
    editor.getOption("readOnly") ? "Read-only document" : "";
  const assistance = () =>
    !canQuery()
      ? "Open the main source"
      : loadFailed
        ? "Compiler unavailable"
        : "";
  const hasOverloads = () =>
    !signatureView || overloads.hidden
      ? "Show a call with multiple overloads"
      : "";
  const project = "Build and run",
    code = "Code assistance",
    edit = "Editing",
    nav = "Navigation",
    filesGroup = "Files",
    issues = "Problems",
    docs = "Documentation",
    view = "Panels and focus",
    app = "Playground";
  command(
    project,
    "run",
    "Run",
    run,
    "Ctrl+Enter",
    undefined,
    "global",
    () => idle() || (runButton.disabled ? "Compiler loading" : ""),
  );
  command(
    project,
    "debug",
    "Start debugger or toggle inspector",
    toggleDebug,
    "Ctrl+Alt+Enter",
    undefined,
    "global",
    () =>
      language === "rs"
        ? "Available for C, C++ and Zig"
        : !interactive
          ? "Requires a threaded build"
          : !debugging && (busy || runButton.disabled)
            ? "Compiler busy"
            : "",
  );
  command(
    project,
    "debugBreakpoint",
    "Toggle breakpoint",
    () => toggleBreakpoint(editor.getCursor().line),
    "F9",
    undefined,
    "editor",
    () => (activeDebugPath() ? "" : "Open a source file"),
  );
  command(project, "debugClear", "Clear breakpoints", clearBreakpoints);
  command(
    project,
    "debugClearData",
    "Clear data breakpoints",
    () => setWriteBreakpoints([]),
    "",
    undefined,
    "global",
    () =>
      debugging && debugState?.dataBreakpoints?.length
        ? ""
        : "No data breakpoints",
  );
  command(
    project,
    "debugConsole",
    "Hide debugger panel",
    () => showDebugger(false),
    "",
    undefined,
    "global",
    () => (debugging ? "" : "Start debugging first"),
  );
  command(
    project,
    "debugExpand",
    "Toggle expanded debugger",
    toggleDebugSize,
    "",
    undefined,
    "global",
    () => ($("debugPane").hidden ? "Show the debugger first" : ""),
  );
  command(
    project,
    "debugMap",
    "Show pointer and allocation map",
    () => {
      showDebugger(true);
      debugView("debugMap");
      $("mapCanvas").focus({ preventScroll: true });
    },
    "",
    undefined,
    "global",
    () => (debugState?.map ? "" : "Pause a runtime thread first"),
  );
  command(
    project,
    "debugRestartEdited",
    "Restart Debug with edited source",
    restartEditedSource,
    "",
    undefined,
    "global",
    () => (debugStale && !restartEdited ? "" : "Edit the running source first"),
  );
  $("restartEdited").onclick = restartEditedSource;
  command(
    project,
    "debugRunTo",
    "Run to cursor",
    () => runToLine(editor.getCursor().line),
    "Alt+F9",
    undefined,
    "editor",
    runToUnavailable,
    "Continue this thread to the cursor or the first intervening stop.",
  );
  const debugActions = [
    ["debugContinue", "Continue selected thread", "continue", "Ctrl+F10"],
    ["debugOver", "Next (step over)", "stepOver", "F10"],
    ["debugIn", "Step in", "stepIn", "F7"],
    ["debugOut", "Step out", "stepOut", "Shift+F7"],
    ["debugPause", "Pause selected thread", "pause", ""],
    ["debugAll", "Continue all threads", "continueAll", ""],
  ];
  for (const [id, label, action, key] of debugActions) {
    command(
      project,
      id,
      label,
      () =>
        debugAction(
          action,
          action === "stepIn" ? cursorStepColumn() : undefined,
        ),
      key,
      undefined,
      "global",
      () => debugUnavailable(action),
      action === "stepIn"
        ? "Enter the underlined call at the cursor, or the next call."
        : "",
    );
    $(id).onclick = () => debugAction(action);
  }
  for (const [id, label, offset] of [
    ["debugCaller", "View caller", 1],
    ["debugCallee", "View callee", -1],
  ]) {
    command(
      project,
      id,
      label,
      () => viewDebugFrame(debugState.frame + offset),
      "",
      undefined,
      "global",
      () =>
        debugStale
          ? "Restart Debug after editing"
          : debugging && debugState?.frames?.[debugState.frame + offset]
            ? ""
            : "No adjacent stack frame",
    );
  }
  for (const [id, label] of [
    ["debugReplay", "Replay Zig comptime"],
    ["traceBack", "Previous comptime snapshot"],
    ["traceNext", "Next comptime snapshot"],
    ["traceRuntime", "Return to runtime"],
  ]) {
    command(project, id, label, click(id), "", undefined, "global", () => {
      if (!debugging || !debugState?.trace) return "No recorded snapshots";
      if (debugStale && id !== "traceRuntime")
        return "Restart Debug after editing";
      if (id === "traceRuntime" && debugState.trace.only)
        return "No runtime entry point";
      if (id === "debugReplay")
        return $(id).hidden ? "Pause a runtime thread first" : "";
      if (debugState.trace.index < 0) return "Open the comptime trace first";
      return $(id).disabled ? "End of the trace" : "";
    });
  }
  command(
    project,
    "check",
    "Check",
    () => checkSource(true),
    "Ctrl+Shift+Enter",
    undefined,
    "global",
    () => idle() || (loadFailed ? "Compiler unavailable" : ""),
  );
  command(
    project,
    "stop",
    "Stop or interrupt",
    () => (busy ? stopProgram() : cancelCheck()),
    "Alt+Enter",
    undefined,
    "global",
    () => (busy || checkTask ? "" : "Nothing running"),
    "Press again to force kill after interrupt",
  );
  command(
    project,
    "kill",
    "Force kill",
    () => (executing ? sendSignal("SIGKILL") : stopProgram()),
    "",
    undefined,
    "global",
    () => (busy ? "" : "Nothing running"),
  );
  command(
    project,
    "signals",
    "Send a signal",
    () => pick("signals"),
    "",
    undefined,
    "global",
    () => (executing && interactive ? "" : "Needs a threaded run"),
  );
  command(
    code,
    "complete",
    "Autocomplete",
    () => editor.execCommand("autocomplete"),
    "Ctrl+Space",
    "Ctrl+Space",
    "typing",
    () =>
      writable() ||
      assistance() ||
      (vimEnabled && editor.getOption("keyMap") !== "vim-insert"
        ? "Enter Insert mode"
        : ""),
    "Suggest names and code snippets",
  );
  command(
    code,
    "hover",
    "Show symbol information",
    () => keyboardHover(editor.getCursor()),
    "Ctrl+I",
    "K|gh",
    "editor",
    assistance,
  );
  command(
    code,
    "definition",
    "Go to definition",
    () => definitionAt(editor.getCursor()),
    "F12",
    "gd|F12",
    "editor",
    assistance,
  );
  const projectAssistance = () =>
    language === "rs"
      ? "Available for C, C++ and Zig"
      : library
        ? "Open a project source file"
        : assistance();
  command(
    code,
    "typeDefinition",
    "Go to type definition",
    () => definitionAt(editor.getCursor(), null, "typeDefinition"),
    "Alt+F12",
    "grt|Leader t|Alt+F12",
    "editor",
    projectAssistance,
  );
  command(
    code,
    "references",
    "Find references",
    () => pick("references"),
    "Shift+F12",
    "grr|Leader lr|Shift+F12",
    "editor",
    projectAssistance,
  );
  command(
    code,
    "symbols",
    "Go to symbol",
    () => pick("symbols"),
    "Alt+O",
    "Leader s|Alt+O",
    "editor",
    projectAssistance,
  );
  command(
    code,
    "renameSymbol",
    "Rename symbol",
    renameSymbol,
    "F2",
    "grn|Leader rn|F2",
    "editor",
    () =>
      idle() ||
      writable() ||
      projectAssistance() ||
      (language !== "zig" && filePath ? "Open the main source" : ""),
    "Preview changes in the current file",
  );
  command(
    code,
    "signature",
    "Show parameter hints",
    () => {
      if (touchEditor) editor.closeHint();
      scheduleSignature(true);
    },
    "Ctrl+Shift+Space",
    undefined,
    "editor",
    () => writable() || assistance(),
    "Reopen parameter hints with documentation. Esc dismisses hints for the current call.",
  );
  command(
    code,
    "toggleInlays",
    "Toggle inlay hints",
    toggleInlays,
    "Alt+I",
    "Leader i|Alt+I",
    "global",
    undefined,
    "Show or hide all inlay hints without changing individual settings",
  );
  command(
    code,
    "formatSource",
    "Format source",
    formatSource,
    "Alt+Shift+F",
    "Leader =|Alt+Shift+F",
    "editor",
    () =>
      editor.getDoc() !== sourceDoc
        ? "Open the main source"
        : idle() || assistance(),
    "Also formats before Run and manual Check",
  );
  command(
    code,
    "prevOverload",
    "Previous overload",
    () => cycleOverload(-1),
    "Alt+Up",
    undefined,
    "overload",
    hasOverloads,
  );
  command(
    code,
    "nextOverload",
    "Next overload",
    () => cycleOverload(1),
    "Alt+Down",
    undefined,
    "overload",
    hasOverloads,
  );
  command(
    nav,
    "back",
    "Go back",
    () => navigate(-1),
    "Alt+Left",
    undefined,
    "editor",
    () => (canNavigate(-1) ? "" : "No earlier location"),
  );
  command(
    nav,
    "forward",
    "Go forward",
    () => navigate(1),
    "Alt+Right",
    undefined,
    "editor",
    () => (canNavigate(1) ? "" : "No later location"),
  );
  command(
    nav,
    "line",
    "Go to line",
    () => pick("line"),
    "Ctrl+G",
    "Leader g",
    "editor",
    undefined,
    "Enter line or line:column",
  );
  command(
    nav,
    "find",
    "Find and replace",
    toggleFind,
    "Ctrl+F",
    "Ctrl+Shift+F",
  );
  for (const [prev, word] of [
    [false, "Next"],
    [true, "Previous"],
  ]) {
    const side = prev ? "prev" : "next",
      bracket = prev ? "[" : "]",
      shift = prev ? "Shift+" : "";
    command(
      nav,
      side + "Match",
      word + " match",
      () => (findPanel.hidden ? openFind() : findOne(prev)),
      shift + "F3",
      undefined,
      "find",
    );
    for (const errors of [false, true]) {
      const what = errors ? "error" : "problem";
      command(
        issues,
        side + (errors ? "Error" : "Problem"),
        word + " " + what,
        () => visitProblem(prev, errors),
        errors ? "" : shift + "F8",
        bracket + (errors ? "e" : "d") + (errors ? "" : "|" + shift + "F8"),
        "editor",
        () =>
          diagnostics.some((d) => !errors || !d.warning)
            ? ""
            : "No " + what + "s",
      );
    }
  }
  command(
    issues,
    "lineIssues",
    "Problems on this line and quick fixes",
    () => pick("lineIssues"),
    "Ctrl+.",
    "gra|Leader ld|Ctrl+.",
    "editor",
    () => (library || binary ? "Open a project source file" : ""),
  );
  command(
    issues,
    "problems",
    "Show all problems",
    () => pick("problems"),
    "Ctrl+Shift+M",
    "Leader lq|Ctrl+Shift+M",
  );
  command(
    docs,
    "manual",
    "Reference under cursor",
    () => manual(),
    "Shift+F1",
    "Leader m|Shift+F1",
    "editor",
  );
  command(
    docs,
    "referenceButton",
    "Search library reference",
    () => openReference(),
    "Ctrl+Shift+K",
    undefined,
    "global",
  );
  // Keep every collection in the shortcut guide, even when the editor is
  // showing a language that uses a different reference package.
  const docShortcuts = {
    docMan: [
      "man",
      "dm",
      "Search Linux man pages",
      "C and C++ · Try read(2) or printf(3)",
    ],
    docCpp: [
      "library",
      "dc",
      "Search C/C++ reference",
      "C and C++ · cppreference for the selected standard",
    ],
    docZig: [
      "std",
      "dz",
      "Search Zig standard library",
      "Zig · Try std.debug.print",
    ],
    docLangref: [
      "langref",
      "dl",
      "Open Zig language reference",
      "Zig · Use / to search the document in Vim",
    ],
  };
  function docUnavailable(collection) {
    if (language === "rs")
      return "Switch to C, C++ or Zig to open this reference.";
    const zig = collection === "std" || collection === "langref";
    if (zig === (language === "zig")) return "";
    return zig
      ? "Switch to Zig to open this reference."
      : "Switch to C or C++ to open this reference.";
  }
  for (const [id, [collection, keys, label, note]] of Object.entries(
    docShortcuts,
  )) {
    command(
      docs,
      id,
      label,
      () => lookupDoc(collection),
      "",
      "Leader " + keys,
      "global",
      () => docUnavailable(collection),
      note,
    );
  }
  const relevantCommand = (a) =>
    !Object.hasOwn(docShortcuts, a.id) || !a.unavailable();
  command(
    docs,
    "refBack",
    "Previous article",
    () => navigate(-1),
    "Alt+Left",
    undefined,
    "reader",
    () => ($("refBack").disabled ? "No earlier article" : ""),
  );
  command(
    docs,
    "refForward",
    "Next article",
    () => navigate(1),
    "Alt+Right",
    undefined,
    "reader",
    () => ($("refForward").disabled ? "No later article" : ""),
  );
  command(
    docs,
    "returnToSource",
    "Return to source",
    returnToSource,
    "Alt+Q",
    "Leader q|Alt+Q",
    "reference",
    () => (library?.page ? "" : "Open a reference page"),
    "Go directly to code. Forward resumes this page.",
  );
  command(
    edit,
    "comment",
    "Toggle comment",
    () => {
      editor.execCommand("toggleComment");
      if (editor.state.vim?.visualMode) normalMode();
    },
    "Ctrl+/",
    "gcc|gc|Leader /|Ctrl+/",
    "editor",
    writable,
  );
  for (const [id, label, keys, vim] of [
    ["toggleFold", "Toggle fold", "Ctrl+Q|Ctrl+Alt+[", "za"],
    ["fold", "Fold block", "", "zc"],
    ["unfold", "Unfold block", "", "zo"],
    ["foldAll", "Fold all", "", "zM"],
    ["unfoldAll", "Unfold all", "", "zR"],
  ])
    command(edit, id, label, () => editor.execCommand(id), keys, vim, "editor");
  command(
    edit,
    "deleteLine",
    "Delete line",
    () => editor.execCommand("deleteLine"),
    "Ctrl+D",
    "",
    "editor",
    writable,
  );
  command(
    edit,
    "duplicate",
    "Duplicate line or selection",
    () => editLines(0),
    "Alt+Shift+Down",
    undefined,
    "editor",
    writable,
  );
  for (const dir of [-1, 1]) {
    const up = dir < 0;
    command(
      edit,
      up ? "moveUp" : "moveDown",
      up ? "Move lines up" : "Move lines down",
      () => editLines(dir),
      up ? "Alt+Up" : "Alt+Down",
      undefined,
      "line",
      writable,
      "Outside overload hints",
    );
  }
  command(
    filesGroup,
    "quick",
    "Quick open",
    () => pick("quick"),
    "Ctrl+P",
    "Leader ff",
  );
  command(
    filesGroup,
    "explorer",
    "Focus file explorer or editor",
    focusTree,
    "Ctrl+Shift+E",
    "Leader e|Ctrl+Shift+E",
  );
  command(
    filesGroup,
    "main",
    "Return to main source",
    () => goToFile(""),
    "",
    "Leader h",
  );
  command(
    filesGroup,
    "prevFile",
    "Previous file",
    () => visitBuffer(-1),
    "Alt+[",
    "[b|Alt+[",
  );
  command(
    filesGroup,
    "nextFile",
    "Next file",
    () => visitBuffer(1),
    "Alt+]",
    "]b|Alt+]",
  );
  command(
    filesGroup,
    "alternate",
    "Alternate file",
    alternateFile,
    "",
    "Ctrl+6|Ctrl+Shift+6",
    "editor",
  );
  command(filesGroup, "save", "Save in workspace", saveCurrentFile, "Ctrl+S");
  command(
    filesGroup,
    "download",
    "Download file",
    () => download(filePath),
    "",
    undefined,
    "global",
    () => (library ? "Read-only header" : ""),
  );
  command(
    filesGroup,
    "addFile",
    "New file",
    click("addFile"),
    "",
    "Leader n",
    "global",
    idle,
  );
  command(
    filesGroup,
    "addFolder",
    "New folder",
    click("addFolder"),
    "",
    undefined,
    "global",
    idle,
  );
  command(filesGroup, "copy", "Copy source", click("copy"));
  command(view, "toggle", "Toggle sidebar", click("toggle"), "", "Leader b");
  command(view, "panels", "Toggle bottom panels", togglePanels, "", "Leader p");
  command(
    view,
    "relativeNumbers",
    "Toggle relative line numbers",
    () => setVimOption("relative", !vimOptions.relative),
    "",
    "",
    "editor",
    () => (vimEnabled ? "" : "Choose Vim editing mode"),
  );
  if (touchEditor)
    command(
      view,
      "codingKeys",
      "Toggle coding keys",
      () => {
        setModeOption("touch", "codingKeys", !modeOptions("touch").codingKeys);
      },
      "",
      undefined,
      "editor",
      writable,
    );
  const panelTargets = [
    ["editor", "Editor"],
    ["programArgs", "Arguments"],
    ["stdin", "Standard input"],
    ["build", "Build"],
    ["output", "Output"],
  ];
  for (const [index, [id, label]] of panelTargets.entries()) {
    command(
      view,
      "focus" + id,
      "Focus " + label,
      () => focusPanel(id),
      "",
      "Leader " + (index + 1),
    );
  }
  command(
    view,
    "clear",
    "Clear active console",
    click("clear"),
    "",
    "Leader c",
  );
  command(view, "copyOutput", "Copy active console", click("copyOutput"));
  command(
    view,
    "eof",
    "Close standard input (EOF)",
    click("eof"),
    "",
    undefined,
    "global",
    () => ($("eof").disabled ? "Input closed" : ""),
  );
  const doubleLeader = "Leader <Leader>";
  command(
    app,
    "commands",
    "Command palette",
    () => pick("commands"),
    "Ctrl+Shift+P",
    doubleLeader + "|Leader :|Ctrl+Shift+P",
  );
  command(
    app,
    "language",
    "Switch language",
    () => pick("language"),
    "",
    undefined,
    "global",
    idle,
  );
  command(
    app,
    "standard",
    "Switch language standard",
    () => pick("standard"),
    "",
    undefined,
    "global",
    () => idle() || (!standards[language] ? "Available in C and C++" : ""),
  );
  command(
    app,
    "example",
    "Choose example",
    () => pick("example"),
    "",
    undefined,
    "global",
    idle,
  );
  command(app, "theme", "Switch theme", click("theme"));
  command(
    app,
    "openSettings",
    "Editor settings and shortcuts",
    click("openSettings"),
  );
  command(app, "info", "About the playground", click("info"));

  function invoke(action) {
    const reason = action.unavailable();
    if (reason) return notify(reason);
    if (
      !["global", "reader"].includes(action.scope) &&
      !editor.hasFocus() &&
      action.scope !== "find"
    )
      editor.focus();
    action.invoke();
  }

  // A read-only lesson doesn't claim a binding. Reserve keys explicitly for all
  // actions or one action scope, independently of how the guide groups them.
  const lessons = [];
  function teach(group, context, rows, mode = "both", reserve = "") {
    for (const [label, keys, note, when] of rows) {
      // An array can include a literal pipe, as in Vim's 42| motion.
      lessons.push({
        group,
        context,
        label,
        keys: Array.isArray(keys) ? keys : keyList(keys),
        note,
        when,
        mode,
        reserve,
        locked: true,
      });
    }
  }
  teach(code, "Editor", [
    [
      "Go to definition with the mouse",
      "Ctrl+Click|Cmd+Click",
      "Use Cmd on macOS.",
    ],
  ]);
  teach(
    "Text editing",
    "Editor",
    [
      ["Copy, cut and paste", "Ctrl+C|Ctrl+X|Ctrl+V"],
      ["Select all", "Ctrl+A"],
      ["Undo", "Ctrl+Z"],
      ["Redo", "Ctrl+Y|Ctrl+Shift+Z"],
      ["Indent or unindent", "Tab|Shift+Tab"],
      ["Move by word", "Ctrl+Left|Ctrl+Right"],
      ["Delete a word", "Ctrl+Backspace|Ctrl+Delete"],
      ["Move to line start or end", "Home|End"],
      ["Move to document start or end", "Ctrl+Home|Ctrl+End"],
      ["Indent less or more", "Ctrl+[|Ctrl+]"],
      ["Undo or redo selection", "Ctrl+U|Ctrl+Shift+U|Alt+U"],
      ["Insert newline and indent", "Enter"],
      ["Toggle overwrite", "Insert"],
      ["Keep a single selection", "Esc"],
      ["Extend selection", "Shift+Left|Shift+Right|Shift+Up|Shift+Down"],
      ["Scroll by page", "PageUp|PageDown"],
    ],
    "standard",
    "all",
  );
  const selectionKeys = [
    [
      "Move one line up or down",
      "Ctrl+Up|Ctrl+Down",
      "On macOS these move to the document boundaries.",
    ],
    ["Select by word", "Ctrl+Shift+Left|Ctrl+Shift+Right"],
    ["Select to line start or end", "Shift+Home|Shift+End"],
    ["Select to document start or end", "Ctrl+Shift+Home|Ctrl+Shift+End"],
    ["Extend selection by a page", "Shift+PageUp|Shift+PageDown"],
    ["Delete previous character", "Backspace|Shift+Backspace"],
    ["Delete next character", "Delete"],
  ];
  teach("Text editing", "Editor", selectionKeys, "standard");
  teach("macOS editing", "Standard or Vim Insert", [
    ["Move to line start or end", "Cmd+Left|Cmd+Right"],
    ["Move to document start or end", "Cmd+Up|Cmd+Down"],
    ["Delete to line start or end", "Cmd+Backspace|Cmd+Delete"],
    [
      "Delete previous or next word",
      "Alt+Backspace|Alt+Delete",
      "Alt is Option on Mac.",
    ],
  ]);
  teach("Context controls", "Suggestions", [
    ["Select suggestion", "Up|Down"],
    ["First or last suggestion", "Home|End"],
    ["Page through suggestions", "PageUp|PageDown"],
    ["Accept suggestion", "Enter|Tab", "", (options) => !options.cycle],
    ["Accept suggestion", "Enter", "", (options) => options.cycle],
    [
      "Preview next or previous suggestion",
      "Tab|Shift+Tab",
      "",
      (options) => options.cycle,
    ],
    ["Dismiss suggestions or hints", "Esc"],
  ]);
  teach("Context controls", "Snippet fields", [
    ["Next or previous field", "Tab|Shift+Tab"],
    ["Finish editing fields", "Esc"],
  ]);
  teach("Context controls", "Find and replace", [
    ["Find next or previous", "Enter|Shift+Enter", "In the Find field."],
    ["Replace current match", "Enter", "In the Replace field."],
    ["Switch fields", "Tab|Shift+Tab"],
    ["Close Find", "Esc"],
  ]);
  teach("Context controls", "Standard input", [
    ["Submit draft during a run", "Enter"],
    ["Add a newline", "Shift+Enter"],
  ]);
  teach(view, "Console and input tabs", [
    [
      "Switch tabs",
      "Left|Right",
      "Build and Output, or Arguments and Standard input.",
    ],
    ["First or last tab", "Home|End"],
  ]);
  teach(view, "Panel divider", [
    [
      "Resize the focused panel",
      "Left|Right|Up|Down",
      "Move the divider by 20 pixels.",
    ],
  ]);
  teach(view, "Code overview · Minimap", [
    ["Scroll by line", "Up|Down"],
    ["Scroll by page", "PageUp|PageDown"],
    ["Scroll to top or bottom", "Home|End"],
  ]);
  teach(view, "Workspace", [
    [
      "Dismiss the sidebar or restore bottom panels",
      "Esc",
      "Outside the Vim editor. Closes an open overlay first.",
    ],
  ]);
  teach("Context controls", "Language and standard menus", [
    ["Open menu or move through options", "Up|Down"],
    ["First or last option", "Home|End"],
    ["Select option", "Enter"],
    ["Close menu", "Esc|Tab"],
  ]);
  teach("Context controls", "Signal menu", [
    ["Previous or next signal", "Up|Down"],
    ["Close menu", "Esc"],
  ]);
  teach("Context controls", "Debugger", [
    ["Restore split view", "Esc"],
    ["Jump to array index", "Enter", "In an index field."],
  ]);
  teach("Context controls", "Debugger memory", [
    ["Move by one byte or one row", "Left|Right|Up|Down"],
    ["Extend byte selection", "Shift+Left|Shift+Right|Shift+Up|Shift+Down"],
  ]);
  teach("Context controls", "Debugger map", [
    ["Pan the map", "Left|Right|Up|Down"],
    ["Pan three times faster", "Shift+Left|Shift+Right|Shift+Up|Shift+Down"],
    ["Zoom in", "+|="],
    ["Zoom out", "-"],
    ["Fit all objects", "0"],
    ["Previous map view", "Backspace"],
    ["Follow pointer or focus selection", "Enter"],
  ]);
  teach(docs, "Library reader", [
    ["Move through symbols", "Up|Down"],
    ["Read selected symbol", "Enter"],
    ["Return to the document", "Esc"],
    [
      "Follow the link under the cursor",
      "Enter",
      "Formatted documentation pages",
    ],
    ["Focus the alphabet at the top of an index", "Tab"],
    ["Jump to the focused letter", "Enter"],
  ]);
  teach(
    docs,
    "Formatted documentation",
    [
      ["Scroll up or down", "Up|Down"],
      ["Page forward or back", "Space|Shift+Space|PageDown|PageUp"],
      ["Scroll to top or bottom", "Home|End"],
    ],
    "standard",
  );
  teach("Context controls", "Command palette and Quick open", [
    ["Move through results", "Up|Down"],
    ["Choose result", "Enter"],
    ["Dismiss", "Esc"],
  ]);
  teach("Context controls", "Problems", [
    ["Move through diagnostics", "Up|Down"],
    ["Go to diagnostic", "Enter"],
    ["Close list", "Esc"],
  ]);
  teach(
    "File explorer",
    "Files",
    [
      ["Previous or next item", "Up|Down"],
      ["Collapse or expand folder", "Left|Right"],
      ["First or last item", "Home|End"],
      ["Open file or toggle folder", "Enter"],
      ["Return to editor", "Esc"],
      ["Rename file or folder", "F2"],
      ["Open file actions", "Shift+F10"],
    ],
    "both",
    "global",
  );
  teach(
    "File explorer",
    "Files",
    [
      ["Move through files", "j|k"],
      ["Collapse or expand folder", "h|l"],
      ["First or last item", "gg|G"],
      ["Return to editor", "q"],
    ],
    "vim",
  );
  teach(
    docs,
    "Reference tab · Normal",
    [
      [
        "Previous or next article",
        "Ctrl+O|Ctrl+I",
        "Includes jumps between code and documentation",
      ],
      [
        "Close documentation tab",
        "q",
        "Clears article history. Return to source keeps it.",
      ],
    ],
    "vim",
  );
  teach(
    docs,
    "Vim command line · Ex",
    [
      [
        "Look up the symbol under the cursor",
        ":Man|:man",
        "Prefers a Unix manual in C and C++. In Zig, follows symbols and keywords.",
      ],
      [
        "Open a Unix man page",
        ":Man printf|:Man 2 read",
        "C and C++ · The optional section goes before the name.",
      ],
      [
        "Look up a C or C++ symbol",
        ":Cpp|:cpp|:Cpp printf|:Cpp std::vector",
        "Omit the name to search cppreference.",
      ],
      [
        "Look up a Zig declaration or keyword",
        ":Zig|:zig|:Zig std.debug.print|:Zig defer",
        "Omit the name to search Zig std.",
      ],
      [
        "Library lookup with :Man or :man",
        ":Man std::vector|:Man std.debug.print",
        "Use std:: in C++ and std. in Zig.",
      ],
    ],
    "vim",
  );
  teach(
    "Context controls",
    "Leader hints",
    [
      ["Scroll shortcuts", "PageUp|PageDown"],
      ["Cancel pending sequence", "Esc"],
    ],
    "vim",
  );
  teach(
    "Context controls",
    "Command palette, Quick open, Problems, suggestions and documentation search",
    [
      [
        "Next or previous result",
        "Ctrl+N|Ctrl+P",
        "Use the arrow keys if the browser reserves these shortcuts.",
      ],
    ],
    "vim",
  );
  teach(
    "Vim basics",
    "Normal",
    [
      ["Insert before or after cursor", "i|a"],
      ["Insert at start or end of line", "I|A"],
      ["Open line below or above", "o|O"],
      ["Enter Visual, line or block mode", "v|V|Ctrl+V|Ctrl+Q"],
      ["Reselect last selection", "gv"],
      ["Replace character or enter Replace mode", "r|R"],
      ["Return to Normal", "Esc|Ctrl+[|Ctrl+C", "Insert or Visual"],
      ["Undo or redo", "u|Ctrl+R"],
      ["Repeat last change", "."],
      ["Increment or decrement number", "Ctrl+A|Ctrl+X"],
    ],
    "vim",
    "all",
  );
  teach(
    "Vim basics",
    "Normal",
    [
      ["Substitute character or line", "s|S", "Delete and enter Insert mode."],
      ["Resume inserting at the last insertion point", "gi"],
      ["Insert at column zero", "gI"],
      ["Enter Insert mode", "Insert"],
      ["Delete character under cursor", "Delete"],
    ],
    "vim",
  );
  teach(
    "Vim motions",
    "Normal and Visual",
    [
      ["Left, down, up, right", "h|j|k|l"],
      ["Previous or next line", "Ctrl+P|Ctrl+N"],
      ["Move by screen line", "gj|gk"],
      ["Next word, previous word, word end", "w|b|e"],
      ["Move by whitespace-separated words", "W|B|E"],
      ["Line start, first nonblank, end", "0|^|$"],
      ["First or last line", "gg|G"],
      ["Go to line 42", "42G|:42"],
      ["Start, middle or bottom of screen", "H|M|L"],
      ["Page forward or back", "Ctrl+F|Ctrl+B"],
      ["Half page down or up", "Ctrl+D|Ctrl+U"],
      ["Scroll down or up one line", "Ctrl+E|Ctrl+Y"],
      ["Center, top or bottom of screen", "zz|zt|zb"],
      ["Previous or next paragraph", "{|}"],
      ["Matching bracket", "%"],
      ["Find character forward or backward", "f|F", "Follow with a character"],
      ["Move until a character", "t|T", "Follow with a character"],
      [
        "Repeat or reverse character search",
        ";|,",
        "Comma is overridden when used as Leader",
      ],
      ["Move right", "Space", "Overridden when used as Leader"],
    ],
    "vim",
    "all",
  );
  teach(
    "Vim motions",
    "Normal",
    [
      [
        "Jump back",
        "Ctrl+O|Shift+Tab",
        "Includes definitions and reference pages.",
      ],
      [
        "Jump forward",
        "Ctrl+I|Tab",
        "At the top of a library index, Tab focuses its alphabet.",
      ],
    ],
    "vim",
    "all",
  );
  teach(
    "Vim motions",
    "Normal and Visual",
    [
      [
        "End of previous word or WORD",
        "ge|gE",
        "A WORD is separated by whitespace.",
      ],
      ["Previous or next sentence", "(|)"],
      ["First nonblank on next, previous or current line", "+|-|_"],
      [
        "Start or end of display line",
        "g0|g^|g$",
        "In this editor g^ and g0 both go to the display line start.",
      ],
      [
        "Go to column 42",
        ["42|"],
        "Type a column number followed by a vertical bar.",
      ],
      ["Move by screen line", "g Up|g Down"],
      ["Move to line start or end", "Home|End"],
      ["Page up or down", "PageUp|PageDown"],
      ["Center, top or bottom and move to first nonblank", "z.|z Enter|z-"],
      ["Previous or next mark by line", "['|]'"],
    ],
    "vim",
  );
  teach(
    "Vim motions",
    "Normal",
    [
      ["Next line, first nonblank", "Enter"],
      ["Move left", "Backspace"],
      [
        "Move forward or back by WORD",
        "Ctrl+Space|Ctrl+Backspace",
        "Use W or B for the same motion.",
      ],
      ["Move back by word", "Shift+Backspace"],
    ],
    "vim",
  );
  teach(
    "Vim visual",
    "Visual",
    [
      ["Indent or unindent selected lines", "Tab|Shift+Tab"],
      [
        "Swap ends of the selection",
        "o|O",
        "In a block, O changes ends on the same line.",
      ],
      ["Lowercase or uppercase selection", "u|U"],
      ["Change selection", "s"],
      ["Change selected lines", "S|R"],
      ["Insert before or append after selection", "I|A"],
    ],
    "vim",
  );
  teach(
    "Vim operators and text objects",
    "Normal",
    [
      [
        "Delete, change or yank",
        "d|c|y",
        "Follow with a motion or text object. Yanking briefly highlights the copied text.",
      ],
      ["Delete, change or yank a line", "dd|cc|yy"],
      ["Delete or change to end of line", "D|C"],
      ["Delete character under or before cursor", "x|X"],
      ["Paste after or before cursor", "p|P"],
      ["Join lines", "J|gJ"],
      ["Yank a line", "Y", "Same as yy."],
      ["Paste before or after and match indentation", "[p|]p"],
      ["Indent, unindent or reindent", ">>|<<|=="],
      ["Change case", "~|gu|gU"],
      [
        "Toggle case over a motion",
        "g~|g~w",
        "Follow g~ with a motion such as w.",
      ],
      ["Delete three words", "d3w", "Operator + count + motion"],
      ["Change inner word", "ciw", "Operator + inner + word"],
      ["Yank inside parentheses", "yi(", "Operator + inner + parentheses"],
      ["Delete a word including surrounding space", "daw"],
      [
        "Change a whitespace-separated WORD",
        "ciW",
        "Punctuation stays part of the WORD.",
      ],
      ["Delete inner paragraph", "dip", "Leave the surrounding blank lines."],
      ["Select inner sentence", "vis"],
      ["Change inside double or single quotes", "ci\"|ci'"],
      ["Delete including square brackets", "da["],
      ["Select inside braces", "vi{"],
      ["Delete a block including braces", "da{"],
    ],
    "vim",
  );
  teach(
    "Vim operators and text objects",
    "After an operator or in Visual mode",
    [
      [
        "Inner word or a word with space",
        "iw|aw|iW|aW",
        "Use i for inner and a for around.",
      ],
      ["Sentence or paragraph", "is|as|ip|ap"],
      [
        "Parentheses or braces",
        "i(|a(|i{|a{",
        "b also means parentheses and B means braces.",
      ],
      ["Square or angle brackets", "i[|a[|i<|a<"],
      ["Single or double quotes", "i'|a'|i\"|a\""],
    ],
    "vim",
  );
  teach(
    "Vim search, marks and macros",
    "Normal",
    [
      ["Search forward or backward", "/|?"],
      ["Next or previous match", "n|N"],
      ["Search for word under cursor", "*|#"],
      ["Select next or previous match", "gn|gN"],
      [
        "Search forward or backward for partial words",
        "g*|g#",
        "Match the word under the cursor inside longer words.",
      ],
      ["Set mark a", "ma"],
      ["Jump to mark a or its line", "`a|'a"],
      ["Record a macro in register a", "qa", "Press q to finish"],
      ["Replay macro a or last macro", "@a|@@"],
      ["Yank into register a", '"ay'],
      ["Paste from register a", '"ap'],
    ],
    "vim",
  );
  teach(
    "Vim command line",
    "Ex",
    [
      ["Open command line", ":"],
      ["Replace in document", ":%s/old/new/g"],
      ["Clear search highlights", ":noh|:nohlsearch"],
      ["List files", ":ls"],
      ["Switch by number or path", ":b|:buffer|:b 1|:buffer 1"],
      [
        "Open an existing file by path",
        ":e|:edit|:e notes.txt|:edit notes.txt",
      ],
      ["Return to alternate file", ":b #|:e #"],
      ["Next or previous file", ":bn|:bnext|:bp|:bprevious"],
      ["Download current file", ":w|:write"],
      ["Run or check main program", ":run|:check"],
      ["Stop or force kill", ":stop|:kill"],
      ["Sort lines", ":sort|:sor"],
      ["Display registers", ":reg|:registers"],
      [
        "Delete marks",
        ":delmarks|:delmarks a",
        "Follow the command with the marks to clear.",
      ],
      ["Undo or redo", ":undo|:redo"],
      ["Yank lines", ":yank|:y"],
      [
        "Run a command on matching lines",
        ":g|:global",
        "Try :g/cat/s/cat/dog/",
      ],
      [
        "Run a command on nonmatching lines",
        ":v|:vglobal",
        "Try :v/dog/s/bat/bird/",
      ],
    ],
    "vim",
  );
  teach(
    "Vim command line",
    "Ex and search prompts",
    [
      ["Browse command or search history", "Up|Down"],
      ["Clear the prompt", "Ctrl+U"],
      ["Submit the prompt", "Enter"],
      ["Cancel the prompt", "Esc|Ctrl+C|Ctrl+["],
      ["Cancel an empty prompt", "Backspace"],
    ],
    "vim",
  );
  teach(
    "Vim insert",
    "Insert",
    [
      ["Indent or unindent", "Tab|Shift+Tab"],
      ["Delete previous word", "Ctrl+W"],
      ["Leave Insert", "Esc|Ctrl+["],
      ["Cut and paste", "Ctrl+X|Ctrl+V"],
      ["Select all", "Ctrl+A"],
      ["Undo and redo", "Ctrl+Z|Ctrl+Y|Ctrl+Shift+Z"],
    ],
    "vim",
    "all",
  );
  teach(
    "Vim insert",
    "Insert",
    [
      ["Delete to start of line", "Ctrl+U"],
      [
        "Indent or unindent current line",
        "Ctrl+T|Ctrl+D",
        "Use Tab or Shift+Tab if the browser takes these keys.",
      ],
      ["Move by word", "Ctrl+Left|Ctrl+Right"],
      ["Delete a word", "Ctrl+Backspace|Ctrl+Delete"],
      ["Move to line start or end", "Home|End"],
      ["Move to document start or end", "Ctrl+Home|Ctrl+End"],
      ...selectionKeys,
    ],
    "vim",
  );
  teach(
    "Vim insert",
    "Insert and Replace",
    [["Toggle Insert and Replace modes", "Insert"]],
    "vim",
  );
  teach(
    "Vim insert",
    "Replace",
    [["Move left without deleting", "Backspace"]],
    "vim",
  );
  teach("Context controls", "Problems", [["Move down or up", "j|k"]], "vim");

  const validChord =
    /^(?:(?:Ctrl\+(?:Alt\+)?|Alt\+)(?:Shift\+)?(?:[A-Z0-9]|Enter|Space|Left|Up|Right|Down|[.,/;'\[\]\\=`-]|F(?:[1-9]|1[0-2]))|(?:Shift\+)?F(?:[1-9]|1[0-2]))$/;
  const sequenceKey = /^Leader (?:[!-~]{1,6}|<Leader>)$/;
  // A preset replaces just the Vim sequences of the actions it names. Shared
  // chords and playground-only actions still come from the command registry.
  const baseVim = {
    leader: " ",
    timeout: 1000,
    hints: true,
    shared: true,
    relative: false,
  };
  const vimPresets = {
    astronvim: {
      label: "AstroNvim",
      options: { timeout: 500, relative: true },
      keys: {
        commands: "Leader fC|" + doubleLeader + "|Leader :",
        explorer: "Leader e|Leader o",
        formatSource: "Leader lf",
        signature: "Leader lh",
        symbols: "Leader ls|gO",
        typeDefinition: "gy|grt",
        references: "grr|Leader lR",
        renameSymbol: "grn|Leader lr",
        lineIssues: "gra|Leader la|Leader ld|gl",
        problems: "Leader lD",
      },
    },
    lazyvim: {
      label: "LazyVim",
      options: { timeout: 300, relative: true },
      keys: {
        commands: "Leader sC|Leader :",
        quick: doubleLeader + "|Leader ff",
        explorer: "Leader e|Leader fe",
        addFile: "Leader fn",
        formatSource: "Leader cf",
        signature: "gK",
        symbols: "Leader ss",
        typeDefinition: "gy",
        references: "gr",
        renameSymbol: "Leader cr",
        toggleInlays: "Leader uh",
        lineIssues: "Leader ca|Leader cd",
        problems: "Leader sd",
        clear: "Leader C",
      },
    },
    nvchad: {
      label: "NvChad",
      options: { timeout: 400 },
      keys: {
        quick: "Leader ff|Leader fb",
        formatSource: "Leader fm",
        openSettings: "Leader ch",
        clear: "Leader C",
        typeDefinition: "Leader D|grt",
        renameSymbol: "Leader ra|grn",
        problems: "Leader ds",
        relativeNumbers: "Leader rn",
      },
    },
    kickstart: {
      label: "kickstart.nvim",
      options: { timeout: 300 },
      keys: {
        quick: "Leader sf|" + doubleLeader,
        commands: "Leader sc|Leader :",
        formatSource: "Leader f",
        openSettings: "Leader sk",
        referenceButton: "Leader sh",
        problems: "Leader sd",
        symbols: "gO",
      },
    },
    lunarvim: {
      label: "LunarVim",
      options: {},
      keys: {
        quick: "Leader f",
        download: "Leader w",
        formatSource: "Leader lf",
        renameSymbol: "Leader lr|grn",
        references: "grr",
        lineIssues: "Leader la|Leader ld|gra",
        nextProblem: "Leader lj|]d",
        prevProblem: "Leader lk|[d",
      },
    },
    spacevim: {
      label: "SpaceVim",
      options: {},
      keys: {
        quick: "Leader ff|Leader pf|Leader bb",
        toggle: "Leader ft",
        explorer: "Leader fo|Leader fT",
        panels: "Leader P",
        download: "Leader fs",
        copy: "Leader bY",
        nextFile: "Leader bn|]b",
        prevFile: "Leader bp|[b",
        problems: "Leader el",
        nextError: "Leader en|]e",
        prevError: "Leader ep|[e",
      },
    },
    amix: {
      label: "amix/vimrc",
      options: { leader: "," },
      keys: {
        quick: "Leader j|Leader b|Leader o",
        toggle: "Leader nn",
        download: "Leader w",
        addFile: "Leader N",
      },
    },
    neovim: {
      label: "Vim / Neovim",
      options: { leader: "\\", hints: false },
      keys: { quick: "Leader f" },
    },
  };
  // Route F2 and F8 through the chord map so Vim's F motion stays available.
  const vimCommands = new Set();
  function registerVimCommands(keys) {
    for (const key of keys)
      if (!sequenceKey.test(key) && !validChord.test(key)) vimCommands.add(key);
  }
  for (const action of actions) registerVimCommands(action.vim ?? []);
  for (const [id, preset] of Object.entries(vimPresets)) {
    $("vimPreset").add(new Option(preset.label, id));
    for (const keys of Object.values(preset.keys))
      registerVimCommands(keyList(keys));
  }
  const vimCommand = (key) => vimCommands.has(key);
  const vimContexts = (key) =>
    key === "gc"
      ? ["visual"]
      : key === "gra"
        ? ["normal", "visual"]
        : ["normal"];
  const validLeader = (key) =>
    typeof key === "string" && /^[\\ ,;_\-!@#$&+=|~]$/.test(key);
  const originalPrefs = editorPrefs.shortcuts;
  const savedPreset = originalPrefs?.vimPreset;
  const hasPreset =
    typeof savedPreset === "string" && Object.hasOwn(vimPresets, savedPreset);
  const overrides = {
    standard: {},
    vim: {},
    completion: { standard: {}, vim: {} },
    format: { standard: {}, vim: {} },
    analysis: { standard: {}, vim: {} },
    touch: { standard: {}, vim: {} },
    vimPreset: hasPreset ? savedPreset : "astronvim",
    options: {},
  };
  const vimPreset = () => vimPresets[overrides.vimPreset];
  const defaultVim = () => ({ ...baseVim, ...vimPreset().options });
  // Keep explicit changes even when another preset has the same default.
  for (const name of Object.keys(baseVim)) {
    const saved = originalPrefs?.options?.[name];
    const valid =
      name === "leader"
        ? validLeader(saved)
        : name === "timeout"
          ? Number.isInteger(saved) && saved >= 250 && saved <= 5000
          : typeof saved === "boolean";
    if (valid) overrides.options[name] = saved;
  }
  let vimOptions = { ...defaultVim(), ...overrides.options };
  let numberedLine = 0;
  function updateLineNumbers() {
    const relative =
      vimEnabled && vimOptions.relative && editor.getOption("keyMap") === "vim";
    const line = relative ? editor.getCursor().line + 1 : 0;
    if (line === numberedLine) return;
    numberedLine = line;
    editor.setOption(
      "lineNumberFormatter",
      line ? (n) => Math.abs(n - line) || n : CM.defaults.lineNumberFormatter,
    );
  }
  editor.on("cursorActivity", updateLineNumbers);
  editor.on("vim-mode-change", updateLineNumbers);
  function defaults(action, mode) {
    if (mode === "standard") return action.standard;
    let keys = action.vim ?? action.standard;
    const sequences = vimPreset().keys[action.id];
    if (sequences !== undefined)
      keys = [
        ...keyList(sequences),
        ...keys.filter((k) => action.standard.includes(k)),
      ];
    // Keep double Leader available when the user chooses the format key.
    if (action.id === "formatSource" && vimOptions.leader === "=")
      keys = keys.map((k) => (k === "Leader =" ? "Leader F" : k));
    return vimOptions.shared || action.scope === "typing"
      ? keys
      : keys.filter((k) => !action.standard.includes(k));
  }
  // Browser reservations prevent reassignment but aren't part of the editor guide.
  const browserKeys = new Map([
    ["Ctrl+R", "reload the page"],
    ["Ctrl+Shift+R", "reload without using the cache"],
    ["F5", "reload the page"],
    ["Ctrl+L", "focus the address bar"],
    ["Ctrl+T", "open a new tab"],
    ["Ctrl+N", "open a new window"],
    ["Ctrl+Shift+T", "reopen a closed tab"],
    ["Ctrl+W", "close the tab"],
    ["Alt+F4", "close the window"],
  ]);
  function browserReservation(mode, key) {
    // Vim uses these keys for redo, next line and deleting the previous word.
    if (mode === "vim" && ["Ctrl+R", "Ctrl+N", "Ctrl+W"].includes(key))
      return "";
    const purpose = browserKeys.get(key);
    return purpose
      ? key + " is reserved by the browser to " + purpose + "."
      : "";
  }
  function reservation(mode, key, action) {
    if (
      mode === "vim" &&
      !["reader", "typing"].includes(action.scope) &&
      (sequenceKey.test(key) || vimCommand(key))
    )
      return "";
    if (!validChord.test(key))
      return (
        "Use Ctrl, Alt or a function key" +
        (mode === "vim" ? ", a Vim command or Leader." : ".")
      );
    const entry = lessons.find(
      (l) =>
        (l.reserve === "all" || l.reserve === action.scope) &&
        (l.mode === "both" || l.mode === mode) &&
        l.keys.includes(key),
    );
    return entry ? "Protected • " + entry.label : browserReservation(mode, key);
  }
  const optionDefaults = {
    touch: () => ({ codingKeys: false }),
    completion: (mode) => ({ snippets: true, cycle: mode === "vim" }),
    analysis: () => ({
      occurrences: true,
      semantic: true,
      styleWarnings: true,
    }),
    format: () => ({
      sortImports: true,
      autofix: true,
      autoInclude: true,
      removeUnusedIncludes: true,
    }),
  };
  const modeOptions = (group) => ({
    ...optionDefaults[group](editorPrefs.mode),
    ...overrides[group][editorPrefs.mode],
  });
  const completionOptions = () => modeOptions("completion");
  for (const mode of modesForKeys) {
    for (const [group, defaults] of Object.entries(optionDefaults)) {
      const prefs = originalPrefs?.[group]?.[mode];
      for (const [name, value] of Object.entries(defaults(mode))) {
        const saved = prefs?.[name];
        if (typeof saved === "boolean" && saved !== value)
          overrides[group][mode][name] = saved;
      }
    }
    for (const a of actions) {
      const saved = originalPrefs?.[mode]?.[a.id];
      if (
        !Array.isArray(saved) ||
        !saved.every((k) => typeof k === "string" && !reservation(mode, k, a))
      )
        continue;
      overrides[mode][a.id] = [...new Set(saved)];
    }
  }
  editorPrefs.shortcuts = overrides;
  function bindings(action, mode = editorPrefs.mode) {
    return overrides[mode][action.id] ?? defaults(action, mode);
  }
  function leaderSuffix(key) {
    return key === doubleLeader ? vimOptions.leader : key.slice(7);
  }
  function leaderName() {
    return vimOptions.leader === " " ? "Space" : vimOptions.leader;
  }
  function displayKey(key) {
    if (!key.startsWith("Leader ")) return key;
    return (
      leaderName() +
      " " +
      (key === doubleLeader ? leaderName() : leaderSuffix(key))
    );
  }
  // Keep the original backslash layout independent of the chosen Space layout.
  // For example, AstroNvim's Space lr renames, but \lr still finds references.
  function backslashAliases(action) {
    if (vimOptions.leader !== " " || action.locked) return [];
    const keys = overrides.vim[action.id] ?? action.vim ?? [];
    return keys
      .filter((k) => sequenceKey.test(k))
      .map((key) => {
        if (key === doubleLeader) return "\\\\";
        if (action.id === "quick" && key === "Leader ff") return "\\f";
        return "\\" + leaderSuffix(key);
      });
  }
  function overlapping(a, b) {
    if (a.scope === "reader" || b.scope === "reader")
      return (
        a.scope === b.scope ||
        a.scope === "reference" ||
        b.scope === "reference"
      );
    return !(
      (a.scope === "overload" && b.scope === "line") ||
      (b.scope === "overload" && a.scope === "line")
    );
  }
  function collides(a, b) {
    if (a === b) return true;
    if (vimCommand(a) && vimCommand(b))
      return (
        (a.startsWith(b) || b.startsWith(a)) &&
        vimContexts(a).some((mode) => vimContexts(b).includes(mode))
      );
    if (!sequenceKey.test(a) || !sequenceKey.test(b)) return false;
    const x = leaderSuffix(a),
      y = leaderSuffix(b);
    return x.startsWith(y) || y.startsWith(x);
  }
  function conflicts(mode, action, key) {
    return actions.filter(
      (a) =>
        a !== action &&
        overlapping(a, action) &&
        bindings(a, mode).some((k) => collides(k, key)),
    );
  }
  function isDefaultBinding(action, mode, keys) {
    const expected = defaults(action, mode);
    return (
      keys.length === expected.length &&
      keys.every((key, i) => key === expected[i])
    );
  }
  function assign(mode, action, keys) {
    if (isDefaultBinding(action, mode, keys)) delete overrides[mode][action.id];
    else overrides[mode][action.id] = keys;
  }
  function shortcutTitle(label, id) {
    const keys = bindings(actionById.get(id)).map(displayKey);
    return keys.length ? label + " (" + keys.join(", ") + ")" : label;
  }

  function keyName(e) {
    if (
      e.isComposing ||
      e.keyCode === 229 ||
      e.getModifierState("AltGraph") ||
      [
        "Control",
        "Meta",
        "Shift",
        "Alt",
        "AltGraph",
        "Dead",
        "Process",
        "Unidentified",
      ].includes(e.key)
    )
      return "";
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && !e.altKey && e.key.length === 1 && e.key !== " ") return e.key;
    let key =
      e.key === " "
        ? "Space"
        : e.key === "Escape"
          ? "Esc"
          : e.key.replace(/^Arrow/, "");
    if (/^Digit\d$/.test(e.code)) key = e.code.slice(-1);
    if (e.shiftKey && key.length === 1 && !/[a-z0-9]/i.test(key)) {
      key =
        {
          Comma: ",",
          Period: ".",
          Slash: "/",
          Semicolon: ";",
          Quote: "'",
          BracketLeft: "[",
          BracketRight: "]",
          Backslash: "\\",
          Minus: "-",
          Equal: "=",
          Backquote: "`",
        }[e.code] || key;
    }
    if (key.length === 1) key = key.toUpperCase();
    return (
      (ctrl ? "Ctrl+" : "") +
      (e.altKey ? "Alt+" : "") +
      (e.shiftKey ? "Shift+" : "") +
      key
    );
  }
  const chordMap = new Map(),
    vimMaps = [],
    leaderMaps = new Map();
  let prefix = null,
    heldLeader = null,
    prefixTimer;
  function cancelPrefix() {
    clearTimeout(prefixTimer);
    prefix = heldLeader = null;
    $("sequence").hidden = true;
  }
  function extendPrefix() {
    clearTimeout(prefixTimer);
    if (prefix !== null && heldLeader === null)
      prefixTimer = setTimeout(cancelPrefix, vimOptions.timeout);
  }
  // Start the timeout on release so reading the list doesn't depend on key repeat.
  document.addEventListener(
    "keyup",
    (event) => {
      if (heldLeader !== (event.code || event.key)) return;
      heldLeader = null;
      extendPrefix();
    },
    true,
  );
  $("sequence").onmousedown = (e) => e.preventDefault();
  $("sequence").onscroll = extendPrefix;
  function leaderInput(key, event) {
    const panel = $("sequence");
    if (prefix !== null && (key === "PageUp" || key === "PageDown")) {
      panel.scrollBy(0, (key === "PageUp" ? -1 : 1) * panel.clientHeight * 0.8);
      extendPrefix();
      return;
    }
    const next =
      prefix === null ? event.key : prefix + (key === "Space" ? " " : key);
    cancelPrefix();
    if (key.length !== 1 && key !== "Space") return;
    if (leaderMaps.has(next)) return invoke(leaderMaps.get(next));
    const matches = [...leaderMaps].filter(
      ([sequence, a]) => sequence.startsWith(next) && relevantCommand(a),
    );
    if (!matches.length) return;
    prefix = next;
    if (prefix.length === 1) heldLeader = event.code || event.key;
    const leader = prefix[0] === " " ? "Space" : prefix[0];
    panel.replaceChildren(el("strong", leader + " " + prefix.slice(1) + " …"));
    panel.classList.toggle("wide", vimOptions.hints && matches.length > 6);
    if (vimOptions.hints) {
      const groups = new Map(),
        list = el("div", undefined, "leaderGroups");
      for (const [sequence, a] of matches) {
        if (!groups.has(a.group)) {
          const group = el("section");
          group.append(el("h3", a.group));
          groups.set(a.group, group);
          list.append(group);
        }
        const row = el("div"),
          rest = sequence.slice(prefix.length);
        row.append(el("kbd", rest === " " ? "Space" : rest), a.label);
        groups.get(a.group).append(row);
      }
      panel.append(list);
    }
    panel.hidden = false;
    panel.scrollTop = 0;
    extendPrefix();
  }
  editor.on("blur", cancelPrefix);
  editor.on("swapDoc", cancelPrefix);
  editor.on("vim-mode-change", cancelPrefix);
  window.addEventListener("blur", cancelPrefix);
  CM.Vim.defineAction("playgroundAction", (cm, { id }) =>
    invoke(actionById.get(id)),
  );
  function refreshKeymap() {
    cancelPrefix();
    chordMap.clear();
    leaderMaps.clear();
    for (const [key, context] of vimMaps) CM.Vim.unmap(key, context);
    vimMaps.length = 0;
    // Switching presets can introduce a default that overlaps a saved shortcut.
    // Keep the user's choice active and expose both rows in the Conflicts filter.
    const customized = (a) => Object.hasOwn(overrides[editorPrefs.mode], a.id);
    const ordered = actions
      .slice()
      .sort((a, b) => Number(customized(b)) - Number(customized(a)));
    function addSequence(sequence, action) {
      if (
        ![...leaderMaps.keys()].some(
          (s) => s.startsWith(sequence) || sequence.startsWith(s),
        )
      )
        leaderMaps.set(sequence, action);
    }
    for (const a of ordered) {
      if (vimEnabled)
        for (const alias of backslashAliases(a)) addSequence(alias, a);
      for (const key of bindings(a)) {
        if (sequenceKey.test(key)) {
          addSequence(vimOptions.leader + leaderSuffix(key), a);
        } else if (vimEnabled && vimCommand(key)) {
          // Let Vim parse motions, counts, operators and partial sequences itself.
          if (vimMaps.some(([other]) => collides(key, other))) continue;
          for (const context of vimContexts(key)) {
            CM.Vim.mapCommand(
              key,
              "action",
              "playgroundAction",
              { id: a.id },
              { context },
            );
            vimMaps.push([key, context]);
          }
        } else {
          if (!chordMap.has(key)) chordMap.set(key, []);
          chordMap.get(key).push(a);
        }
      }
    }
    const extra = { ...baseKeys };
    if (vimEnabled) {
      for (const key of ["Ctrl-F", "Ctrl-G", "Ctrl-D"]) delete extra[key];
    }
    editor.setOption("extraKeys", extra);
  }
  function updateShortcutHints() {
    debugSizeTitle();
    for (const id of [
      "debug",
      "debugClear",
      "debugConsole",
      ...debugActions.map((a) => a[0]),
    ])
      $(id).title = shortcutTitle(actionById.get(id).label, id);
    const key = bindings(actionById.get("run"))[0],
      kbd = runButton.querySelector("kbd");
    kbd.hidden = !key;
    kbd.textContent = key ? displayKey(key).replace("+Enter", " ↵") : "";
    if (!busy && !loadFailed)
      runButton.title = shortcutTitle("Compile and run", "run");
    updateCheckTitle();
    $("inlayToggle").title = shortcutTitle(
      "Toggle inlay hints",
      "toggleInlays",
    );
    for (const id of [
      "find",
      "addFile",
      "addFolder",
      "copy",
      "toggle",
      "commands",
      "openSettings",
      "referenceButton",
      "refBack",
      "refForward",
      "returnToSource",
      "eof",
    ]) {
      $(id).title = shortcutTitle(actionById.get(id).label, id);
    }
    for (const [index, id] of ["prevOverload", "nextOverload"].entries()) {
      const b = overloads.querySelectorAll("button")[index];
      b.title = shortcutTitle(actionById.get(id).label, id);
      b.setAttribute("aria-label", b.title);
    }
    updateConsoleActions();
    $("hideIO").title = shortcutTitle("Hide bottom panels", "panels");
    $("showIO").title = shortcutTitle("Show bottom panels", "panels");
    $("togglePanels").title = shortcutTitle("Toggle bottom panels", "panels");
  }
  function consume(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        event.target.closest(
          "#sidePane, #tests, #reader, #walk, #bookView, #recentList",
        )
      )
        return;
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        consume(event);
        lessonApp.openTool("palette");
        return;
      }
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.getModifierState("AltGraph")
      )
        return;
      const key = keyName(event),
        target = event.target;
      const dialog = document.querySelector("dialog[open]");
      if (
        !key ||
        dialog ||
        target.closest(".CodeMirror-dialog,#menu,#signalMenu")
      )
        return;
      const source = target === editor.getInputField();
      if (
        source &&
        key === "Tab" &&
        library?.page?.indexSections &&
        editor.getCursor().line < 2
      ) {
        const first = $("editor").querySelector(".indexLetters button:enabled");
        if (first) {
          first.focus();
          return consume(event);
        }
      }
      if (source && library?.web) {
        const web = library.web;
        if (key === "Enter" && web.followLink()) return consume(event);
        if (!vimEnabled) {
          const step = web.article.clientHeight * 0.85;
          const distance = {
            Up: -42,
            Down: 42,
            PageUp: -step,
            PageDown: step,
            Space: step,
            "Shift+Space": -step,
            Home: -web.article.scrollHeight,
            End: web.article.scrollHeight,
          };
          if (Object.hasOwn(distance, key)) {
            consume(event);
            web.article.scrollBy(0, distance[key]);
            return;
          }
        }
      }
      if (source && vimEnabled && editor.getOption("keyMap") === "vim") {
        const { inputState: state, visualMode } = editor.state.vim;
        if (library?.manual && !visualMode && key === "Ctrl+O") return;
        const ready =
          !state.keyBuffer.length &&
          !state.operator &&
          !state.registerName &&
          !state.getRepeat();
        const leader =
          event.key === vimOptions.leader ||
          (vimOptions.leader === " " && event.key === "\\");
        if (
          prefix !== null ||
          (ready &&
            leaderMaps.size &&
            leader &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey)
        ) {
          consume(event);
          if (!event.repeat || key === "PageUp" || key === "PageDown")
            leaderInput(key, event);
          return;
        }
        // Let Vim finish a macro or a pending motion such as fq, even in a manual.
        if (
          !visualMode &&
          ready &&
          library?.page &&
          key === "q" &&
          !CM.Vim.getVimGlobalState_().macroModeState.isRecording
        ) {
          consume(event);
          if (!event.repeat) closeDoc(library);
          return;
        }
        if (
          !visualMode &&
          ["Ctrl+O", "Ctrl+I", "Tab", "Shift+Tab"].includes(key)
        ) {
          const dir = key === "Ctrl+O" || key === "Shift+Tab" ? -1 : 1;
          if (canNavigate(dir)) {
            consume(event);
            navigate(dir);
          } else if (key === "Tab" || key === "Shift+Tab") {
            // Avoid the shared indentation bindings even with an empty jump list.
            consume(event);
            CM.Vim.handleKey(editor, dir < 0 ? "<C-o>" : "<C-i>");
          }
          return;
        }
      }
      const matches = chordMap.get(key);
      if (!matches) return;
      if (event.metaKey && ["Ctrl+Q", "Ctrl+H"].includes(key)) return; // Preserve macOS Quit and Hide.
      const action = matches.find((a) => {
        if (a.scope === "reader") return reader.contains(target);
        if (a.scope === "reference")
          return library?.page && (source || reader.contains(target));
        if (a.scope === "global") return true;
        if (a.scope === "find") return source || findPanel.contains(target);
        if (!source) return false;
        if (a.scope === "overload") return !hasOverloads();
        if (a.scope === "line") return !!hasOverloads();
        if (a.scope === "typing")
          return !vimEnabled || editor.getOption("keyMap") === "vim-insert";
        return true;
      });
      if (!action) return;
      consume(event);
      if (!event.repeat) invoke(action);
    },
    true,
  );
  $("commands").onclick = () => pick("commands");
  for (const name of ["run", "check", "stop", "kill"])
    CM.Vim.defineEx(name, name, () => invoke(actionById.get(name)));
  CM.Vim.defineEx("write", "w", (cm, params) => {
    if (params.argString || params.line !== undefined)
      return notify("Use :w to save the whole current file.");
    if (cm !== editor) return cm.state.saveNote?.();
    saveCurrentFile();
  });
  CM.Vim.defineEx("man", "man", (cm, params) =>
    manual(params.argString?.trim(), true),
  );
  for (const [name, collection] of [
    ["Cpp", "library"],
    ["Zig", "std"],
  ]) {
    for (const alias of [name, name.toLowerCase()]) {
      CM.Vim.defineEx(alias, alias, (cm, params) =>
        lookupDoc(collection, params.argString?.trim()),
      );
    }
  }

  const collapsed = new Set();
  function contextLabel(a, mode) {
    if (a.locked) return a.context;
    const context = {
      editor: "Editor",
      typing: mode === "vim" ? "Insert" : "Editor",
      overload: "Overload hints",
      line: "Editor",
      global: "Playground",
      reader: "Library reader",
      reference: "Reference tab",
      find: "Editor or Find",
    }[a.scope];
    if (mode !== "vim") return context;
    const keys = bindings(a, mode);
    const commands = keys.filter(vimCommand);
    return (
      context +
      (keys.some((k) => sequenceKey.test(k))
        ? " · Leader in Normal and Visual"
        : "") +
      commands
        .map(
          (key) =>
            " · " +
            key +
            " in " +
            vimContexts(key)
              .map((m) => (m === "visual" ? "Visual" : "Normal"))
              .join(" and "),
        )
        .join("")
    );
  }
  function shortcutNote(note) {
    $("settingsNote").textContent = editorPrefs.blocked
      ? "Could not save preferences. Changes last until reload."
      : note ||
        "Select a key to edit it. Locked keys are protected. On Mac, use ⌘ for Ctrl.";
    $("settingsNote").classList.toggle("problem", !!editorPrefs.blocked);
  }
  function textButton(text, label, handler, className) {
    const b = button(label, handler);
    b.className = className;
    b.textContent = text;
    return b;
  }
  function markModified(label, changed) {
    const current = label.querySelector(".modifiedStar");
    if (!changed) return current?.remove();
    if (current) return;
    const star = el("span", "★", "modifiedStar");
    star.title = "Modified from default";
    star.setAttribute("role", "img");
    star.setAttribute("aria-label", star.title);
    label.append(star);
  }
  function renderShortcuts() {
    const { mode } = editorPrefs;
    markModified($("bindingsLabel"), mode !== "standard");
    for (const [group, defaults] of Object.entries(optionDefaults)) {
      const values = modeOptions(group);
      for (const input of $(group + "Options").querySelectorAll("input")) {
        input.checked = values[input.name];
        markModified(
          input.nextElementSibling,
          input.checked !== defaults(mode)[input.name],
        );
      }
    }
    const options = completionOptions();
    for (const label of $("vimOptions").querySelectorAll("[data-option]")) {
      const name = label.dataset.option;
      markModified(label, Object.hasOwn(overrides.options, name));
    }
    const rows = $("shortcuts"),
      top = rows.scrollTop,
      groups = new Map();
    const search = $("keySearch").value.trim(),
      filter = $("keyFilter").value;
    const exact = search.startsWith("=") && search.length > 1;
    const items = [
      ...actions,
      ...lessons.filter(
        (l) =>
          (l.mode === "both" || l.mode === mode) &&
          (!l.when || l.when(options)),
      ),
    ];
    const matched = (text) => text.toLowerCase().includes(search.toLowerCase());
    for (const a of items) {
      const keys = a.locked ? a.keys : bindings(a, mode);
      const changed = !a.locked && Object.hasOwn(overrides[mode], a.id);
      const conflict =
        !a.locked && keys.some((k) => conflicts(mode, a, k).length);
      if (
        filter !== "All" &&
        !{
          Protected: a.locked,
          Customizable: !a.locked,
          Modified: changed,
          "No shortcut": !keys.length,
          Conflicts: conflict,
        }[filter]
      )
        continue;
      const context = contextLabel(a, mode);
      const displayed = keys.map(displayKey);
      const aliases = displayed.map((k) => k.replace(/^([^ ]+) /, "$1"));
      const legacy =
        mode === "vim"
          ? backslashAliases(a).filter((k) => leaderMaps.get(k) === a)
          : [];
      if (
        search &&
        !(exact
          ? [...keys, ...displayed, ...legacy].includes(search.slice(1))
          : [
              a.label,
              a.group,
              context,
              a.note || "",
              ...keys,
              ...displayed,
              ...aliases,
              ...legacy,
            ].some(matched))
      )
        continue;
      if (!groups.has(a.group)) {
        const group = el("details");
        group.open = !!search || filter !== "All" || !collapsed.has(a.group);
        const summary = el("summary", a.group);
        summary.onclick = () =>
          group.open ? collapsed.add(a.group) : collapsed.delete(a.group);
        group.append(summary);
        groups.set(a.group, group);
      }
      const row = el("div", undefined, "shortcutRow");
      row.dataset.action = a.id || "protected";
      const title = el("div", a.label),
        group = el("div", undefined, "keyGroup");
      if (changed) markModified(title, true);
      title.append(
        el(
          "small",
          [
            context,
            legacy.length && "Also " + legacy.join(", "),
            a.note,
            a.locked ? "Protected" : "",
            conflict ? "Shortcut conflict" : "",
          ]
            .filter(Boolean)
            .join(" · "),
          conflict ? "problem" : "",
        ),
      );
      if (a.locked) {
        for (const key of displayed) group.append(el("kbd", key));
        group.append(icon("lock"));
      } else {
        displayed.forEach((key, index) => {
          group.append(
            textButton(
              key,
              "Edit shortcut for " + a.label,
              () => record(a, index),
              "binding",
            ),
          );
        });
        const controls = el("span", undefined, "keyActions");
        if (changed && keys.length)
          controls.append(
            textButton(
              "Reset",
              "Reset " + a.label,
              () => resetAction(a),
              "resetKey",
            ),
          );
        controls.append(
          textButton(
            "+",
            "Add shortcut for " + a.label,
            () => record(a),
            "addKey",
          ),
        );
        group.append(controls);
      }
      row.append(title, group);
      groups.get(a.group).append(row);
    }
    rows.replaceChildren(...groups.values());
    if (!groups.size)
      rows.append(el("p", "No matches. Try another key or change the filter."));
    rows.scrollTop = top;
  }
  function showVimOptions() {
    $("vimPreset").value = overrides.vimPreset;
    const custom = !["\\", " ", ","].includes(vimOptions.leader);
    $("leader").value = custom ? "custom" : vimOptions.leader;
    $("leaderKey").hidden = !custom;
    $("leaderKey").value = custom ? vimOptions.leader : "";
    $("leaderTime").value = vimOptions.timeout;
    $("leaderHelp").checked = vimOptions.hints;
    $("sharedKeys").checked = vimOptions.shared;
    $("relativeNumbers").checked = vimOptions.relative;
  }
  function showGuide() {
    const { mode } = editorPrefs;
    $("copyKeys").textContent =
      "Copy from " + modeName(mode === "vim" ? "standard" : "vim");
    $("vimOptions").hidden = mode !== "vim";
    showVimOptions();
    $("shortcuts").scrollTop = 0;
    renderShortcuts();
    shortcutNote();
  }
  function saveKeys(note) {
    vimOptions = { ...defaultVim(), ...overrides.options };
    showVimOptions();
    editorPrefs.save();
    restoreEditorSettings();
    renderShortcuts();
    shortcutNote(note);
  }
  function confirmKeys(title, note, apply, done) {
    $("captureTitle").textContent = title;
    $("captureNote").textContent = note;
    $("captureNote").classList.remove("problem");
    $("retryKey").hidden = $("clearKey").hidden = $("recorded").hidden = true;
    $("applyKey").disabled = false;
    $("applyKey").textContent = apply;
    $("applyKey").onclick = () => {
      $("capture").close();
      done();
    };
    $("capture").onkeydown = null;
    $("capture").showModal();
  }
  function resetAction(a) {
    const { mode } = editorPrefs;
    const keys = defaults(a, mode);
    const other = keys.flatMap((k) => conflicts(mode, a, k));
    const reset = () => {
      for (const b of other)
        assign(
          mode,
          b,
          bindings(b, mode).filter((k) => !keys.some((v) => collides(v, k))),
        );
      delete overrides[mode][a.id];
      saveKeys();
    };
    if (other.length)
      confirmKeys(
        "Restore " + a.label + "?",
        "This will remove conflicting keys from " +
          other.map((b) => b.label).join(", ") +
          ".",
        "Reset",
        reset,
      );
    else reset();
  }
  function record(a, index) {
    const { mode } = editorPrefs;
    const lookup = !a,
      keys = lookup ? [] : bindings(a, mode),
      modal = $("capture");
    const apply = $("applyKey"),
      output = $("recorded"),
      note = $("captureNote");
    let value = "";
    $("captureTitle").textContent = lookup ? "Find a shortcut" : a.label;
    $("retryKey").hidden = output.hidden = false;
    const canRestore = !lookup && !keys.length && defaults(a, mode).length > 0;
    $("clearKey").hidden = index === undefined && !canRestore;
    $("clearKey").textContent = canRestore ? "Restore default" : "Remove";
    function finish(next) {
      modal.close();
      if (lookup) {
        $("keySearch").value = "=" + displayKey(next);
        $("keyFilter").value = "All";
        renderShortcuts();
        shortcutNote(
          browserReservation(mode, next) ||
            "Exact key lookup. Clear the search to see all shortcuts.",
        );
        return;
      }
      const remaining = keys.filter((k, i) => i !== index);
      if (next) {
        for (const b of conflicts(mode, a, next))
          assign(
            mode,
            b,
            bindings(b, mode).filter((k) => !collides(k, next)),
          );
        remaining.splice(index ?? remaining.length, 0, next);
      }
      assign(mode, a, remaining);
      saveKeys();
    }
    function preview() {
      output.textContent = value ? displayKey(value) : "Press keys…";
      let issue = "";
      if (value && !lookup) {
        issue = reservation(mode, value, a);
        if (keys.some((k, i) => i !== index && collides(k, value)))
          issue = "This action already uses that key or prefix.";
      }
      const other = !lookup && value && !issue ? conflicts(mode, a, value) : [];
      apply.disabled = !value || !!issue;
      apply.textContent = lookup ? "Find" : other.length ? "Reassign" : "Apply";
      note.classList.toggle("problem", !!issue || !!other.length);
      note.textContent =
        issue ||
        (other.length
          ? "Reassigning removes the conflicting shortcut from " +
            other.map((b) => b.label).join(", ") +
            "."
          : lookup
            ? "Press keys or Ctrl+click the box above. On Mac, use Cmd+click. Esc cancels."
            : "Press a combination" +
              (mode === "vim" ? " or a Vim sequence" : "") +
              ". Backspace clears. Esc cancels.");
    }
    $("retryKey").onclick = () => {
      value = "";
      preview();
    };
    output.onclick = lookup
      ? (e) => {
          if (e.ctrlKey || e.metaKey) {
            value = e.metaKey ? "Cmd+Click" : "Ctrl+Click";
            preview();
          }
        }
      : null;
    $("clearKey").onclick = canRestore
      ? () => {
          modal.close();
          resetAction(a);
        }
      : () => finish("");
    apply.onclick = () => finish(value);
    modal.onkeydown = (e) => {
      if (e.isComposing || e.key === "Tab" || e.key === "Escape") return;
      let key = keyName(e);
      // The guide also includes Mac-specific keys and Vim motions ending in a
      // named key (z Enter, g Up). Keep shortcut assignment normalized as before.
      if (lookup && key && key.length > 1 && e.target === output) {
        const listed = (k) =>
          lessons.some(
            (l) => (l.mode === "both" || l.mode === mode) && l.keys.includes(k),
          );
        const cmd = key.replace(/^Ctrl\+/, "Cmd+");
        if (e.metaKey && listed(cmd)) key = cmd;
        if (value && listed(value + " " + key)) {
          consume(e);
          value += " " + key;
          preview();
          return;
        }
      }
      if (
        e.key === "Enter" &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        if (e.target.tagName === "BUTTON") return;
        if (value) {
          e.preventDefault();
          apply.click();
          return;
        }
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || !key) return;
      if (key === "Backspace" && !lookup) {
        if (index !== undefined) finish("");
        else {
          value = "";
          preview();
        }
        return;
      }
      const leader =
        mode === "vim" &&
        e.key === vimOptions.leader &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey;
      if (leader && !value) value = "Leader ";
      else if (leader && value === "Leader ") value = doubleLeader;
      else if (
        value === doubleLeader &&
        key.length === 1 &&
        vimOptions.leader !== " "
      )
        value = "Leader " + vimOptions.leader + key;
      else if (
        key.length === 1 &&
        (value.startsWith("Leader ") || !validChord.test(value))
      )
        value += key;
      else if (value.startsWith(":") && key === "Space") value += " ";
      else value = key;
      preview();
    };
    preview();
    modal.showModal();
    output.focus();
  }
  $("cancelKey").onclick = () => $("capture").close();
  $("keyFilter").onchange = $("keySearch").oninput = () => {
    $("shortcuts").scrollTop = 0;
    renderShortcuts();
    shortcutNote();
  };
  $("lookupKey").onclick = () => record();
  $("resetKeys").onclick = () => {
    const { mode } = editorPrefs;
    confirmKeys(
      "Reset " + modeName(mode) + " shortcuts?",
      "Restore default keys, autocomplete, formatting and symbol settings for this mode." +
        (touchEditor ? " This resets touch controls." : "") +
        (mode === "vim"
          ? " Vim returns to the " + vimPreset().label + " preset."
          : ""),
      "Reset",
      () => {
        overrides[mode] = {};
        overrides.completion[mode] = {};
        overrides.format[mode] = {};
        overrides.analysis[mode] = {};
        overrides.touch[mode] = {};
        if (mode === "vim") overrides.options = {};
        saveKeys();
        showGuide();
      },
    );
  };
  $("copyKeys").onclick = () => {
    const { mode } = editorPrefs;
    const from = mode === "vim" ? "standard" : "vim";
    confirmKeys(
      "Copy " + modeName(from) + " shortcuts?",
      "Replace compatible combinations in " +
        modeName(mode) +
        ". Vim sequences and protected keys stay in place. Conflicts are skipped.",
      "Copy",
      () => {
        let copied = 0,
          skipped = 0;
        for (const a of actions) {
          const keys = bindings(a, from).filter((k) => validChord.test(k));
          if (!keys.length) continue;
          const allowed = keys.filter(
            (k) => !reservation(mode, k, a) && !conflicts(mode, a, k).length,
          );
          skipped += keys.length - allowed.length;
          if (!allowed.length) continue;
          copied += allowed.length;
          assign(mode, a, [
            ...bindings(a, mode).filter((k) => !validChord.test(k)),
            ...allowed,
          ]);
        }
        saveKeys(copied + " combinations copied, " + skipped + " skipped.");
      },
    );
  };
  $("vimPreset").onchange = (e) => {
    overrides.vimPreset = e.target.value;
    saveKeys(
      "Applied " +
        vimPreset().label +
        " defaults. Starred changes take priority.",
    );
    if (
      actions.some((a) =>
        bindings(a).some((key) => conflicts("vim", a, key).length),
      )
    )
      shortcutNote(
        "Your shortcuts take priority. Choose Conflicts to see overlapping defaults.",
      );
  };
  function setVimOption(name, value) {
    if (value === defaultVim()[name]) delete overrides.options[name];
    else overrides.options[name] = value;
    saveKeys();
  }
  $("leader").onchange = (e) => {
    const custom = e.target.value === "custom";
    $("leaderKey").hidden = !custom;
    if (custom) return $("leaderKey").focus();
    setVimOption("leader", e.target.value);
  };
  $("leaderKey").onchange = (e) => {
    if (!validLeader(e.target.value)) {
      showGuide();
      return shortcutNote(
        "Choose a punctuation key such as minus, underscore or backslash.",
      );
    }
    setVimOption("leader", e.target.value);
  };
  $("leaderTime").onchange = (e) => {
    if (e.target.checkValidity() && e.target.value)
      setVimOption("timeout", Number(e.target.value));
    else e.target.value = vimOptions.timeout;
  };
  $("leaderHelp").onchange = (e) => setVimOption("hints", e.target.checked);
  $("sharedKeys").onchange = (e) => setVimOption("shared", e.target.checked);
  $("relativeNumbers").onchange = (e) =>
    setVimOption("relative", e.target.checked);
  function setModeOption(group, name, checked) {
    const { mode } = editorPrefs,
      options = overrides[group][mode];
    if (checked === optionDefaults[group](mode)[name]) delete options[name];
    else options[name] = checked;
    if (group === "touch" && !$("settings").open) {
      editorPrefs.save();
      updateTouchTools();
    } else saveKeys();
  }
  for (const group of Object.keys(optionDefaults)) {
    $(group + "Options").onchange = ({ target: { name, checked } }) =>
      setModeOption(group, name, checked);
  }

  // Output belongs to the console, independent of the current editing mode.
  function showOutputOptions() {
    const mode = editorPrefs.outputScroll ?? "follow";
    for (const input of settings.outputScroll) {
      input.checked = input.value === mode;
      markModified(
        input.nextElementSibling,
        input.checked && mode !== "follow",
      );
    }
    $("outputScrollNote").textContent = {
      follow:
        "Keep the last line in view. Scroll up to pause and back to the bottom to resume.",
      return:
        "Return to the first line at the end only if still following. Scroll up to pause and back to the bottom to resume.",
      top: "Start at the first line. New output won’t move your view, even at the bottom.",
    }[mode];
  }
  $("outputOptions").onchange = () => {
    const mode = settings.outputScroll.value;
    editorPrefs.outputScroll = mode === "follow" ? undefined : mode;
    editorPrefs.save();
    showOutputOptions();
    shortcutNote(
      "Output scrolling applies to the next run in both editing modes.",
    );
  };
  showOutputOptions();

  // A single set of document decorations serves both keymaps. Bookmarks have
  // zero source length, so edits, yanks, selections and compilation use plain text.
  const inlayDefaults = { enabled: true, ...DEFAULT_INLAY_HINTS };
  const inlayOptions = { ...inlayDefaults };
  for (const name of Object.keys(inlayOptions)) {
    if (typeof editorPrefs.inlays?.[name] === "boolean")
      inlayOptions[name] = editorPrefs.inlays[name];
  }
  const inlayControls = $("inlayOptions");
  function showInlayOptions() {
    for (const input of inlayControls.querySelectorAll("input")) {
      const name = input.name;
      input.checked = inlayOptions[name];
      input.disabled =
        (name !== "enabled" && !inlayOptions.enabled) ||
        ((name === "hideRedundant" || name === "hideSingle") &&
          !inlayOptions.parameters);
      markModified(
        input.nextElementSibling,
        input.checked !== inlayDefaults[name],
      );
    }
  }
  function setInlayOption(name, value) {
    inlayOptions[name] = value;
    // The visibility switch is independent of the chosen hint categories.
    editorPrefs.inlays = Object.fromEntries(
      Object.entries(inlayOptions).filter(([k, v]) => v !== inlayDefaults[k]),
    );
    editorPrefs.save();
    showInlayOptions();
    scheduleInlays(true);
  }
  function toggleInlays() {
    setInlayOption("enabled", !inlayOptions.enabled);
    notify(inlayOptions.enabled ? "Inlay hints on" : "Inlay hints off");
  }
  inlayControls.onchange = ({ target }) => {
    setInlayOption(target.name, target.checked);
    shortcutNote();
  };
  showInlayOptions();

  let inlayTimer,
    inlayRevision = 0,
    inlayTask,
    inlayMarks = [];
  function clearInlays() {
    for (const mark of inlayMarks) mark.clear();
    inlayMarks = [];
  }
  function renderInlays(doc, hints) {
    editor.operation(() => {
      clearInlays();
      for (const {
        position: { line, character: ch },
        label,
        kind,
        tooltip,
      } of hints) {
        if (!label || line >= doc.lineCount() || ch > doc.getLine(line).length)
          continue;
        const widget = el(
          "span",
          label,
          "inlayHint " + (kind === 1 ? "type" : "parameter"),
        );
        widget.title = tooltip?.value || tooltip || label;
        widget.setAttribute("aria-hidden", "true");
        // Keep the caret on the next source character, beyond the label.
        inlayMarks.push(
          doc.setBookmark({ line, ch }, { widget, handleMouseEvents: true }),
        );
      }
    });
  }
  function scheduleInlays(reset = false) {
    if (reset) scheduleSymbols();
    clearTimeout(inlayTimer);
    const id = ++inlayRevision,
      doc = editor.getDoc();
    if (reset) editor.operation(clearInlays);
    if (
      language === "rs" ||
      doc !== sourceDoc ||
      loadFailed ||
      !inlayOptions.enabled ||
      !(inlayOptions.types || inlayOptions.parameters || inlayOptions.fields)
    )
      return;
    inlayTimer = setTimeout(
      async () => {
        // Keep at most one background request in flight. Drop intervening edits
        // while a large C++ preamble or the compiler is loading.
        if (compilerTask) await compilerTask;
        if (inlayTask) await inlayTask;
        if (id !== inlayRevision || loadFailed || doc !== editor.getDoc())
          return;
        inlayTask = playground
          .lsp({
            ...buildOptions(),
            method: "inlayHint",
            source: doc.getValue(),
            hints: inlayOptions,
          })
          .catch(() => []);
        const hints = await inlayTask;
        inlayTask = null;
        if (id === inlayRevision && doc === editor.getDoc())
          renderInlays(doc, hints);
      },
      reset ? 100 : 450,
    );
  }
  // CodeMirror normally sticks a right-moving caret to the preceding glyph.
  // At an inlay that would put the cursor before the label instead of the code.
  editor.on("beforeSelectionChange", (cm, selection) => {
    if (!inlayMarks.length || selection.ranges.length !== 1) return;
    const range = selection.ranges[0],
      pos = range.head;
    if (
      pos.sticky !== "before" ||
      !range.empty() ||
      !cm.findMarksAt(pos).some((m) => inlayMarks.includes(m))
    )
      return;
    const caret = CM.Pos(pos.line, pos.ch, "after");
    selection.update([{ anchor: caret, head: caret }]);
  });
  editor.on("swapDoc", () => scheduleInlays(true));
  editor.on("changes", (cm, changes) => {
    if (cm.getDoc() !== sourceDoc) return;
    // Keep the rest of the page still while typing. CodeMirror moves the
    // unaffected bookmarks with their lines until the next complete result.
    cm.operation(() => {
      inlayMarks = inlayMarks.filter((mark) => {
        const at = mark.find();
        if (!at) return false;
        if (
          !changes.some(
            (c) =>
              at.line >= c.from.line &&
              at.line < c.from.line + c.text.length &&
              (at.line > c.from.line || at.ch >= c.from.ch),
          )
        )
          return true;
        mark.clear();
        return false;
      });
    });
    scheduleInlays();
  });

  // Background queries share the current document snapshot with hover and
  // inlays. Retire results on changes of document, language, standard or text.
  function symbolSnapshot() {
    const doc = editor.getDoc(),
      generation = doc.changeGeneration(),
      context = contextId(),
      version = revision;
    return () =>
      editor.getDoc() === doc &&
      contextId() === context &&
      revision === version &&
      doc.isClean(generation);
  }
  const semanticClasses = {
    type: "Type",
    struct: "Type",
    enum: "Type",
    class: "Type",
    typeParameter: "Type",
    namespace: "Type",
    function: "Function",
    method: "Function",
    builtin: "Function",
    parameter: "Parameter",
    property: "Field",
    enumMember: "Constant",
    errorTag: "Constant",
    constant: "Constant",
    variable: "Variable",
  };
  let occurrenceTimer,
    occurrenceTask,
    occurrenceId = 0,
    occurrenceMarks = [];
  let symbolTimer,
    symbolTask,
    symbolId = 0,
    symbolMarks = [];
  function markSymbol(doc, range, className) {
    return doc.markText(cmPosition(range.start), cmPosition(range.end), {
      className,
    });
  }
  function highlightOccurrences() {
    const id = ++occurrenceId;
    clearTimeout(occurrenceTimer);
    if (occurrenceMarks.length)
      editor.operation(() => {
        for (const mark of occurrenceMarks) mark.clear();
        occurrenceMarks = [];
      });
    if (
      projectAssistance() ||
      !modeOptions("analysis").occurrences ||
      editor.somethingSelected()
    )
      return;
    const pos = editor.getCursor(),
      line = editor.getLine(pos.line);
    if (
      !/[\p{ID_Continue}$]/u.test(
        line.slice(Math.max(0, pos.ch - 1), pos.ch + 1),
      )
    )
      return;
    occurrenceTimer = setTimeout(async () => {
      if (occurrenceTask) await occurrenceTask;
      if (id !== occurrenceId || projectAssistance()) return;
      const current = symbolSnapshot();
      occurrenceTask = languageQuery("documentHighlight", pos).catch(() => []);
      const matches = await occurrenceTask;
      occurrenceTask = null;
      if (id !== occurrenceId || !current() || !matches?.length) return;
      editor.operation(() => {
        occurrenceMarks = matches.map(({ range }) =>
          markSymbol(editor.getDoc(), range, "symbolHit"),
        );
      });
    }, 300);
  }
  function scheduleSymbols() {
    highlightOccurrences();
    clearTimeout(symbolTimer);
    const id = ++symbolId,
      doc = editor.getDoc();
    if (symbolMarks.length)
      editor.operation(() => {
        for (const mark of symbolMarks) mark.clear();
        symbolMarks = [];
      });
    if (projectAssistance() || !modeOptions("analysis").semantic) return;
    symbolTimer = setTimeout(async () => {
      if (symbolTask) await symbolTask;
      if (id !== symbolId || projectAssistance()) return;
      const current = symbolSnapshot(),
        pos = editor.getCursor();
      symbolTask = languageQuery("semanticTokens", pos).catch(() => []);
      const tokens = await symbolTask;
      symbolTask = null;
      if (id !== symbolId || !current()) return;
      editor.operation(() => {
        for (const { range, kind } of tokens ?? []) {
          if (semanticClasses[kind])
            symbolMarks.push(
              markSymbol(doc, range, "semantic" + semanticClasses[kind]),
            );
        }
      });
    }, 500);
  }
  editor.on("cursorActivity", highlightOccurrences);
  editor.on("changes", scheduleSymbols);

  function restoreEditorSettings() {
    settings.bindings.value = editorPrefs.mode;
    setBindings(editorPrefs.mode === "vim");
    updateLineNumbers();
    refreshKeymap();
    updateShortcutHints();
    if (touchEditor) updateTouchTools();
    if (language) {
      updateStatusBar();
      scheduleSymbols();
      refreshStyleWarnings();
    }
  }
  $("settingsForm").onsubmit = (e) => {
    e.preventDefault();
    if (e.submitter && document.activeElement !== $("keySearch"))
      $("settings").close();
  };
  settings.bindings.forEach(
    (radio) =>
      (radio.onchange = () => {
        editorPrefs.mode = radio.value;
        editorPrefs.save();
        restoreEditorSettings();
        showGuide();
      }),
  );
  $("doneKeys").onclick = () => $("settings").close();
  $("openSettings").onclick = () => {
    editor.closeHint();
    hideSignature();
    hideHover();
    $("keySearch").value = "";
    $("keyFilter").value = "All";
    showGuide();
    $("settings").showModal();
    $("keySearch").focus();
  };
  $("settings").onclose = () => editor.focus();

  // The command palette searches local actions and files immediately. Reference
  // matches arrive from the same offline worker as the reader's search field.
  const picker = $("picker"),
    pickerQuery = $("pickerQuery"),
    pickerList = $("pickerList");
  const pickerFilters = $("pickerFilters");
  let pickerFilter = "all",
    pendingSearch;
  let pickerKind = "",
    choices = [],
    choiceIndex = 0;
  const pickerNames = {
    commands: "Command palette",
    quick: "Quick open",
    line: "Go to line",
    lineIssues: "Problems on this line",
    references: "Find references",
    symbols: "Go to symbol",
    problems: "Problems",
    language: "Switch language",
    standard: "Switch standard",
    example: "Choose example",
    signals: "Send signal",
  };
  function showingProblems() {
    return pickerKind === "lineIssues" || pickerKind === "problems";
  }
  function problemList() {
    return diagnostics
      .slice()
      .sort(
        (a, b) =>
          a.path.localeCompare(b.path) ||
          a.line - b.line ||
          a.ch - b.ch ||
          a.warning - b.warning,
      );
  }
  function visitIssue(issue) {
    if (!diagnostics.includes(issue)) return;
    if (editor.getDoc() !== issue.doc) openFile(issue.path);
    jumpTo({ line: issue.line, ch: issue.ch });
    notify(issue.message);
  }
  function visitProblem(backwards, errors) {
    const pos = editor.getCursor(),
      issues = problemList().filter((d) => !errors || !d.warning);
    if (backwards) issues.reverse();
    const next = issues.find((d) => {
      const order = d.path.localeCompare(filePath || "") || CM.cmpPos(d, pos);
      return backwards ? order < 0 : order > 0;
    });
    visitIssue(next || issues[0]);
  }
  function fileChoices() {
    const detail = pickerKind === "commands" ? "File" : "";
    return bufferPaths().map((path) => ({
      label: bufferName(path),
      detail: path === activeBuffer() ? "Current file" : detail,
      run: () => goToFile(path),
    }));
  }
  function exampleChoices() {
    const reason = idle(),
      lang = language;
    return Object.entries(examples[lang]).map(([label, spec]) => ({
      label,
      detail: ["Example", spec.group, spec.section].filter(Boolean).join(" · "),
      reason,
      run: () => select(lang, label),
    }));
  }
  function pickerItems(query) {
    switch (pickerKind) {
      case "references":
      case "symbols":
        return symbolChoices.slice();
      case "commands": {
        const items =
          pickerFilter === "all" || pickerFilter === "commands"
            ? actions
                .filter(
                  (a) =>
                    a.scope !== "reader" &&
                    a.id !== "commands" &&
                    relevantCommand(a),
                )
                .map((a) => ({
                  label: a.label,
                  detail: a.group,
                  reason: a.unavailable(),
                  keys: bindings(a).map(displayKey).join("  "),
                  run: () => invoke(a),
                }))
            : [];
        if (pickerFilter === "all" || pickerFilter === "files")
          items.push(...fileChoices());
        if (pickerFilter === "examples" || (pickerFilter === "all" && query))
          items.push(...exampleChoices());
        return items;
      }
      case "quick":
        return fileChoices();
      case "line": {
        const match = /^(\d+)(?::(\d+))?$/.exec(query);
        if (!match || +match[1] < 1 || +match[1] > editor.lineCount())
          return [];
        const line = Number(match[1]) - 1,
          ch = Math.min(
            editor.getLine(line).length,
            Math.max(0, Number(match[2] || 1) - 1),
          );
        return [
          {
            label: "Line " + (line + 1) + ", column " + (ch + 1),
            detail: editor.getLine(line),
            run: () => jumpTo({ line, ch }),
          },
        ];
      }
      case "problems":
      case "lineIssues": {
        const filter = $("severity").value;
        const items = problemList()
          .filter(
            (d) =>
              (pickerKind === "problems" ||
                (d.doc === editor.getDoc() &&
                  d.line === editor.getCursor().line)) &&
              (filter === "All" || d.warning === (filter === "Warnings")),
          )
          .map((d) => ({
            label: d.message,
            detail:
              (d.warning ? "Warning" : "Error") +
              " · " +
              (d.path || sourceName()) +
              ":" +
              (d.line + 1) +
              ":" +
              (d.ch + 1),
            run: () => visitIssue(d),
          }));
        return pickerKind === "lineIssues" && filter === "All"
          ? symbolChoices.concat(items)
          : items;
      }
      case "signals":
        return [...signalMenu.querySelectorAll("button")].map((b) => ({
          label: b.firstChild.textContent,
          detail: b.lastChild.textContent,
          run: () => sendSignal(b.lastChild.textContent),
        }));
      case "language":
        return Object.entries({
          c: "C",
          cpp: "C++",
          zig: "Zig",
          rs: "Rust",
        }).map(([lang, label]) => ({ label, run: () => select(lang) }));
      case "standard": {
        const menu = standards[language];
        return [...menu.options].map((opt) => ({
          label: opt.text,
          run: () => {
            menu.value = opt.value;
            menu.onchange();
          },
        }));
      }
      case "example":
        return exampleChoices();
      default:
        return [];
    }
  }
  function scoreMatch(item, query) {
    const label = item.label.toLowerCase(),
      text = [label, item.detail, item.keys].join(" ").toLowerCase();
    // Exact commands and files come first. Exact reference names come next,
    // then local prefixes, other documentation hits and fuzzy matches.
    if (pickerKind === "commands" && label === query) return -2;
    if (label.startsWith(query)) return 0;
    if (text.includes(query)) return 1;
    let index = 0,
      gaps = 0;
    for (const char of query) {
      const next = label.indexOf(char, index);
      if (next < 0) return Infinity;
      gaps += next - index;
      index = next + 1;
    }
    return 2 + gaps;
  }
  function choose(index) {
    if (!choices.length) return;
    pickerList.children[choiceIndex]?.setAttribute("aria-selected", "false");
    choiceIndex = (index + choices.length) % choices.length;
    const row = pickerList.children[choiceIndex];
    row.setAttribute("aria-selected", "true");
    pickerQuery.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  }
  function acceptChoice(index) {
    const item = choices[index];
    if (!item || item.reason) return;
    picker.close();
    item.run();
  }
  function referenceChoice(match, query) {
    const man = match.path === "man",
      label = match.key;
    const group = man
      ? "Man pages"
      : language === "zig"
        ? "Zig std"
        : editionName() + " reference";
    const detail = [
      group,
      match.header ? "<" + match.header + ">" : match.kind,
      match.available === false ? "Other edition" : "",
    ];
    const name = label.toLowerCase(),
      term = query.replace(/\(\)$/, "");
    const exact =
      name === term ||
      name.replace(/^std(::|\.)/, "") === term ||
      (man && name.slice(0, name.lastIndexOf("(")) === term);
    return {
      label,
      detail: detail.filter(Boolean).join(" · "),
      score: exact ? -1 : 0.5,
      run: () => (man ? openDoc("man", label) : openReference(match)),
    };
  }
  async function searchPalette(request, query) {
    const current = () =>
      picker.open &&
      request === pendingSearch &&
      request.context === contextId();
    if (!current()) return;
    const collection = language === "zig" ? "std" : pickerFilter;
    let matches;
    try {
      matches = await playground.reference({
        ...buildOptions(),
        collection,
        search: query,
      });
    } catch (error) {
      if (!current()) return;
      pendingSearch = null;
      showChoices(
        "Reference search failed. " + error.message,
        request.selected,
      );
      return;
    }
    if (!current()) return;
    pendingSearch = null;
    // Keep the worker's ranking within each group. Broad queries like std::
    // can match thousands of names, so keep the palette short.
    const limit = 60;
    const docs = matches
      .slice(0, limit)
      .map((match) => referenceChoice(match, query));
    if (language === "zig") {
      const topic = zigTopic(query),
        label = "Zig Language Reference";
      if (topic)
        docs.unshift({
          label: query,
          detail: label,
          score: -1,
          run: () => openLanguageTopic(topic),
        });
      if (label.toLowerCase().includes(query))
        docs.unshift({
          label,
          detail: "Reference",
          score: 0,
          run: () => openDoc("langref"),
        });
    }
    choices.push(...docs);
    choices.sort((a, b) => a.score - b.score);
    showChoices(
      matches.length > limit
        ? "Showing " +
            limit +
            " of " +
            matches.length +
            " documentation matches. Type to narrow the list."
        : "",
      request.selected,
    );
    if (request.accept) acceptChoice(choiceIndex);
  }
  function renderPicker() {
    clearTimeout(pendingSearch?.timer);
    pendingSearch = null;
    const query = pickerQuery.value.trim().toLowerCase();
    choices = pickerItems(query);
    if (query && pickerKind !== "line") {
      for (const item of choices) item.score = scoreMatch(item, query);
      choices = choices
        .filter((a) => Number.isFinite(a.score))
        .sort((a, b) => a.score - b.score);
    }
    if (
      pickerKind === "commands" &&
      ((pickerFilter === "all" && query) ||
        pickerFilter === "library" ||
        pickerFilter === "man")
    ) {
      const request = (pendingSearch = { context: contextId() });
      request.timer = setTimeout(() => searchPalette(request, query), 75);
    }
    showChoices(pendingSearch ? "Searching documentation…" : symbolStatus);
  }
  function showChoices(status, selected) {
    $("pickerStatus").textContent = status;
    pickerList.replaceChildren();
    pickerQuery.removeAttribute("aria-activedescendant");
    choices.forEach(({ label, detail, keys, reason }, i) => {
      const row = button(label, () => acceptChoice(i));
      row.id = "choice" + i;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      row.tabIndex = -1;
      row.disabled = !!reason;
      const name = el("span", label);
      if (detail || reason) name.append(el("small", reason || detail));
      row.append(name);
      if (keys) row.append(el("kbd", keys));
      pickerList.append(row);
    });
    if (!choices.length && !status)
      pickerList.append(
        el(
          "p",
          pickerKind === "line"
            ? "Enter a line from 1 to " + editor.lineCount() + "."
            : showingProblems()
              ? "No matching problems."
              : "No results.",
        ),
      );
    choose(
      selected
        ? choices.indexOf(selected)
        : Math.max(
            0,
            choices.findIndex((a) => !a.reason),
          ),
    );
  }
  function filterPalette(filter) {
    pickerFilter = filter;
    for (const button of pickerFilters.children) {
      button.hidden = button.value === "man" && language === "zig";
      button.setAttribute("aria-pressed", String(button.value === filter));
    }
    pickerQuery.placeholder = {
      all: "Search commands, files, examples and documentation…",
      commands: "Search commands…",
      files: "Search by file name or path…",
      examples: "Search examples by name or group…",
      library:
        language === "zig"
          ? "Search Zig std and keywords…"
          : "Search " + editionName() + " reference…",
      man: "Search Linux manual pages…",
    }[filter];
  }
  const symbolKinds = {
    3: "Namespace",
    5: "Class",
    6: "Method",
    7: "Property",
    8: "Field",
    9: "Constructor",
    10: "Enum",
    12: "Function",
    13: "Variable",
    14: "Constant",
    22: "Enum member",
    23: "Struct",
    26: "Type",
  };
  let symbolChoices = [],
    symbolStatus = "",
    pickerRequest = 0;
  async function loadSymbolChoices(kind, id) {
    const method = {
      references: "references",
      symbols: "documentSymbol",
      lineIssues: "codeAction",
    }[kind];
    if (
      !method ||
      projectAssistance() ||
      (method === "codeAction" && (busy || writable()))
    )
      return;
    const current = symbolSnapshot(),
      pos = editor.getCursor(),
      doc = editor.getDoc();
    symbolStatus =
      method === "codeAction"
        ? "Checking for quick fixes…"
        : "Looking up symbols…";
    renderPicker();
    try {
      const results = await languageQuery(method, pos, {
        styleWarnings: modeOptions("analysis").styleWarnings,
      });
      if (!picker.open || id !== pickerRequest) return;
      symbolStatus = "";
      if (!current()) {
        symbolStatus = "Source changed. Reopen to refresh.";
        return;
      }
      for (const item of results ?? []) {
        if (method === "codeAction") {
          symbolChoices.push({
            label: item.title,
            detail: "Quick fix",
            run: () => {
              if (current() && !busy && !writable())
                applySymbolEdits(doc, item.edits);
              else notify("Source changed or unavailable. Reopen quick fixes.");
            },
          });
          continue;
        }
        const path = method === "references" ? item.path || "" : filePath;
        const target = sourceDocument(path);
        if (!target) continue;
        const { line, character } = item.range.start;
        const label =
          item.name || target.getLine(line)?.trim() || "Line " + (line + 1);
        const detail =
          (item.name ? (symbolKinds[item.kind] || "Symbol") + " · " : "") +
          (path || sourceName()) +
          ":" +
          (line + 1) +
          ":" +
          (character + 1);
        symbolChoices.push({
          label,
          detail,
          run: () =>
            current()
              ? definitionAt(pos, { path, range: item.range })
              : notify("Source changed. Reopen to refresh."),
        });
      }
      if (method === "references")
        symbolStatus =
          symbolChoices.length +
          " locations · " +
          (language === "zig"
            ? "Loaded project files"
            : "Current file and resolved declarations");
    } catch (error) {
      if (id === pickerRequest)
        symbolStatus = "Lookup unavailable. " + error.message;
    } finally {
      if (picker.open && id === pickerRequest) renderPicker();
    }
  }
  function pick(kind) {
    const id = ++pickerRequest;
    symbolChoices = [];
    symbolStatus = "";
    pickerKind = kind;
    editor.closeHint();
    hideHover();
    $("pickerTitle").textContent = pickerNames[kind];
    $("severity").hidden = !showingProblems();
    $("severity").value = "All";
    pickerQuery.hidden = showingProblems();
    pickerQuery.value = "";
    pickerQuery.placeholder =
      kind === "line"
        ? "Line or line:column"
        : kind === "quick"
          ? "Search by file name or path…"
          : "Type to filter…";
    pickerFilters.hidden = kind !== "commands";
    if (!pickerFilters.hidden) filterPalette("all");
    const move = vimEnabled
      ? showingProblems()
        ? " or j k"
        : " or Ctrl+P / Ctrl+N"
      : "";
    $("pickerHelp").textContent =
      "↑ ↓" + move + " to move  ·  Enter to choose  ·  Esc to close";
    pickerList.tabIndex = showingProblems() ? 0 : -1;
    picker.showModal();
    (showingProblems() ? pickerList : pickerQuery).focus();
    renderPicker();
    loadSymbolChoices(kind, id);
  }
  function refreshProblems() {
    if (picker.open && showingProblems()) renderPicker();
  }
  $("closePicker").onclick = () => picker.close();
  pickerFilters.onclick = (e) => {
    if (!e.target.value) return;
    filterPalette(e.target.value);
    pickerQuery.focus();
    renderPicker();
  };
  $("severity").onchange = pickerQuery.oninput = renderPicker;
  function listDirection(e) {
    if (e.key === "ArrowDown") return 1;
    if (e.key === "ArrowUp") return -1;
    if (!vimEnabled || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)
      return 0;
    return e.key === "n" ? 1 : e.key === "p" ? -1 : 0;
  }
  picker.onkeydown = (e) => {
    if (
      e.isComposing ||
      e.target === $("severity") ||
      e.target === $("closePicker") ||
      pickerFilters.contains(e.target)
    )
      return;
    const vim =
      showingProblems() && vimEnabled && !e.ctrlKey && !e.altKey && !e.metaKey;
    const step =
      listDirection(e) ||
      (vim && e.key === "j" ? 1 : vim && e.key === "k" ? -1 : 0);
    if (step) {
      choose(choiceIndex + step);
      if (pendingSearch) pendingSearch.selected = choices[choiceIndex];
    } else if (e.key === "Enter") {
      // An exact local match or an explicit selection is already final. Wait
      // for the worker before accepting a provisional fuzzy match.
      if (
        pendingSearch &&
        !pendingSearch.selected &&
        choices[choiceIndex]?.score !== -2
      )
        pendingSearch.accept = true;
      else acceptChoice(choiceIndex);
    } else if (e.key === "Escape") picker.close();
    else return;
    e.preventDefault();
  };
  function focusPanel(id) {
    workspace.classList.remove("open");
    // The roadmap can narrow a desktop editor enough to overlay the file tree.
    if (innerWidth > 880 && workspace.clientWidth <= 1010)
      workspace.classList.add("closed");
    if (id === "editor") return editor.focus();
    showPanels(true);
    if (id === "build" || id === "output")
      selectConsole(id === "build" ? build : output);
    if (id === "programArgs" || id === "stdin") selectInput($(id));
    $(id).focus();
  }
  function focusTree() {
    if ($("tree").contains(document.activeElement)) {
      workspace.classList.remove("open");
      workspace.classList.add("closed");
      return editor.focus();
    }
    if (mobile.matches) workspace.classList.add("open");
    else workspace.classList.remove("closed");
    (fileRows.get(activeBuffer()) || fileRows.get("")).item.focus();
  }
  let treePrefix = 0;
  $("tree").addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    const entries = [...fileRows],
      i = entries.findIndex(([, entry]) => entry.item === e.target);
    if (i < 0) return;
    const [path, { item, row, folder }] = entries[i];
    const focus = (index) => entries[index]?.[1].item.focus();
    let key = e.key;
    if (vimEnabled) {
      if (key === "g") {
        if (performance.now() > treePrefix) {
          treePrefix = performance.now() + vimOptions.timeout;
          return;
        }
        key = "Home";
      }
      treePrefix = 0;
      key =
        {
          h: "ArrowLeft",
          j: "ArrowDown",
          k: "ArrowUp",
          l: "ArrowRight",
          G: "End",
          q: "Escape",
        }[key] || key;
    }
    switch (key) {
      case "ArrowUp":
        focus(i - 1);
        break;
      case "ArrowDown":
        focus(i + 1);
        break;
      case "Home":
        focus(0);
        break;
      case "End":
        focus(entries.length - 1);
        break;
      case "ArrowLeft":
        if (folder && expanded.has(path)) item.click();
        else if (parent(path)) fileRows.get(parent(path))?.item.focus();
        break;
      case "ArrowRight":
        if (folder && !expanded.has(path)) item.click();
        else if (folder && entries[i + 1] && parent(entries[i + 1][0]) === path)
          focus(i + 1);
        break;
      case "Enter":
        folder ? item.click() : goToFile(path);
        break;
      case "Escape":
        focusPanel("editor");
        break;
      case "F2":
        if (path && !busy) rename(path);
        break;
      case "F10":
        if (!e.shiftKey) return;
        showMenu(row.lastElementChild, path);
        break;
      default:
        return;
    }
    consume(e);
  });
  function editLines(direction) {
    if (editor.listSelections().length !== 1)
      return notify("Select a single range of lines.");
    const { anchor, head } = editor.listSelections()[0];
    const from = editor.getCursor("from"),
      to = editor.getCursor("to");
    const first = from.line,
      last = to.line - (to.line > first && !to.ch ? 1 : 0);
    const end = (line) => ({ line, ch: editor.getLine(line).length });
    editor.operation(() => {
      if (!direction && editor.somethingSelected()) {
        const text = editor.getSelection(),
          start = editor.indexFromPos(to);
        editor.replaceRange(text, to);
        editor.setSelection(to, editor.posFromIndex(start + text.length));
        return;
      }
      const start = first + Math.min(direction, 0),
        stop = last + Math.max(direction, 0);
      if (start < 0 || stop >= editor.lineCount()) return;
      const lines = editor
        .getRange({ line: start, ch: 0 }, end(stop))
        .split("\n");
      if (direction < 0) lines.push(lines.shift());
      else if (direction > 0) lines.unshift(lines.pop());
      else lines.push(lines[0]);
      editor.replaceRange(lines.join("\n"), { line: start, ch: 0 }, end(stop));
      const shift = (pos) =>
        pos.line + (direction || 1) >= editor.lineCount()
          ? end(editor.lastLine())
          : { line: pos.line + (direction || 1), ch: pos.ch };
      editor.setSelection(shift(anchor), shift(head));
    });
  }
  // Ex edits, including :substitute, can run outside CodeMirror's key handler.
  editor.on("beforeChange", (cm, change) => {
    if (cm.getOption("readOnly")) change.cancel();
  });

  editor.on("renderLine", (cm, line, pre) => {
    if (cm.getMode().name !== "source") return;
    const width = cm.getOption("tabSize"),
      indent = CM.countColumn(line.text, null, width);
    if (indent >= width) {
      pre.classList.add("guides");
      pre.style.setProperty(
        "--indent",
        Math.floor(indent / width) * width + "ch",
      );
    }
  });
  let suggestionTimer;
  if (touchEditor) {
    // Never leave an old row tappable while the next query is in flight.
    editor.on("cursorActivity", (cm) => cm.closeHint());
    for (const event of ["blur", "swapDoc"])
      editor.on(event, (cm) => {
        clearTimeout(suggestionTimer);
        cm.closeHint();
      });
  }
  editor.on("inputRead", (cm, change) => {
    if (vimEnabled && cm.getOption("keyMap") !== "vim-insert") return;
    if (
      change.origin !== "+input" &&
      !(touchEditor && change.origin === "*compose")
    )
      return;
    if (binary || library || (filePath && !projectSource(filePath))) return;
    const cur = cm.getCursor(),
      before = cm.getLine(cur.line).slice(0, cur.ch);
    if (/string|comment/.test(cm.getTokenTypeAt(cur))) return;
    if ((language === "zig" ? /[.@]$/ : /(?:\.|->|::)$/).test(before))
      cm.closeHint();
    // Keep Tab available for the next field when replacing an identifier.
    // Inside a statement body the usual suggestions are useful again.
    else if (
      (activeSnippet && !activeSnippet.body) ||
      (!touchEditor && cm.state.completionActive) ||
      !/(?:\w{2}|@|std::|std(?:\.\w+)*\.)$/.test(before)
    )
      return;
    if (!touchEditor) return cm.showHint();
    clearTimeout(suggestionTimer);
    suggestionTimer = setTimeout(() => {
      if (
        cm.hasFocus() &&
        !cm.state.completionActive &&
        !cm.somethingSelected() &&
        CM.cmpPos(cur, cm.getCursor()) === 0
      )
        cm.showHint();
    }, 120);
  });
  function position() {
    const { line, ch } = editor.getCursor();
    $("position").textContent = "Ln " + (line + 1) + ", Col " + (ch + 1);
  }
  editor.on("cursorActivity", position);
  new ResizeObserver(() => {
    editor.refresh();
    if (debugHighlight?.doc === editor.getDoc()) {
      const line = debugHighlight.doc.getLineNumber(debugHighlight.line);
      if (line != null) editor.scrollIntoView({ line, ch: 0 }, 32);
    }
  }).observe($("editor"));

  // Return to the exact editable file or read-only library view.
  const jumps = [],
    futureJumps = [];
  function currentLocation(pos = editor.getCursor()) {
    const { left, top, anchor } =
      library?.web?.position() ?? editor.getScrollInfo();
    return {
      library,
      path: filePath,
      pos,
      left,
      top,
      anchor,
      raw: !!library?.raw && library.doc === library.raw,
    };
  }
  function canNavigate(dir) {
    return (dir < 0 ? jumps : futureJumps).length > 0;
  }
  let navigationId = 0;
  function applySymbolEdits(doc, edits) {
    const ordered = edits
      .slice()
      .sort((a, b) =>
        CM.cmpPos(cmPosition(b.range.start), cmPosition(a.range.start)),
      );
    doc.changeGeneration(true);
    editor.operation(() => {
      for (const { range, newText } of ordered)
        doc.replaceRange(
          newText,
          cmPosition(range.start),
          cmPosition(range.end),
          "*symbol-edit",
        );
    });
    editor.focus();
  }

  function renameSymbol() {
    const doc = editor.getDoc(),
      pos = doc.getCursor(),
      current = symbolSnapshot();
    const { anchor, head } = editor.findWordAt(pos);
    const old = doc.getRange(anchor, head);
    if (!/^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(old))
      return notify("Place the cursor on an identifier.");
    editor.closeHint();
    hideHover();
    const dialog = $("renameDialog"),
      input = $("renameName"),
      preview = $("renamePreview"),
      status = $("renameStatus"),
      submit = $("submitRename");
    let edits,
      request = 0;
    function reset() {
      request++;
      edits = null;
      preview.replaceChildren();
      status.textContent =
        "Preview changes to " + old + " in " + (filePath || sourceName()) + ".";
      submit.textContent = "Preview";
      submit.disabled = input.value === old || !input.value;
    }
    input.value = old;
    input.oninput = reset;
    reset();
    $("cancelRename").onclick = () => dialog.close();
    dialog.onclose = () => {
      request++;
      editor.focus();
    };
    $("renameForm").onsubmit = async (event) => {
      event.preventDefault();
      if (busy || writable() || !current()) {
        status.textContent = "Source changed or unavailable. Reopen Rename.";
        submit.disabled = true;
        return;
      }
      if (edits) {
        dialog.close();
        applySymbolEdits(doc, edits);
        return;
      }
      const newName = input.value,
        id = ++request;
      submit.disabled = true;
      status.textContent = "Checking references…";
      try {
        const result = await languageQuery("rename", pos, { newName });
        if (id !== request || !dialog.open) return;
        if (!current()) {
          status.textContent = "Source changed. Reopen Rename.";
          return;
        }
        if (
          !result?.length ||
          !result.every(
            ({ range, newText }) =>
              newText === newName &&
              doc.getRange(cmPosition(range.start), cmPosition(range.end)) ===
                old,
          )
        ) {
          status.textContent =
            "No complete rename in this file. Check the symbol and choose an unused name.";
          return;
        }
        const rows = new Map();
        for (const {
          range: { start, end },
        } of result) {
          if (!rows.has(start.line)) rows.set(start.line, []);
          rows
            .get(start.line)
            .push({ from: start.character, to: end.character });
        }
        for (const [number, changes] of [...rows].sort(([a], [b]) => a - b)) {
          const row = el("div"),
            line = doc.getLine(number);
          row.append(el("small", "Line " + (number + 1)));
          let last = 0;
          for (const { from, to } of changes.sort((a, b) => a.from - b.from)) {
            row.append(
              line.slice(last, from),
              el("del", old),
              " → ",
              el("ins", newName),
            );
            last = to;
          }
          row.append(line.slice(last));
          preview.append(row);
        }
        edits = result;
        status.textContent =
          result.length +
          " change" +
          (result.length === 1 ? "" : "s") +
          " in " +
          (filePath || sourceName());
        submit.textContent = "Apply rename";
        submit.disabled = false;
        submit.focus();
      } catch (error) {
        if (id === request) status.textContent = error.message;
      }
    };
    dialog.showModal();
    input.select();
  }

  async function definitionAt(pos, resolved, method = "definition") {
    if (!canQuery()) return;
    editor.closeHint();
    hideHover();
    const id = ++navigationId,
      version = revision;
    const current = () => id === navigationId && version === revision;
    try {
      const target = resolved ?? (await languageQuery(method, pos));
      if (!current()) return;
      if (!target)
        return notify(
          method === "typeDefinition"
            ? "No type definition found."
            : "No definition found.",
        );
      futureJumps.length = 0;
      jumps.push(currentLocation(pos));
      if (jumps.length > 12) jumps.shift();
      if (target.source === undefined) {
        const path = target.path || "";
        if (path && !(lookup(path) instanceof Uint8Array))
          return notify("File no longer available.");
        if (filePath !== path) openFile(path);
      } else if (library?.uri !== target.uri) {
        const path = target.uri.replace(
          /^file:\/\/\/(?:lib|usr\/include)\//,
          "",
        );
        openFile("", false, {
          uri: target.uri,
          path: decodeURIComponent(path),
          doc: new CM.Doc(target.source, modes[language]),
        });
      }
      jumpTo(cmPosition(target.range.start));
    } catch (error) {
      if (current()) notify("Definition unavailable. " + error.message);
    }
  }
  function navigate(dir) {
    if (!canNavigate(dir)) return;
    const [from, to] = dir < 0 ? [jumps, futureJumps] : [futureJumps, jumps];
    const previous = from.pop();
    to.push({ ...currentLocation(), fromCode: !previous.library?.page });
    if (previous.skipped) to.push(...previous.skipped);
    restoreLocation(previous);
  }
  function returnToSource() {
    if (!library?.page) return;
    // Forward should resume the current article in one step. Restore the
    // intervening pages to Back only when the reader is resumed.
    const index = jumps.findLastIndex((loc) => !loc.library?.page);
    const skipped = jumps.splice(index + 1);
    futureJumps.push({ ...currentLocation(), fromCode: true, skipped });
    if (jumps.length) restoreLocation(jumps.pop());
    else {
      openFile("");
      editor.focus();
    }
  }
  function restoreLocation(previous) {
    const tab = previous.library;
    if (tab?.formatted) tab.doc = previous.raw ? tab.raw : tab.formatted;
    openFile(previous.path || "", false, tab);
    if (library?.web) {
      editor.setCursor(previous.pos);
      library.web.restore(previous);
      editor.focus();
      return;
    }
    jumpTo(previous.pos);
    editor.scrollTo(previous.left, previous.top);
  }

  const hoverPopup = $("symbolHover");
  let hoverPosition;
  function placePopup(popup, pos) {
    popup.hidden = false;
    if (touchEditor) {
      if (popup === hoverPopup) hoverPosition = pos;
      // A soft keyboard can shrink or pan just the visual viewport.
      const {
        offsetLeft: x = 0,
        offsetTop: y = 0,
        width = innerWidth,
        height = innerHeight,
      } = window.visualViewport || {};
      const caret = editor.cursorCoords(pos, "window");
      const above = caret.top - y - 12,
        below = y + height - caret.bottom - 12;
      const up = below < Math.min(184, height * 0.4) && above > below;
      const space = Math.min(up ? above : below, height - 12);
      const widthPx = Math.min(width - 12, 480);
      popup.style.width = widthPx + "px";
      popup.style.setProperty("--popup-space", Math.floor(space) + "px");
      popup.style.left =
        x +
        Math.max(6, Math.min(width - widthPx - 6, caret.left - x - 12)) +
        "px";
      const top = up ? caret.top - 6 - popup.offsetHeight : caret.bottom + 6;
      popup.style.top =
        Math.max(y + 6, Math.min(y + height - 6 - popup.offsetHeight, top)) +
        "px";
      return;
    }
    const rect = editor.charCoords(pos, "window");
    const { offsetWidth: w, offsetHeight: h } = popup;
    let left = Math.max(6, Math.min(innerWidth - w - 6, rect.left - 12));
    let top = Math.max(
      6,
      rect.top >= h + 10
        ? rect.top - h - 4
        : Math.min(innerHeight - h - 6, rect.bottom + 4),
    );
    // Keep the completion list clickable when both panels need the same side.
    const menu =
      editor.state.completionActive?.widget?.hints?.getBoundingClientRect();
    if (
      menu &&
      top < menu.bottom &&
      top + h > menu.top &&
      left < menu.right &&
      left + w > menu.left
    ) {
      if (menu.right + w + 10 <= innerWidth) left = menu.right + 4;
      else if (menu.left >= w + 10) left = menu.left - w - 4;
      else if (menu.bottom + h + 10 <= innerHeight) top = menu.bottom + 4;
      else if (menu.top >= h + 10) top = menu.top - h - 4;
    }
    popup.style.left = left + "px";
    popup.style.top = top + "px";
  }

  const signaturePopup = $("signatureHelp"),
    signatureText = $("signatureText"),
    overloads = $("overloads");
  const signatureDocs = $("signatureDocs");
  // Library articles and manuals share the same read-only CodeMirror
  // documents. Searches use the active collection, independently of Find.
  const reader = $("manBar"),
    refQuery = $("refQuery"),
    refResults = $("refResults");
  const docTabs = new Map();
  let referenceTab = null;
  let docRequest = 0,
    searchId = 0,
    searchTimer,
    results = [],
    highlight = 0;
  const editionName = () =>
    standards[language].value === "c2y"
      ? "C2y"
      : standards[language].value.toUpperCase();
  const contextId = () =>
    language === "rs"
      ? "rs"
      : language === "zig"
        ? "zig"
        : language + "/" + standards[language].value;
  const tabId = (collection, key) =>
    JSON.stringify([
      collection === "man" ? null : contextId(),
      collection,
      key,
    ]);
  const inContext = (tab) =>
    !!tab.book ||
    !!tab.manual ||
    (tab.context ? tab.context === contextId() : !!standards[language]);

  // Only the latest page has a tab. Reuse earlier documents while they're
  // reachable through the jump history, including large library indexes.
  function findDoc(collection, key, path) {
    const id = tabId(collection, key);
    const matches = (tab) =>
      tab?.id === id && (!path || tab.page.path === path);
    if (matches(referenceTab)) return referenceTab;
    for (const stack of [jumps, futureJumps]) {
      const previous = stack.findLast((loc) => matches(loc.library));
      if (previous) return previous.library;
    }
  }
  function updateArticleButtons() {
    $("refBack").disabled = !canNavigate(-1);
    $("refForward").disabled = !canNavigate(1);
    updateVimHint();
  }
  $("refBack").onclick = () => navigate(-1);
  $("refForward").onclick = () => navigate(1);
  $("returnToSource").onclick = returnToSource;
  function zigDocName(pos) {
    const line = editor.getLine(pos.line);
    return (
      (line.slice(0, pos.ch).match(/[\w.]+$/)?.[0] ?? "") +
      (line.slice(pos.ch).match(/^\w+/)?.[0] ?? "")
    );
  }
  // ZLS has no declaration for language keywords. Use CodeMirror's token
  // classification so the same words inside comments and strings stay inert.
  const zigKeywordsWithDocs = {
    const: "Variables",
    var: "Variables",
    fn: "Functions",
    return: "Functions",
    pub: "Namespace",
    anytype: "Function-Parameter-Type-Inference",
    test: "Zig-Test",
    threadlocal: "Thread-Local-Variables",
    align: "Alignment",
    asm: "Assembly",
    error: "Errors",
    orelse: "Optionals",
    else: "if",
    packed: "packed-struct",
    inline: "inline-fn",
    extern: "C",
    export: "Exporting-a-C-Library",
  };
  function zigTopic(name) {
    if (Object.hasOwn(zigKeywordsWithDocs, name))
      return zigKeywordsWithDocs[name];
    if (
      /^(try|catch|defer|errdefer|comptime|struct|union|enum|opaque|if|switch|for|while|volatile|unreachable|allowzero)$/.test(
        name,
      )
    )
      return name;
  }
  function zigKeyword(pos) {
    const token = editor.getTokenAt(
      CM.Pos(pos.line, Math.min(editor.getLine(pos.line).length, pos.ch + 1)),
    );
    if (token.type !== "keyword") return;
    const name = token.string;
    const id = zigTopic(name);
    if (id)
      return {
        contents: { value: name },
        languageRefs: [{ id, title: name }],
        keyword: true,
      };
  }
  async function manual(name = "", preferMan = false) {
    if (language === "rs") return openManual(name);
    if (language === "zig") {
      const term = name || zigDocName(editor.getCursor());
      if (!name && canQuery()) {
        const doc = editor.getDoc(),
          version = revision;
        let hover;
        const pos = editor.getCursor();
        try {
          hover = zigKeyword(pos) ?? (await languageQuery("hover", pos));
        } catch {}
        if (
          doc !== editor.getDoc() ||
          version !== revision ||
          document.querySelector("dialog[open]")
        )
          return;
        if (hover?.stdKey) return openReference({ key: hover.stdKey });
        if (hover?.languageRefs?.length)
          return openLanguageTopic(hover.languageRefs[0].id);
      }
      if (term === "std" || term.startsWith("std."))
        return openReference({ key: term });
      return openReference(undefined, term.split(".").at(-1));
    }
    const section = /^(\d\w*)\s+(\S+)$/.exec(name);
    if (section) return openDoc("man", section[2] + "(" + section[1] + ")");
    if (name)
      return openDoc(name.startsWith("std::") ? "library" : "man", name);
    const cursor = editor.getCursor(),
      doc = editor.getDoc(),
      version = revision;
    const word = editor.findWordAt(cursor);
    const fallback = editor.getRange(word.anchor, word.head).trim();
    let hover;
    if (canQuery()) {
      try {
        hover = await languageQuery("hover", cursor);
      } catch {}
    }
    if (
      doc !== editor.getDoc() ||
      version !== revision ||
      document.querySelector("dialog[open]")
    )
      return;
    const selected = hover?.reference,
      manual =
        selected?.manual || hover?.references?.find((r) => r.manual)?.manual;
    if (preferMan && (manual || fallback))
      return openDoc("man", manual || fallback);
    if (selected) return openReference(selected);
    if (manual) return openDoc("man", manual);
    openReference(undefined, fallback);
  }
  function editionNote(item) {
    const line = el("p", undefined, "editionNote");
    if (item.header && item.key !== "<" + item.header + ">")
      line.append(el("code", "<" + item.header + ">"));
    if (item.origin) line.append(el("span", item.origin, "apiOrigin"));
    const detail = item.origin
      ? item.note?.replace(item.origin + ".", "").trim()
      : item.note;
    if (detail) line.append(el("span", detail, "apiDetail"));
    return line;
  }

  function indexPage(collection, names) {
    const key =
      collection === "man" ? "Linux man pages" : editionName() + " reference";
    const lines = [
      key,
      "  " +
        names.length.toLocaleString("en") +
        " entries. Use Find to search this page or select a name to open it.",
    ];
    const styles = [[0, "heading"]],
      links = [],
      indexSections = [];
    const compare = new Intl.Collator("en", { sensitivity: "base" }).compare;
    // Keep the std:: namespace first and group it by the letter after std::.
    const qualified = new Map(),
      globals = new Map();
    for (const name of names) {
      const groups = name.startsWith("std::") ? qualified : globals;
      const letter = name[groups === qualified ? 5 : 0].toUpperCase();
      if (!groups.has(letter)) groups.set(letter, []);
      groups.get(letter).push(name);
    }
    for (const groups of [qualified, globals]) {
      if (!groups.size) continue;
      const prefix = groups === qualified ? "std::" : "",
        targets = new Map();
      indexSections.push({ prefix, targets });
      for (const letter of [...groups.keys()].sort()) {
        lines.push("");
        targets.set(letter, lines.length);
        styles.push([lines.length, "heading"]);
        lines.push(prefix + letter);
        let row = "";
        for (const name of groups.get(letter).sort(compare)) {
          // Four columns, with longer names spanning as many as they need.
          const column = 2 + Math.ceil(row.length / 21) * 21;
          if (row && column + name.length > 86) {
            lines.push(row);
            row = "";
          }
          row = row ? row.padEnd(column) : "  ";
          links.push([lines.length, row.length, name]);
          row += name;
        }
        lines.push(row);
      }
    }
    return {
      key,
      index: true,
      text: lines.join("\n"),
      styles,
      links,
      indexSections,
    };
  }
  function indexLetters(sections) {
    const nav = el("nav", undefined, "indexLetters");
    nav.setAttribute("aria-label", "Jump to index section");
    nav.onkeydown = (event) => {
      if (event.key === "Escape") {
        consume(event);
        editor.focus();
      }
    };
    for (const { prefix, targets } of sections) {
      if (sections.length > 1) nav.append(el("span", prefix || "Global"));
      const row = el("div");
      // Keep missing letters in place and include extra headings such as _.
      for (const letter of new Set([
        ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        ...targets.keys(),
      ])) {
        const line = targets.get(letter),
          name = prefix + letter;
        const link = button(
          line === undefined ? "No entries for " + name : "Jump to " + name,
          () => {
            rememberArticle();
            jumpTo({ line, ch: 0 });
            editor.scrollTo(0, editor.heightAtLine(line, "local") - 12);
          },
        );
        link.textContent = letter;
        link.disabled = line === undefined;
        row.append(link);
      }
      nav.append(row);
    }
    return nav;
  }
  // The manual is the only visible document. Each paragraph, heading, table
  // cell and line of example code maps to a line of CodeMirror's Vim buffer.
  // Ranges preserve inline markup, including syntax-colored spans within code.
  function manualText(main) {
    const lines = [],
      runs = [],
      byNode = new WeakMap();
    let text = "",
      parts = [];
    function flush(force = false) {
      if (!force && !text.trim()) {
        text = "";
        parts = [];
        return;
      }
      lines.push(text.trimEnd());
      runs.push(parts);
      text = "";
      parts = [];
    }
    function visit(node, pre = false) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!pre) node.data = node.data.replace(/\s+/g, " ");
        let offset = 0;
        const records = [];
        for (let piece of node.data.split("\n")) {
          if (offset) flush(true);
          const skip =
            !pre && (!text || text.endsWith(" ")) && piece.startsWith(" ")
              ? 1
              : 0;
          const span = {
            node,
            line: lines.length,
            ch: text.length,
            start: offset + skip,
            end: offset + piece.length,
          };
          records.push(span);
          if (piece.length > skip || pre) parts.push(span);
          text += piece.slice(skip);
          offset += piece.length + 1;
        }
        byNode.set(node, records);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.classList.contains("hdr"))
        return;
      const block =
        /^(H[1-6]|P|LI|UL|OL|DT|DD|PRE|FIGCAPTION|CAPTION|TH|TD|ASIDE|BR)$/.test(
          node.tagName,
        );
      if (block) flush();
      if (node.id) node.dataset.line = lines.length;
      for (const child of node.childNodes)
        visit(child, pre || node.tagName === "PRE");
      if (block) flush();
    }
    visit(main);
    flush();
    function point({ line, ch }, end = false) {
      const row = runs[line];
      const part =
        row.find((r) => ch < r.ch + r.end - r.start + (end ? 1 : 0)) ??
        row.at(-1);
      return [part.node, Math.min(part.end, part.start + ch - part.ch)];
    }
    function range(a, b) {
      const r = document.createRange();
      r.setStart(...point(a));
      r.setEnd(...point(b, true));
      return r;
    }
    function position(node, offset) {
      const part = byNode.get(node)?.find((r) => offset <= r.end);
      if (part)
        return CM.Pos(part.line, part.ch + Math.max(0, offset - part.start));
    }
    // The reader can scroll independently of the Vim cursor. Find the first
    // visible text, including a wrapped row partway through a long paragraph.
    function textTop(pos) {
      const r = document.createRange();
      r.setStart(...point(pos));
      return r.getBoundingClientRect().top;
    }
    function anchorAt(top) {
      function firstVisible(count, at) {
        let lo = 0,
          hi = count;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (textTop(at(mid)) < top) lo = mid + 1;
          else hi = mid;
        }
        return lo;
      }
      let line = firstVisible(lines.length, (i) => CM.Pos(i, 0)),
        ch = 0;
      if (line > 0) {
        const length = lines[line - 1].length;
        const start = firstVisible(length, (i) => CM.Pos(line - 1, i));
        if (start < length) {
          line--;
          ch = start;
        }
      }
      if (line < lines.length) {
        const pos = CM.Pos(line, ch);
        return { pos, offset: textTop(pos) - top };
      }
    }
    return {
      text: lines.join("\n"),
      point,
      position,
      range,
      anchorAt,
      textTop,
    };
  }
  // Autodoc renders both local comments and standard library documentation.
  // Only copy formatting nodes. User-authored comments cannot create actions,
  // navigation targets, embedded media, or attributes in the editor.
  function zigMarkup(html) {
    const template = el("template");
    template.innerHTML = html;
    for (const node of template.content.querySelectorAll("*")) {
      if (
        !/^(P|PRE|CODE|STRONG|EM|UL|OL|LI|TABLE|THEAD|TBODY|TH|TR|TD|H[1-6]|HR|BR|BLOCKQUOTE)$/.test(
          node.tagName,
        )
      ) {
        node.replaceWith(document.createTextNode(node.textContent));
        continue;
      }
      for (const attr of Array.from(node.attributes)) {
        if (node.tagName !== "OL" || attr.name !== "start")
          node.removeAttribute(attr.name);
      }
    }
    return template.content;
  }
  function zigSummary(text) {
    if (!text) return "";
    const first = text
      .trim()
      .split(/\n\s*\n|\n\s*(?:[-*] |\x60{3})/, 1)[0]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\x60([^\x60]+)\x60|\*\*(.+?)\*\*/g, "$1$2")
      .replace(/\s+/g, " ");
    return first.length > 230
      ? first.slice(0, 227).replace(/\s+\S*$/, "") + "…"
      : first;
  }
  function referenceCode(text, spec, render) {
    const pre = el("pre", undefined, "prototype");
    const mode = CM.getMode(editor.options, spec),
      state = CM.startState(mode);
    for (const [i, line] of text.split("\n").entries()) {
      if (i) pre.append("\n");
      const stream = new CM.StringStream(line, 4);
      while (!stream.eol()) {
        stream.start = stream.pos;
        const style = mode.token(stream, state);
        if (stream.pos === stream.start) stream.next();
        pre.append(render(stream.current(), style));
      }
    }
    return pre;
  }
  function zigCode(text, popup = false, reference) {
    const tokens = {
      keyword: "kw",
      string: "str",
      def: "fn",
      function: "fn",
      atom: "null",
      number: "number",
      type: "type",
      comment: "comment",
      builtin: "builtin",
    };
    return referenceCode(text, zigMode, (word, style) => {
      const cls = popup
        ? style && "cm-" + style
        : tokens[style] && "tok-" + tokens[style];
      const node = cls ? el("span", word, cls) : word;
      const linked =
        reference &&
        (style === "builtin" ||
          style === "type" ||
          (style === "variable" && /^[A-Z]/.test(word))) &&
        reference(word, node);
      return linked || node;
    });
  }
  function outline(nav, main) {
    const toc = el("ul");
    nav.append(el("h2", "Contents"), toc);
    return function section(title, sub = false, label = title) {
      const heading = el(sub ? "h3" : "h2", title),
        item = el("li"),
        anchor = el("a", label);
      heading.id = "section-" + toc.childElementCount;
      anchor.href = "#" + heading.id;
      if (sub) item.className = "sub";
      item.append(anchor);
      toc.append(item);
      main.append(heading);
      return heading;
    };
  }
  function articleLink(key, path) {
    const link = el("a", key, "man-link");
    link.href = path ? "#library" : "#man";
    if (path) link.dataset.path = path;
    link.dataset.doc = key;
    link.title = "Open " + key;
    return link;
  }
  // All Linux content is data, including examples containing HTML or URLs.
  // Only names resolved against the offline index become links.
  function linuxPage(page, main, section) {
    function fill(node, { text, spans }) {
      let start = 0;
      for (const [from, to, style] of spans) {
        if (from > start) node.append(text.slice(start, from));
        const part = text.slice(from, to);
        node.append(
          style === "link"
            ? articleLink(part)
            : el(
                style === "bold" ? "b" : style === "italic" ? "i" : "code",
                part,
              ),
        );
        start = to;
      }
      if (start < text.length) node.append(text.slice(start));
      return node;
    }
    const { blocks } = page;
    let pre, marker, list;
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const { kind, text } = block;
      if (kind !== "label") list = null;
      if (kind === "code") {
        if (!pre) {
          pre = el("pre");
          main.append(pre);
        } else pre.append("\n");
        fill(pre, block);
        continue;
      }
      pre = null;
      if (kind === "heading" || kind === "subheading") {
        const heading = section(text, kind === "subheading");
        if (/^(NAME|LIBRARY)$/i.test(text)) heading.className = "summary";
      } else if (kind === "label") {
        // Keep aliases and all the indented paragraphs of a definition together.
        const terms = el("dt"),
          description = el("dd");
        terms.append(fill(el("span", undefined, "term"), block));
        while (blocks[i + 1]?.continuation) {
          terms.append(" ", fill(el("span", undefined, "term"), blocks[++i]));
        }
        while (
          blocks[i + 1]?.kind === "paragraph" &&
          blocks[i + 1].indent &&
          blocks[i + 1].depth === block.depth
        ) {
          description.append(fill(el("p"), blocks[++i]));
        }
        if (!description.childElementCount) {
          // A label can also introduce a nested list or an example.
          const label = el("p", undefined, "lead");
          label.append(...terms.childNodes);
          main.append(label);
          list = null;
          continue;
        }
        if (!list) {
          list = el("dl", undefined, "definitions");
          main.append(list);
        }
        const row = el("div");
        if (terms.childElementCount === 1 && text.length > 24)
          row.className = "long";
        row.append(terms, description);
        list.append(row);
      } else if (kind === "table") {
        const wrap = el("div", undefined, "table-wrapper"),
          table = el("table");
        for (const [i, row] of block.rows.entries()) {
          const tr = el("tr");
          for (const cell of row)
            tr.append(fill(el(!i && block.header ? "th" : "td"), cell));
          table.append(tr);
        }
        wrap.append(table);
        main.append(wrap);
      } else if (kind === "marker") {
        marker = fill(el("span", undefined, "marker"), block);
        continue;
      } else {
        const p = el("p");
        if (marker) p.append(marker, " ");
        if (block.indent || block.depth) p.className = "indented";
        main.append(fill(p, block));
      }
      marker = null;
    }
  }
  function libraryPage(page, main, section) {
    const code = (text) =>
      referenceCode(text, modes[language], (word, style) =>
        style ? el("span", word, "cm-" + style) : word,
      );
    const markers = new Map();
    function numberLink(text, destination, n) {
      const link = el("a", text);
      link.href = "#" + destination + "-" + n;
      link.title = "Jump to " + destination + " " + n;
      link.setAttribute("aria-label", link.title);
      return link;
    }
    function declarationNumbers(label) {
      const numbers = [];
      for (const part of label.split(",")) {
        const [first, last = first] = part.split(/[-–]/).map(Number);
        if (first > last) return;
        for (let n = first; n <= last; n++) {
          if (!markers.has(n)) return;
          numbers.push(n);
        }
      }
      return numbers;
    }
    // Give every member of a group like 5–8) or 2,4) its own round trip.
    // Inline references such as "Same as (1)" only link to declarations.
    function description(p, line) {
      let offset = 0;
      for (const match of line.matchAll(
        /(?:^|(?<![\w:])\()(\d+(?:[-–]\d+)?(?:, *\d+(?:[-–]\d+)?)*) *\)/g,
      )) {
        const numbers = declarationNumbers(match[1]);
        if (!numbers) continue;
        const leading = match.index === 0,
          label = el(leading ? "b" : "span", undefined, "ordinal");
        if (match[0].startsWith("(")) label.append("(");
        for (const [i, n] of numbers.entries()) {
          if (i) label.append(", ");
          const link = numberLink(
            String(n) + (i === numbers.length - 1 ? ")" : ""),
            "declaration",
            n,
          );
          const rows = markers.get(n);
          if (leading && !rows[0].firstElementChild) {
            link.id = "description-" + n;
            for (const row of rows)
              row.replaceChildren(numberLink(n + ")", "description", n));
          }
          label.append(link);
        }
        p.append(line.slice(offset, match.index), label);
        offset = match.index + match[0].length;
      }
      if (offset) p.append(line.slice(offset));
    }
    function prose(text, parent = main, linkNumbers = false) {
      for (const line of text.split("\n")) {
        const p = el("p");
        if (linkNumbers) description(p, line);
        if (!p.hasChildNodes()) {
          const number = /^\d+(?:[-–, ]+\d+)*\) /.exec(line)?.[0];
          if (number)
            p.append(el("b", number, "ordinal"), line.slice(number.length));
          else p.textContent = line;
        }
        parent.append(p);
      }
    }
    if (page.header)
      main.append(el("p", "#include <" + page.header + ">", "include"));
    if (page.note)
      main.append(
        el("p", page.note, page.available ? "edition" : "unavailable"),
      );
    const groups = page.declarationGroups;
    const selected = new Set(page.decl.map((row) => row[0]));
    function declarations(title, rows) {
      if (!rows.length) return;
      section(title);
      const list = el("div", undefined, "declarations");
      const shared = groups && rows.some((row) => !selected.has(row[0]));
      for (const [decl, , , tags, , number] of rows) {
        const row = el("div");
        if (shared && selected.has(decl)) row.className = "selected";
        if (number) {
          const marker = el("p", number + ")", "ordinal");
          if (!markers.has(number)) {
            markers.set(number, []);
            marker.id = "declaration-" + number;
          }
          markers.get(number).push(marker);
          row.append(marker);
        }
        row.append(code(decl));
        if (tags) row.append(el("p", tags, "revision"));
        list.append(row);
      }
      main.append(list);
    }
    const current = groups?.current ?? (page.available ? page.decl : []);
    const other = groups?.other ?? (page.available ? [] : page.decl);
    declarations(
      page.posix
        ? "PLAYGROUND DECLARATION"
        : "DECLARATIONS IN " + page.standard,
      current,
    );
    declarations(
      current.length ? "OTHER EDITIONS" : "DECLARATIONS IN OTHER EDITIONS",
      other,
    );
    if (page.description) {
      section("DESCRIPTION");
      prose(page.description, main, markers.size > 0);
    }
    if (page.members?.length) {
      section("LIBRARY ENTRIES");
      const list = el("ul", undefined, "headerMembers");
      for (const { key, path } of page.members) {
        const item = el("li");
        item.append(articleLink(key, path));
        list.append(item);
      }
      main.append(list);
    }
    if (page.synopsis) {
      section("SYNOPSIS");
      prose(
        "This cppreference synopsis can include declarations from other editions.",
      );
      main.append(el("pre", page.synopsis));
    }
    if (page.params?.length) {
      section("PARAMETERS");
      const params = el("dl");
      for (const [key, note] of page.params) {
        const dd = el("dd");
        prose(note, dd);
        params.append(el("dt", key), dd);
      }
      main.append(params);
    }
    for (const name of [
      "return value",
      "complexity",
      "exceptions",
      "error handling",
      "notes",
    ]) {
      if (page[name]) {
        section(name.toUpperCase());
        prose(page[name]);
      }
    }
    section("REFERENCE");
    if (page.standard === "C2y")
      prose(
        "C2y uses the C23 reference until newer documentation is available.",
      );
    if (page.standard === "C++26")
      prose("Coverage of draft C++26 features is partial.");
    prose(
      "Availability in the playground depends on the WASI headers and runtime.",
    );
    if (page.posix) prose(page.credit);
    if (page.manual) {
      const related = el("p", "Linux manual ");
      related.append(articleLink(page.manual));
      main.append(related);
    }
  }
  function cPage(page, layout) {
    const nav = el("nav"),
      main = el("main");
    main.id = "contents";
    const add = outline(nav, main);
    function section(title, sub = false) {
      const label = title.startsWith("DECLARATIONS IN ")
        ? "Declarations"
        : sub
          ? title
          : title.charAt(0) + title.slice(1).toLowerCase();
      return add(title, sub, label);
    }
    main.append(el("h1", page.key));
    if (page.path === "man") linuxPage(page, main, section);
    else libraryPage(page, main, section);
    layout.append(nav, main);
  }
  function stdPage(page, layout) {
    const nav = el("nav"),
      main = el("main");
    main.id = "contents";
    const parts = page.key.split("."),
      leaf = parts.pop();
    function link(key, label) {
      const node = el("a", undefined, "man-link");
      node.append(label);
      node.href = "#std";
      node.dataset.doc = key;
      node.title = key;
      return node;
    }
    const targets = new Map(page.codeLinks);
    function reference(word, label) {
      const target = targets.get(word);
      if (!target) return;
      if (!target.startsWith("#")) return link(target, label);
      const node = el("a");
      node.href = target;
      node.dataset.topic = target.slice(1);
      node.title = "Zig language reference · " + word;
      node.append(label);
      return node;
    }
    const code = (text) => zigCode(text, false, reference);
    const section = outline(nav, main);
    if (page.index) {
      main.append(
        el("h1", "Zig Standard Library"),
        el(
          "p",
          "Zig " +
            page.version +
            " · " +
            page.count.toLocaleString("en") +
            " public names",
          "meta",
        ),
        el(
          "p",
          "Browse declarations by category or search by name. This reference includes APIs for all Zig targets.",
        ),
      );
    } else {
      const trail = el("p", undefined, "trail");
      for (const [i, part] of parts.entries()) {
        trail.append(link(parts.slice(0, i + 1).join("."), part), " / ");
      }
      trail.append(leaf);
      main.append(trail, el("h1", leaf), ...page.prototypes.map(code));
      if (page.documentationHtml)
        main.append(zigMarkup(page.documentationHtml));
      else if (page.description) main.append(el("p", page.description));
    }
    if (page.fields.length) {
      section("Fields");
      const list = el("dl", undefined, "fields");
      for (const field of page.fields) {
        const term = el("dt");
        term.append(code(field.label));
        list.append(term);
        if (field.html) {
          const description = el("dd");
          description.append(zigMarkup(field.html));
          list.append(description);
        }
      }
      main.append(list);
    }
    if (page.example) {
      section("Example");
      main.append(code(page.example));
    }
    for (const inline of main.querySelectorAll("code:not(pre > code)")) {
      const word = inline.textContent;
      const anchor = reference(word, word);
      if (anchor) inline.replaceChildren(anchor);
    }
    for (const { kind, names } of page.sections) {
      section(kind + "s");
      const group = el("ul", undefined, "members");
      for (const key of names) {
        const item = el("li");
        item.append(link(key, key.slice(page.key.length + 1)));
        group.append(item);
      }
      main.append(group);
    }
    if (page.siblings.length > 1) {
      nav.replaceChildren(el("h2", page.kind + "s in " + parts.at(-1)));
      const list = el("ul", undefined, "siblings");
      for (const key of page.siblings) {
        const item = el("li"),
          a = link(key, key.slice(key.lastIndexOf(".") + 1));
        if (key === page.key) a.setAttribute("aria-current", "page");
        item.append(a);
        list.append(item);
      }
      nav.append(list);
    } else if (!nav.querySelector("li")) nav.replaceChildren();
    layout.append(nav, main);
  }
  // host.py hashes the static styles in index.html. The Zig palettes arrive
  // from the bundled manual later. Share them between shadow roots without
  // inserting additional inline style elements or changing the site's CSP.
  let readerLayout, zigReaderSheets, cReaderSheets;
  function readerSheets(page, c) {
    function sheet(text) {
      const style = new CSSStyleSheet();
      style.replaceSync(text);
      return style;
    }
    const layout = (readerLayout ??= sheet(`
    :host{display:block;font-size:16px;user-select:text}
    :host([data-theme=light]){background:white;color:#222}
    :host([data-theme=dark]){background:#121212;color:#ccc}
    :host([data-theme=dark]) nav a{color:#98afff}
    .layout{display:flex;height:100%}
    nav,article{overflow:auto;min-width:0;overscroll-behavior:contain;scrollbar-width:thin}
    nav{flex:0 0 min(28%,22em);padding:0 12px;border-right:1px solid var(--line);font-size:14px}
    nav h2{font-size:18px}
    nav ul{padding-left:1.2em}
    nav a{overflow-wrap:anywhere}
    article{flex:1}
    #contents{padding:0 clamp(16px,3cqw,42px) 50vh}
    h1{font-size:1.8em;padding-right:60px;line-height:1.23}
    article p,article li,dd{overflow-wrap:anywhere}
    pre{font-size:14px}
    pre code,pre samp{line-height:1.45}
    table{font-size:.94em}
    a[href]{cursor:pointer}
    a:not([href]){color:inherit}
    .caret{position:absolute;background:var(--gold);opacity:.65;pointer-events:none}
    ::highlight(zig-find),::highlight(zig-vim-search){background:#ffc04d80;color:inherit}
    ::highlight(zig-selection){background:#4386ce;color:white}
    @container (max-width:780px){
      nav{position:absolute;inset:0 auto 0 0;z-index:1;width:min(78%,320px);background:var(--panel);color:var(--text);box-shadow:4px 0 15px #0005}
      article{font-size:15px}
      #contents{padding-inline:16px}
      h1{font-size:1.5em}
    }`));
    if (c)
      return (cReaderSheets ??= {
        layout,
        library: sheet(`
    :host([data-theme]){background:var(--base);color:var(--text);--link:#9fc6ff;--param:#83d9cd}
    :host([data-theme=light]){--link:#1959ac;--param:#006d71}
    *{box-sizing:border-box}
    nav{flex-basis:min(22%,16em);padding:0 10px 24px;background:var(--panel)}
    nav h2{position:sticky;top:0;background:var(--panel);margin:0;padding:16px 10px 10px;
      font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
    nav ul{list-style:none;padding:0;margin:0}
    :host([data-theme]) nav a{display:block;color:var(--soft);padding:5px 10px;border-radius:5px;text-decoration:none}
    nav .sub{margin-left:10px;border-left:1px solid var(--border);padding-left:4px}
    nav .sub a{font-size:13px}
    :host([data-theme]) nav a:is(:hover,:focus-visible){color:var(--strong);background:var(--hover)}
    :host([data-theme]) nav a[aria-current]{background:var(--accent-soft);color:var(--accent-text)}
    #contents{max-width:54em;margin:auto;line-height:1.55;overflow-wrap:anywhere;padding-bottom:35vh}
    h1{font:600 1.65em/1.3 var(--mono);letter-spacing:-.025em;color:var(--strong);margin:.7em 0 .45em;padding-right:0}
    article h2{display:flex;align-items:center;gap:12px;margin:1.65em 0 .65em;
      font:700 13px/1.55 "Segoe UI",system-ui,sans-serif;letter-spacing:.065em;color:var(--accent-text)}
    article h2:not(.summary)::after{content:"";flex:auto;height:1px;background:var(--line)}
    article h3{margin:1.5em 0 .5em;font-size:1.15em;color:var(--strong)}
    .summary{float:left;clear:left;width:6.5em;margin:3px 0;color:var(--muted)}
    .summary+p{margin:.25em 0 .25em 5.3em}
    p{margin:.65em 0}
    article a{color:var(--link);font:.92em var(--mono);text-decoration:underline;text-underline-offset:3px}
    article a:hover{color:var(--strong)}
    b,i,code,dt,.include,.ordinal{font-family:var(--mono);font-size:.92em}
    b{color:var(--strong);font-weight:600}
    i,dt{color:var(--param)}
    .term{display:inline-block;max-width:100%;min-width:2.1em;padding:.14em .48em;border-radius:4px;
      background:var(--accent-soft);color:var(--accent-text);font:600 16px/1.4 var(--mono);text-align:center}
    .term b{color:inherit}
    .lead{margin:1em 0 .35em}
    .indented{margin:.2em 0 .65em 1.35em}
    .marker{display:inline-block;margin-left:-1.35em;min-width:1em;color:var(--accent-text)}
    pre,.declarations{border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:6px;
      margin:.5em 0;padding:11px 15px;background:var(--panel);color:var(--code)}
    pre{font:14px/1.55 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}
    pre b,pre i,pre code,pre a,.term b,.term i{font-size:inherit}
    pre b{font-weight:500;color:var(--code)}
    .table-wrapper{overflow:auto;margin:1em 0}
    table{width:100%;border-collapse:collapse;line-height:1.4;overflow-wrap:normal}
    th,td{border:1px solid var(--line);padding:.45em .7em;text-align:left;vertical-align:top}
    th{background:var(--bar);color:var(--strong)}
    tr:nth-child(even){background:var(--panel)}
    .include{color:var(--green);margin:0}
    .headerMembers{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,14em),1fr));
      gap:.35em 1em;list-style:none;padding:0;overflow-wrap:anywhere}
    .edition,.unavailable{font-size:.94em;color:var(--soft);margin:.4em 0}
    .unavailable{color:var(--warning);font-weight:600}
    .declarations{padding:0 14px}
    .declarations>div{display:grid;grid-template-columns:auto minmax(0,1fr);padding:10px 0;align-items:baseline}
    .declarations>div+div{border-top:1px solid var(--line)}
    .declarations .selected .ordinal{background:var(--accent-soft);box-shadow:0 0 0 4px var(--accent-soft);border-radius:2px}
    .ordinal{font-weight:600;color:var(--accent-text)}
    .ordinal a{color:inherit;font:inherit;text-decoration-style:dotted;padding:.12em .2em;margin:0 -.2em;border-radius:3px}
    .ordinal a:is(:hover,:focus-visible){color:var(--strong);background:var(--accent-soft);text-decoration-style:solid}
    .ordinal a[aria-current]{background:var(--accent-soft);outline:1px solid var(--accent-text)}
    p.ordinal{margin:0 .85em 0 0;font-size:14px}
    .prototype{grid-column:2;padding:0;border:0;margin:0}
    .revision{grid-column:2;margin:3px 0 0;color:var(--muted);font-size:13px}
    .cm-type{color:var(--param)}
    .cm-def,.cm-function,.cm-number{color:var(--link)}
    .cm-keyword{color:#d2aaff}
    :host([data-theme=light]) .cm-keyword{color:#8033aa}
    dl{display:grid;grid-template-columns:fit-content(32%) 1fr;column-gap:1.5em;margin:.5em 0}
    dt,dd{margin:0;padding:.45em 0}
    dt{font-weight:600}
    dd p{margin:0}
    dd p+p{margin-top:.5em}
    .definitions{grid-template-columns:fit-content(32%) minmax(0,1fr);column-gap:1.15em}
    .definitions:has(.term+.term){grid-template-columns:fit-content(54%) minmax(0,1fr)}
    .definitions>div{grid-column:1/-1;display:grid;grid-template-columns:subgrid;
      align-items:baseline;padding:.75em 0}
    .definitions>div+div{border-top:1px solid var(--line)}
    h2+.definitions>div:first-child{padding-top:0}
    .definitions dt,.definitions dd{padding:0}
    .definitions dt{line-height:2.1}
    .definitions .long{display:block}
    .long .term{background:none;color:var(--strong);padding:0;text-align:left}
    .long dd{margin-top:.25em}
    @container (max-width:560px){
      h1{font-size:1.4em}
      .summary{float:none;margin:1em 0 0}
      .summary+p{margin:0}
      dl{display:block}
      .definitions>div{display:block}
      .definitions dd{margin-top:.4em}
      dt{padding-bottom:0}
      dd{padding-top:.1em}
      pre,.declarations{padding-inline:10px}
    }
  `),
      });
    if (zigReaderSheets) return zigReaderSheets;
    const library = sheet(`
    #contents{padding-bottom:64px;max-width:62em}
    #contents h1{overflow-wrap:anywhere;letter-spacing:-.02em}
    .trail,.meta{color:var(--muted);font-size:14px}
    .trail{font-family:var(--mono);margin:22px 72px 8px 0;overflow-wrap:anywhere}
    .trail+h1{margin-top:0;font:600 1.65em/1.3 var(--mono)}
    .meta{margin-top:-10px}
    a[href]{text-decoration:none;color:var(--link)}
    :host([data-theme=dark]){--link:#9fbfff;--paper:#121212}
    :host([data-theme=light]){--link:#2055aa;--paper:#fff}
    a[href]:hover,a[href]:focus{background:none;text-decoration:underline}
    .prototype a[href],code a[href]{text-decoration:underline dotted;text-underline-offset:3px}
    .prototype a[href]:hover,code a[href]:hover{text-decoration-style:solid}
    nav{flex-basis:min(24%,18em);padding:0 16px;background:var(--paper)}
    nav h2{overflow-wrap:anywhere;position:sticky;top:0;background:var(--paper);margin:0;padding:16px 0 10px}
    nav ul{list-style:none;padding:0}
    nav li{margin:6px 0}
    nav .siblings{font:13px/1.55 var(--mono)}
    :host([data-theme]) nav a[aria-current]{color:var(--gold);font-weight:bold}
    nav a[aria-current]:before{content:"› ";color:var(--gold)}
    article{line-height:1.55}
    article h2{font-size:1.22em;border-bottom:1px solid var(--line);padding-bottom:6px;margin:1.25em 0 .65em}
    article ul:not(.members),article ol{padding-left:1.6em}
    article li{margin:5px 0}
    article li::marker{color:var(--muted)}
    .members{list-style:none;font:14px/1.6 var(--mono);padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,17em),1fr));column-gap:18px}
    .members li{margin:3px 0;overflow-wrap:anywhere}
    .prototype,code{font:14px/1.65 var(--mono)}
    code{border:none;border-radius:4px}
    pre>code,.prototype{padding:12px 15px;border:1px solid var(--line);border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--raised)}
    .prototype{border-left:3px solid var(--gold);color:var(--code)}
    .fields dt{margin-top:1em}
    .fields dt .prototype{margin:0;padding:6px 10px}
    .fields dd{margin:4px 0 0 14px}
    .fields dd p{margin:4px 0}
    blockquote{margin-left:0;padding-left:1em;border-left:3px solid var(--gold)}
  `);
    return (zigReaderSheets = {
      base: sheet(page.css),
      dark: sheet(page.dark),
      layout,
      library,
    });
  }
  function webManual(page, collection) {
    const c = collection === "library" || collection === "man";
    const std = page.path === "std";
    const host = el("div");
    if (c || std) host.className = c ? "cReference" : "stdReference";
    host.id = c || std ? collection + "-page-" + docRequest : "langref";
    const root = host.attachShadow({ mode: "open" });
    const sheets = readerSheets(page, c);
    // The builder allows only the bundled manual's static elements and local links.
    const layout = el("div", undefined, "layout");
    if (c) cPage(page, layout);
    else if (std) stdPage(page, layout);
    else layout.innerHTML = page.html;
    const nav = layout.querySelector("nav"),
      main = layout.querySelector("main");
    const article = el("article"),
      caret = el("div", undefined, "caret");
    caret.hidden = true;
    if (!std && !c) main.prepend(el("h1", page.key));
    article.append(main);
    layout.append(article);
    const map = manualText(main);
    root.append(layout, caret);
    const active = () =>
      library?.web?.host === host &&
      host.isConnected &&
      editor.getDoc() === library.doc;
    const headings = c
      ? Array.from(nav.querySelectorAll("a"), (link) => [
          root.getElementById(link.hash.slice(1)),
          link,
        ])
      : [];
    let currentSection;
    function trackSection() {
      if (!headings.length || nav.hidden || host.hidden) return;
      const edge = article.getBoundingClientRect().top + 24;
      // On a tall screen several headings can share the last scroll position.
      // Keep the one we jumped to selected while it is still in view.
      const atEnd =
        article.scrollTop + article.clientHeight >= article.scrollHeight - 1;
      const line = atEnd && String(editor.getCursor().line);
      const selected =
        atEnd &&
        headings.find(
          ([h]) =>
            h.dataset.line === line &&
            h.getBoundingClientRect().top >= edge - 24,
        );
      const [, link] =
        selected ||
        (atEnd && article.scrollTop > 0
          ? headings.at(-1)
          : (headings.findLast(
              ([h]) => h.getBoundingClientRect().top <= edge,
            ) ?? headings[0]));
      if (link === currentSection) return;
      currentSection?.removeAttribute("aria-current");
      currentSection = link;
      link.setAttribute("aria-current", "location");
      const rect = link.getBoundingClientRect(),
        panel = nav.getBoundingClientRect();
      if (rect.top < panel.top + 44 || rect.bottom > panel.bottom)
        nav.scrollTop += rect.top - panel.top - nav.clientHeight / 2;
    }
    if (c) article.addEventListener("scroll", trackSection);
    function theme() {
      const theme =
        document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      if (host.dataset.theme === theme) return;
      const styles = c ? [] : [sheets.base];
      if (!c && theme === "dark") styles.push(sheets.dark);
      styles.push(sheets.layout);
      if (std || c) styles.push(sheets.library);
      root.adoptedStyleSheets = styles;
      host.dataset.theme = theme;
      host.style.colorScheme = theme;
    }
    function contents(visible) {
      visible = visible && !!nav.childElementCount;
      nav.hidden = !visible;
      $("refContents").setAttribute("aria-expanded", String(visible));
      if (visible) trackSection();
      if (std && visible && !nav.scrollTop) {
        const current = nav.querySelector("[aria-current]");
        if (current)
          nav.scrollTop =
            current.getBoundingClientRect().top -
            nav.getBoundingClientRect().top -
            nav.clientHeight / 2;
      }
    }
    function highlight(name, selections) {
      if (!CSS.highlights) return;
      CSS.highlights.delete(name);
      if (!selections.length) return;
      const marks = new Highlight();
      for (const { anchor, head } of selections) {
        if (CM.cmpPos(anchor, head) === 0) continue;
        marks.add(
          CM.cmpPos(anchor, head) < 0
            ? map.range(anchor, head)
            : map.range(head, anchor),
        );
      }
      if (marks.size) CSS.highlights.set(name, marks);
    }
    // Follow the Vim addon's actual overlay, including smart case, regexes
    // and :nohlsearch. Use the same search cursor as the Vim motions.
    let pattern, searchFrame;
    function scheduleSearch() {
      if (!searchFrame && active())
        searchFrame = requestAnimationFrame(vimSearch);
    }
    function vimSearch() {
      searchFrame = 0;
      if (!active() || !CSS.highlights) return;
      const query =
        vimEnabled && editor.state.vim?.searchState_?.searchOverlay?.query;
      if (query === pattern) return;
      pattern = query;
      CSS.highlights.delete("zig-vim-search");
      if (!query) return;
      const matches = editor.getSearchCursor(query, CM.Pos(0, 0)),
        marks = new Highlight();
      while (matches.findNext()) {
        if (CM.cmpPos(matches.from(), matches.to()) !== 0)
          marks.add(map.range(matches.from(), matches.to()));
      }
      marks.priority = -1;
      CSS.highlights.set("zig-vim-search", marks);
    }
    function sync(follow = false) {
      if (!active() || host.hidden) return;
      let pos = editor.getCursor();
      if (
        vimEnabled &&
        editor.state.vim?.visualMode &&
        pos.ch &&
        CM.cmpPos(pos, editor.getCursor("anchor")) > 0
      )
        pos = CM.Pos(pos.line, pos.ch - 1);
      const end = editor.getLine(pos.line).length;
      const range = map.range(pos, CM.Pos(pos.line, Math.min(pos.ch + 1, end)));
      const bounds = article.getBoundingClientRect();
      let box = range.getBoundingClientRect();
      if (follow && box.height) {
        const parent = range.startContainer.parentElement.closest(
          "pre > code,pre > samp,.table-wrapper",
        );
        if (parent) {
          const rect = parent.getBoundingClientRect();
          if (box.left < rect.left || box.right > rect.right)
            parent.scrollLeft += box.left - rect.left - 20;
        }
        if (box.top < bounds.top + 28 || box.bottom > bounds.bottom - 24)
          article.scrollTop +=
            box.top - bounds.top - Math.min(90, bounds.height / 4);
        box = range.getBoundingClientRect();
      }
      caret.hidden =
        !vimEnabled ||
        !box.height ||
        box.bottom < bounds.top ||
        box.top > bounds.bottom;
      if (!caret.hidden) {
        const frame = host.getBoundingClientRect();
        caret.style.cssText =
          "left:" +
          (box.left - frame.left) +
          "px;top:" +
          (box.top - frame.top) +
          "px;width:" +
          Math.max(5, box.width) +
          "px;height:" +
          box.height +
          "px";
      }
    }
    let currentNumber;
    function selection(follow = true) {
      if (!active()) return;
      if (collection === "library") {
        const link = map
          .point(editor.getCursor())[0]
          .parentElement.closest(".ordinal a");
        currentNumber?.removeAttribute("aria-current");
        currentNumber = link;
        link?.setAttribute("aria-current", "location");
      }
      highlight("zig-selection", editor.listSelections());
      scheduleSearch();
      sync(follow);
    }
    function go(link) {
      if (link.dataset.topic) return openLanguageTopic(link.dataset.topic);
      if (link.dataset.doc) {
        if (host.clientWidth <= 780) contents(false);
        if (link.dataset.path)
          return openDoc("library", link.dataset.doc, link.dataset.path);
        return openDoc(c ? "man" : "std", link.dataset.doc);
      }
      const id = link.getAttribute("href").slice(1);
      if (id === "zig-std") return switchCollection("std");
      jump(id, true);
    }
    function jump(id, remember = false) {
      const target = root.getElementById(id);
      if (!target) return;
      if (nav.contains(target)) {
        contents(true);
        nav.scrollTop +=
          target.getBoundingClientRect().top -
          nav.getBoundingClientRect().top -
          50;
        return;
      }
      if (remember) rememberArticle();
      if (host.clientWidth <= 780) contents(false);
      // A shared description can have several links on the same logical line.
      const pos =
        target.matches(".ordinal a") && map.position(target.firstChild, 0);
      editor.setCursor(pos || CM.Pos(Number(target.dataset.line), 0));
      article.scrollTop +=
        target.getBoundingClientRect().top -
        article.getBoundingClientRect().top -
        18;
      editor.focus();
      trackSection();
      sync();
    }
    root.addEventListener("click", (event) => {
      const link = event.target.closest("a[href]");
      if (link) {
        event.preventDefault();
        go(link);
        return;
      }
      if (!main.contains(event.target) || !window.getSelection().isCollapsed)
        return;
      const hit = document.caretPositionFromPoint?.(
        event.clientX,
        event.clientY,
        { shadowRoots: [root] },
      );
      const pos = hit && map.position(hit.offsetNode, hit.offset);
      if (pos) editor.setCursor(pos);
      editor.focus();
    });
    function followLink() {
      const link = map
        .point(editor.getCursor())[0]
        .parentElement.closest("a[href]");
      if (link) go(link);
      return !!link;
    }
    let viewport;
    function position() {
      const top = article.scrollTop,
        left = article.scrollLeft,
        width = article.clientWidth;
      if (
        viewport &&
        viewport.width === width &&
        viewport.top === top &&
        viewport.left === left
      )
        return viewport;
      const anchor = top
        ? map.anchorAt(article.getBoundingClientRect().top)
        : null;
      return (viewport = { top, left, width, anchor });
    }
    function restore({ top, left, anchor }) {
      if (anchor)
        top =
          article.scrollTop +
          map.textTop(anchor.pos) -
          article.getBoundingClientRect().top -
          anchor.offset;
      article.scrollTo(left, top);
      viewport = {
        top: article.scrollTop,
        left: article.scrollLeft,
        width: article.clientWidth,
        anchor,
      };
      trackSection();
      sync();
    }
    function resize() {
      const narrow = host.clientWidth <= 780;
      if (host.narrow !== narrow) {
        host.narrow = narrow;
        contents(!narrow);
      }
      if (viewport && viewport.width !== article.clientWidth)
        return restore(viewport);
      trackSection();
      sync();
    }
    layout.addEventListener(
      "scroll",
      (event) => {
        // A reflow can emit scroll before ResizeObserver restores the old anchor.
        if (
          event.target === article &&
          (!viewport || viewport.width === article.clientWidth)
        )
          position();
        sync();
      },
      true,
    );
    const observer = new ResizeObserver(() => {
      if (active()) resize();
    });
    let savedPosition;
    function show() {
      if (!host.isConnected) $("editor").append(host);
      theme();
      host.hidden = false;
      observer.observe(host);
      observer.observe(article);
      resize();
      if (savedPosition) {
        nav.scrollTop = savedPosition.nav;
        restore(savedPosition);
        savedPosition = null;
      }
      $("refContents").setAttribute("aria-controls", host.id);
      $("refContents").setAttribute("aria-expanded", String(!nav.hidden));
    }
    function hide() {
      observer.disconnect();
      savedPosition = { ...position(), nav: nav.scrollTop };
      viewport = null;
      host.hidden = true;
      host.remove();
      CSS.highlights?.delete("zig-selection");
      CSS.highlights?.delete("zig-find");
      CSS.highlights?.delete("zig-vim-search");
      pattern = undefined;
    }
    return {
      host,
      article,
      hasNav: !!nav.childElementCount,
      show,
      hide,
      position,
      restore,
      selection,
      sync,
      theme,
      followLink,
      jump,
      scheduleSearch,
      text: map.text,
      styles: [],
      toggle: () => contents(nav.hidden),
      search: (matches) => highlight("zig-find", matches),
    };
  }
  function rememberArticle(keepForward = false) {
    jumps.push(currentLocation());
    // Keep the originating file even during a long reading session.
    if (jumps.length > 40)
      jumps.splice(
        jumps.findLastIndex((loc) => !loc.library?.page) === 0 ? 1 : 0,
        1,
      );
    if (!keepForward) futureJumps.length = 0;
    updateArticleButtons();
  }
  function makeDocTab(page, collection) {
    const man = collection === "man";
    // Keep the large alphabetical indexes virtualized in CodeMirror. Older
    // Wasm packages only supply the plain-text view of Linux manuals.
    const rendered =
      language === "zig" || (!page.index && (!man || page.blocks));
    const web = rendered ? webManual(page, collection) : null;
    const view = web ?? page;
    const doc = new CM.Doc(view.text, null);
    // Keep the alphabet out of Find, Vim searches and copied index text.
    if (page.indexSections)
      doc.addLineWidget(1, indexLetters(page.indexSections), {
        noHScroll: true,
        className: "indexWidget",
      });
    for (const [line, style] of view.styles)
      doc.addLineClass(line, "text", "man-" + style);
    for (const [line, ch, key] of view.links ?? []) {
      const attributes = { "data-doc": key, title: "Open " + key };
      doc.markText(
        { line, ch },
        { line, ch: ch + key.length },
        { className: "man-link", attributes },
      );
    }
    const id = tabId(
      collection,
      page.index && collection !== "std" ? "" : page.key,
    );
    const path =
      page.key === "std" && collection === "std" ? "Zig std" : page.key;
    return {
      id,
      context: man ? null : contextId(),
      path,
      uri: "docs:" + id,
      doc,
      formatted: doc,
      page,
      collection,
      get web() {
        return this.doc === this.formatted ? web : null;
      },
    };
  }
  function activateDoc(tab, focusSearch = false, query = "") {
    if (library !== tab || editor.getDoc() !== tab.doc) {
      // The roadmap reader maintains its own page history within one tab.
      if (!tab.manual && (!filePath || tab.collection === "std"))
        rememberArticle();
      openFile("", false, tab);
    } else fitTabs();
    dismissResults();
    if (focusSearch && tab.collection !== "langref") {
      refQuery.value = query;
      refQuery.focus();
      refQuery.select();
      searchDocs();
    } else if (tab.book) $("bookView")?.focus();
    else editor.focus();
  }
  function resumeDoc(tab) {
    // Switching briefly to a file shouldn't discard the reader's forward history.
    const next = futureJumps.at(-1);
    if (library === tab || !next) return activateDoc(tab);
    // Only replay a jump out of code, never a later heading on the same page.
    if (next.fromCode && next.library === tab) return navigate(1);
    if (!library?.page) rememberArticle(true);
    openFile("", false, tab);
    editor.focus();
  }
  async function openDoc(
    collection,
    key = "",
    path,
    focusSearch = false,
    query = "",
  ) {
    if (collection === "std" && !key) key = "std";
    if (collection === "langref") key = "Zig Language Reference";
    const id = ++docRequest;
    try {
      let tab = findDoc(collection, key, path);
      if (!tab) {
        const result = await playground.reference({
          ...buildOptions(),
          collection,
          structuredOnly: true,
          ...(key
            ? { key, path: collection === "man" ? "man" : path }
            : { index: true }),
        });
        if (id !== docRequest) return;
        const page = key ? result : indexPage(collection, result);
        if (!page) {
          if (key === "std" && collection === "std")
            throw new Error("Missing Zig std index.");
          return openDoc(collection, "", undefined, true, key);
        }
        tab =
          findDoc(collection, key ? page.key : "", page.path) ??
          makeDocTab(page, collection);
      }
      activateDoc(tab, focusSearch, query);
      return tab;
    } catch (error) {
      if (id === docRequest)
        notify("Cannot open documentation. " + error.message);
    }
  }
  async function openLanguageTopic(id) {
    hideHover();
    hideSignature();
    const previous = library;
    const tab = await openDoc("langref");
    if (tab && tab === library) tab.web.jump(id, tab === previous);
  }
  function lookupDoc(collection, name = "") {
    const reason = docUnavailable(collection);
    if (reason) return notify(reason);
    hideHover();
    hideSignature();
    if (collection === "std" && name) {
      const topic = zigTopic(name);
      if (topic) return openLanguageTopic(topic);
      if (name !== "std" && !name.startsWith("std."))
        return openReference(undefined, name);
    }
    // A collection shortcut always targets its own index, even from a different
    // reader (for example, opening cppreference while reading a Unix manual).
    return openDoc(
      collection,
      name,
      undefined,
      !name && collection !== "langref",
    );
  }
  function openReference(selected, query = "") {
    if (language === "rs")
      return notify("Use Shift+K for Rust symbol information.");
    hideHover();
    hideSignature();
    if (language === "zig") {
      if (!selected && library?.collection === "std")
        return activateDoc(library, true, query);
      return openDoc("std", selected?.key, undefined, !selected, query);
    }
    if (selected) return openDoc("library", selected.key, selected.path);
    if (library?.page && !library.manual)
      return activateDoc(library, true, query);
    openDoc("library", "", undefined, true, query);
  }
  function closeDoc(tab) {
    // A roadmap manual or attached PDF has its own tab. CORE reference
    // pages share a separate tab with back and forward navigation.
    if (tab.manual || tab.book) docTabs.delete(tab.id);
    else {
      ++docRequest;
      referenceTab = null;
    }
    for (const stack of [jumps, futureJumps]) {
      for (let i = stack.length - 1; i >= 0; i--)
        if (
          stack[i].library === tab ||
          (!(tab.manual || tab.book) && stack[i].library?.page)
        )
          stack.splice(i, 1);
    }
    if (library === tab) {
      if (tab.manual) {
        const { path, origin } = tab.manual;
        const target =
          origin?.page && !origin.manual
            ? referenceTab
            : origin?.id
              ? docTabs.get(origin.id)
              : origin;
        openFile(path && path === previewPath ? path : "", false, target);
      } else if (!tab.book && jumps.length) restoreLocation(jumps.pop());
      else openFile("");
      editor.focus();
    } else showTabs();
    updateArticleButtons();
  }
  function showDocBar() {
    dismissResults();
    refQuery.value = "";
    const page = library?.manual ? null : library?.page;
    reader.hidden = !page;
    if (!page) return;
    const raw = library.doc !== library.formatted,
      man = library.collection === "man";
    updateArticleButtons();
    const zig = language === "zig",
      langref = library.collection === "langref";
    const first = zig ? $("refLinux") : $("refLibrary");
    if (first.previousElementSibling) first.parentElement.prepend(first);
    $("refContents").hidden = !library.web?.hasNav;
    $("refLibrary").textContent = zig ? "Zig std" : editionName();
    $("refLibrary").setAttribute("aria-pressed", String(!man && !langref));
    $("refLinux").textContent = zig ? "Language reference" : "Man pages";
    $("refLinux").title = zig ? "Zig Language Reference" : "Linux manual pages";
    $("refLinux").setAttribute("aria-pressed", String(man || langref));
    $("refSearch").hidden = langref;
    refQuery.title = zig
      ? "Search Zig standard library declarations"
      : man
        ? "Search Linux manual names and topics"
        : "Search the " + editionName() + " library";
    $("manContext").textContent = zig
      ? langref || page.index
        ? "Zig " + page.version
        : page.file + ":" + (page.sourceLine + 1)
      : page.index
        ? ""
        : man
          ? "Linux man-pages " + page.version + " · WASI may differ"
          : page.header
            ? "<" + page.header + ">"
            : page.standard;
    $("manSource").hidden = langref || !!page.index;
    $("manSource").textContent = raw ? "Formatted page" : "Source";
    $("refOnline").hidden = zig || !raw || !!page.posix;
    if (raw && !zig) {
      $("refOnline").href = page.url;
      $("refOnline").textContent = man ? "Source archive" : "Original page";
    }
    const variants = $("refVariants");
    variants.hidden = raw || !(page.alternatives?.length > 1);
    variants.replaceChildren();
    if (!variants.hidden) {
      for (const { title, path } of page.alternatives)
        variants.add(
          new Option(
            title + " · " + path.split("/").slice(1, -1).join("/"),
            path,
          ),
        );
      variants.value = page.path;
    }
  }
  $("refHome").onclick = async () => {
    refQuery.value = "";
    if (library.page.index) {
      const { pos, left, top } = currentLocation();
      if (pos.line || pos.ch || left || top) rememberArticle();
    }
    const tab = await openDoc(library.collection);
    if (tab && tab === library) {
      editor.setCursor(0, 0);
      if (tab.web) tab.web.restore({ left: 0, top: 0 });
      else editor.scrollTo(0, 0);
    }
  };
  $("refVariants").onchange = (event) =>
    openDoc("library", library.page.key, event.target.value);
  $("manSource").onclick = async () => {
    const tab = library,
      page = tab.page;
    const openSource = tab.doc === tab.formatted;
    const firstSource = openSource && !tab.raw && tab.collection === "std";
    if (firstSource) {
      const id = ++docRequest;
      try {
        const result = await playground.reference({
          language: "zig",
          collection: "std",
          key: page.key,
          path: "source",
        });
        if (id !== docRequest || tab !== library) return;
        tab.raw = new CM.Doc(result.source, modes.zig);
      } catch (error) {
        if (id === docRequest) notify("Cannot open source. " + error.message);
        return;
      }
    } else if (openSource && !tab.raw) {
      const source =
        tab.collection === "man"
          ? ["Linux man-pages " + page.version, page.url, page.sourceBody]
          : [page.key, page.url, page.source].filter(Boolean);
      tab.raw = new CM.Doc([...new Set(source)].join("\n\n"), null);
    }
    tab.doc = openSource ? tab.raw : tab.formatted;
    displayDocument();
    if (firstSource) jumpTo({ line: page.sourceLine, ch: 0 });
    editor.focus();
  };
  $("editor").addEventListener("click", (event) => {
    const link = event.target.closest(".man-link");
    if (library?.page && link) openDoc(library.collection, link.dataset.doc);
  });
  function switchCollection(collection) {
    if (library.collection === collection) return activateDoc(library, true);
    // A collection change is explicit. Never carry the previous query across.
    if (collection === "man" && library.page.manual)
      return openDoc("man", library.page.manual);
    const target = library.page.libraryTargets?.[language];
    if (collection === "library" && target)
      return openDoc("library", target.key, target.path);
    const previous = [...jumps]
      .reverse()
      .find((loc) => loc.library?.collection === collection);
    if (previous) activateDoc(previous.library, true);
    else openDoc(collection, "", undefined, true);
  }
  $("refLinux").onclick = () =>
    switchCollection(language === "zig" ? "langref" : "man");
  $("refLibrary").onclick = () =>
    switchCollection(language === "zig" ? "std" : "library");
  $("referenceButton").onclick = () =>
    language === "zig" ? openDoc("langref") : openReference();
  $("refContents").onclick = () => {
    library.web.toggle();
    editor.focus();
  };
  $("theme").addEventListener("click", () => library?.web?.theme());
  editor.on("cursorActivity", () => library?.web?.selection());
  editor.on("update", () => library?.web?.scheduleSearch());
  editor.on("vim-mode-change", () => library?.web?.sync());
  let visibleManual = null;

  function dismissResults() {
    ++searchId;
    clearTimeout(searchTimer);
    refResults.hidden = true;
    refResults.replaceChildren();
    refQuery.setAttribute("aria-expanded", "false");
    refQuery.removeAttribute("aria-activedescendant");
    results = [];
  }
  function positionResults() {
    if (refResults.hidden) return;
    const left =
      refQuery.getBoundingClientRect().left -
      reader.getBoundingClientRect().left;
    refResults.style.left =
      Math.max(
        8,
        Math.min(left, reader.clientWidth - refResults.offsetWidth - 8),
      ) + "px";
    refResults.style.maxHeight =
      Math.max(60, Math.min(350, $("editor").clientHeight - 10)) + "px";
  }
  new ResizeObserver(positionResults).observe($("editor"));
  function chooseResult(index) {
    const match = results[index];
    if (!match) return;
    dismissResults();
    openDoc(library.collection, match.key, match.path);
  }
  // A broad reference search can match the entire C++ library. Position
  // just the visible rows inside a list with the full scroll height.
  const resultHeight = 34;
  function renderResults() {
    if (!results.length || refResults.hidden) return;
    const list = refResults.firstElementChild;
    const first = Math.max(
      0,
      Math.floor(refResults.scrollTop / resultHeight) - 8,
    );
    const end = Math.min(
      results.length,
      first + Math.ceil(refResults.clientHeight / resultHeight) + 17,
    );
    if (
      list.firstElementChild?.id === "refOption" + first &&
      list.childElementCount === end - first
    )
      return;
    const rows = document.createDocumentFragment();
    for (let index = first; index < end; index++) {
      const item = results[index],
        row = el("div");
      row.id = "refOption" + index;
      row.style.cssText =
        "position:absolute;left:0;right:0;top:" +
        index * resultHeight +
        "px;height:" +
        resultHeight +
        "px";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(index === highlight));
      row.setAttribute("aria-posinset", index + 1);
      row.setAttribute("aria-setsize", results.length);
      const detail =
        item.path === "man"
          ? "man " + item.key.slice(item.key.lastIndexOf("(") + 1, -1)
          : item.header
            ? "<" + item.header + ">"
            : item.kind || item.standard;
      row.append(el("span", item.key), el("small", detail));
      row.title = [item.key, item.note].filter(Boolean).join("\n");
      row.onclick = () => chooseResult(index);
      rows.append(row);
    }
    list.replaceChildren(rows);
  }
  refResults.onscroll = renderResults;
  function highlightResult(index) {
    if (!results.length) return;
    $("refOption" + highlight)?.setAttribute("aria-selected", "false");
    highlight = (index + results.length) % results.length;
    const top = highlight * resultHeight;
    const bottom = top + resultHeight + 10;
    if (top < refResults.scrollTop) refResults.scrollTop = top;
    else if (bottom > refResults.scrollTop + refResults.clientHeight)
      refResults.scrollTop = bottom - refResults.clientHeight;
    renderResults();
    const option = $("refOption" + highlight);
    option.setAttribute("aria-selected", "true");
    refQuery.setAttribute("aria-activedescendant", option.id);
  }
  async function searchDocs(enter = false) {
    dismissResults();
    const id = searchId,
      collection = library?.collection,
      search = refQuery.value.trim();
    if (
      !collection ||
      collection === "langref" ||
      (!search && library.page.index)
    )
      return;
    try {
      const items = await playground.reference({
        ...buildOptions(),
        collection,
        search,
      });
      if (id !== searchId || document.activeElement !== refQuery) return;
      results = items;
      if (enter && items.length) return chooseResult(0);
      if (items.length) {
        const list = el("div");
        list.style.position = "relative";
        list.style.height = items.length * resultHeight + "px";
        refResults.append(list);
      }
      if (!items.length)
        refResults.append(
          el(
            "p",
            collection === "man"
              ? "No matching man pages."
              : "No matching library symbols.",
          ),
        );
      refResults.hidden = false;
      refQuery.setAttribute("aria-expanded", "true");
      positionResults();
      highlightResult(0);
    } catch (error) {
      if (id === searchId) notify("Reference search failed. " + error.message);
    }
  }
  refResults.onmousedown = (event) => event.preventDefault();
  refQuery.onblur = dismissResults;
  refQuery.onfocus = () => searchDocs();
  refQuery.oninput = () => {
    dismissResults();
    searchTimer = setTimeout(() => searchDocs(), 75);
  };
  refQuery.onkeydown = (event) => {
    if (event.isComposing) return;
    const step = listDirection(event);
    if (event.key === "Escape") {
      consume(event);
      refQuery.value = "";
      editor.focus();
    } else if (event.key === "Enter") {
      consume(event);
      if (results.length) chooseResult(highlight);
      else searchDocs(true);
    } else if (step) {
      consume(event);
      highlightResult(highlight + step);
    }
  };
  function appendReferences(parent, references, reference) {
    if (reference) {
      const local = button(
        "Open the local " + reference.standard + " reference in an editor tab",
        () => openReference(reference),
        "book",
      );
      local.className = "openDoc";
      local.append(reference.standard + " reference");
      parent.append(local);
    }
    const manual =
      reference?.manual || references?.find((r) => r.manual)?.manual;
    if (manual) {
      const link = button(
        "Open the offline Linux manual in an editor tab",
        () => openDoc("man", manual),
        "book",
      );
      link.className = "openDoc openMan";
      link.append("man " + manual);
      parent.append(link);
    }
  }
  const overloadCount = el("span");
  overloads.append(
    button("Previous overload (Alt+Up)", () => cycleOverload(-1), "chevron"),
    overloadCount,
    button("Next overload (Alt+Down)", () => cycleOverload(1), "chevron"),
  );
  // Keep the editor focused when browsing overloads with the mouse.
  signaturePopup.onmousedown = (event) => event.preventDefault();
  let signatureTimer,
    signatureId = 0,
    signatureTask,
    signatureView;
  const dismissedCalls = [];
  const parameterDocs = button(
    "Parameter documentation",
    () => {
      expandSignature(!signaturePopup.classList.contains("expanded"));
      positionSignature();
    },
    "help",
  );
  parameterDocs.id = "parameterDocs";
  parameterDocs.setAttribute("aria-controls", "signatureDocs");
  parameterDocs.setAttribute("aria-expanded", "false");
  signaturePopup.append(
    parameterDocs,
    button("Dismiss parameter hints", dismissSignature, "close"),
  );
  function updateTouchTools() {
    const tools = $("editorTools"),
      fields = !!activeSnippet && !writable();
    const coding = !fields && !writable() && modeOptions("touch").codingKeys;
    tools.classList.toggle("fields", fields);
    tools.classList.toggle("coding", coding);
    $("fieldKeys").hidden = !fields;
    $("previousField").disabled = !activeSnippet?.index;
    $("codingStrip").hidden = !coding;
    $("keysToggle").hidden = !!writable();
    $("vimInsert").hidden = $("vimEscape").hidden = !vimEnabled;
  }
  if (touchEditor) {
    for (const popup of [touchHints, hoverPopup])
      popup.onmousedown = (event) => event.preventDefault();
    touchHints.append(
      button("Dismiss suggestions", () => editor.closeHint(), "close"),
    );
    const tools = $("editorTools");
    $("touchOptions").hidden = false;
    for (const [id, glyph, label] of [
      ["complete", "code", "Suggest"],
      ["hover", "help", "Info"],
    ]) {
      const action = actionById.get(id);
      const tool = button(action.label, () => invoke(action), glyph);
      tool.append(label);
      tool.className = "touchTool";
      tool.onmousedown = (event) => event.preventDefault();
      tools.prepend(tool);
    }
    // Keep the textarea focused. Switching tools uses the same row even with
    // a keyboard open, and never inserts characters into a read-only document.
    function key(parent, id, label, text, action) {
      const node = button(label, () => {
        if (writable()) return;
        if (!editor.hasFocus()) editor.focus();
        editor.closeHint();
        action();
      });
      if (id) node.id = id;
      node.textContent = text;
      node.onmousedown = (event) => event.preventDefault();
      parent.append(node);
      return node;
    }
    function strip(id, label) {
      const row = el("div", undefined, "touchTool touchStrip");
      row.id = id;
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", label);
      tools.append(row);
      return row;
    }
    const toggleKeys = () => invoke(actionById.get("codingKeys"));
    key(tools, "keysToggle", "Show coding keys", "Keys", toggleKeys).className =
      "touchTool";
    const fields = strip("fieldKeys", "Snippet fields");
    key(fields, "previousField", "Previous snippet field", "Previous", () =>
      moveField(-1),
    );
    key(fields, "nextField", "Next snippet field", "Next", () => moveField(1));
    key(fields, "finishFields", "Finish snippet", "Done", () => {
      finishSnippet();
      editor.setCursor(editor.getCursor());
    });
    const coding = strip("codingStrip", "Coding keys");
    key(coding, "closeKeys", "Show editor tools", "Tools", toggleKeys);
    const keys = el("div");
    keys.id = "codingKeys";
    coding.append(keys);
    const insertMode = () => {
      if (vimEnabled && editor.getOption("keyMap") !== "vim-insert")
        CM.Vim.handleKey(editor, "i");
    };
    key(keys, "vimInsert", "Enter Insert mode", "i", insertMode);
    key(keys, "vimEscape", "Return to Normal mode", "Esc", normalMode);
    key(keys, "", "Tab", "Tab", () => {
      insertMode();
      baseKeys.Tab(editor);
    });
    for (const [label, text, cmd] of [
      ["Indent", "⇥", "indentMore"],
      ["Unindent", "⇤", "indentLess"],
      ["Move left", "←", "goCharLeft"],
      ["Move right", "→", "goCharRight"],
      ["Move up", "↑", "goLineUp"],
      ["Move down", "↓", "goLineDown"],
      ["Undo", "↶", "undo"],
      ["Redo", "↷", "redo"],
    ])
      key(keys, "", label, text, () => editor.execCommand(cmd)).className =
        "symbolKey";
    for (const pair of ["()", "[]", "{}"])
      key(keys, "", "Insert " + pair, pair, () => {
        insertMode();
        editor.operation(() => {
          editor.replaceSelections(
            editor.getSelections().map((s) => pair[0] + s + pair[1]),
            "end",
            "+input",
          );
          editor.execCommand("goCharLeft");
        });
      });
    const view = window.visualViewport;
    function reposition() {
      if (touchHints.querySelector(".CodeMirror-hints"))
        placePopup(touchHints, editor.getCursor());
      else if (!hoverPopup.hidden) placePopup(hoverPopup, hoverPosition);
      else if (!signaturePopup.hidden) positionSignature();
    }
    // Some keyboards resize the page, others resize and pan only the visual
    // viewport. Ignore pinch zoom and keep manual panel choices independent.
    let frame,
      compact = false;
    function fitEditor() {
      frame = 0;
      const editing = editor.hasFocus() && !writable();
      const visual =
        editing && view && view.scale === 1 && view.height < innerHeight - 1;
      workspace.classList.toggle("visualKeyboard", !!visual);
      if (visual) {
        workspace.style.setProperty("--view-top", view.offsetTop + "px");
        workspace.style.setProperty("--view-height", view.height + "px");
      }
      const height = visual ? view.height : innerHeight;
      const short =
        editing && height < (innerWidth < 560 || innerHeight > 520 ? 540 : 320);
      if (short && !compact && !workspace.classList.contains("panelsHidden"))
        showPanels(false, true);
      if (!short && autoHidden) showPanels(true);
      compact = short;
      if (editing) {
        editor.refresh();
        editor.scrollIntoView(editor.getCursor(), 4);
      }
      reposition();
    }
    function resizeEditor() {
      if (!frame) frame = requestAnimationFrame(fitEditor);
    }
    for (const event of ["focus", "blur", "swapDoc"])
      editor.on(event, resizeEditor);
    for (const target of [window, view]) {
      target?.addEventListener("resize", resizeEditor);
      target?.addEventListener("scroll", () => {
        if (workspace.classList.contains("visualKeyboard"))
          workspace.style.setProperty("--view-top", view.offsetTop + "px");
        reposition();
      });
    }
  }
  function expandSignature(expanded) {
    signaturePopup.classList.toggle("expanded", expanded);
    parameterDocs.setAttribute("aria-expanded", expanded);
    $("signatureBody").scrollTop = 0;
  }
  // Identify a call by its opening parenthesis, even when Clang changes the
  // selected overload. Only the source mode's bracket tokens count.
  function signatureCall(pos, firstLine = 0) {
    let depth = 0;
    for (let line = pos.line; line >= firstLine; line--) {
      if (!/[()]/.test(editor.getLine(line))) continue;
      const tokens = editor.getLineTokens(line);
      for (let i = tokens.length - 1; i >= 0; i--) {
        const { start, string, type } = tokens[i];
        if ((line === pos.line && start >= pos.ch) || !type?.startsWith("nest"))
          continue;
        if (string === ")") depth++;
        if (string === "(" && depth-- === 0) return CM.Pos(line, start);
      }
    }
  }
  function dismissSignature() {
    if (signatureView?.open) dismissedCalls.push(signatureView.open);
    hideSignature();
  }
  // A nested call can be opened or dismissed independently of its parent.
  function signatureDismissed(pos, reopen) {
    if (!dismissedCalls.length) return false;
    const open = signatureCall(pos, dismissedCalls[0].line);
    while (dismissedCalls.length) {
      const last = dismissedCalls.at(-1);
      // Vim backs up one character on Escape, sometimes onto the '(' itself.
      if (CM.cmpPos(pos, last) === 0 || (open && CM.cmpPos(open, last) === 0)) {
        if (reopen) dismissedCalls.pop();
        return !reopen;
      }
      if (open && CM.cmpPos(open, last) > 0) {
        const end = editor.findMatchingBracket(last, { afterCursor: true })?.to;
        if (!end || CM.cmpPos(pos, end) <= 0) break;
      }
      dismissedCalls.pop();
    }
    return false;
  }
  function hideSignature() {
    clearTimeout(signatureTimer);
    signatureId++;
    signatureView = undefined;
    signaturePopup.hidden = true;
    expandSignature(false);
  }
  function cycleOverload(delta) {
    if (!signatureView) return;
    const { help, index, pos, open } = signatureView;
    const count = help.signatures.length;
    renderSignature(help, pos, {
      index: (index + delta + count) % count,
      open,
    });
  }
  function positionSignature() {
    if (
      !signatureView ||
      !hoverPopup.hidden ||
      !editor.hasFocus() ||
      CM.cmpPos(signatureView.pos, editor.getCursor()) !== 0
    )
      return;
    if (touchEditor && touchHints.querySelector(".CodeMirror-hints")) return;
    placePopup(signaturePopup, signatureView.pos);
    const mark = signatureText.querySelector("mark"),
      body = $("signatureBody");
    if (mark && body.scrollHeight > body.clientHeight) {
      const bounds = body.getBoundingClientRect(),
        active = mark.getBoundingClientRect();
      if (active.top < bounds.top || active.bottom > bounds.bottom)
        body.scrollTop += active.top - bounds.top;
    }
  }
  function appendCallDetails(parent, inputs, returns, failure) {
    if (!inputs.length && !returns && !failure) return;
    const details = el("dl", undefined, "callDetails");
    for (const { name, description } of inputs)
      details.append(el("dt", name), el("dd", description));
    if (returns)
      details.append(el("dt", "Returns", "resultLabel"), el("dd", returns));
    if (failure)
      details.append(el("dt", "Errors", "resultLabel"), el("dd", failure));
    parent.append(details);
  }
  function appendZigLinks(parent, { stdKey, languageRefs = [] }) {
    if (stdKey) {
      const link = button(
        "Open " + stdKey + " in Zig std",
        () => openReference({ key: stdKey }),
        "book",
      );
      link.className = "openDoc";
      link.append("Zig std");
      parent.append(link);
    }
    for (const [i, { id, title }] of languageRefs.slice(0, 2).entries()) {
      const link = button(
        "Open " + title + " in the Zig language reference",
        () => openLanguageTopic(id),
        "book",
      );
      link.className = "openDoc";
      link.dataset.topic = id;
      link.append(i === 0 ? "Language reference · " + title : title);
      parent.append(link);
    }
  }
  function renderSignature(help, pos, { index, expand = false, open }) {
    if (!help?.signatures.length) return hideSignature();
    open ??= signatureCall(pos);
    const sameCall =
      open && signatureView?.open && CM.cmpPos(open, signatureView.open) === 0;
    // Keep a manually chosen overload while editing this argument. After a
    // comma let Clang rank the candidates using the newly completed argument.
    const previous = sameCall && signatureView.choice;
    if (index === undefined && previous) {
      const match = help.signatures.findIndex(
        (s) =>
          s.label === previous.label &&
          s.activeParameter === previous.activeParameter,
      );
      if (match >= 0) index = match;
    }
    const choice = index === undefined ? undefined : help.signatures[index];
    index ??= help.activeSignature ?? 0;
    const signature = help.signatures[index];
    signatureView = { help, index, pos, choice, open };
    overloads.hidden = help.signatures.length < 2;
    overloadCount.textContent = overloads.hidden
      ? ""
      : index + 1 + " / " + help.signatures.length;
    const { label, parameters = [] } = signature;
    const active =
      signature.activeParameter === undefined
        ? help.activeParameter
        : signature.activeParameter;
    signatureText.textContent = label;
    // ZLS gives parameter strings. Match them in order so repeated labels
    // highlight the right occurrence. LSP also permits UTF-16 label ranges.
    let offset = label.indexOf("(") + 1;
    for (const [i, param] of parameters.entries()) {
      const start = Array.isArray(param.label)
        ? param.label[0]
        : label.indexOf(param.label, offset);
      if (start < 0) break;
      offset = Array.isArray(param.label)
        ? param.label[1]
        : start + param.label.length;
      if (i === active) {
        signatureText.replaceChildren(
          label.slice(0, start),
          el("mark", label.slice(start, offset)),
          label.slice(offset),
        );
        break;
      }
    }
    signatureDocs.replaceChildren();
    if (language === "zig") {
      const summary = zigSummary(signature.documentation?.value);
      if (summary) signatureDocs.append(el("p", summary));
      appendZigLinks(signatureDocs, help);
    } else {
      const summary = signature.documentation?.value;
      const note = parameters[active]?.documentation?.value;
      if (summary) signatureDocs.append(el("p", summary));
      const name = parameters[active]?.name || "Argument " + (active + 1);
      appendCallDetails(
        signatureDocs,
        note ? [{ name, description: note }] : [],
        signature.returnDocumentation?.value,
        signature.failureDocumentation?.value,
      );
      const info = signature.reference ?? signature.headerInfo;
      if (info) signatureDocs.append(editionNote(info));
      appendReferences(
        signatureDocs,
        signature.references,
        signature.reference,
      );
    }
    parameterDocs.hidden = !signatureDocs.childElementCount;
    if (expand || !sameCall) expandSignature(expand);
    else $("signatureBody").scrollTop = 0;
    positionSignature();
  }
  function scheduleSignature(expand = false) {
    clearTimeout(signatureTimer);
    if (touchEditor) signaturePopup.hidden = true;
    if (
      library ||
      !canQuery() ||
      compilerTask ||
      loadFailed ||
      !editor.hasFocus() ||
      editor.somethingSelected()
    )
      return hideSignature();
    const id = ++signatureId,
      pos = editor.getCursor(),
      version = revision;
    if (signatureDismissed(pos, expand)) return hideSignature();
    // Vim's block cursor can sit on the opening parenthesis after Esc.
    // Ask about its arguments without moving the cursor or the popup anchor.
    const onParen =
      expand &&
      vimEnabled &&
      editor.getOption("keyMap") === "vim" &&
      editor.getLine(pos.line)[pos.ch] === "(";
    signatureTimer = setTimeout(
      async () => {
        // Coalesce cursor events during an expensive first header parse.
        if (signatureTask && language !== "zig") {
          await signatureTask.catch(() => {});
          if (id !== signatureId || version !== revision) return;
        }
        const task = (signatureTask = languageQuery(
          "signatureHelp",
          onParen ? CM.Pos(pos.line, pos.ch + 1) : pos,
        ));
        try {
          const help = await task;
          if (id === signatureId && version === revision)
            renderSignature(help, pos, {
              expand,
              open: onParen ? pos : undefined,
            });
        } catch {
          if (id === signatureId) hideSignature();
        } finally {
          if (signatureTask === task) signatureTask = null;
        }
      },
      touchEditor ? 180 : 60,
    );
  }
  editor.on("cursorActivity", () => scheduleSignature());
  editor.on("focus", () => scheduleSignature());
  editor.on("change", (cm, change) => {
    while (
      dismissedCalls.length &&
      CM.cmpPos(change.from, dismissedCalls.at(-1)) <= 0
    )
      dismissedCalls.pop();
  });
  editor.on("swapDoc", () => {
    dismissedCalls.length = 0;
    hideSignature();
  });
  editor.on("endCompletion", positionSignature);
  editor.on("blur", hideSignature);
  editor.on("scroll", hideSignature);
  window.addEventListener("blur", hideSignature);
  if (!touchEditor) window.addEventListener("resize", hideSignature);
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        if (event.target === editor.getInputField()) finishSnippet();
        // Close hints and let the same Esc reach Vim to finish Insert or Visual.
        if (vimEnabled && event.target === editor.getInputField()) {
          editor.closeHint();
          hideHover();
          dismissSignature();
          return;
        }
        if (!hoverPopup.hidden) return;
        if (signatureView && !editor.state.completionActive) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        dismissSignature();
      }
    },
    true,
  );

  let hoverTimer,
    hoverId = 0,
    hoverKey;
  function hideHover() {
    clearTimeout(hoverTimer);
    hoverId++;
    hoverKey = undefined;
    const resume = !hoverPopup.hidden;
    hoverPopup.hidden = true;
    if (resume) positionSignature();
  }
  function resolvedZigCode(
    { resolvedName, resolvedTypes, resolvedLinks = [] },
    pos,
    id,
  ) {
    const text =
      (resolvedName ? resolvedName + "\n" : "") + resolvedTypes.join("\n");
    if (!resolvedLinks.length) return zigCode(text, true);
    const pre = el("pre", undefined, "prototype");
    let start = 0;
    function code(end) {
      if (end > start)
        pre.append(...zigCode(text.slice(start, end), true).childNodes);
    }
    for (const { from, to, key, path, position, folder } of resolvedLinks) {
      code(from);
      const name = text.slice(from, to);
      const link = el("a", name);
      link.href = key ? "#std" : folder ? "#tree" : "#definition";
      if (key) link.dataset.doc = key;
      link.title = key
        ? "Open " + key + " in Zig std"
        : folder
          ? "Show " + folder + " in Files"
          : "Go to definition of " + name;
      link.onclick = (event) => {
        event.preventDefault();
        if (id !== hoverId) return;
        if (key) openReference({ key });
        else if (folder) {
          hideHover();
          if (!Array.isArray(lookup(folder)))
            return notify("Folder no longer available.");
          for (let dir = folder; dir; dir = parent(dir)) expanded.add(dir);
          showFiles();
          focusTree();
          fileRows.get(folder)?.item.focus();
        } else definitionAt(pos, { path, range: { start: position } });
      };
      pre.append(link);
      start = to;
    }
    code(text.length);
    return pre;
  }
  // Read only names, fields and literal indices. Never evaluate guest code.
  function runtimePath(pos) {
    if (
      debugState?.stopId == null ||
      debugState.frames[debugState.frame].path !== activeDebugPath() ||
      sourceDoc.getValue() !== debugSnapshot
    )
      return;
    const text = editor.getLine(pos.line);
    const end =
      pos.ch + text.slice(pos.ch).match(/^[\p{ID_Continue}$]*/u)[0].length;
    if (
      !end ||
      /string|comment/.test(editor.getTokenTypeAt(CM.Pos(pos.line, end)))
    )
      return;
    const input =
      text.slice(0, end) + (text.slice(end).match(/^\s*\]/)?.[0] ?? "");
    const path = input.match(
      /[\p{ID_Start}_$][\p{ID_Continue}$]*(?:\s*(?:\.\s*[\p{ID_Start}_$][\p{ID_Continue}$]*|\[\s*\d+\s*\]))*$/u,
    );
    if (!path || /(?:\.|->)\s*$/u.test(input.slice(0, path.index))) return;
    const parts = path[0]
      .replace(/\s/g, "")
      .match(/[\p{ID_Start}_$][\p{ID_Continue}$]*|\[\d+\]/gu);
    return { parts, root: CM.Pos(pos.line, path.index) };
  }
  const pins = new Map();
  const displayPath = (path) => path.join(".").replaceAll(".[", "[");
  function valueText(row) {
    if (!row) return "Out of scope";
    if (row.uninitialized)
      return row.partial
        ? "Partially initialized" + (row.text ? " " + row.text : "")
        : "Uninitialized";
    if (row.text) return row.text;
    return row.expandable ? "{…}" : row.value;
  }
  function valuePreview(row, name) {
    const box = el("div", undefined, "runtimeValue");
    function add(parent, item, label) {
      const header = el(item.children ? "summary" : "div");
      header.append(
        el("b", label + "  "),
        el("small", (item.type || "") + "  "),
        el("strong", valueText(item)),
      );
      if (!item.children) return parent.append(header);
      const group = el("details");
      group.open = item === row;
      group.append(header);
      for (const child of item.children)
        if (!child.page && !child.padding) add(group, child, child.name);
      if (item.children.some((child) => child.page?.more))
        group.append(el("small", "More in Variables"));
      parent.append(group);
    }
    add(box, row, name);
    return box;
  }
  function valuePin(root, path, index) {
    const thread = debugState.selected;
    const activation = /^(tls|shared)\./.test(root)
      ? null
      : debugState.frames[index]?.activation;
    if (activation === undefined) return;
    const key = JSON.stringify([thread, activation, root, path]);
    return {
      label: pins.has(key) ? "Unpin" : "Pin",
      toggle() {
        if (!pins.delete(key))
          pins.set(key, { thread, activation, path, root });
        renderPins();
      },
    };
  }
  function valueActions(box, row, path, index, pinned = false) {
    const name = displayPath(path),
      state = debugState;
    const actions = el("div", undefined, "valueActions");
    function action(label, fn) {
      const control = button(label, () => {
        if (debugState?.stopId !== state.stopId) return;
        if (pinned) closeMenu();
        hideHover();
        fn();
      });
      control.textContent = label;
      actions.append(control);
    }
    const pin = !pinned && valuePin(row.root, path, index);
    if (pin) action(pin.label, pin.toggle);
    if (row.address != null) {
      action("Memory", () => {
        showDebugger(true);
        openMemory(row.address);
      });
      const item = allocationMap.at(row.address);
      if (item)
        action("Map", () => {
          showDebugger(true);
          debugView("debugMap");
          allocationMap.focus(item.key, row.address - item.address);
        });
      if (row.size && state.writeTracking === "memory") {
        const point = state.dataBreakpoints.find(
          (bp) =>
            bp.size === row.size &&
            (bp.addresses?.includes(row.address) || bp.address === row.address),
        );
        action(point ? "Remove data breakpoint" : "Break on write", () => {
          if (point) removeWriteBreakpoint(point);
          else
            setWriteBreakpoints([
              ...state.dataBreakpoints,
              {
                name,
                address: row.address,
                size: row.size,
                type: row.type,
                scope: row.scope,
              },
            ]);
        });
      }
    }
    if (pinned) box.append(...actions.childNodes);
    else box.append(actions);
  }
  function pinMenu(anchor, row, path, index) {
    const menu = $("menu");
    if (!menu.hidden && menu.anchor === anchor) return closeMenu();
    menu.anchor = anchor;
    menu.replaceChildren();
    valueActions(menu, row, path, index, true);
    const bounds = anchor.getBoundingClientRect();
    menu.hidden = false;
    menu.style.top =
      Math.max(
        6,
        Math.min(innerHeight - menu.offsetHeight - 8, bounds.bottom + 2),
      ) + "px";
    menu.style.left =
      Math.max(
        6,
        Math.min(
          innerWidth - menu.offsetWidth - 8,
          bounds.right - menu.offsetWidth,
        ),
      ) + "px";
    menu.firstElementChild?.focus({ preventScroll: true });
  }
  function renderPins() {
    const state = debugState,
      container = $("debugVariables");
    if ($("debugPins")?.contains($("menu").anchor)) closeMenu();
    $("debugPins")?.remove();
    if (!pins.size || state?.stopId == null) return;
    const list = el("section");
    list.id = "debugPins";
    list.append(el("b", "Pinned"));
    for (const [key, pin] of pins) {
      if (pin.thread !== state.selected) continue;
      const index =
        pin.activation == null
          ? state.frame
          : state.frames.findIndex((f) => f.activation === pin.activation);
      const name = displayPath(pin.path),
        line = el("div"),
        value = el("code", "…");
      const remove = button("Unpin " + name, () => {
        pins.delete(key);
        renderPins();
      });
      remove.textContent = "×";
      const label = el("code", name);
      label.title = name;
      line.append(label, value, remove);
      if (!list.isConnected) container.prepend(list);
      list.append(line);
      async function refresh() {
        const row =
          index < 0
            ? null
            : await playground.debugValue(
                state.stopId,
                index,
                pin.path,
                pin.root,
              );
        if (!line.isConnected || state.stopId !== debugState?.stopId) return;
        if (pin.stop !== state.stopId) {
          pin.previous = pin.value;
          pin.stop = state.stopId;
        }
        const fields =
          !row?.uninitialized &&
          row?.children?.filter((c) => c.key).slice(0, 3);
        pin.value =
          !row?.text && fields?.length
            ? fields.map((c) => c.name + " " + valueText(c)).join(", ")
            : valueText(row);
        const changed =
          !!row && pin.previous != null && pin.previous !== pin.value;
        value.title = value.textContent =
          (changed ? pin.previous + " → " : "") + pin.value;
        value.classList.toggle("changed", changed);
        line.toggleAttribute("data-expired", !row);
        if (row?.address != null) {
          const more = button("Actions for " + name, () =>
            pinMenu(more, row, pin.path, index),
          );
          more.textContent = "⋯";
          more.setAttribute("aria-haspopup", "true");
          line.insertBefore(more, remove);
          line.oncontextmenu = (e) => {
            e.preventDefault();
            pinMenu(more, row, pin.path, index);
          };
        }
      }
      refresh().catch(() => (value.textContent = "Unavailable"));
    }
  }
  async function runtimeHover(pos, id) {
    const target = runtimePath(pos);
    if (!target) return;
    const { parts: path, root } = target,
      { stopId, frame } = debugState;
    // Resolve the root, even for an element or member. A matching spelling
    // in another function must never expose actions on the paused storage.
    const [row, definition] = await Promise.all([
      playground.debugValue(stopId, frame, path),
      languageQuery("definition", root),
    ]);
    if (
      !row?.declaration ||
      !definition?.range ||
      definition.source !== undefined ||
      id !== hoverId ||
      debugState?.stopId !== stopId ||
      debugState.frame !== frame
    )
      return;
    const file = definition.path
      ? "/lib/src/" + definition.path
      : debugMainPath();
    if (
      row.declaration.path !== file ||
      row.declaration.line !== definition.range.start.line + 1
    )
      return;
    const box = valuePreview(row, displayPath(path));
    valueActions(box, row, path, frame);
    return box;
  }
  async function showHover(pos, keyboard = false) {
    const id = hoverId;
    function present(...nodes) {
      hoverPopup.replaceChildren(...nodes);
      if (touchEditor)
        hoverPopup.append(
          button("Dismiss symbol information", hideHover, "close"),
        );
      signaturePopup.hidden = true;
      placePopup(hoverPopup, pos);
    }
    try {
      // Position once. Adding docs later can move Pin or Map out from
      // under the pointer between pointerdown and click.
      const [live, lookup] = await Promise.all([
        debugState?.stopId != null
          ? runtimeHover(pos, id).catch(() => null)
          : null,
        (language === "zig" && zigKeyword(pos)) ||
          languageQuery("hover", pos).catch((error) => ({ error })),
      ]);
      if (id !== hoverId) return;
      if (lookup?.error && !live) throw lookup.error;
      const result = lookup?.error ? null : lookup;
      const text = result?.contents?.value?.trim();
      if (!text) {
        if (live) present(live);
        else if (keyboard) notify("No symbol information here.");
        return;
      }
      const [signature, ...paragraphs] = text.split(/\n\s*\n/);
      const content = el("div");
      if (language === "zig") {
        content.className = "zigDoc";
        content.append(zigCode(result.declaration ?? signature, true));
        if (result.resolvedTypes?.length) {
          const row = el("div", "Resolved type", "resolvedType");
          row.append(resolvedZigCode(result, pos, id));
          content.append(row);
        }
        if (result.documentationHtml)
          content.append(zigMarkup(result.documentationHtml));
        else if (paragraphs.length)
          content.append(el("p", paragraphs.join("\n\n")));
      } else {
        content.append(el("pre", signature));
      }
      if (result.call) {
        if (result.call.summary) content.append(el("p", result.call.summary));
        appendCallDetails(
          content,
          result.call.inputs,
          result.call.returns,
          result.call.failure,
        );
      } else if (language !== "zig")
        for (const paragraph of paragraphs) {
          // Reflow prose while keeping indented examples intact. Render only text.
          content.append(
            el(/^\s{4}|^\s*\x60{3}/m.test(paragraph) ? "pre" : "p", paragraph),
          );
        }
      const info = result.reference ?? result.headerInfo;
      if (info) content.append(editionNote(info));
      const go = button(shortcutTitle("Go to definition", "definition"), () =>
        definitionAt(pos),
      );
      go.append("Go to definition");
      const keys = bindings(actionById.get("definition"));
      if (keys.length) go.append(el("kbd", displayKey(keys[0])));
      const actions = el("section", undefined, "symbolActions");
      if (result.headerEdit && result.reference?.header) {
        const { range, newText } = result.headerEdit;
        const add = button("Insert " + newText.trim(), () => {
          if (id !== hoverId || editor.getOption("readOnly")) return;
          hideHover();
          editor.closeHint();
          editor.replaceRange(
            newText,
            cmPosition(range.start),
            cmPosition(range.end),
            "complete",
          );
          editor.focus();
        });
        add.className = "addHeader";
        add.append("Add <" + result.reference.header + ">");
        actions.append(add);
      }
      appendReferences(actions, result.references, result.reference);
      if (language === "zig") appendZigLinks(actions, result);
      if (!result.keyword && !result.declaration?.startsWith("@"))
        actions.append(go);
      if (live) content.prepend(live);
      present(content, actions);
    } catch (error) {
      if (keyboard && id === hoverId)
        notify("Hover unavailable. " + error.message);
    }
  }
  function keyboardHover(pos) {
    editor.closeHint();
    hideHover();
    showHover(pos, true);
  }
  function symbolAt(event) {
    if (event.target.closest(".inlayHint")) return;
    if (!canQuery() || !event.target.closest(".CodeMirror-line")) return;
    const pos = editor.coordsChar(
      { left: event.clientX, top: event.clientY },
      "window",
    );
    const column = pos.ch - (pos.xRel < 0 ? 1 : 0);
    const line = editor.getLine(pos.line);
    if (language !== "zig") {
      // Keep one hover target across the directive, delimiters and full path.
      const include = line.match(/^\s*#\s*include\s*(?:<[^>]+>|"[^"]+")/);
      if (include && column >= line.indexOf("#") && column < include[0].length)
        return CM.Pos(pos.line, include[0].search(/[<"]/));
    }
    const ch = language === "cpp" ? cppSymbolColumn(line, column) : column;
    if (ch < 0 || ch >= line.length || !/[\p{ID_Continue}$@]/u.test(line[ch]))
      return;
    const token = editor.getTokenAt(CM.Pos(pos.line, ch + 1));
    if (/string|comment/.test(token.type)) return;
    // CodeMirror groups qualified names like std::cout into one C++ token.
    // Ask Clang about the identifier under the pointer.
    if (language !== "zig")
      return CM.Pos(
        pos.line,
        ch - line.slice(0, ch).match(/[\p{ID_Continue}$]*$/u)[0].length,
      );
    return CM.Pos(pos.line, token.start);
  }
  const wrapper = editor.getWrapperElement();
  wrapper.id = "codeViewport";
  if (touchEditor) {
    // Browsers can drop the synthetic click following a flick. Activate only
    // when the same row or placeholder is still under a stationary finger.
    function onTap(parent, selector, activate) {
      let target, start;
      parent.addEventListener(
        "touchstart",
        (event) => {
          target = event.touches.length === 1 && event.target.closest(selector);
          start = event.timeStamp;
        },
        { passive: true },
      );
      for (const type of ["touchmove", "touchcancel"])
        parent.addEventListener(
          type,
          () => {
            target = null;
          },
          { passive: true },
        );
      parent.addEventListener(
        "touchend",
        (event) => {
          if (!target || !event.cancelable || event.timeStamp - start > 350)
            return;
          const { clientX, clientY } = event.changedTouches[0];
          if (
            !target.contains(document.elementFromPoint(clientX, clientY)) ||
            !activate(target)
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          target = null;
        },
        true,
      );
    }
    onTap(touchHints, ".CodeMirror-hint", (row) => {
      row.click();
      return true;
    });
    onTap(wrapper, ".snippetField", (field) => {
      const index = Number(field.dataset.field);
      if (
        !activeSnippet ||
        !activeSnippet.fields[index] ||
        activeSnippet.index === index
      )
        return false;
      editor.focus();
      return moveField(index - activeSnippet.index);
    });
    // Only a stationary, single-finger hold on a symbol requests information.
    // Leave tap, selection, scrolling and pinch gestures to CodeMirror/the OS.
    let hold, gesture;
    const selecting = () =>
      editor.somethingSelected() || !window.getSelection()?.isCollapsed;
    function cancelHold() {
      clearTimeout(hold);
      gesture?.abort();
    }
    wrapper.addEventListener(
      "touchstart",
      (event) => {
        cancelHold();
        if (event.touches.length !== 1 || compilerTask || loadFailed) return;
        const finger = event.touches[0],
          pos = symbolAt(finger);
        if (!pos) return;
        // Highlighting may replace the pressed span before the finger lifts.
        // The original target still gets touchend even after it leaves the DOM.
        gesture = new AbortController();
        const { signal } = gesture;
        let held = false;
        const selected = selecting();
        event.target.addEventListener(
          "touchmove",
          (e) => {
            const current = e.touches[0];
            if (
              e.touches.length !== 1 ||
              Math.hypot(
                current.clientX - finger.clientX,
                current.clientY - finger.clientY,
              ) > 8
            )
              cancelHold();
          },
          { signal, passive: true },
        );
        event.target.addEventListener("touchcancel", cancelHold, {
          signal,
          passive: true,
        });
        event.target.addEventListener(
          "touchend",
          (e) => {
            if (held && e.cancelable) e.preventDefault();
            cancelHold();
          },
          { signal, passive: false },
        );
        hold = setTimeout(() => {
          held = true;
          if (!selected && !selecting()) keyboardHover(pos);
        }, 500);
      },
      { passive: true },
    );
    for (const event of [
      "scroll",
      "cursorActivity",
      "changes",
      "swapDoc",
      "blur",
    ])
      editor.on(event, cancelHold);
  }
  // Label the prompt that Vim creates for each command or search.
  wrapper.addEventListener("focusin", ({ target }) => {
    if (target.matches(".CodeMirror-dialog-bottom input")) {
      target.setAttribute(
        "aria-label",
        target.parentElement.textContent.trim() === ":"
          ? "Vim command"
          : "Vim search",
      );
    }
  });
  wrapper.addEventListener("pointermove", (event) => {
    if (
      event.pointerType === "touch" ||
      event.buttons ||
      compilerTask ||
      loadFailed
    )
      return;
    if (event.target.closest(".debugResult")) return;
    const pos = symbolAt(event);
    const key = pos && pos.line + "/" + pos.ch;
    if (key && key === hoverKey) {
      if (!hoverPopup.hidden) clearTimeout(hoverTimer);
      return;
    }
    function schedule() {
      hideHover();
      if (!pos) return;
      hoverKey = key;
      hoverTimer = setTimeout(() => showHover(pos), 350);
    }
    // Let the pointer cross the gap between a symbol and the popup's button.
    if (hoverPopup.hidden) schedule();
    else {
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(schedule, 160);
    }
  });
  wrapper.addEventListener(
    "mousedown",
    (event) => {
      hideHover();
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return;
      const pos = symbolAt(event);
      if (!pos) return;
      event.preventDefault();
      event.stopPropagation();
      definitionAt(pos);
    },
    true,
  );
  wrapper.addEventListener("click", (event) => {
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      event.defaultPrevented ||
      editor.somethingSelected()
    )
      return;
    const call = event.target.closest("[data-debug-column]");
    if (call && debugHighlight?.doc === editor.getDoc())
      debugAction("stepIn", Number(call.dataset.debugColumn));
  });
  function leaveHover() {
    if (hoverPopup.hidden) return hideHover();
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(hideHover, 160);
  }
  wrapper.addEventListener("mouseleave", leaveHover);
  hoverPopup.onmouseenter = () => clearTimeout(hoverTimer);
  hoverPopup.onmouseleave = leaveHover;
  editor.on("scroll", hideHover);
  editor.on("startCompletion", hideHover);
  editor.on("cursorActivity", () => {
    hideHover();
    navigationId++;
  });
  window.addEventListener("blur", hideHover);
  if (!touchEditor) window.addEventListener("resize", hideHover);
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && !hoverPopup.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        hideHover();
        editor.focus();
      }
    },
    true,
  );
  let noticeTimer;
  function notify(text) {
    $("notice").textContent = text;
    $("notice").hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => ($("notice").hidden = true), 3200);
  }
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function icon(name, cls = "") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const use = document.createElementNS(svg.namespaceURI, "use");
    use.setAttribute("href", "#i-" + name);
    svg.setAttribute("aria-hidden", "true");
    if (cls) svg.setAttribute("class", cls);
    svg.append(use);
    return svg;
  }
  function button(label, action, glyph) {
    const node = el("button");
    node.type = "button";
    node.title = label;
    node.setAttribute("aria-label", label);
    if (glyph) node.append(icon(glyph));
    node.onclick = action;
    return node;
  }
  function languageIcon() {
    return icon(language, "lang-icon");
  }
  function mainName() {
    return "main." + language;
  }
  // The temporary tab occupies the compiler's single main slot. Give it a
  // separate UI identity even when a real project file is named example.c.
  const exampleBuffer = "\0";
  function bufferName(path) {
    return path === exampleBuffer ? "example." + language : path || mainName();
  }
  function sourceBuffers() {
    return example ? ["", exampleBuffer] : [""];
  }
  function sourceName() {
    return example ? bufferName(exampleBuffer) : mainName();
  }
  function activeBuffer() {
    return example && filePath === "" ? exampleBuffer : filePath;
  }
  function buildOptions() {
    return { language, standard: standards[language]?.value };
  }
  function updateStatusBar() {
    render({
      language: {
        lang: language,
        label: standards[language]?.selectedOptions[0].text,
        select,
      },
    });
    $("debug").hidden = language === "rs";
    $("debug").disabled =
      language === "rs" || !interactive || (busy && !debugging);
    if (language === "rs") {
      $("target").classList.remove("enabled");
      $("target").textContent = "Single-threaded";
      $("toolchain").textContent = "wasm32-wasip1 · rust-analyzer";
      $("checks").textContent = "Rust 2024";
      updateDocumentState();
      position();
      return;
    }
    $("checks").textContent =
      language === "zig"
        ? "Debug · AddressSanitizer · Error tracing"
        : "Debug · AddressSanitizer · UndefinedBehaviorSanitizer";
    $("target").textContent = interactive
      ? "Threads enabled"
      : "Single-threaded";
    $("target").classList.toggle("enabled", interactive);
    const menu = standards[language];
    const preview = menu && previewStandards.has(menu.value);
    $("toolchain").textContent =
      "wasm32-wasi  ·  " +
      (menu
        ? "Clang 22 · " +
          menu.selectedOptions[0].text +
          (preview ? " preview" : "")
        : "Zig " + $("zigVersion").textContent + " · ZLS");
    $("toolchain").title = ["complete", "hover", "definition", "back"]
      .map((id) => shortcutTitle(actionById.get(id).label, id))
      .join(" · ");
    updateDocumentState();
    position();
  }
  function updateDocumentState() {
    if (library?.book) {
      $("documentState").textContent = "Local PDF · Read only";
      return;
    }
    if (library?.manual) {
      $("documentState").textContent = library.manual.history.length
        ? "Manual · Ctrl+O back · q to close"
        : "Manual · q to close";
      return;
    }
    $("documentState").textContent = library
      ? (library.page
          ? "Reference"
          : language === "zig"
            ? "Zig std"
            : "Header") + " · Read only"
      : binary
        ? "Binary · Read only"
        : filePath && busy
          ? "Read only during run"
          : filePath
            ? "UTF-8 · Project file"
            : example
              ? "Temporary · Kept in this tab"
              : "Spaces: " + editor.getOption("indentUnit");
    updateVimHint();
  }
  function updateVimHint() {
    const hint = $("vimHint"),
      focus = document.activeElement;
    hint.textContent = "";
    if (!vimEnabled) return;
    if ($("tree").contains(focus)) {
      hint.textContent = "j k move · Enter open · q return";
      return;
    }
    if (focus !== editor.getInputField()) return;
    const mode = $("vimMode").dataset.mode;
    if (mode === "normal" && library?.page) {
      hint.textContent = [
        canNavigate(-1) && "Ctrl+O back",
        canNavigate(1) && "Ctrl+I forward",
        "q close",
      ]
        .filter(Boolean)
        .join(" · ");
    } else if (mode === "insert") {
      hint.textContent = editor.state.completionActive
        ? "Ctrl+N/P move · Enter accept"
        : "Esc to Normal";
    } else if (
      vimOptions.hints &&
      leaderMaps.size &&
      (mode === "normal" || mode === "visual")
    ) {
      const action = leaderMaps.get(vimOptions.leader.repeat(2));
      const label =
        action?.id === "commands"
          ? "palette"
          : action?.id === "quick"
            ? "files"
            : "";
      hint.textContent =
        leaderName() +
        " shortcuts" +
        (label ? " · " + displayKey(doubleLeader) + " " + label : "");
    }
  }
  document.addEventListener("focusin", updateVimHint);
  document.addEventListener("focusout", updateVimHint);
  editor.on("startCompletion", updateVimHint);
  editor.on("endCompletion", updateVimHint);

  const openedGroups = new Set(["Basics"]);
  function updateExampleHint(item, name, doc) {
    const spec = examples[language][name];
    if (!spec) return;
    const hint = spec.hint || "";
    if (!hint) return;
    const original = !doc || doc.isClean();
    item.title = original ? name + " · " + hint : name;
    if (original) item.setAttribute("aria-description", hint);
    else item.removeAttribute("aria-description");
    if (item.classList.contains("active")) {
      let note = item.querySelector("small");
      if (!note) {
        note = el("small", hint);
        item.append(note);
      }
      note.hidden = !original;
    }
  }
  function showExamples() {
    const filter = $("filter").value.trim().toLowerCase(),
      groups = new Map();
    const catalog = $("catalog");
    catalog.replaceChildren();
    for (const [name, spec] of Object.entries(examples[language])) {
      if (
        ![spec.group, spec.section, name]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(filter)
      )
        continue;
      if (name === "Supports") {
        const item = button(name, () => select(language, name), "code");
        item.append(name);
        item.className = "reference";
        if (example === name) {
          item.classList.add("active");
          item.setAttribute("aria-current", "true");
        }
        catalog.append(item);
        continue;
      }
      if (!groups.has(spec.group)) groups.set(spec.group, []);
      groups.get(spec.group).push(name);
    }
    if (!groups.size && !catalog.childElementCount)
      catalog.append(el("p", "No matching examples"));
    function folder(group, count) {
      const details = el("details"),
        summary = el("summary");
      summary.append(icon("chevron"), group, el("small", count));
      details.append(summary);
      details.open = !!filter || openedGroups.has(group);
      details.ontoggle = () => {
        if (!filter && details.isConnected)
          details.open ? openedGroups.add(group) : openedGroups.delete(group);
      };
      return details;
    }
    function list(parent, names) {
      for (const name of names) {
        const item = button(name, () => select(language, name));
        item.textContent = name;
        const active = example === name;
        if (active) {
          item.className = "active";
          item.setAttribute("aria-current", "true");
        }
        updateExampleHint(item, name, active ? sourceDoc : null);
        parent.append(item);
      }
    }
    for (const group of exampleGroups) {
      const names = groups.get(group);
      if (!names) continue;
      const details = folder(group, names.length);
      if (group === "Safety") {
        for (const section of safetySections) {
          const items = names.filter(
            (name) => examples[language][name].section === section,
          );
          if (!items.length) continue;
          const child = folder(section, items.length);
          list(child, items);
          details.append(child);
        }
      } else list(details, names);
      catalog.append(details);
    }
    if (!filter)
      catalog.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }
  // Main stays outside the runtime tree so a program cannot replace its own source.
  function select(lang, name = null) {
    if (busy) return;
    const switching = !!language;
    if (lang !== language || name !== example) changeSource(lang, name);
    openFile("");
    if (vimEnabled && switching) editor.focus();
  }
  function changeSource(lang, name = null) {
    jumps.length = futureJumps.length = 0;
    lessonApp.saveDraft();
    if (activeConsole === tests) selectConsole(build);
    lessonApp.testRequest = 0;
    cancelCheck();
    saveFile();

    if (language) {
      const draft = example ? activeDirectory : mains.get(language);
      draft.stdin = stdin.value;
      draft.args = programArgs.value;
    }
    switchDirectory(lang, name);
    language = lang;
    if (editorPrefs.language !== lang) {
      editorPrefs.language = lang;
      editorPrefs.save();
    }
    example = name;
    for (const b of document.querySelectorAll("[data-lang]")) {
      b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
      const menu = standards[b.dataset.lang];
      if (menu) b.hidden = lang === b.dataset.lang;
    }
    const draft = example ? activeDirectory : mains.get(lang);
    sourceDoc = draft.doc;
    stdin.value = draft.stdin;
    programArgs.value = draft.args;
    refreshArgs();
    refreshInputLinks();
    if (example) {
      const spec = examples[lang][example];
      openedGroups.add(spec.group);
      if (spec.section) openedGroups.add(spec.section);
    }
    $("filter").value = "";
    $("filter").hidden = true;
    showExamples();
    if (busy) clearDiagnostics();
    else resetConsole();
    lessonApp.activeBuffer();
    scheduleCheck();
  }
  $("filterButton").onclick = () => {
    const input = $("filter");
    input.hidden = !input.hidden;
    if (input.hidden) {
      input.value = "";
      showExamples();
    } else input.focus();
  };
  $("filter").oninput = showExamples;
  $("filter").onkeydown = (e) => {
    if (e.key === "Escape") $("filterButton").click();
  };

  // Project files are also visible at runtime. Only main is a build root.
  let files = [],
    fileDirty = false,
    saveTimer,
    lineEnd = "\n";
  const expanded = new Set();
  let fileDocs = new Map();
  const debugMarks = new WeakMap();
  const leaf = (path) => path.split("/").pop();
  const parent = (path) => path.substring(0, path.lastIndexOf("/"));
  const join = (base, name) => (base ? base + "/" + name : name);
  function lookup(path, data = files) {
    if (path)
      for (const name of path.split("/")) {
        if (!Array.isArray(data)) return;
        data = data.find(([n]) => n === name)?.[1];
      }
    return data;
  }
  function filesChanged() {
    // Cancel the old check before arming the timer for the new contents.
    if (checkTask) cancelCheck();
    jumps.length = futureJumps.length = 0;
    clearDiagnostics();
    hideHover();
    hideSignature();
    scheduleInlays(true);
    scheduleCheck();
  }
  function commit(edit = false) {
    if (!edit) filesChanged();
    snapshotFiles();
    fileStore.setFiles(files);
  }
  function saveFile() {
    clearTimeout(saveTimer);
    if (!fileDirty) return;
    const entry = lookup(parent(filePath)).find(([n]) => n === leaf(filePath));
    entry[1] = new TextEncoder().encode(editor.getValue(lineEnd));
    commit(true);
    fileDirty = false;
  }
  function mainSourceChanged(compiling = false) {
    if (debugging && debugState) {
      const stale = sourceDoc.getValue() !== debugSnapshot;
      if (stale !== debugStale) {
        debugStale = stale;
        hideRunHere();
        hideHover();
        if (!stale) syncBreakpoints();
        renderDebugger({ ...debugState, reason: "edit" });
      }
    }
    jumps.length = futureJumps.length = 0;
    const item = $("catalog").querySelector("button.active");
    if (item) updateExampleHint(item, example, sourceDoc);
    clearDiagnostics();
    if (inputLineCount !== sourceDoc.lineCount()) refreshInputLinks();
    if (compiling) revision++;
    else scheduleCheck();
  }
  editor.on("change", (cm, change) => {
    // One formatting pass can contain hundreds of small edits. Refresh once.
    if (library || change.origin === "*format-source") return;
    playground.noteActivity();
    if (!filePath) return mainSourceChanged();
    if (bridge.editingLesson) lessonApp.markWorking();
    if (busy || binary) return;
    filesChanged();
    fileDirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveFile, 350);
  });
  function flushFiles() {
    lessonApp.saveDraft();
    saveFile();
  }
  window.addEventListener("pagehide", flushFiles);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushFiles();
  });
  function preview(bytes) {
    const lines = [
      "Binary file · " + bytes.byteLength.toLocaleString() + " bytes",
      "",
    ];
    for (let i = 0; i < Math.min(4096, bytes.length); i += 16) {
      const row = bytes.subarray(i, i + 16);
      const hex = Array.from(row, (b) => b.toString(16).padStart(2, "0")).join(
        " ",
      );
      lines.push(
        i.toString(16).padStart(8, "0") +
          "  " +
          hex.padEnd(47) +
          "  " +
          Array.from(row, (b) =>
            b >= 32 && b < 127 ? String.fromCharCode(b) : ".",
          ).join(""),
      );
    }
    if (bytes.length > 4096)
      lines.push("… Preview limited to the first 4096 bytes.");
    return lines.join("\n");
  }
  function readDoc(path) {
    const data = lookup(path);
    try {
      if (data.includes(0)) throw new Error("Binary");
      const text = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(data);
      const ext = leaf(path).split(".").pop().toLowerCase();
      return {
        doc: new CM.Doc(
          text,
          projectSource(path)
            ? modes[language]
            : Object.hasOwn(modes, ext)
              ? modes[ext]
              : null,
        ),
        eol: text.match(/\r\n?|\n/)?.[0] || "\n",
        binary: false,
      };
    } catch {
      return { doc: new CM.Doc(preview(data), null), binary: true };
    }
  }
  function openFile(path, closeTab = false, standard = null) {
    ++docRequest;
    if (filePath != null && !standard && filePath !== path)
      previousFile = filePath;
    if (
      standard !== library ||
      path !== filePath ||
      (!path && editor.getDoc() !== sourceDoc)
    )
      normalMode();
    saveFile();
    latestQuery++;
    $("toolchain").removeAttribute("aria-busy");
    hideHover();
    hideSignature();
    navigationId++;
    editor.closeHint();
    playground.noteActivity();
    if (standard?.manual && standard !== library) {
      standard.manual.origin = library;
      standard.manual.path = filePath;
    }
    library = standard;
    if (library?.page && !library.manual) referenceTab = library;
    filePath = library ? null : path;
    if (closeTab) previewPath = "";
    if (path) previewPath = path;
    displayDocument();
    workspace.classList.remove("open");
    showTabs();
    showFiles();
    updateStatusBar();
  }
  function displayDocument() {
    lessonApp.bookTab = library?.book || "";
    $("editor").classList.toggle("bookOpen", !!library?.book);
    wrapper.inert = !!library?.book;
    const web = library?.web ?? null;
    if (visibleManual !== web) {
      visibleManual?.hide();
      visibleManual = web;
      $("editor").classList.toggle("webManual", !!web);
      // Keep Find and Copy clear of reflowing prose when the article scrolls.
      if (web && language !== "zig") reader.append($("editorTools"));
      else $("editor").insertBefore($("editorTools"), $("showIO"));
    }
    showDocBar();
    const path = filePath;
    if (path && !fileDocs.has(path)) fileDocs.set(path, readDoc(path));
    const file = fileDocs.get(path);
    binary = !!file?.binary;
    lineEnd = file?.eol || "\n";
    if (library) {
      const saved = activeDirectory.debugLibraries.get(activeDebugPath());
      if (saved && library.doc !== saved.doc) {
        if (library.raw === library.doc) library.raw = saved.doc;
        library.doc = saved.doc;
      }
    }
    const doc = library?.doc ?? file?.doc ?? sourceDoc;
    // Highlighting the parentheses in links like read(2) would replace the
    // clicked span between mousedown and mouseup, cancelling the click.
    editor.setOption("matchBrackets", !library?.page);
    if (editor.getDoc() !== doc) editor.swapDoc(doc);
    // The bundled Vim search parser also reads this flag instead of inferring
    // case sensitivity from capital letters in the query.
    editor.state.playgroundFoldCase = editor.getMode().name !== "source";
    editor.setOption("lineWrapping", !!library?.manual || !!library?.page);
    editor.setOption("readOnly", !!library || binary || (!!path && busy));
    if (touchEditor) updateTouchTools();
    editor
      .getInputField()
      .setAttribute(
        "aria-label",
        library?.path ||
          path ||
          (example ? bufferName(exampleBuffer) : "Source code"),
      );
    updateBrackets();
    if (web) {
      web.show();
      web.selection(false);
    }
  }
  // Standard and Vim navigation share the same buffers as the sidebar.
  let previousFile = null;
  function sortedEntries(entries) {
    return entries
      .slice()
      .sort(
        ([a, x], [b, y]) =>
          Array.isArray(y) - Array.isArray(x) || a.localeCompare(b),
      );
  }
  function bufferPaths() {
    const paths = sourceBuffers();
    function visit(base, entries) {
      for (const [name, data] of sortedEntries(entries)) {
        const path = join(base, name);
        if (Array.isArray(data)) visit(path, data);
        else paths.push(path);
      }
    }
    visit("", files);
    return paths;
  }
  function goToFile(path, focus = true) {
    if (path === exampleBuffer) {
      openFile("");
      if (focus) editor.focus();
      return;
    }
    if (example && path === "") {
      if (busy) return notify("Stop the example before returning to main.");
      changeSource(language);
    }
    if (path == null || (path && !(lookup(path) instanceof Uint8Array))) {
      notify(path ? "File not found: " + path : "No matching file");
      return;
    }
    for (let dir = parent(path); dir; dir = parent(dir)) expanded.add(dir);
    openFile(path);
    $("tree").querySelector(".current")?.scrollIntoView({ block: "nearest" });
    if (focus) editor.focus();
  }
  function alternateFile() {
    goToFile(library || example ? "" : previousFile);
  }
  function visitBuffer(step) {
    const paths = bufferPaths();
    const index = paths.indexOf(activeBuffer());
    goToFile(
      paths[index < 0 ? 0 : (index + step + paths.length) % paths.length],
    );
  }
  function editFile(name) {
    if (!name) return;
    if (name === "#") return alternateFile();
    if (example && name === bufferName(exampleBuffer))
      return goToFile(exampleBuffer);
    goToFile(name === mainName() ? "" : name.replace(/^\.?\//, ""));
  }
  CM.Vim.defineEx("edit", "e", (cm, { argString }) =>
    editFile(argString?.trim()),
  );
  CM.Vim.defineEx("buffer", "b", (cm, { argString }) => {
    const name = argString?.trim();
    if (/^\d+$/.test(name)) goToFile(bufferPaths()[Number(name) - 1]);
    else editFile(name);
  });
  CM.Vim.defineEx("bnext", "bn", () => visitBuffer(1));
  CM.Vim.defineEx("bprevious", "bp", () => visitBuffer(-1));
  CM.Vim.defineEx("ls", "ls", (cm) => {
    const lines = bufferPaths().map(
      (p, i) => i + 1 + (p === activeBuffer() ? " % " : "   ") + bufferName(p),
    );
    cm.openNotification(el("pre", lines.join("\n"), "cm-vim-message"), {
      bottom: true,
      duration: 5000,
    });
  });

  // A trailing × on its own can look like it belongs to the pinned file.
  const tabEdges = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        entry.target.classList.toggle("clipped", entry.intersectionRatio < 0.5);
    },
    { root: $("tabs"), threshold: 0.5 },
  );
  function showTabs() {
    tabEdges.disconnect();
    const tabs = $("tabs"),
      strip = el("div");
    const left = $("tabScroll")?.scrollLeft ?? 0;
    strip.id = "tabScroll";
    tabs.replaceChildren();
    const paths = sourceBuffers();
    if (previewPath && (!library || library.page || library.book))
      paths.push(previewPath);
    for (const path of paths) {
      const active = path === activeBuffer(),
        temporary = path === exampleBuffer;
      const tab = el("div", undefined, "tab" + (active ? " active" : ""));
      if (temporary) tab.classList.add("exampleTab");
      const link = button(bufferName(path), () => goToFile(path, vimEnabled));
      link.setAttribute("aria-pressed", String(active));
      link.append(
        path && !temporary ? icon("file") : languageIcon(),
        el("span", leaf(bufferName(path))),
      );
      tab.append(link);
      if (path) {
        const close = button(
          "Close " + bufferName(path),
          () => (temporary ? goToFile("") : openFile("", true)),
          "close",
        );
        close.className = "close";
        tab.append(close);
      }
      (path ? strip : tabs).append(tab);
    }
    if (library && !library.page && !library.book) {
      const tab = el("div", undefined, "tab active");
      const link = button(library.path + " (read only)", () => editor.focus());
      link.setAttribute("aria-pressed", "true");
      link.append(languageIcon(), el("span", library.path));
      const close = button(
        "Close " + library.path,
        () => openFile(""),
        "close",
      );
      close.className = "close";
      tab.append(link, close);
      strip.append(tab);
    }
    for (const item of [...docTabs.values(), referenceTab]) {
      if (!item || !inContext(item)) continue;
      const active = item === library;
      const tab = el(
        "div",
        undefined,
        "tab manTab" + (active ? " active" : ""),
      );
      const link = button(
        item.path + " (read only)",
        () => (item.book || item.manual ? activateDoc(item) : resumeDoc(item)),
        "book",
      );
      link.setAttribute("aria-pressed", String(active));
      link.append(el("span", item.path));
      const close = button("Close " + item.path, () => closeDoc(item), "close");
      close.className = "close";
      tab.append(link, close);
      strip.append(tab);
    }
    if (strip.childElementCount) {
      tabs.append(strip);
      for (const tab of strip.children) tabEdges.observe(tab);
      const menu = el("label");
      menu.id = "moreTabs";
      menu.title = "All open tabs";
      const select = el("select");
      select.setAttribute("aria-label", menu.title);
      const links = Array.from(
        tabs.querySelectorAll(".tab>button:first-child"),
      );
      links.forEach((link, i) =>
        select.add(
          new Option(
            link.textContent,
            String(i),
            false,
            link.getAttribute("aria-pressed") === "true",
          ),
        ),
      );
      select.onchange = () => links[select.selectedIndex].click();
      menu.append(icon("chevron"), select);
      menu.hidden = true;
      tabs.append(menu);
      fitTabs(left);
    }
  }
  // The main file stays pinned. Give the other tabs all the space up to the
  // picker and reveal the selection only on activation or a layout change.
  function fitTabs(previousLeft) {
    const menu = $("moreTabs"),
      strip = $("tabScroll");
    if (!menu) return;
    const left = previousLeft ?? strip.scrollLeft;
    menu.hidden = true;
    if (strip.scrollWidth <= strip.clientWidth) return;
    menu.hidden = false;
    strip.scrollLeft = left;
    const active = strip.querySelector(".active");
    if (!active) return;
    const view = strip.getBoundingClientRect(),
      tab = active.getBoundingClientRect();
    if (tab.left < view.left) strip.scrollLeft += tab.left - view.left;
    else if (tab.right > view.right) strip.scrollLeft += tab.right - view.right;
  }
  new ResizeObserver(() => fitTabs()).observe($("tabs"));
  $("tabs").addEventListener(
    "wheel",
    (event) => {
      const strip = $("tabScroll");
      if (
        !strip ||
        strip.scrollWidth <= strip.clientWidth ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      // Keep horizontal trackpad gestures native. A mouse notch moves part of a tab.
      if (
        Math.abs(event.deltaX) > Math.abs(event.deltaY) &&
        strip.contains(event.target)
      )
        return;
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY;
      const unit =
        event.deltaMode === 1
          ? 14
          : event.deltaMode === 2
            ? strip.clientWidth
            : 0.5;
      event.preventDefault();
      strip.scrollLeft += Math.max(-48, Math.min(48, delta * unit));
    },
    { passive: false },
  );
  // Preserve the DOM nodes for unchanged entries, including focus and scroll.
  let fileRows = new Map();
  function makeFileRow(path, folder, depth) {
    const row = el("div", undefined, "row");
    if (depth) row.style.paddingLeft = depth * 15 + "px";
    const item = button(bufferName(path), () => {
      if (!folder) return goToFile(path, vimEnabled);
      expanded.has(path) ? expanded.delete(path) : expanded.add(path);
      showFiles();
    });
    if (folder) {
      row.dataset.folder = path;
      item.append(icon("chevron", "arrow"), icon("files", "folder"));
    } else
      item.append(
        path && path !== exampleBuffer ? icon("file") : languageIcon(),
      );
    item.append(el("span", leaf(bufferName(path))));
    if (path === exampleBuffer) {
      item.append(el("small", "temp", "temporary"));
      item.title = "Temporary example · Kept in this tab";
    }
    if (path === mainName() || path === bufferName(exampleBuffer))
      item.append(el("small", "data"));
    const more = button(
      "Actions for " + bufferName(path),
      (e) => showMenu(e.currentTarget, path),
      "more",
    );
    more.setAttribute("aria-haspopup", "true");
    row.append(item, more);
    row.oncontextmenu = (e) => {
      e.preventDefault();
      showMenu(more, path);
    };
    return { row, item, folder, language };
  }
  function showFiles() {
    const tree = $("tree"),
      next = new Map();
    const empty = files.length === 0;
    if ($("clearFiles").disabled !== empty) $("clearFiles").disabled = empty;
    function showEntry(path, folder, depth) {
      let entry = fileRows.get(path);
      if (!entry || entry.folder !== folder || entry.language !== language)
        entry = makeFileRow(path, folder, depth);
      next.set(path, entry);
      const { row, item } = entry;
      if (folder) {
        const open = String(expanded.has(path));
        if (item.getAttribute("aria-expanded") !== open)
          item.setAttribute("aria-expanded", open);
      } else {
        const active = path === activeBuffer();
        if (row.classList.contains("current") === active) return;
        row.classList.toggle("current", active);
        if (active) item.setAttribute("aria-current", "true");
        else item.removeAttribute("aria-current");
      }
    }
    function directory(entries, base, depth) {
      for (const [name, data] of sortedEntries(entries)) {
        const path = join(base, name),
          folder = Array.isArray(data);
        showEntry(path, folder, depth);
        if (folder && expanded.has(path)) directory(data, path, depth + 1);
      }
    }
    for (const path of sourceBuffers()) showEntry(path, false, 0);
    directory(files, "", 0);
    for (const [path, entry] of fileRows)
      if (next.get(path) !== entry) entry.row.remove();
    let cursor = tree.firstElementChild;
    for (const { row } of next.values()) {
      if (row === cursor) cursor = cursor.nextElementSibling;
      else tree.insertBefore(row, cursor);
    }
    fileRows = next;
  }
  function sameFile(a, b) {
    if (
      !(a instanceof Uint8Array) ||
      !(b instanceof Uint8Array) ||
      a.length !== b.length
    )
      return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function sameTree(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return sameFile(a, b);
    return (
      a.length === b.length &&
      a.every(
        ([name, value], i) => b[i][0] === name && sameTree(value, b[i][1]),
      )
    );
  }
  function refreshFiles(force = false) {
    // A run returns a fresh snapshot, even for an unchanged filesystem. Only
    // invalidate cached documents whose bytes changed, including binary previews.
    const next = fileStore.getFiles();
    if (!force && sameTree(files, next)) return;
    for (const path of fileDocs.keys()) {
      if (!sameFile(lookup(path), lookup(path, next))) fileDocs.delete(path);
    }
    files = next;
    snapshotFiles();
    if (previewPath && !(lookup(previewPath) instanceof Uint8Array)) {
      previewPath = "";
      if (filePath) return openFile("");
      if (!library) showTabs();
    }
    if (filePath && !fileDocs.has(filePath)) {
      normalMode();
      displayDocument();
      updateDocumentState();
    }
    showFiles();
  }
  function download(path) {
    saveFile();
    const data =
      path === exampleBuffer
        ? sourceDoc.getValue()
        : path
          ? lookup(path)
          : mains.get(language).doc.getValue();
    const a = el("a");
    a.href = URL.createObjectURL(
      new Blob([data], { type: "application/octet-stream" }),
    );
    a.download = leaf(bufferName(path));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function closeMenu() {
    $("menu").hidden = true;
  }
  function showMenu(anchor, path) {
    const menu = $("menu");
    if (!menu.hidden && menu.anchor === anchor) return closeMenu();
    menu.anchor = anchor;
    menu.replaceChildren();
    function add(text, glyph, action, disabled = busy, danger = false) {
      const b = button(
        text,
        () => {
          closeMenu();
          action();
        },
        glyph,
      );
      b.append(text);
      b.disabled = disabled;
      if (danger) b.className = "danger";
      menu.append(b);
    }
    const folder = path && Array.isArray(lookup(path));
    if (folder) {
      add("New file", "new", () => create(false, path));
      add("New folder", "folder", () => create(true, path));
      add("Upload files", "upload", () => chooseFiles(path));
    } else add("Download", "download", () => download(path), false);
    if (path && path !== exampleBuffer) {
      add("Rename", "pen", () => rename(path));
      add("Delete", "trash", () => remove(path), busy, true);
    }
    const bounds = anchor.getBoundingClientRect();
    menu.hidden = false;
    menu.style.top =
      Math.max(
        6,
        Math.min(innerHeight - menu.offsetHeight - 8, bounds.bottom + 4),
      ) + "px";
    menu.style.left =
      Math.max(6, Math.min(innerWidth - menu.offsetWidth - 8, bounds.left)) +
      "px";
    menu.querySelector("button:enabled")?.focus({ preventScroll: true });
  }
  document.addEventListener("pointerdown", (e) => {
    if (!$("menu").contains(e.target) && !$("menu").anchor?.contains(e.target))
      closeMenu();
  });
  // A path prompt must never make the workspace inert. Close it before
  // handling the next click or keyboard focus change outside the form.
  function dismissPathPrompt(e) {
    const dialog = $("prompt");
    if (
      dialog.open &&
      dialog.classList.contains("pathPrompt") &&
      !dialog.contains(e.target)
    )
      dialog.close();
  }
  document.addEventListener("pointerdown", dismissPathPrompt, true);
  document.addEventListener("focusin", dismissPathPrompt);
  $("prompt").addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      !e.isComposing &&
      e.currentTarget.classList.contains("pathPrompt")
    ) {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.close();
    }
  });
  function ask(title, label, initial, action, confirm = "Create") {
    const dialog = $("prompt"),
      input = $("path");
    if (dialog.open) dialog.close();
    editor.closeHint();
    dialog.classList.toggle("pathPrompt", initial !== null);
    $("promptTitle").textContent = title;
    $("promptText").textContent = label;
    $("confirm").textContent = confirm;
    $("confirm").classList.toggle("destructive", initial === null);
    $("error").textContent = "";
    input.hidden = initial === null;
    input.value = initial ?? "";
    $("dialogForm").onsubmit = (e) => {
      e.preventDefault();
      try {
        if (busy) throw new Error("Wait for the program to finish.");
        saveFile();
        action(input.value.trim());
        dialog.close();
      } catch (error) {
        $("error").textContent = error.message;
      }
    };
    if (input.hidden) {
      dialog.showModal();
      $("cancel").focus();
    } else {
      dialog.style.setProperty(
        "--path-width",
        Math.max(180, $("sidebar").clientWidth - 16) + "px",
      );
      dialog.show();
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
  $("cancel").onclick = () => $("prompt").close();
  function validName(name) {
    if (!name || name === "." || name === ".." || /[\/\\\x00-\x1f]/.test(name))
      throw new Error("Use a valid file or folder name.");
  }
  function insert(path, data) {
    const parts = path.split("/");
    parts.forEach(validName);
    if (path === mainName() || lookup(path) !== undefined)
      throw new Error("That name is already in use.");
    let dir = files,
      base = "";
    for (const name of parts.slice(0, -1)) {
      base = join(base, name);
      let next = dir.find(([n]) => n === name)?.[1];
      if (next === undefined) {
        if (base === mainName())
          throw new Error("The main file cannot be a folder.");
        next = [];
        dir.push([name, next]);
      }
      if (!Array.isArray(next)) throw new Error(base + " is a file.");
      expanded.add(base);
      dir = next;
    }
    dir.push([leaf(path), data]);
  }
  function create(folder, base = "") {
    ask(
      folder ? "New folder" : "New file",
      "Relative path in the program directory",
      base ? base + "/" : "",
      (path) => {
        insert(path, folder ? [] : new Uint8Array());
        commit();
        if (folder) {
          expanded.add(path);
          showFiles();
        } else {
          openFile(path);
          queueMicrotask(() => editor.focus());
        }
        $("tree")
          .querySelector(".current")
          ?.scrollIntoView({ block: "nearest" });
      },
    );
  }
  function rename(path) {
    ask(
      "Rename",
      "New name for " + path,
      leaf(path),
      (name) => {
        validName(name);
        if (name === leaf(path)) return;
        const dest = join(parent(path), name);
        if (lookup(dest) !== undefined || dest === mainName())
          throw new Error("That name is already in use.");
        lookup(parent(path)).find(([n]) => n === leaf(path))[0] = name;
        const renamed = (p) =>
          p === path || p?.startsWith(path + "/")
            ? dest + p.slice(path.length)
            : p;
        previousFile = renamed(previousFile);
        for (const p of [...expanded])
          if (renamed(p) !== p) {
            expanded.delete(p);
            expanded.add(renamed(p));
          }
        previewPath = renamed(previewPath);
        commit();
        fileDocs = new Map(
          [...fileDocs].map(([p, file]) => [renamed(p), file]),
        );
        openFile(renamed(filePath));
      },
      "Rename",
    );
  }
  function remove(path) {
    const folder = Array.isArray(lookup(path));
    ask(
      folder ? "Delete folder?" : "Delete file?",
      path +
        (folder
          ? " and all its contents will be removed."
          : " will be removed."),
      null,
      () => {
        const dir = lookup(parent(path));
        dir.splice(
          dir.findIndex(([name]) => name === leaf(path)),
          1,
        );
        commit();
        refreshFiles(true);
      },
      "Delete",
    );
  }
  function clearFiles() {
    ask(
      example ? "Clear this example’s files?" : "Clear this exercise’s files?",
      example
        ? "This removes the temporary files for this example. Your exercise files will be kept."
        : "This deletes the files shared by all languages in this exercise. Your main files will be kept.",
      null,
      () => {
        cancelCheck();
        fileStore.clearFiles();
        filesChanged();
        expanded.clear();
        refreshFiles();
      },
      "Clear files",
    );
  }
  let uploadBase = "";
  function chooseFiles(base = "") {
    uploadBase = base;
    $("upload").click();
  }
  $("upload").onchange = async (e) => {
    const items = Array.from(e.target.files),
      base = uploadBase;
    e.target.value = "";
    await importFiles(items, base);
  };
  async function importFiles(items, base) {
    try {
      const lang = language;
      if (busy)
        throw new Error("Wait for the program to finish and try again.");
      const directory = activeDirectory;
      const uploaded = await Promise.all(
        items.map(async (f) => [
          join(base, f.name),
          new Uint8Array(await f.arrayBuffer()),
        ]),
      );
      if (directory !== activeDirectory)
        return notify("Workspace changed. Import the files again.");
      if (language !== lang)
        throw new Error(
          "Language changed. Drop the files again in the intended language.",
        );
      if (busy)
        throw new Error("Wait for the program to finish and try again.");
      saveFile();
      const before = structuredClone(files);
      try {
        for (const [path, data] of uploaded) insert(path, data);
      } catch (error) {
        files = before;
        throw error;
      }
      commit();
      if (uploaded.length) openFile(uploaded[0][0]);
    } catch (error) {
      notify(error.message);
    }
  }
  const filesPane = $("filesPane");
  let dropFolder;
  function resetDrop() {
    filesPane.classList.remove("dropping");
    dropFolder?.classList.remove("dropTarget");
    dropFolder = undefined;
  }
  function isFileDrag(e) {
    return e.dataTransfer?.types.includes("Files");
  }
  document.addEventListener("dragover", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = busy ? "none" : "copy";
    const folder = e.target.closest("[data-folder]");
    if (folder !== dropFolder) resetDrop();
    dropFolder = folder;
    folder?.classList.add("dropTarget");
    filesPane.dataset.drop = busy
      ? "Wait for the program to finish"
      : "Drop into " + (folder?.dataset.folder || "Files");
    filesPane.classList.add("dropping");
  });
  document.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) resetDrop();
  });
  document.addEventListener("dragend", resetDrop);
  document.addEventListener("drop", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    resetDrop();
    const base = e.target.closest("[data-folder]")?.dataset.folder || "";
    if (
      Array.from(e.dataTransfer.items).some(
        (item) => item.webkitGetAsEntry?.()?.isDirectory,
      )
    ) {
      notify("Drop individual files into the workspace or a folder.");
      return;
    }
    importFiles(Array.from(e.dataTransfer.files), base);
  });
  $("addFile").onclick = () => create(false);
  $("addFolder").onclick = () => create(true);
  $("uploadFiles").onclick = () => chooseFiles();
  $("clearFiles").onclick = clearFiles;

  function status(view, text, kind = "", label = compactStatus[text] ?? text) {
    view.badge.textContent = label;
    view.tab.title = view.badge.title = text;
    view.badge.setAttribute("aria-label", text);
    view.badge.dataset.kind = kind;
    view.log.dataset.kind = kind;
  }
  function updateConsoleActions() {
    const name = activeConsole === build ? "build log" : "output";
    $("copyOutput").title = shortcutTitle("Copy " + name, "copyOutput");
    $("copyOutput").setAttribute("aria-label", "Copy " + name);
    $("clear").title = shortcutTitle("Clear " + name, "clear");
    $("clear").setAttribute("aria-label", "Clear " + name);
  }
  function activateTab(tab) {
    const previous = tab.parentElement.querySelector('[aria-selected="true"]');
    if (previous === tab) return;
    const previousPanel = $(previous.getAttribute("aria-controls"));
    const follow =
      document.activeElement === previous ||
      previousPanel.contains(document.activeElement);
    for (const item of [previous, tab]) {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      $(item.getAttribute("aria-controls")).hidden = !active;
    }
    if (follow) tab.focus({ preventScroll: true });
  }
  function selectInput(field) {
    const args = field === programArgs;
    activateTab(args ? $("argsTab") : $("stdinTab"));
    $("clearArgs").hidden = !args;
    $("clearInput").hidden = args;
    if (!args) alignInputLinks();
  }
  function selectConsole(view) {
    if (view === output) selectInput(stdin);
    if (activeConsole === view) return;
    activeConsole = view;
    activateTab(view.tab);
    if (view === output) outputHistory.refresh();
    updateConsoleActions();
  }
  build.tab.onclick = () => selectConsole(build);
  output.tab.onclick = () => selectConsole(output);
  $("argsTab").onclick = () => selectInput(programArgs);
  $("stdinTab").onclick = () => selectInput(stdin);
  stackedIO.addEventListener("change", () => {
    if (stackedIO.matches && !busy && document.activeElement !== stdin)
      selectInput(programArgs);
  });
  for (const list of [$("consoleTabs"), $("inputTabs")]) {
    list.onkeydown = (e) => {
      const [first, last] = list.children;
      if (e.key === "Home") first.click();
      else if (e.key === "End") last.click();
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        (e.target === first ? last : first).click();
      else return;
      e.preventDefault();
    };
  }
  // Only link the pinned main and files inside the compiler's project mount.
  // In particular, a library path ending in main.c isn't the user's draft.
  function sourceDocument(path) {
    if (!path) return sourceDoc;
    if (!(lookup(path) instanceof Uint8Array)) return;
    if (!fileDocs.has(path)) fileDocs.set(path, readDoc(path));
    const file = fileDocs.get(path);
    if (!file.binary) return file.doc;
  }
  function projectPath(name) {
    if (name === mainName() || name === "lib/src/" + mainName()) return "";
    if (!name.startsWith("lib/src/")) return;
    const parts = [];
    for (const part of name.slice(8).split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    if (parts.length) return parts.join("/");
  }
  function* sourceLocations(text) {
    if (!text.includes(mainName() + ":") && !text.includes("lib/src/")) return;
    const pattern =
      /(?<![\w./\\-])(?:\.?\/)?(lib\/src\/[^:\r\n]+|main\.(?:zig|cpp|c|rs)):(\d+)(?::(\d+))?(?!\w|:\d)/g;
    for (const match of text.matchAll(pattern)) {
      const [label, name, row, column] = match;
      const path = projectPath(name);
      if (path === undefined) continue;
      const line = Number(row) - 1;
      if (line >= 0 && line < sourceDocument(path)?.lineCount())
        yield {
          label,
          index: match.index,
          path,
          line,
          column: Number(column) || 0,
        };
    }
  }
  // Compiler columns count UTF-8 bytes from one. CodeMirror uses UTF-16.
  // A missing column (or zero in debug information) means end of line.
  function sourcePosition(line, column, doc) {
    if (!doc || line < 0 || line >= doc.lineCount()) return;
    const text = doc.getLine(line);
    if (!column) return { line, ch: text.length };
    const bytes = new TextEncoder().encode(text);
    const prefix = bytes.subarray(0, column - 1);
    return {
      line,
      ch: new TextDecoder("utf-8", { ignoreBOM: true }).decode(prefix, {
        stream: true,
      }).length,
    };
  }
  let sourceJump;
  function clearSourceJump() {
    if (!sourceJump) return;
    const { doc, handle, timer } = sourceJump;
    clearTimeout(timer);
    if (doc.getLineNumber(handle) != null)
      doc.removeLineClass(handle, "background", "jumpLine");
    sourceJump = null;
  }
  function goToSource({ path, line, column }) {
    const pos = sourcePosition(line, column, sourceDocument(path));
    if (!pos)
      return notify(
        "This line is no longer in " + (path || sourceName()) + ".",
      );
    openFile(path);
    jumpTo(pos);
  }
  function jumpTo(pos) {
    clearSourceJump();
    const doc = editor.getDoc();
    for (const mark of doc.findMarksAt(pos)) if (mark.__isFold) mark.clear();
    editor.setCursor(pos);
    editor.scrollIntoView(pos, 50);
    editor.focus();
    // Keep the original document and line handle in case the user edits or switches tabs.
    const handle = doc.addLineClass(pos.line, "background", "jumpLine");
    sourceJump = { doc, handle, timer: setTimeout(clearSourceJump, 1850) };
  }
  function appendLinkedText(parent, text, buildMessage = false) {
    let start = 0;
    for (const location of sourceLocations(text)) {
      const { index, label } = location;
      if (start < index) parent.append(text.slice(start, index));
      // Only relabel compiler locations. Program output and stdin stay verbatim.
      const display =
        buildMessage && example && !location.path
          ? label.replace(mainName(), sourceName())
          : label;
      const link = el("a", display, "location");
      link.href = "#editor";
      link.title = "Go to " + display;
      link.setAttribute("aria-label", link.title);
      link.onclick = (event) => {
        event.preventDefault();
        goToSource(location);
      };
      parent.append(link);
      start = index + label.length;
    }
    if (start < text.length) parent.append(text.slice(start));
  }

  // Keep native input, selection and undo. Only the underlined locations in
  // this transparent copy intercept clicks, including on wrapped lines.
  const inputLinks = $("inputLinks");
  let inputLineCount;
  function alignInputLinks() {
    if (!inputLinks.firstChild) return;
    inputLinks.style.width = stdin.clientWidth + "px";
    inputLinks.scrollTop = stdin.scrollTop;
    inputLinks.scrollLeft = stdin.scrollLeft;
  }
  function refreshInputLinks() {
    inputLineCount = sourceDoc.lineCount();
    inputLinks.replaceChildren();
    const text = stdin.value;
    if (!text.includes(mainName() + ":")) return;
    appendLinkedText(inputLinks, text);
    if (text.endsWith("\n")) inputLinks.append(" ");
    alignInputLinks();
  }
  stdin.addEventListener("scroll", alignInputLinks);
  new ResizeObserver(alignInputLinks).observe(stdin);

  // All messages are decorations, so copying and compiling use the original text.
  const diagnostics = [];
  function clearDiagnostics() {
    if (!diagnostics.length) return;
    updateMapMarks();
    editor.operation(() => {
      for (const { doc, handle, style, marker, lens } of diagnostics) {
        doc.removeLineClass(handle, "background", style);
        marker?.clear();
        lens?.clear();
      }
      diagnostics.length = 0;
    });
    refreshProblems();
  }
  // A spelling suggestion such as fwrite is misleading when the exact symbol
  // is available in another SDK header. Keep Clang's full text in Build.
  async function suggestDiagnosticHeader(entry, widget, suffix) {
    const key =
      /^(?:use of undeclared identifier|call to undeclared function) '(\w+)'/.exec(
        entry.message,
      )?.[1];
    if (!key || language === "zig" || entry.warning) return;
    const version = revision;
    try {
      const article = await playground.reference({ ...buildOptions(), key });
      if (!article?.posix || version !== revision || !entry.lens.find()) return;
      const { line, ch, doc } = entry;
      if (
        doc !== sourceDoc ||
        doc.getLine(line).slice(ch, ch + key.length) !== key
      )
        return;
      const info = await playground.lsp({
        ...buildOptions(),
        method: "hover",
        source: doc.getValue(),
        position: { line, character: ch },
      });
      if (!info?.headerEdit || version !== revision || !entry.lens.find())
        return;
      widget.textContent =
        "'" +
        key +
        "' is undeclared. Add " +
        info.headerEdit.newText.trim() +
        suffix;
      entry.lens.changed();
    } catch {
      // The original diagnostic remains useful if language analysis is unavailable.
    }
  }
  function showDiagnostics(text, container, failed) {
    clearDiagnostics();
    const locations =
      /^(?:\.?\/)?(lib\/src\/[^:\r\n]+|main\.(?:zig|cpp|c|rs)):(\d+)(?::(\d+))?: (warning|(?:fatal )?error): (.+)$/gm;
    const fragment = document.createDocumentFragment(),
      byLine = new Map();
    let start = 0,
      errors = 0,
      warnings = 0;
    editor.operation(() => {
      for (const match of text.matchAll(locations)) {
        const [, name, row, column, kind, message] = match;
        const path = projectPath(name);
        if (path === undefined) continue;
        const doc = sourceDocument(path);
        const pos = sourcePosition(Number(row) - 1, Number(column), doc);
        if (!pos) continue;
        const { line, ch } = pos,
          target = doc.getLine(line);
        const warning = kind === "warning";
        if (warning) warnings++;
        else errors++;
        const style = warning ? "warningLine" : "errorLine";
        const handle = doc.addLineClass(line, "background", style);
        const width = target.slice(ch).match(/^\w+|^./u)?.[0].length || 0;
        const marker =
          width &&
          doc.markText(
            { line, ch },
            { line, ch: ch + width },
            {
              className: warning ? "cm-caution" : "cm-problem",
              title: message,
            },
          );
        const entry = {
          doc,
          path,
          handle,
          style,
          marker: marker || null,
          line,
          ch,
          warning,
          message,
        };
        diagnostics.push(entry);
        if (!byLine.has(handle)) byLine.set(handle, []);
        byLine.get(handle).push({ entry, warning, message });
        if (!container) continue;
        appendLinkedText(fragment, text.slice(start, match.index), true);
        const label = el("span", undefined, warning ? "warning" : "failure");
        appendLinkedText(label, match[0], true);
        fragment.append(label);
        start = match.index + match[0].length;
      }
      for (const issues of byLine.values()) {
        issues.sort((a, b) => a.warning - b.warning);
        const { entry, warning, message } = issues[0];
        const { doc, line } = entry;
        const suffix =
          issues.length > 1 ? "  (+" + (issues.length - 1) + ")" : "";
        const widget = el(
          "span",
          message + suffix,
          warning ? "lens warning" : "lens",
        );
        widget.title = issues.map((issue) => issue.message).join("\n");
        // Let CodeMirror place the caret and start a selection at end of line
        // even when the mouse goes down directly on the diagnostic.
        entry.lens = doc.setBookmark(
          { line, ch: doc.getLine(line).length },
          { widget, handleMouseEvents: true },
        );
        suggestDiagnosticHeader(entry, widget, suffix);
      }
    });
    if (container && text) {
      appendLinkedText(fragment, text.slice(start), true);
      container.replaceChildren(fragment);
    }
    const summary = [
      errors && errors + " error" + (errors === 1 ? "" : "s"),
      warnings && warnings + " warning" + (warnings === 1 ? "" : "s"),
    ]
      .filter(Boolean)
      .join(", ");
    updateMapMarks();
    refreshProblems();
    checkStatus(
      summary || (failed ? "Check failed" : "No compiler diagnostics."),
      failed ? "bad" : warnings ? "warning" : "ok",
      text.trim(),
    );
    return { summary, errors, warnings };
  }

  // Run style checks alongside compilation. A cached build may finish first.
  // Retain the compiler text so a late reply or a preference change can
  // refresh this report without a rebuild or switching the user's console.
  let currentReport;
  function beginBuildReport() {
    currentReport = { revision, styles: new Map() };
    refreshStyleWarnings();
  }
  function styleWarningText(doc, name, warnings) {
    const encoder = new TextEncoder();
    return warnings
      .map(
        ({
          range: {
            start: { line, character },
            end,
          },
          message,
        }) => {
          const source = doc.getLine(line);
          if (source == null) return "";
          // Compiler locations count UTF-8 bytes from one. The language
          // workers give us zero-based UTF-16 offsets.
          const prefix = source.slice(0, character);
          const column = encoder.encode(prefix).length + 1;
          const location = name + ":" + (line + 1) + ":" + column;
          const heading = location + ": warning: " + message + " [style]\n";
          if (source.length > 240) return heading;
          const number = String(line + 1).padStart(5);
          const indent = prefix.replace(/[^\t]/g, " ");
          const span =
            end.line === line ? Math.max(1, end.character - character) : 1;
          return (
            heading +
            number +
            " | " +
            source +
            "\n" +
            " ".repeat(number.length) +
            " | " +
            indent +
            "^" +
            "~".repeat(span - 1) +
            "\n"
          );
        },
      )
      .join("");
  }
  function refreshStyleWarnings() {
    const report = currentReport;
    if (!report || report.revision !== revision) return;
    const enabled = language !== "rs" && modeOptions("analysis").styleWarnings;
    const changed = report.enabled !== enabled;
    report.enabled = enabled;
    if (enabled) {
      const paths = [""];
      if (filePath && !binary && projectSource(filePath)) paths.push(filePath);
      for (const path of paths) {
        if (report.styles.has(path)) continue;
        report.styles.set(path, "");
        const uri = path
          ? "file:///project/" +
            path.split("/").map(encodeURIComponent).join("/")
          : undefined;
        const name = path ? "lib/src/" + path : mainName();
        playground
          .lsp({
            ...buildOptions(),
            method: "styleDiagnostics",
            source: sourceDoc.getValue(),
            uri,
          })
          .then((warnings) => {
            if (
              report !== currentReport ||
              report.revision !== revision ||
              !warnings?.length
            )
              return;
            const doc = sourceDocument(path);
            if (!doc) return;
            report.styles.set(path, styleWarningText(doc, name, warnings));
            if (report.enabled && report.label) renderBuildReport(report);
          })
          .catch(() => {}); // A language worker failure must not fail the build.
      }
    }
    if (changed && report.label) renderBuildReport(report);
  }
  editor.on("swapDoc", () => queueMicrotask(refreshStyleWarnings));
  function renderBuildReport({ compilerText, label, failed, enabled, styles }) {
    const extra = enabled ? [...styles.values()].join("") : "";
    // When combining results, replace Clang's trailing compiler-only count
    // with the same total used by the Build tab and Problems.
    let text = compilerText;
    if (extra) {
      text = text
        .replace(
          /(?:^|\n)(?:\d+ warnings?(?: and \d+ errors?)?|\d+ errors?) generated\.\s*$/,
          "",
        )
        .trimEnd();
      text += (text ? "\n" : "") + extra;
    }
    const report = el(
      "span",
      text || (failed ? label : "No compiler diagnostics."),
      failed ? "diagnostic" : text ? "warning" : "stdout",
    );
    build.log.replaceChildren(report);
    const { summary, errors, warnings } =
      busy && changedDuringRun ? {} : showDiagnostics(text, report, failed);
    if (extra && summary) report.append(summary + "\n");
    const count = errors || (!failed && warnings);
    const compact = count
      ? (count > 999 ? "999+" : count) + (errors ? " err" : " warn")
      : (compactStatus[label] ?? label);
    status(
      build,
      summary ? label + " · " + summary : label,
      failed ? "bad" : text ? "warning" : "ok",
      compact,
    );
  }
  function showBuildReport(text, label, failed, result) {
    const report =
      currentReport?.revision === revision && !interrupted ? currentReport : {};
    Object.assign(report, { compilerText: text, label, failed });
    renderBuildReport(report);
    build.log.scrollTop = 0;
    if (result.compileMs != null)
      showMetrics(result, result.name === "Running" ? "Run" : null);
    if (failed) selectConsole(build);
  }

  // Both formatters return UTF-16 ranges relative to the original draft. Apply from
  // the end so earlier ranges stay valid. A shared origin groups Undo even
  // when the main document is detached while a reference tab is open.
  async function formattingEdits(source) {
    if (language === "rs") return [];
    try {
      const { sortImports, autofix, autoInclude, removeUnusedIncludes } =
        modeOptions("format");
      const options =
        language === "zig"
          ? { autofix, organizeImports: sortImports }
          : { autoInclude, removeUnusedIncludes, sortIncludes: sortImports };
      return await playground.lsp({
        ...buildOptions(),
        ...options,
        method: "formatting",
        source,
      });
    } catch (error) {
      notify("Formatting unavailable. " + error.message);
      return [];
    }
  }
  function applyFormatting(edits, compiling) {
    if (!edits.length) return;
    const original = sourceDoc.isClean();
    editor.operation(() => {
      for (let i = edits.length - 1; i >= 0; i--) {
        const { range, newText } = edits[i];
        sourceDoc.replaceRange(
          newText,
          cmPosition(range.start),
          cmPosition(range.end),
          "*format-source",
        );
      }
    });
    // Keep the example's diagnostic hints when only its layout changed.
    if (original) sourceDoc.markClean();
    mainSourceChanged(compiling);
  }
  async function formatSource() {
    const doc = sourceDoc,
      version = revision;
    const edits = await formattingEdits(doc.getValue());
    if (doc !== editor.getDoc() || version !== revision || busy) return;
    if (
      checkTask?.manual &&
      checkTask.revision === revision &&
      !checkTask.cancelled
    )
      return;
    applyFormatting(edits, false);
  }

  // Automatic checks use the same warm compiler as Run. Editing invalidates the
  // result immediately. Run never waits for a check to finish compiling.
  let checkTimer,
    checkTask,
    revision = 0,
    changedDuringRun = false;
  function updateCheckTitle() {
    const check = $("check");
    check.title = [
      shortcutTitle("Check without running", "check"),
      check.ariaDescription,
      check.dataset.detail,
    ]
      .filter(Boolean)
      .join("\n");
  }
  function checkStatus(text = "", kind = "", detail = "") {
    const check = $("check");
    if (
      check.ariaDescription === text &&
      check.dataset.kind === kind &&
      check.dataset.detail === detail
    )
      return;
    check.ariaDescription = text;
    check.dataset.kind = kind;
    check.dataset.detail = detail;
    updateCheckTitle();
  }
  function cancelCheck() {
    clearTimeout(checkTimer);
    checkStatus();
    if (!checkTask) return;
    checkTask.cancelled = true;
    compiler().stop();
    return checkTask.done;
  }
  function scheduleCheck() {
    revision++;
    currentReport = null;
    clearTimeout(checkTimer);
    checkStatus();
    if (busy) {
      changedDuringRun = true;
      return;
    }
    checkTimer = setTimeout(() => checkSource(false), 1200);
  }
  function revealBookConsole() {
    // The mobile reader takes the console's space until a manual action.
    if (library?.book && matchMedia("(max-width:820px)").matches) openFile("");
  }
  async function checkSource(manual) {
    if (busy || loadFailed) return;
    clearTimeout(checkTimer);
    if (manual) {
      revealBookConsole();
      showPanels(true);
      selectConsole(build);
    }
    if (language !== "rs" && !playground.config) {
      const current = revision;
      if (!(await preloadCompiler()) || current !== revision || busy) return;
    }
    if (checkTask) {
      // A manual check must still format a draft being checked in the background.
      if (
        checkTask.revision === revision &&
        !checkTask.cancelled &&
        (!manual || checkTask.manual)
      )
        return;
      const current = revision;
      await cancelCheck();
      if (current !== revision || busy || checkTask) return;
    }
    saveFile();
    // Warm just one executable. Debug needs library sources and extra stops,
    // so a normal build cannot serve a draft being edited with breakpoints.
    const debug =
      language !== "rs" &&
      !manual &&
      interactive &&
      breakpointLines().length > 0;
    const task = { revision, manual, debug, cancelled: false };
    checkTask = task;
    currentReport = null;
    build.log.replaceChildren();
    status(build, "Checking…", "busy");
    checkStatus("Checking…", "busy");
    task.done = performCheck(task);
    await task.done;
  }
  async function performCheck(task) {
    let text = "";
    const current = () =>
      !task.cancelled && !busy && task.revision === revision;
    try {
      if (task.manual) {
        const edits = await formattingEdits(sourceDoc.getValue());
        if (!current()) return;
        applyFormatting(edits, true);
        task.revision = revision;
      }
      beginBuildReport();
      const result = await compiler().run({
        ...buildOptions(),
        source: sourceDoc.getValue(),
        compileOnly: true,
        debug: task.debug,
        captureOutput: false,
        onEvent(event) {
          if (event.type === "output" || event.type === "warning")
            text += event.text;
        },
      });
      if (!current()) return;
      showBuildReport(
        text,
        result.code ? "Check failed" : "Check passed",
        result.code !== 0,
        result,
      );
    } catch (error) {
      if (current()) {
        showBuildReport(error.message, "Check failed", true, {});
      }
    } finally {
      if (checkTask === task) {
        checkTask = null;
        if (!current() && !busy && !compilerTask) status(build, "Ready");
      }
    }
  }
  $("check").onclick = () => checkSource(true);
  window.addEventListener("pagehide", () => {
    compilerTask = null;
    cancelCheck();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) preloadCompiler();
  });

  // Keep raw stream runs in bounded blocks. Their row and column coordinates
  // let either scrollbar jump into the history, even within one endless line.
  function virtualOutput(log) {
    const track = el("span", undefined, "outputTrack"),
      slice = el("span", undefined, "outputSlice");
    track.append(slice);
    const measure = el("canvas").getContext("2d");
    let blocks = [],
      row = 0,
      column = 0,
      widest = 0,
      scrolling,
      follow = true;
    let frame,
      lastPaint = 0,
      lineHeight,
      charWidth,
      shown = new Map(),
      eof;
    const x = { position: 0, last: 0, scale: 1 },
      y = { position: 0, last: 0, scale: 1 };
    function measureFont(style) {
      measure.font = style.fontSize + " " + style.fontFamily;
      charWidth = measure.measureText("0").width;
      lineHeight = parseFloat(style.lineHeight);
    }
    measureFont(getComputedStyle(log));

    // ASCII takes one cell per character. Measure fallback glyphs such as emoji
    // only when needed and keep tabs aligned with the console's four-cell stops.
    function advance(text) {
      let start = 0;
      for (;;) {
        const tab = text.indexOf("\t", start);
        const part = text.slice(start, tab < 0 ? text.length : tab);
        column += /[^\x00-\x7f]/.test(part)
          ? measure.measureText(part).width / charWidth
          : part.length;
        if (tab < 0) break;
        column += 4 - (column % 4);
        start = tab + 1;
      }
      widest = Math.max(widest, column);
    }
    function blockAt(line, col) {
      let lo = 0,
        hi = blocks.length;
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2),
          block = blocks[mid];
        if (block.row < line || (block.row === line && block.column <= col))
          lo = mid;
        else hi = mid;
      }
      return lo;
    }
    function newBlock() {
      const block = {
        text: "",
        runs: [],
        starts: [0],
        row,
        column,
        closed: false,
      };
      blocks.push(block);
      return block;
    }
    function append(stream, text) {
      if (!text) return;
      let start = 0;
      while (start < text.length) {
        let block = blocks.at(-1);
        // A new stream can start a link even when the previous one ended
        // in the middle of a word. Leave room for the whole location.
        if (
          !block ||
          block.closed ||
          (block.text.length >= 1984 && block.runs.at(-1) !== stream)
        )
          block = newBlock();
        const room = 2048 - block.text.length;
        let chunk = text.slice(start, start + room);
        // Prefer a boundary outside a source location, even when its line
        // and column arrive in different writes. Never split a surrogate pair.
        const tail = Math.max(0, room - 64);
        if (chunk.length > tail) {
          const at = chunk.slice(tail).search(/[^\w./\\:\r\uD800-\uDBFF-]/);
          if (at >= 0) {
            chunk = chunk.slice(0, tail + at + 1);
            block.closed = true;
          } else if (chunk.length === room) {
            if (/[\uD800-\uDBFF]/.test(chunk.at(-1)))
              chunk = chunk.slice(0, -1);
            block.closed = true;
            if (!chunk) continue;
          }
        }
        let from = 0;
        for (
          let nl = chunk.indexOf("\n");
          nl >= 0;
          nl = chunk.indexOf("\n", from)
        ) {
          advance(chunk.slice(from, nl));
          from = nl + 1;
          row++;
          column = 0;
          block.starts.push(block.text.length + from);
          if (block.starts.length > 64 || block.text.length + from >= 1024) {
            chunk = chunk.slice(0, from);
            block.closed = true;
            break;
          }
        }
        if (from < chunk.length) advance(chunk.slice(from));
        if (block.runs.at(-1) !== stream)
          block.runs.push(block.text.length, stream);
        block.text += chunk;
        start += chunk.length;
      }
      schedule();
    }
    function finish(markEnd) {
      if (scrolling === "return" && follow) {
        follow = false;
        y.position = 0;
      }
      if (markEnd) {
        eof = el("span", undefined, "outputEof");
        eof.title = blocks.at(-1).text.endsWith("\n")
          ? "End of output after a newline"
          : "End of output without a final newline";
        eof.setAttribute("role", "img");
        eof.setAttribute("aria-label", eof.title);
      }
      schedule(true);
    }
    function renderRow(line, first, last) {
      const node = el("span", undefined, "outputRow");
      for (let i = first; i <= last; i++) {
        const { text, starts, runs, row } = blocks[i],
          from = starts[line - row],
          to = starts[line - row + 1] ?? text.length;
        for (let j = 0; j < runs.length && runs[j] < to; j += 2) {
          const end = Math.min(to, runs[j + 2] ?? to);
          if (end <= from) continue;
          const part = el("span", undefined, runs[j + 1]);
          appendLinkedText(part, text.slice(Math.max(from, runs[j]), end));
          node.append(part);
        }
      }
      return node;
    }
    function schedule(urgent = false) {
      if (log.hidden || !blocks.length || frame !== undefined) return;
      frame = requestAnimationFrame((time) => {
        frame = undefined;
        if (!urgent && time - lastPaint < 30) {
          schedule();
          return;
        }
        lastPaint = time;
        paint();
      });
    }
    function readScroll() {
      if (log.scrollTop !== y.last) {
        y.last = log.scrollTop;
        y.position = y.last * y.scale;
        follow =
          scrolling !== "top" &&
          y.last >= log.scrollHeight - log.clientHeight - 2;
      }
      if (log.scrollLeft !== x.last) {
        x.last = log.scrollLeft;
        x.position = x.last * x.scale;
      }
    }
    // Browsers clamp very large CSS boxes. Compress the scrollbar ranges
    // independently, leaving the visible text at its natural size.
    function extent(axis, size, viewport) {
      const length = Math.min(size, 8000000);
      axis.limit = Math.max(0, size - viewport);
      axis.scale = length > viewport ? axis.limit / (length - viewport) : 1;
      axis.position = Math.min(axis.position, axis.limit);
      return length;
    }
    function paint() {
      if (log.hidden || !log.clientHeight || !blocks.length) return;
      readScroll();
      const style = getComputedStyle(log);
      measureFont(style);
      const height = Math.max(
        1,
        log.clientHeight -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom),
      );
      const width = Math.max(
        1,
        log.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
      );
      const rows = row + Number(!!eof || !blocks.at(-1).text.endsWith("\n"));
      const eofWidth = eof
        ? parseFloat(style.getPropertyValue("--eof-width"))
        : 0;
      const contentWidth = Math.max(
        widest * charWidth,
        column * charWidth + eofWidth,
      );
      track.style.width = Math.ceil(extent(x, contentWidth, width)) + "px";
      track.style.height = extent(y, rows * lineHeight, height) + "px";
      if (follow) y.position = y.limit;
      const top = y.position / y.scale,
        left = x.position / x.scale;
      // Keep one extra viewport on all sides. Render whole blocks across
      // each row so a source link stays intact at the edge of the viewport.
      const start = Math.max(0, Math.floor((y.position - height) / lineHeight));
      const end = Math.min(
        rows,
        Math.ceil((y.position + 2 * height) / lineHeight),
      );
      const from = Math.max(0, (x.position - width) / charWidth),
        to = (x.position + 2 * width) / charWidth;
      const next = new Map();
      for (let line = start; line < end; line++) {
        const first = blockAt(line, from),
          last = blockAt(line, to),
          block = blocks[first];
        const tail = blocks[last],
          length = tail.starts[line - tail.row + 1] ?? tail.text.length;
        const old = shown.get(line);
        const entry =
          old?.first === first && old.last === last && old.length === length
            ? old
            : { first, last, length, node: renderRow(line, first, last) };
        const offset = block.row === line ? block.column : 0;
        // Preserve tab stops even when the start of this line is off screen.
        const indent = offset % 4;
        entry.node.style.textIndent = indent * charWidth + "px";
        entry.node.style.left =
          left - x.position + (offset - indent) * charWidth + "px";
        if (
          eof &&
          line === row &&
          last === blocks.length - 1 &&
          eof.parentNode !== entry.node
        )
          entry.node.append(eof);
        next.set(line, entry);
        if (entry !== old) old?.node.remove();
      }
      for (const [i, { node }] of shown) if (!next.has(i)) node.remove();
      shown = next;
      let before = slice.firstChild;
      for (const { node } of shown.values()) {
        if (before === node) before = before.nextSibling;
        else slice.insertBefore(node, before);
      }
      slice.style.top = top + start * lineHeight - y.position + "px";
      if (!track.parentNode) log.append(track);
      log.scrollTop = top;
      log.scrollLeft = left;
      y.last = log.scrollTop;
      x.last = log.scrollLeft;
    }
    log.addEventListener("scroll", () => {
      if (
        log.hidden ||
        !log.clientHeight ||
        (log.scrollTop === y.last && log.scrollLeft === x.last)
      )
        return;
      readScroll();
      schedule(true);
    });
    // Wheel movement still covers ordinary text distances on compressed axes.
    log.addEventListener(
      "wheel",
      (event) => {
        if (event.ctrlKey) return;
        const horizontal =
          event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
        const axis = horizontal ? x : y;
        const delta = horizontal ? event.deltaX || event.deltaY : event.deltaY;
        if (axis.scale <= 1 || !delta || (axis === y && follow && delta > 0))
          return;
        const unit =
          event.deltaMode === 1
            ? lineHeight
            : event.deltaMode === 2
              ? horizontal
                ? log.clientWidth
                : log.clientHeight
              : 1;
        axis.position = Math.max(
          0,
          Math.min(axis.limit, axis.position + delta * unit),
        );
        if (axis === y) follow = scrolling !== "top" && y.position >= y.limit;
        event.preventDefault();
        schedule(true);
      },
      { passive: false },
    );
    new ResizeObserver(() => schedule(true)).observe(log);
    function clear() {
      cancelAnimationFrame(frame);
      frame = eof = undefined;
      scrolling = editorPrefs.outputScroll;
      follow = scrolling !== "top";
      row = column = widest = lastPaint = 0;
      for (const axis of [x, y]) {
        axis.position = axis.last = 0;
        axis.scale = 1;
      }
      shown.clear();
      blocks = [];
      slice.replaceChildren();
      log.replaceChildren();
    }
    return {
      append,
      finish,
      clear,
      refresh: () => schedule(true),
      get empty() {
        return !blocks.length;
      },
      text: () => blocks.map((block) => block.text).join(""),
    };
  }
  const outputHistory = virtualOutput(output.log);
  function duration(ms) {
    if (ms >= 1000) return (ms / 1000).toFixed(2) + " s";
    if (ms < 0.01) return "<0.01 ms";
    return ms.toFixed(ms < 1 ? 2 : ms < 100 ? 1 : 0) + " ms";
  }
  // Build and Output share a single footer. Switching or clearing a log
  // never resets the timer. A normal exit replaces it with worker timings.
  let stopClock;
  function showMetrics(
    { compileMs, runMs, cached, bytes, memoryLimitMiB },
    live = null,
  ) {
    stopClock?.();
    const bar = $("metrics");
    bar.replaceChildren();
    function metric(label, value, detail) {
      const item = el("span", label + " ");
      const field = el("b", value);
      item.append(field);
      if (live === label) {
        const start = performance.now();
        const update = () => {
          field.textContent = duration(performance.now() - start);
        };
        const timer = setInterval(update, 100);
        stopClock = () => {
          clearInterval(timer);
          update();
          stopClock = null;
        };
      }
      item.title = detail;
      bar.append(item);
      return item;
    }
    if (compileMs != null) {
      const item = metric(
        "Compile",
        duration(compileMs),
        cached
          ? "Original compile time. This request reused the cached build."
          : "Compilation and linking, excluding compiler loading.",
      );
      if (cached) item.append(" (cached)");
    }
    if (live === "Run") runMs = 0;
    if (runMs != null)
      metric(
        "Run",
        duration(runMs),
        "Elapsed time, including waits for input.",
      );
    if (bytes) bar.append(el("span", (bytes / 1024).toFixed(1) + " KiB"));
    if (runMs != null && memoryLimitMiB)
      metric(
        "RAM limit",
        memoryLimitMiB + " MiB",
        "Maximum Wasm memory shared by the program and all its threads.",
      );
  }
  function clearConsole(view) {
    if (view === output) outputHistory.clear();
    else {
      currentReport = null;
      view.log.replaceChildren();
    }
    if (view.badge.dataset.kind !== "busy") status(view, "Ready");
  }
  function resetConsole() {
    stopClock?.();
    $("metrics").replaceChildren();
    clearDiagnostics();
    clearConsole(build);
    clearConsole(output);
  }
  function inputState(open) {
    $("send").hidden = $("eof").hidden = !interactive;
    $("send").disabled = $("eof").disabled = !open;
    stdin.disabled = !interactive || (busy && !open);
    if (!interactive)
      $("inputHint").textContent =
        "Input requires cross-origin isolation. Use python serve.py locally.";
    else if (open)
      $("inputHint").textContent = "Enter to send · Shift+Enter for newline";
    else
      $("inputHint").textContent = busy
        ? "Input closed"
        : "Shift+Enter for a new line";
  }
  // Compilation can still be cancelled immediately. Only an executing guest
  // receives signals. A second primary click can always escape a stuck handler.
  const signalMenu = $("signalMenu"),
    signalToggle = $("signalToggle");
  let executing = false,
    interrupted = false;
  function closeSignals() {
    signalMenu.hidden = true;
    signalToggle.setAttribute("aria-expanded", "false");
  }
  function signalControls(active) {
    executing = active;
    closeSignals();
    signalToggle.hidden = !(active && interactive);
    runButton.classList.toggle("splitStop", !signalToggle.hidden);
    $("stopLabel").textContent = !active
      ? "Stop"
      : interrupted || !interactive
        ? "Force kill"
        : "Interrupt";
    if (active)
      runButton.title = shortcutTitle(
        interrupted || !interactive
          ? "Force kill (SIGKILL)"
          : "Interrupt (SIGINT)",
        "stop",
      );
  }
  function sendSignal(name) {
    closeSignals();
    if (!playground.sendSignal(name)) return;
    if (
      name === "SIGINT" ||
      name === "SIGTERM" ||
      name === "SIGQUIT" ||
      name === "SIGABRT"
    ) {
      interrupted = true;
      signalControls(true);
    }
    if (name !== "SIGKILL") status(output, name + " sent", "busy", "↑" + name);
  }
  function stopProgram() {
    if (language === "rs") return rust.stop();
    if (!executing) {
      interrupted = true; // Stop also covers a pending formatter request.
      return playground.stop();
    }
    sendSignal(interrupted || !interactive ? "SIGKILL" : "SIGINT");
  }
  for (const [label, name] of [
    ["Interrupt", "SIGINT"],
    ["Terminate", "SIGTERM"],
    ["Quit", "SIGQUIT"],
    ["Hang up", "SIGHUP"],
    ["User signal 1", "SIGUSR1"],
    ["User signal 2", "SIGUSR2"],
    ["Alarm", "SIGALRM"],
    ["Abort", "SIGABRT"],
    ["Force kill", "SIGKILL"],
  ]) {
    const item = button(label + " (" + name + ")", () => {
      signalToggle.focus({ preventScroll: true });
      sendSignal(name);
    });
    if (name === "SIGUSR1" || name === "SIGKILL") signalMenu.append(el("hr"));
    if (name === "SIGKILL") item.className = "danger";
    item.append(label, el("code", name));
    signalMenu.append(item);
  }
  signalToggle.onclick = () => {
    if (!signalMenu.hidden) return closeSignals();
    const rect = signalToggle.getBoundingClientRect();
    signalMenu.style.top = rect.bottom + 6 + "px";
    signalMenu.style.right = Math.max(6, innerWidth - rect.right) + "px";
    signalMenu.hidden = false;
    signalToggle.setAttribute("aria-expanded", "true");
    signalMenu.querySelector("button").focus({ preventScroll: true });
  };
  signalMenu.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeSignals();
      signalToggle.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...signalMenu.querySelectorAll("button")];
      items[
        (items.indexOf(e.target) +
          (e.key === "ArrowDown" ? 1 : -1) +
          items.length) %
          items.length
      ].focus();
    }
  };
  for (const type of ["pointerdown", "focusin"])
    document.addEventListener(type, (event) => {
      if (
        !signalMenu.hidden &&
        !signalMenu.contains(event.target) &&
        !signalToggle.contains(event.target)
      )
        closeSignals();
    });
  window.addEventListener("resize", closeSignals);
  // The compiler mounts project files at /lib/src in all three languages.
  // Clang's main lives at the filesystem root. Use full paths for DWARF,
  // including for read-only SDK definitions and the raw Zig std source view.
  function debugMainPath() {
    return (language === "zig" ? "/lib/src/" : "/") + mainName();
  }
  function activeDebugPath() {
    if (language === "rs") return null;
    if (library) {
      if (library.uri?.startsWith("file:///"))
        return decodeURIComponent(library.uri.slice(7));
      if (
        library.collection === "std" &&
        library.doc === library.raw &&
        library.page.file
      )
        return "/lib/" + library.page.file;
      return null;
    }
    return binary ? null : filePath ? "/lib/src/" + filePath : debugMainPath();
  }
  function debugName(path) {
    if (path === debugMainPath()) return sourceName();
    return path?.replace(/^\/lib\/src\//, "") || "?";
  }
  function debugDocument(path, follow = false) {
    const project =
      path === debugMainPath()
        ? ""
        : path?.startsWith("/lib/src/")
          ? path.slice(9)
          : null;
    if (project !== null) {
      const doc = sourceDocument(project);
      if (doc && follow && editor.getDoc() !== doc) {
        for (let dir = parent(project); dir; dir = parent(dir))
          expanded.add(dir);
        openFile(project);
      }
      return doc;
    }
    if (path && path === activeDebugPath()) return editor.getDoc();
    const tab = activeDirectory.debugLibraries.get(path);
    if (tab && follow) openFile("", false, tab);
    return tab?.doc;
  }
  function* debugDocuments() {
    yield [debugMainPath(), sourceDoc];
    for (const [path, file] of fileDocs)
      if (!file.binary) yield ["/lib/src/" + path, file.doc];
    for (const [path, tab] of activeDirectory.debugLibraries)
      yield [path, tab.doc];
  }
  function breakpointLines() {
    const result = [];
    for (const [path, doc] of debugDocuments()) {
      const marks = debugMarks.get(doc);
      if (!marks) continue;
      for (const handle of marks) {
        const index = doc.getLineNumber(handle);
        if (index == null || !handle.gutterMarkers?.debugGutter)
          marks.delete(handle);
        else
          result.push(
            doc === sourceDoc ? index + 1 : { path, line: index + 1 },
          );
      }
      if (!marks.size) debugMarks.delete(doc);
    }
    return result;
  }
  function syncBreakpoints() {
    if (debugging && sourceDoc.getValue() === debugSnapshot)
      playground.debugCommand("breakpoints", { lines: breakpointLines() });
  }
  function toggleBreakpoint(line) {
    const path = activeDebugPath(),
      doc = editor.getDoc();
    if (!path) return;
    const marks = debugMarks.get(doc) ?? new Set();
    const handle = doc.getLineHandle(line);
    if (!handle) return;
    const marked = editor.lineInfo(line)?.gutterMarkers?.debugGutter;
    const dot = el("span", "●", "debugPoint");
    dot.title = "Breakpoint in " + debugName(path) + " on line " + (line + 1);
    editor.setGutterMarker(line, "debugGutter", marked ? null : dot);
    if (marked) marks.delete(handle);
    else marks.add(handle);
    if (marks.size) debugMarks.set(doc, marks);
    else debugMarks.delete(doc);
    if (library) {
      const tabs = activeDirectory.debugLibraries;
      if (marks.size)
        tabs.set(path, {
          uri: "file://" + path,
          path: library.page?.file || library.path,
          doc,
        });
      else tabs.delete(path);
    }
    syncBreakpoints();
    // The first breakpoint can be added after the ordinary check finished.
    if (
      interactive &&
      !busy &&
      !checkTask &&
      !marked &&
      breakpointLines().length === 1
    )
      scheduleCheck();
  }
  function clearBreakpoints() {
    if (debugging && debugState?.dataBreakpoints?.length)
      setWriteBreakpoints([]);
    for (const [, doc] of debugDocuments())
      if (debugMarks.has(doc)) {
        doc.clearGutter("debugGutter");
        debugMarks.delete(doc);
      }
    activeDirectory.debugLibraries.clear();
    syncBreakpoints();
  }
  editor.on("gutterClick", (cm, line, gutter) => {
    if (gutter === "debugGutter" || gutter === "CodeMirror-linenumbers")
      toggleBreakpoint(line);
  });
  function runToUnavailable() {
    return (
      debugUnavailable("runTo") ||
      (debugState.stopId == null
        ? "Pause a runtime thread first"
        : !activeDebugPath()
          ? "Open a source file"
          : sourceDoc.getValue() !== debugSnapshot
            ? "Restart Debug after editing"
            : "")
    );
  }
  function runToLine(line) {
    const why = runToUnavailable();
    if (why) return notify(why);
    playground.debugCommand("runTo", {
      id: debugState.selected,
      stopId: debugState.stopId,
      path: activeDebugPath(),
      line: line + 1,
    });
  }
  const runHere = button("Run to cursor", () =>
    runToLine(Number(runHere.dataset.line)),
  );
  runHere.id = "runHere";
  runHere.textContent = "▶";
  runHere.hidden = true;
  runHere.onmousedown = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  wrapper.append(runHere);
  function hideRunHere() {
    runHere.hidden = true;
  }
  wrapper.addEventListener("pointerleave", hideRunHere);
  editor.on("scroll", hideRunHere);
  editor.on("swapDoc", hideRunHere);
  editor.on("changes", hideRunHere);
  wrapper.addEventListener("pointermove", (e) => {
    if (
      !debugging ||
      debugStale ||
      debugState?.stopId == null ||
      e.buttons ||
      !activeDebugPath()
    )
      return hideRunHere();
    if (e.target === runHere) return;
    const pos = editor.coordsChar(
      { left: e.clientX, top: e.clientY },
      "window",
    );
    const targets = debugRunLines?.get(activeDebugPath());
    if (
      pos.outside ||
      !editor.getLine(pos.line)?.trim() ||
      (targets && !targets.has(pos.line + 1))
    )
      return hideRunHere();
    const gutter = wrapper.querySelector(".debugRunGutter");
    if (!gutter) return;
    const box = wrapper.getBoundingClientRect(),
      caret = editor.charCoords({ line: pos.line, ch: 0 }, "window");
    runHere.style.left = gutter.getBoundingClientRect().left - box.left + "px";
    runHere.style.top = caret.top - box.top + "px";
    runHere.style.height = caret.bottom - caret.top + "px";
    runHere.dataset.line = pos.line;
    runHere.title = shortcutTitle(
      "Run to line " + (pos.line + 1),
      "debugRunTo",
    );
    runHere.hidden = false;
  });
  function clearDebugLine() {
    if (!debugHighlight) return;
    const { doc, line, calls, results } = debugHighlight;
    debugHighlight = null;
    editor.operation(() => {
      for (const call of calls) call.mark.clear();
      for (const result of results) result.clear();
      doc.removeLineClass(line, "background", "debugLine");
    });
  }
  const compiledMarks = [];
  function clearCompiledMarks() {
    if (compiledMarks.length)
      editor.operation(() => {
        for (const mark of compiledMarks) mark.clear();
        compiledMarks.length = 0;
      });
  }
  editor.on("changes", clearCompiledMarks);
  function markCompiledBlocks(sources) {
    const styles = {
      comptime: [
        "debugComptime",
        "Evaluated during compilation. Set a breakpoint to replay recorded snapshots.",
      ],
      unrolled: [
        "debugUnrolled",
        "Unrolled at compile time. Break on the header for the incoming values or the closing brace for the result.",
      ],
      noStop: [
        "debugNoStop",
        "No separate runtime stop in this branch. It may have been folded or merged with another statement.",
      ],
    };
    editor.operation(() => {
      for (const { path, ranges } of sources) {
        const doc = debugDocument(path);
        if (!doc) continue;
        for (const { from, to, kind } of ranges) {
          const [className, title] = styles[kind];
          compiledMarks.push(doc.markText(from, to, { className, title }));
        }
      }
    });
  }
  function debugCallRange(doc, line, column) {
    if (!column) return;
    const { ch } = sourcePosition(line, column, doc),
      text = doc.getLine(line);
    // Clang points at the callee. Zig usually points at its opening paren.
    // Use the compiler's column even if the same name occurs more than once.
    const before = language === "zig" && text[ch] === "(";
    const prefix = before
      ? ""
      : (text.slice(ch).match(/^\(\s*[*&]?\s*/)?.[0] ?? "");
    const name = before
      ? text
          .slice(0, ch)
          .match(/(?:@"(?:[^"\\]|\\.)*"|[\p{ID_Continue}$]+)\s*$/u)
      : text
          .slice(ch + prefix.length)
          .match(
            /^(?:@"(?:[^"\\]|\\.)*"|[\p{ID_Start}_$][\p{ID_Continue}$]*)/u,
          );
    if (!name) return;
    const start = before ? name.index : ch + prefix.length;
    return {
      from: { line, ch: start },
      to: { line, ch: start + name[0].trimEnd().length },
    };
  }
  function cursorStepColumn() {
    if (debugHighlight?.doc !== editor.getDoc() || editor.somethingSelected())
      return;
    const pos = editor.getCursor();
    return debugHighlight.calls.find(
      ({ from, to }) =>
        pos.line === from.line && pos.ch >= from.ch && pos.ch < to.ch,
    )?.column;
  }
  function markResult(doc, line, row) {
    const range = debugCallRange(doc, line, row.column);
    if (!range) return;
    const text = doc.getLine(line);
    const open = text.indexOf("(", range.to.ch);
    if (open < 0) return;
    const bracket = doc
      .getEditor()
      ?.findMatchingBracket(CM.Pos(line, open), { afterCursor: true });
    if (!bracket?.match) return;
    const pos = CM.Pos(bracket.to.line, bracket.to.ch + 1);
    const widget = el("span", "→ " + row.value, "inlayHint debugResult");
    const name = doc.getRange(range.from, range.to) + "()";
    widget.setAttribute("aria-label", name + " returned " + row.value);
    const show = () => {
      hideHover();
      hoverPopup.replaceChildren(valuePreview(row, name));
      placePopup(hoverPopup, pos);
    };
    widget.onpointerenter = widget.onclick = show;
    return doc.setBookmark(pos, { widget, handleMouseEvents: true });
  }
  async function showDebugLocation(frame, follow, location) {
    const { path, line } = frame;
    let doc = debugDocument(path, follow);
    if (
      !doc &&
      follow &&
      /^\/(?:lib\/std|usr\/include|libc\/stdio)\//.test(path)
    ) {
      // A user navigation, another stop or a new run wins over a late reply.
      const navigation = navigationId,
        stop = debugState.stopId;
      const source = await playground.debugSource(path);
      const current = debugState?.frames?.[debugState.frame];
      if (
        source == null ||
        navigation !== navigationId ||
        stop !== debugState?.stopId ||
        current?.path !== path ||
        current.line !== line ||
        sourceDoc.getValue() !== debugSnapshot
      )
        return;
      const tab = {
        uri: "file://" + path,
        path: path.replace(/^\/(lib|usr\/include)\//, ""),
        doc: new CM.Doc(source, modes[language]),
      };
      activeDirectory.debugLibraries.set(path, tab);
      doc = debugDocument(path, true);
    }
    if (!doc || line < 1 || line > doc.lineCount()) return;
    clearDebugLine();
    const calls = [];
    let range;
    editor.operation(() => {
      const results = [];
      debugHighlight = {
        doc,
        line: doc.addLineClass(line - 1, "background", "debugLine"),
        calls,
        results,
      };
      for (const row of frame.returns || []) {
        const mark = markResult(doc, line - 1, row);
        if (mark) results.push(mark);
      }
      for (const column of location?.stepColumns ?? []) {
        const target = debugCallRange(doc, line - 1, column);
        if (!target) continue;
        const { from, to } = target,
          primary = column === location.stepColumn;
        if (primary) range = target;
        const mark = doc.markText(from, to, {
          className: primary ? "debugCall" : "debugChoice",
          attributes: { "data-debug-column": String(column) },
          title: "Click to step into " + doc.getRange(from, to),
        });
        calls.push({ from, to, column, mark });
      }
    });
    if (follow && editor.getDoc() === doc) {
      const pos = range?.from ?? { line: line - 1, ch: 0 };
      for (const mark of doc.findMarksAt(pos)) if (mark.__isFold) mark.clear();
      editor.scrollIntoView(range ?? pos, 40);
    }
  }
  function debugSizeTitle() {
    const control = $("debugExpand"),
      full = $("work").classList.contains("debugFull");
    const label = full ? "Restore split view" : "Expand debugger";
    control.setAttribute("aria-pressed", String(full));
    control.setAttribute("aria-label", label);
    control.title = shortcutTitle(
      full ? label + " (Esc)" : label,
      "debugExpand",
    );
  }
  function revealInspector() {
    const work = $("work"),
      pane = $("debugPane");
    if (
      pane.hidden ||
      !work.classList.contains("debugStacked") ||
      work.classList.contains("debugFull")
    )
      return;
    const bounds = work.getBoundingClientRect(),
      dock = pane.getBoundingClientRect();
    if (dock.bottom > bounds.bottom)
      work.scrollTop += dock.bottom - bounds.bottom;
    else if (dock.top < bounds.top) work.scrollTop += dock.top - bounds.top;
  }
  function toggleDebugSize() {
    const full = $("work").classList.toggle("debugFull");
    debugSizeTitle();
    if (full) {
      $("work").scrollTop = 0;
      if (!$("debugPane").contains(document.activeElement))
        $("debugExpand").focus({ preventScroll: true });
    } else {
      editor.refresh();
      revealInspector();
    }
  }
  $("debugExpand").onclick = toggleDebugSize;
  let restoreDebugConsole = false,
    shortWorkspace = false,
    restoreShortConsole = false;
  function showDebugger(visible) {
    if (
      visible &&
      $("debugPane").hidden &&
      $("work").classList.contains("debugStacked") &&
      $("work").clientHeight < 590 &&
      !workspace.classList.contains("panelsHidden")
    ) {
      showPanels(false);
      restoreDebugConsole = true;
    } else if (!visible && restoreDebugConsole) showPanels(true);
    if (!visible && $("work").classList.contains("debugFull"))
      toggleDebugSize();
    if (!visible && $("debugVariables").contains($("menu").anchor)) closeMenu();
    const restoreFocus =
      !visible && $("debugPane").contains(document.activeElement);
    $("debugPane").hidden = !visible;
    $("debugSplit").hidden = !visible;
    $("work").classList.toggle("inspecting", visible);
    $("debug").setAttribute("aria-pressed", String(visible));
    if (visible && (!$("debugMap").hidden || !$("debugBytes").hidden))
      revealInspector();
    if (restoreFocus) $("debug").focus({ preventScroll: true });
  }
  new ResizeObserver(([entry]) => {
    $("work").classList.toggle("debugStacked", entry.contentRect.width < 930);
    // A very short editor can lose every line to the touch toolbar and
    // console. Collapse on entry only, then respect the user's toggle.
    const short =
      entry.contentRect.height > 0 && entry.contentRect.height < 310;
    if (short !== shortWorkspace) {
      shortWorkspace = short;
      if (short && !busy && !workspace.classList.contains("panelsHidden")) {
        showPanels(false);
        restoreShortConsole = true;
      } else if (!short && restoreShortConsole) showPanels(true);
    }
  }).observe($("work"));
  const inspectorResize = new ResizeObserver((entries) => {
    // The editor's own resize observer scrolls the paused line into view.
    // Changing views or restoring the split can resize only the editor.
    if ($("work").classList.contains("debugStacked") && !$("debugPane").hidden)
      requestAnimationFrame(() => {
        // A source jump intentionally scrolls to the top after restoring
        // the split. Don't pull the editor offscreen again on resize.
        const work = $("work");
        if (
          (work.scrollTop || entries.some((e) => e.target === work)) &&
          (!$("debugMap").hidden || !$("debugBytes").hidden)
        )
          revealInspector();
      });
  });
  inspectorResize.observe($("work"));
  inspectorResize.observe($("editor"));
  function toggleDebug() {
    if (language === "rs")
      return notify("Debugging is available for C, C++ and Zig.");
    if (debugging) showDebugger($("debugPane").hidden);
    else if (!busy && interactive) run(true);
  }
  function debugView(id) {
    const moving =
      $("debugBody").contains(document.activeElement) &&
      !document.activeElement.closest("#debugViewBar");
    for (const tab of $("debugViewBar").querySelectorAll("[aria-controls]")) {
      const panel = $(tab.getAttribute("aria-controls"));
      panel.hidden = panel.id !== id;
      tab.setAttribute("aria-pressed", String(!panel.hidden));
    }
    $("debugBody").scrollTop = 0;
    if (moving)
      $("debugViewBar")
        .querySelector("[aria-pressed=true]")
        .focus({ preventScroll: true });
    if (id === "debugMap" || id === "debugBytes") revealInspector();
  }
  for (const tab of $("debugViewBar").querySelectorAll("[aria-controls]"))
    tab.onclick = () => debugView(tab.getAttribute("aria-controls"));
  function restartEditedSource() {
    if (!debugging || !debugStale || restartEdited) return;
    restartEdited = true;
    $("restartEdited").disabled = true;
    // Wait for this run's cleanup before compiling the new snapshot.
    if (!playground.sendSignal("SIGKILL")) stopProgram();
  }
  function debugUnavailable(action) {
    if (!debugging || !debugState) return "Start debugging first";
    if (action === "continueAll")
      return debugState.threads.some((t) => t.state === "paused")
        ? ""
        : "No paused threads";
    const selected = debugState.threads.find(
      (t) => t.id === debugState.selected,
    );
    if (action === "pause")
      return selected?.state === "running" ? "" : "Select a running thread";
    if (selected?.state !== "paused") return "Select a paused thread";
    if (debugStale && (action.startsWith("step") || action === "runTo"))
      return "Restart Debug after editing";
    if (action === "stepIn" && !selected.canStepIn)
      return "No call to step into here";
    if (action === "stepOut" && !selected.canStepOut)
      return "No caller to return to";
    return "";
  }
  function debugAction(action, column) {
    if (debugUnavailable(action)) return;
    const options = { id: debugState.selected };
    if (column != null)
      Object.assign(options, { column, stopId: debugState.stopId });
    playground.debugCommand(action, options);
  }
  function debugHex(value) {
    return "0x" + value.toString(16);
  }
  // Resolve the actual DWARF field at an address. Padding belongs to the
  // enclosing record. A union has overlapping alternatives, no known active arm.
  function debugField(map, item, address) {
    const types = map.types;
    let bufferEnd;
    let type = types[item.type],
      start = item.address + (item.offset || 0),
      name = item.name || "#" + item.id;
    if (item.id && item.count > 1) name = name.replace(/\.(ptr|__data_)$/, "");
    if (!type?.size || address < start) return;
    if (item.id && item.count > 1) {
      if (characterType(type)) bufferEnd = start + item.count;
      const i = Math.floor((address - start) / type.size);
      if (i >= item.count) return;
      name += "[" + i + "]";
      start += i * type.size;
    }
    for (
      let depth = 0;
      depth < 16 &&
      type?.size &&
      address >= start &&
      address < start + type.size;
      depth++
    ) {
      const { size, members, array } = type;
      if (array) {
        type = types[array.element];
        if (!type?.size) return;
        if (characterType(type)) bufferEnd = start + array.count;
        const i = Math.floor((address - start) / type.size);
        if (i >= array.count) return;
        name += "[" + i + "]";
        start += i * type.size;
      } else if (members && !type.union) {
        let lo = 0,
          hi = size,
          field;
        for (const m of members) {
          const n = types[m.type]?.size;
          if (!n) continue;
          if (start + m.offset > address) hi = Math.min(hi, m.offset);
          else if (start + m.offset + n <= address)
            lo = Math.max(lo, m.offset + n);
          else {
            field = m;
            break;
          }
        }
        if (!field) {
          if (type.partial || members.some((m) => !types[m.type]?.size)) return;
          return {
            name: name + " · padding",
            start: start + lo,
            size: hi - lo,
            padding: true,
          };
        }
        start += field.offset;
        name += "." + field.name;
        type = types[field.type];
      } else
        return {
          name,
          type: type.name + (type.union ? " (union)" : ""),
          start,
          size,
          bufferEnd,
        };
    }
  }
  function memoryFields(map, memory) {
    const legend = $("memoryLayout");
    legend.replaceChildren();
    const preview = $("memoryText");
    preview.hidden = !memory;
    if (!memory) return () => {};
    const items = map
      ? [...map.heap, ...map.locals]
          .filter(
            (item) =>
              item.address < memory.start + memory.bytes.length &&
              item.address + item.size > memory.start,
          )
          .sort((a, b) => a.size - b.size)
      : [];
    const object = items.find((item) => item.address <= memory.start);
    const end =
      object &&
      (debugField(map, object, memory.start)?.bufferEnd ??
        object.address + object.size);
    preview.querySelector("code").textContent = bufferText(
      memory.bytes,
      (end ?? memory.size) - memory.start,
    );
    const fields = new Map(),
      colors = ["map-blue", "eof", "gold", "green"];
    const header = el("strong"),
      labels = el("div");
    let active;
    function show(field, reveal = false) {
      if (active !== field) {
        for (const node of active?.nodes || []) node.classList.remove("lit");
        for (const node of field.nodes) node.classList.add("lit");
        active = field;
        header.textContent = field.text;
      }
      if (reveal) {
        const dump = $("debugMemory"),
          cell = field.nodes[1];
        if (cell) {
          const row = cell.getBoundingClientRect(),
            box = dump.getBoundingClientRect();
          if (row.top < box.top || row.bottom > box.bottom)
            dump.scrollTop += row.top - box.top - (box.height - row.height) / 2;
        }
      }
    }
    return (node, address) => {
      let range, item;
      for (const candidate of items) {
        if (
          address < candidate.address ||
          address >= candidate.address + candidate.size
        )
          continue;
        range = debugField(map, candidate, address);
        if (range) {
          item = candidate;
          break;
        }
      }
      if (!range) return;
      let field = fields.get(range.start);
      if (!field) {
        const offset = range.start - item.address;
        const label = range.name + (range.type ? " · " + range.type : "");
        const text =
          label + "  ·  " + debugHex(range.start) + "  ·  " + range.size + " B";
        const tone =
          "var(--" +
          (range.padding ? "muted" : colors[fields.size % colors.length]) +
          ")";
        const chip = button(text, () => show(field, true));
        chip.textContent =
          "+" +
          offset +
          (range.size > 1 ? "…" + (offset + range.size - 1) : "") +
          " " +
          label;
        chip.style.setProperty("--tone", tone);
        chip.onfocus = chip.onpointerenter = () => show(field, true);
        field = { text, tone, nodes: [chip] };
        if (!fields.size) {
          legend.append(header, labels);
          show(field);
        }
        fields.set(range.start, field);
        labels.append(chip);
      }
      node.dataset.field = range.name;
      node.title = field.text;
      node.style.setProperty("--tone", field.tone);
      node.onpointerenter = node.onclick = () => show(field);
      field.nodes.push(node);
      if (field === active) node.classList.add("lit");
    };
  }

  const allocationMap = (() => {
    const canvas = $("mapCanvas"),
      ctx = canvas.getContext("2d"),
      picker = $("mapPick");
    const rect = (x, y, w, h) => ({ x, y, w, h });
    const contains = (b, x, y) =>
      x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
    const sizeOf = (n) =>
      n >= 1048576 && !(n % 1048576)
        ? n / 1048576 + " MiB"
        : n >= 1024 && !(n % 1024)
          ? n / 1024 + " KiB"
          : n.toLocaleString() + " B";
    const label = (item) =>
      item.id
        ? "#" + item.id + (item.name ? " · " + item.name : "")
        : item.name;
    const colors = ["map-blue", "eof", "green", "gold"];
    let map,
      context,
      items = [],
      nodes = new Map(),
      groups = [],
      arrows = [],
      changed = [],
      slots = new Map();
    let W = 0,
      H = 0,
      world,
      cam,
      selected,
      offset = 0,
      history = [],
      hits = [],
      mini,
      hover,
      frame,
      timer,
      request,
      requested;
    const touches = new Map();
    let gesture,
      lastWheel = 0,
      lastArrow = 0;
    const screen = (b) =>
      rect(
        W / 2 + (b.x - cam.x) * cam.z,
        H / 2 + (b.y - cam.y) * cam.z,
        b.w * cam.z,
        b.h * cam.z,
      );
    const seen = (b) => b.x + b.w > 0 && b.y + b.h > 0 && b.x < W && b.y < H;
    const typeName = (item) =>
      map.types[item.type]?.name || item.label || "bytes";
    const outgoing = (item) =>
      item &&
      (arrows.find((a) => a.from === item.key && a.offset === offset && a.to) ||
        arrows.find((a) => a.from === item.key && a.to) ||
        arrows.find((a) => a.from === item.key));
    const fitScale = () =>
      Math.min((W - 24) / world.w, (H - 24) / world.h, 1.45);

    function layout() {
      nodes = new Map();
      groups = [];
      arrows = map.edges;
      items = [...map.locals, ...map.heap];
      changed = items.filter((o) => o.changed);
      let width = 0,
        height = 0;
      function put(item, b, tone) {
        const node = { ...item, ...b, tone };
        if (node.id && node.name)
          node.name = node.name.replace(/\.(ptr|__data_)$/, "");
        nodes.set(item.key, node);
        width = Math.max(width, b.x + b.w);
        height = Math.max(height, b.y + b.h);
        return node;
      }
      // Preserve positions while stepping, and recycle holes as objects die.
      const live = new Set(items.map((item) => item.key));
      for (const key of slots.keys()) if (!live.has(key)) slots.delete(key);
      function grid(list, x, y, w, h, cols, tone, category) {
        const used = new Set(list.map((item) => slots.get(item.key)?.slot));
        let next = 0,
          end = y;
        for (const item of list) {
          let place = slots.get(item.key);
          if (place?.category !== category) {
            while (used.has(next)) next++;
            slots.set(item.key, (place = { slot: next++, category }));
          }
          const { slot } = place;
          const b = rect(
            x + (slot % cols) * (w + 9),
            y + Math.floor(slot / cols) * (h + 9),
            w,
            h,
          );
          put(item, b, tone);
          end = Math.max(end, b.y + h);
        }
        return end;
      }
      grid(
        map.locals,
        0,
        24,
        170,
        86,
        Math.max(1, Math.ceil(Math.sqrt(map.locals.length / 12))),
        "map-blue",
        "locals",
      );
      const x = width ? width + 58 : 0;
      const direct = map.heap.filter((o) => !o.owner);
      const cols = Math.max(
        2,
        Math.min(10, Math.ceil(Math.sqrt(direct.length * 0.75))),
      );
      let y = grid(direct, x, 24, 166, 86, cols, "map-blue", "heap");
      for (const [index, arena] of map.arenas.entries()) {
        const tone = colors[1 + (index % 3)],
          owner = map.locals.find((o) => o.address === arena.owner);
        const children = map.heap.filter((o) => o.owner === arena.owner);
        const name =
          arena.name || owner?.name || "Arena " + debugHex(arena.owner);
        const key = "arena." + arena.owner;
        const blocks = arena.blocks.map((block, i) => ({
          ...block,
          i,
          items: [],
        }));
        const rest = { items: [] };
        for (const item of children) {
          const block = blocks.find(
            (b) =>
              item.address >= b.address &&
              item.address + item.size <= b.address + b.size,
          );
          (block || rest).items.push(item);
        }
        if (rest.items.length) blocks.push(rest);
        if (y > 24) y += 14;
        const top = y;
        y += 28;
        const bw = Math.max(
          332,
          Math.min(8, Math.ceil(Math.sqrt(children.length))) * 81 + 12,
        );
        const rows = [];
        for (const b of blocks) {
          const cols = Math.max(1, Math.floor((bw - 10) / 81));
          const bottom = grid(
            b.items,
            x + 16,
            y + 30,
            72,
            41,
            cols,
            tone,
            key + "." + b.address,
          );
          const box = rect(x + 8, y, bw, Math.max(45, bottom - y + 8));
          rows.push({ ...box, block: b });
          y += box.h + 7;
        }
        groups.push(
          put(
            {
              key,
              name,
              address: arena.owner,
              size: arena.blocks.reduce((n, b) => n + b.size, 0),
              group: true,
              rows,
              count: children.length,
            },
            rect(x, top, bw + 16, y - top + 1),
            tone,
          ),
        );
        if (owner) nodes.get(owner.key).tone = tone;
      }
      for (const edge of arrows) {
        const dest = nodes.get(edge.to),
          src = nodes.get(edge.from);
        if (dest && src && !src.id) src.tone = dest.tone;
      }
      world = { w: Math.max(1, width), h: Math.max(1, height), heapX: x };
    }
    function remember() {
      if (!cam) return;
      lastWheel = lastArrow = 0;
      history.push({ cam: { ...cam }, selected, offset });
      if (history.length > 48) history.shift();
    }
    function fit() {
      cam = { x: world.w / 2, y: world.h / 2, z: fitScale(), fit: true };
      drawSoon();
    }
    function centered(item) {
      const z = Math.min(
        (W - 28) / item.w,
        (H - 32) / item.h,
        item.group ? 2.5 : 9,
      );
      return {
        x: item.x + item.w / 2,
        y: item.y + item.h / 2,
        z,
        focused: item.key,
      };
    }
    function focus(key, at = 0, save = true) {
      const item = nodes.get(key);
      if (!item) return;
      if (save) remember();
      selected = key;
      offset = at;
      cam = centered(item);
      drawSoon();
    }
    function back() {
      lastWheel = lastArrow = 0;
      const prev = history.pop();
      if (!prev) return;
      ({ cam, selected, offset } = prev);
      if (selected && !nodes.has(selected)) {
        selected = undefined;
        offset = 0;
      }
      if (cam.fit) fit();
      drawSoon();
    }
    function zoom(x, y, ratio) {
      const z = clamp(cam.z * ratio, fitScale() * 0.55, 1e7);
      cam = {
        x: cam.x + (x - W / 2) * (1 / cam.z - 1 / z),
        y: cam.y + (y - H / 2) * (1 / cam.z - 1 / z),
        z,
      };
      drawSoon();
    }
    function read(o, index, off) {
      const t = map.types[index];
      if (o.uninitialized) return "uninitialized";
      if (!t?.size || off < 0 || off + t.size > o.size || t.members || t.array)
        return "";
      let bytes = o.bytes,
        at = off;
      if (!bytes || at + t.size > bytes.length) {
        bytes = map.detail?.bytes;
        at = o.address + off - map.detail?.start;
        if (!bytes || at < 0 || at + t.size > bytes.length) return "…";
      }
      const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const value = readScalar(d, at, t);
      if (t.pointer) return value ? debugHex(value) : "null";
      if (t.name === "char" && t.size === 1 && value >= 32 && value < 127)
        return "'" + String.fromCharCode(value) + "' (" + value + ")";
      return value === undefined ? "" : String(value);
    }

    // The byte count of a malloc block is reliable even when no pointer
    // carries an element count. Keep the known prefix typed and tile the rest.
    function collection(o, t) {
      if (t?.array)
        return {
          index: t.array.element,
          count: t.array.count,
          base: o.offset || 0,
        };
      if (o.count > 1)
        return { index: o.type, count: o.count, base: o.offset || 0 };
      if (o.id && (!t || (o.size > t.size && !t.members)))
        return { count: o.size, base: 0 };
    }
    let palette, mono;
    function box(b, fill, edge, r = 5, stroke = 1) {
      if (b.w < 1 || b.h < 1 || !seen(b)) return;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(r, b.w / 2, b.h / 2));
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.lineWidth = stroke;
        ctx.stroke();
      }
    }
    function text(
      value,
      x,
      y,
      color,
      max,
      size = 12,
      bold = 400,
      align = "left",
    ) {
      if (y < -14 || y > H + 14 || max < 9) return;
      const label = String(value);
      ctx.font = bold + " " + size + "px " + mono;
      const count = Math.floor(max / ctx.measureText("0").width);
      if (count < 1) return;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      ctx.fillText(
        label.length > count ? label.slice(0, count - 1) + "…" : label,
        Math.round(x),
        Math.round(y),
      );
    }
    function relation(a) {
      if (!a) return "";
      if (a.state === "null") return "∅ null";
      const target = nodes.get(a.to);
      return (
        (a.length != null ? a.kind + " [" + a.length + "]" : a.kind) +
        " → " +
        (target
          ? (target.id ? "#" + target.id : target.name) +
            (a.delta ? " +" + a.delta : "")
          : a.state)
      );
    }
    function fieldRow(o, t, off, b, name) {
      if (!seen(b) || b.h < 12 || !t) return;
      const y = (Math.max(0, b.y) + Math.min(H, b.y + b.h)) / 2,
        left = Math.max(0, b.x) + 8,
        right = Math.min(W, b.x + b.w) - 8;
      const w = right - left;
      if (w < 30) return;
      const line = arrows.find((a) => a.from === o.key && a.offset === off);
      const value =
        t.pointer && line ? relation(line) : read(o, map.types.indexOf(t), off);
      if (value === "…" && contains(b, W / 2, H / 2)) request = o.address + off;
      const active =
        o.key === selected && offset >= off && offset < off + t.size;
      box(b, active ? palette.gold + "16" : palette.base, palette.line, 2);
      hits.push({
        ...b,
        key: o.key,
        offset: off,
        tip: name + " · " + t.name + "  +" + off + "  " + value,
      });
      const pad = w >= 250 ? 42 : 0;
      if (pad) text("+" + off, left, y, palette.muted, pad, 11);
      text(name, left + pad, y, palette.text, (w - pad) * 0.36, 12, 600);
      text(
        t.name,
        left + pad + (w - pad) * 0.37,
        y,
        palette.gold,
        (w - pad) * 0.3,
        11,
      );
      text(
        value,
        right,
        y,
        palette[o.tone],
        (w - pad) * 0.32,
        12,
        600,
        "right",
      );
    }
    function structure(o, t, at, b, depth = 0) {
      const rowHeight = b.h / t.members.length;
      if (rowHeight < 15) {
        text(
          t.members.length + " fields · zoom for values",
          b.x + 8,
          b.y + 12,
          palette.muted,
          b.w - 16,
        );
        return;
      }
      const first = Math.max(0, Math.floor(-b.y / rowHeight));
      for (
        let i = first;
        i < t.members.length && b.y + rowHeight * i < H;
        i++
      ) {
        const m = t.members[i],
          child = map.types[m.type],
          off = at + m.offset;
        const row = rect(b.x, b.y + i * rowHeight, b.w, rowHeight);
        if (
          depth < 6 &&
          child?.members?.length &&
          !child.union &&
          row.h >= child.members.length * 23 + 26
        ) {
          fieldRow(o, child, off, rect(row.x, row.y, row.w, 24), m.name);
          structure(
            o,
            child,
            off,
            rect(row.x + 10, row.y + 24, row.w - 10, row.h - 24),
            depth + 1,
          );
        } else if (child?.array && row.h > 110) {
          fieldRow(o, child, off, rect(row.x, row.y, row.w, 24), m.name);
          tiles(
            o,
            child.array.element,
            off,
            0,
            child.array.count,
            rect(row.x + 8, row.y + 24, row.w - 8, row.h - 24),
          );
        } else fieldRow(o, child, off, row, m.name);
      }
    }
    // Divide by index, so a huge buffer costs only the visible tile visits.
    // Stop at a typed element or field table. Raw bytes have their own tab.
    function tileGrid(count) {
      const cols = Math.min(4, Math.ceil(Math.sqrt(count)));
      const n = Math.ceil(count / (cols * cols));
      return { cols, n, rows: Math.ceil(count / (cols * n)) };
    }
    function tiles(o, index, base, start, count, b) {
      if (!seen(b) || count <= 0) return;
      const t = map.types[index],
        step = t?.size || 1;
      if (count > 1 && b.w >= 210 && b.h >= 98) {
        const { cols, n, rows } = tileGrid(count);
        const w = b.w / cols,
          h = b.h / rows;
        for (let y = 0; y < rows; y++)
          for (let x = 0; x < cols; x++) {
            const delta = (y * cols + x) * n;
            if (delta < count)
              tiles(
                o,
                index,
                base,
                start + delta,
                Math.min(count - delta, n),
                rect(b.x + x * w, b.y + y * h, w, h),
              );
          }
        return;
      }
      const off = base + start * step,
        address = o.address + off;
      const chosen =
        o.key === selected && offset >= off && offset < off + count * step;
      const area = rect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      box(
        area,
        chosen ? palette.warm : palette.base,
        chosen ? palette.gold : palette.border,
        3,
      );
      const title =
        "[" + start + (count > 1 ? "…" + (start + count - 1) : "") + "]";
      hits.push({
        ...area,
        key: o.key,
        offset: off,
        count,
        tip: title + " · " + (t?.name || "byte") + " · " + debugHex(address),
      });
      if (
        count === 1 &&
        t?.members?.length &&
        b.w > 185 &&
        b.h >= t.members.length * 21 + 28
      ) {
        text(
          title + " " + t.name,
          b.x + 7,
          b.y + 13,
          palette[o.tone],
          b.w - 14,
        );
        structure(o, t, off, rect(b.x + 4, b.y + 25, b.w - 8, b.h - 28));
        return;
      }
      const x = (Math.max(b.x, 0) + Math.min(b.x + b.w, W)) / 2,
        y = (Math.max(b.y, 0) + Math.min(b.y + b.h, H)) / 2;
      if (count === 1) {
        let value = t ? read(o, index, off) : "";
        if (!t) {
          const byte =
            o.bytes?.[off] ?? map.detail?.bytes[address - map.detail.start];
          value = byte == null ? "…" : byte.toString(16).padStart(2, "0");
        }
        if (
          value === "…" &&
          (contains(b, W / 2, H / 2) || (request == null && !map.detail))
        )
          request = address;
        if (b.h > 37)
          text(title, x, y - 11, palette.muted, b.w - 5, 10, 400, "center");
        text(
          value || t?.name,
          x,
          y + (b.h > 37 ? 7 : 0),
          palette.text,
          b.w - 4,
          12,
          600,
          "center",
        );
      } else {
        text(title, x, y, palette[o.tone], b.w - 6, 11, 500, "center");
      }
    }

    function card(o, b) {
      const t = map.types[o.type],
        a = outgoing(o);
      const tone = palette[o.tone],
        active = o.key === selected || hover === o.key;
      const linked = arrows.some(
        (a) =>
          a.to === o.key &&
          (a.from === hover || (a.from === selected && offset === a.offset)),
      );
      box(
        b,
        palette.panel,
        active ? palette.gold : tone,
        6,
        active || linked ? 2 : 1,
      );
      ctx.globalAlpha = active || linked ? 0.16 : 0.055;
      box(b, tone);
      ctx.globalAlpha = 1;
      hits.push({
        ...b,
        key: o.key,
        offset: 0,
        tip: label(o) + " · " + typeName(o) + " · " + debugHex(o.address),
      });
      if (b.w < 27 || b.h < 14) return;
      const left = b.x + 9,
        w = b.w - 18;
      if (b.h < 36 || b.w < 100) {
        text(
          o.id ? "#" + o.id : o.name,
          b.x + b.w / 2,
          b.y + b.h / 2,
          tone,
          b.w - 6,
          11,
          600,
          "center",
        );
        return;
      }
      const showSize = b.w > 142,
        header = o.id && o.name && b.w < 238 ? o.name : label(o);
      const name = typeName(o),
        short = name.replace(/^std::span<(.+), .+>$/, "span<$1>");
      const inner = rect(left, b.y + 49, w, b.h - 57);
      const cells = collection(o, t);
      const tiled = cells && inner.w > 175 && inner.h >= 65;
      const structured =
        t?.members?.length &&
        b.w > 190 &&
        inner.h >= Math.min(t.members.length, 6) * 20;
      const pinned = !tiled && !structured && (b.h > H || b.w > W) && b.h >= 64;
      if (!pinned) {
        text(header, left, b.y + 15, tone, w - (showSize ? 65 : 0), 12, 700);
        if (showSize)
          text(
            sizeOf(o.size),
            left + w,
            b.y + 15,
            palette.subtle,
            65,
            11,
            500,
            "right",
          );
      }
      if (b.h < 50) return;
      const caption =
        (o.id && b.w < 238 ? "#" + o.id + " · " : "") +
        short +
        (o.text ? " · " + o.text : "");
      if (!pinned) text(caption, left, b.y + 34, palette.text, w, 12);
      if (b.h < 64) {
        if (b.h >= 55) {
          const note = o.id
            ? sizeOf(o.size)
            : a?.length != null
              ? a.kind + " · " + a.length
              : a?.state === "null"
                ? "∅ null"
                : a
                  ? relation(a)
                  : o.uninitialized
                    ? "uninitialized"
                    : o.value;
          text(note || "", left, b.y + 48, palette.muted, w, 10);
        }
        return;
      }
      const value = o.uninitialized
        ? "uninitialized"
        : a
          ? relation(a)
          : read(o, o.type, o.offset || 0) ||
            (o.value?.startsWith("@") ? "" : o.value) ||
            debugHex(o.address);
      if (tiled) {
        tiles(o, cells.index, cells.base, 0, cells.count, inner);
      } else if (structured) {
        structure(o, t, o.offset || 0, inner);
      } else {
        const color = o.uninitialized
          ? palette.gold
          : a?.state === "released"
            ? palette.danger
            : o.changed
              ? palette.green
              : palette.subtle;
        if (pinned) {
          const x = Math.max(0, b.x) + 10,
            y = (Math.max(0, b.y) + Math.min(H, b.y + b.h)) / 2;
          const max = Math.min(W, b.x + b.w) - x - 10;
          text(header + " · " + name, x, y - 14, tone, max, 13, 600);
          text(value, x, y + 12, color, max, 16, 600);
          return;
        }
        text(value, left, b.y + 53, color, w, 12);
        if (b.h > 82 && value !== debugHex(o.address))
          text(debugHex(o.address), left, b.y + 72, palette.muted, w, 11);
        if (b.h > 115 && a)
          text(a.path + " → " + debugHex(a.ptr), left, b.y + 96, tone, w, 12);
      }
    }
    function drawGroup(o, b) {
      const tone = palette[o.tone];
      box(b, palette.panel, selected === o.key ? palette.gold : tone, 8);
      hits.push({
        ...b,
        key: o.key,
        offset: 0,
        tip: o.name + " · arena · " + o.count + " live",
      });
      const summary =
        o.count +
        " live" +
        (o.size && b.w >= 230 ? " · " + sizeOf(o.size) : "");
      const space = b.w >= 230 ? b.w * 0.48 : Math.min(54, b.w * 0.4);
      if (cam.z >= 0.4) {
        text(
          o.name + (b.w >= 230 ? "  ·  Arena" : ""),
          b.x + 8,
          b.y + 13 * cam.z,
          tone,
          b.w - space - 18,
          12,
          600,
        );
        text(
          summary,
          b.x + b.w - 8,
          b.y + 13 * cam.z,
          palette.muted,
          space,
          11,
          500,
          "right",
        );
      }
      for (const row of o.rows) {
        const r = screen(row);
        if (!seen(r)) continue;
        box(r, palette.base, palette.border, 4);
        if (r.h > 28 && cam.z > 0.56) {
          const { i, size, address } = row.block;
          const name =
            i == null
              ? "Objects"
              : "Block " +
                (i + 1) +
                "  ·  " +
                sizeOf(size) +
                (r.w > 290 ? "  ·  " + debugHex(address) : "");
          text(name, r.x + 6, r.y + 11 * cam.z, palette.muted, r.w - 12, 11);
        }
      }
    }
    function drawArrow(a) {
      const start = nodes.get(a.from),
        end = nodes.get(a.to);
      if (!start || !end) return;
      const s = screen(start),
        d = screen(end);
      if (!seen(s) && !seen(d)) return;
      const active =
        a.to === selected ||
        a.to === hover ||
        (a.from === selected && offset === a.offset) ||
        (a.from === hover && arrows.length <= 14);
      if (!active && arrows.length > 14) return;
      const reverse = d.x < s.x,
        stacked = d.x === s.x;
      const x = reverse ? s.x : s.x + s.w,
        y = s.y + s.h * 0.5;
      // Enter interior columns through the gutter above their row so
      // arrows don't cross the names or values of intervening objects.
      const inset = !reverse && !stacked && d.x - x > 90 * cam.z;
      const tx = inset ? d.x + d.w * 0.5 : reverse || stacked ? d.x + d.w : d.x,
        ty = inset ? d.y : d.y + d.h * 0.5;
      const bend = Math.max(15, Math.abs(tx - x) * 0.48) * (reverse ? -1 : 1);
      const tone = palette[end.tone];
      ctx.save();
      ctx.globalAlpha = active ? 1 : selected ? 0.23 : 0.72;
      ctx.strokeStyle = ctx.fillStyle = tone;
      ctx.lineWidth = active ? 2 : 1.4;
      if (a.kind === "raw") ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      if (inset) {
        const lane = x + Math.min(16, cam.z * 22),
          top = ty - Math.max(4, cam.z * 4);
        ctx.lineTo(lane, y);
        ctx.lineTo(lane, top);
        ctx.lineTo(tx, top);
        ctx.lineTo(tx, ty);
      } else
        ctx.bezierCurveTo(
          x + bend,
          y,
          stacked ? tx + 28 : tx - bend,
          ty,
          tx,
          ty,
        );
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      const dir = reverse || stacked ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      if (inset) {
        ctx.lineTo(tx - 4, ty - 5);
        ctx.lineTo(tx + 4, ty - 5);
      } else {
        ctx.lineTo(tx + dir * 6, ty - 4);
        ctx.lineTo(tx + dir * 6, ty + 4);
      }
      ctx.fill();
      if (a.extent) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(tx - (inset ? 8 : 0), ty - (inset ? 0 : 8));
        ctx.lineTo(tx + (inset ? 8 : 0), ty + (inset ? 0 : 8));
        ctx.stroke();
      }
      ctx.restore();
    }
    function overview() {
      if (cam.z < fitScale() * 1.45 || W < 265 || H < 195) return;
      const z = Math.min(92 / world.w, 60 / world.h);
      const w = world.w * z,
        h = world.h * z;
      // Keep the overview out of the selected object's contents and hit area.
      const item = nodes.get(selected),
        b = item && screen(item);
      for (const y of [H - h - 16, 16])
        for (const x of [W - w - 16, 16]) {
          if (
            !mini &&
            (!b ||
              x + w + 6 <= b.x ||
              b.x + b.w <= x - 6 ||
              y + h + 6 <= b.y ||
              b.y + b.h <= y - 6)
          )
            mini = { x, y, w, h, z };
        }
      if (!mini) return;
      ctx.save();
      box(
        rect(mini.x - 5, mini.y - 5, w + 10, h + 10),
        palette.base,
        palette.border,
        4,
      );
      ctx.beginPath();
      ctx.rect(mini.x, mini.y, w, h);
      ctx.clip();
      for (const o of nodes.values()) {
        if (o.group) continue;
        ctx.fillStyle = palette[o.tone];
        ctx.globalAlpha = 0.6;
        ctx.fillRect(
          mini.x + o.x * z,
          mini.y + o.y * z,
          Math.max(1, o.w * z - 1),
          Math.max(1, o.h * z - 1),
        );
      }
      ctx.globalAlpha = 1;
      const vw = Math.max(4, (W * z) / cam.z),
        vh = Math.max(4, (H * z) / cam.z);
      ctx.strokeStyle = palette.gold;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        mini.x + cam.x * z - vw / 2,
        mini.y + cam.y * z - vh / 2,
        vw,
        vh,
      );
      ctx.restore();
    }
    $("mapGo").onsubmit = (e) => {
      e.preventDefault();
      const item = nodes.get(selected);
      if (!item || !map) return;
      const cells = collection(item, map.types[item.type]);
      if (!cells) return;
      const i = $("mapIndex").valueAsNumber,
        step = map.types[cells.index]?.size || 1;
      if (!Number.isSafeInteger(i) || i < 0 || i >= cells.count) return;
      remember();
      offset = cells.base + i * step;
      // Use the same recursive subdivision as drawing, including a partial
      // last row. The header and gutter stay in screen pixels at any scale.
      let x = 0,
        y = 0,
        w = 1,
        h = 1,
        k = i,
        count = cells.count;
      while (count > 1) {
        const { cols, n, rows } = tileGrid(count);
        const tile = Math.floor(k / n);
        w /= cols;
        h /= rows;
        x += (tile % cols) * w;
        y += Math.floor(tile / cols) * h;
        count = Math.min(n, count - tile * n);
        k -= tile * n;
      }
      const z = Math.min(
        1e7,
        Math.max((98 / w + 18) / item.w, (60 / h + 57) / item.h),
      );
      cam = {
        x: item.x + (9 + (x + w / 2) * (item.w * z - 18)) / z,
        y: item.y + (49 + (y + h / 2) * (item.h * z - 57)) / z,
        z,
      };
      fetchDetail(item.address + offset);
      drawSoon();
    };
    function controls() {
      const item = nodes.get(selected);
      const edge =
        item &&
        (arrows.find((a) => a.from === selected && a.offset === offset) ||
          (!offset && outgoing(item)));
      const cap =
        map.omitted || map.total > map.heap.length ? " (limited)" : "";
      const summary =
        map.total.toLocaleString() +
        " live" +
        cap +
        " · " +
        groups.length +
        (groups.length === 1 ? " arena" : " arenas");
      const path = $("mapPath"),
        info = $("mapInfo");
      path.textContent = item
        ? (item.owner ? nodes.get("arena." + item.owner)?.name + " › " : "") +
          label(item)
        : summary;
      path.title = path.textContent + " · " + summary;
      const zoom = cam.z / fitScale();
      $("mapZoom").textContent =
        (zoom >= 1000
          ? Number((zoom / 1000).toPrecision(2)) + "k"
          : Number(zoom.toPrecision(2))) + "×";
      $("mapBack").disabled = !history.length;
      $("mapMemory").disabled = !item;
      $("mapFocus").disabled = !item;
      $("mapFollow").hidden = !edge?.to;
      $("mapChanged").hidden = !changed.length;
      $("mapChanged").textContent = changed.length + " changed ↗";
      picker.value = selected ?? "";
      const cells =
        item && !item.group && collection(item, map.types[item.type]);
      $("mapGo").hidden = !cells?.count;
      if (cells?.count) {
        const input = $("mapIndex"),
          step = map.types[cells.index]?.size || 1;
        input.max = cells.count - 1;
        if (document.activeElement !== input)
          input.value = clamp(
            Math.floor((offset - cells.base) / step),
            0,
            cells.count - 1,
          );
        $("mapRange").textContent =
          "of " +
          cells.count.toLocaleString() +
          " " +
          (map.types[cells.index]?.name || "bytes");
      }
      const address = item && item.address + offset;
      let field = item && !item.group && debugField(map, item, address);
      if (cells && cells.index == null) {
        const byte =
          item.bytes?.[offset] ?? map.detail?.bytes[address - map.detail.start];
        field = {
          name: (item.name || "#" + item.id) + "[" + offset + "]",
          size: 1,
          type:
            "byte" +
            (byte == null ? "" : " · 0x" + byte.toString(16).padStart(2, "0")),
        };
      }
      let preview = item?.text;
      if (!preview && (field?.bufferEnd || (cells && cells.index == null))) {
        const bytes =
          item.bytes && offset < item.bytes.length
            ? item.bytes.subarray(offset)
            : map.detail &&
              address >= map.detail.start &&
              map.detail.bytes.subarray(address - map.detail.start);
        if (bytes?.length)
          preview = bufferText(
            bytes,
            (field?.bufferEnd ?? item.address + item.size) - address,
          );
      }
      const title = item
        ? (field
            ? field.name + (field.type ? " · " + field.type : "")
            : label(item) + " · " + (item.group ? "Arena" : typeName(item))) +
          (preview ? " · " + preview : "")
        : nodes.size
          ? summary
          : "No objects in this frame";
      const sub = item
        ? (edge ? relation(edge) + "  ·  " : "") +
          debugHex(address) +
          "  ·  " +
          sizeOf(field?.size ?? item.size)
        : "Drag to pan · Wheel or pinch to zoom · Click to focus";
      if (info.title !== title + "\n" + sub) {
        info.title = title + "\n" + sub;
        info.replaceChildren(title, el("small", sub));
      }
    }
    function paint() {
      frame = 0;
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      if (!W || !H) return;
      const scale = devicePixelRatio;
      if (
        canvas.width !== Math.round(W * scale) ||
        canvas.height !== Math.round(H * scale)
      ) {
        canvas.width = Math.round(W * scale);
        canvas.height = Math.round(H * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const style = getComputedStyle(canvas),
        color = (name) => style.getPropertyValue("--" + name).trim();
      mono = color("mono");
      palette = Object.fromEntries(
        [
          ...colors,
          "base",
          "border",
          "panel",
          "line",
          "muted",
          "text",
          "warm",
          "subtle",
          "danger",
        ].map((k) => [k, color(k)]),
      );
      ctx.clearRect(0, 0, W, H);
      hits = [];
      mini = null;
      request = undefined;
      if (!map) {
        text(
          "Pause a thread to inspect memory.",
          W / 2,
          H / 2,
          palette.muted,
          W - 20,
          12,
          400,
          "center",
        );
        return;
      }
      if (!cam || cam.fit)
        cam = { x: world.w / 2, y: world.h / 2, z: fitScale(), fit: true };
      else if (cam.focused && nodes.has(cam.focused))
        cam = centered(nodes.get(cam.focused));
      ctx.fillStyle = palette.line;
      for (let i = (W / 2 - cam.x * cam.z) % 18; i < W; i += 18)
        for (let j = (H / 2 - cam.y * cam.z) % 18; j < H; j += 18)
          ctx.fillRect(Math.floor(i), Math.floor(j), 1, 1);
      const origin = screen(rect(0, 0, 0, 0));
      if (map.locals.length)
        text(
          "VARIABLES",
          origin.x,
          origin.y + 10 * cam.z,
          palette.muted,
          world.heapX * cam.z - 10,
          11,
          600,
        );
      if (map.heap.length || groups.length)
        text(
          "HEAP",
          origin.x + world.heapX * cam.z,
          origin.y + 10 * cam.z,
          palette.muted,
          90,
          11,
          600,
        );
      for (const group of groups) {
        const b = screen(group);
        if (seen(b)) drawGroup(group, b);
      }
      for (const o of nodes.values()) {
        if (o.group) continue;
        const b = screen(o);
        if (seen(b)) card(o, b);
      }
      for (const a of arrows) drawArrow(a);
      overview();
      controls();
      if (request != null) fetchDetail(request);
    }
    function drawSoon() {
      frame ||= requestAnimationFrame(paint);
    }
    function fetchDetail(address) {
      if (requested === address) return;
      requested = address;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (map && !$("debugMap").hidden)
          playground.debugCommand("map", {
            address: Math.max(0, address - 512),
          });
      }, 90);
    }

    function follow() {
      const a =
        arrows.find((a) => a.from === selected && a.offset === offset) ||
        outgoing(nodes.get(selected));
      if (a?.to) focus(a.to, a.delta || 0);
      else focus(selected, offset);
    }
    $("mapFollow").onclick = follow;
    $("mapFocus").onclick = () => focus(picker.value, offset);
    $("mapBack").onclick = back;
    $("mapChanged").onclick = () =>
      focus(
        changed[
          (changed.findIndex((i) => i.key === selected) + 1) % changed.length
        ].key,
      );
    $("mapFit").onclick = () => {
      remember();
      selected = undefined;
      offset = 0;
      fit();
    };
    $("mapIn").onclick = () => {
      remember();
      zoom(W / 2, H / 2, 1.55);
    };
    $("mapOut").onclick = () => {
      remember();
      zoom(W / 2, H / 2, 1 / 1.55);
    };
    picker.onchange = () =>
      picker.value ? focus(picker.value) : $("mapFit").click();
    $("mapMemory").onclick = () => {
      const item = nodes.get(selected);
      if (!item) return;
      openMemory(item.address + offset);
    };
    canvas.onkeydown = (e) => {
      if (!map || !cam || e.ctrlKey || e.metaKey || e.altKey) return;
      const keys = {
        "+": "mapIn",
        "=": "mapIn",
        "-": "mapOut",
        0: "mapFit",
        Backspace: "mapBack",
      };
      if (Object.hasOwn(keys, e.key)) $(keys[e.key]).click();
      else if (e.key === "Enter") follow();
      else if (e.key.startsWith("Arrow")) {
        if (!lastArrow || e.timeStamp - lastArrow > 350) remember();
        lastArrow = e.timeStamp;
        const delta = e.shiftKey ? 135 : 45;
        cam.fit = false;
        cam.focused = null;
        cam.x +=
          (((e.key === "ArrowRight") - (e.key === "ArrowLeft")) * delta) /
          cam.z;
        cam.y +=
          (((e.key === "ArrowDown") - (e.key === "ArrowUp")) * delta) / cam.z;
        drawSoon();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!map || !cam) return;
        e.preventDefault();
        if (e.timeStamp - lastWheel > 300 || !lastWheel) remember();
        lastWheel = e.timeStamp;
        zoom(
          e.offsetX,
          e.offsetY,
          Math.exp(
            -clamp(e.deltaY * (e.deltaMode ? 16 : 1), -300, 300) * 0.002,
          ),
        );
      },
      { passive: false },
    );
    function position() {
      const [a, b = a] = touches.values();
      return {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        gap: Math.hypot(a.x - b.x, a.y - b.y),
      };
    }
    canvas.onpointerdown = (e) => {
      if (!map || !cam || e.button !== 0) return;
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      gesture = { ...position(), moved: touches.size > 1 };
    };
    canvas.onpointermove = (e) => {
      const x = e.offsetX,
        y = e.offsetY;
      if (!touches.has(e.pointerId) || !gesture) {
        const overview = mini && contains(mini, x, y);
        const hit = !overview && hits.findLast((b) => contains(b, x, y));
        canvas.title = overview
          ? "Jump to this part of the map"
          : hit?.tip || "Drag to pan · Wheel to zoom";
        if (hover !== hit?.key) {
          hover = hit?.key;
          drawSoon();
        }
        return;
      }
      touches.set(e.pointerId, { x, y });
      const p = position(),
        dx = p.x - gesture.x,
        dy = p.y - gesture.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      if (!gesture.moved || (gesture.gap && !gesture.saved)) remember();
      cam.fit = false;
      cam.focused = null;
      cam.x -= dx / cam.z;
      cam.y -= dy / cam.z;
      if (gesture.gap && p.gap) zoom(p.x, p.y, p.gap / gesture.gap);
      gesture = { ...p, moved: true, saved: true };
      drawSoon();
    };
    canvas.onpointerleave = () => {
      hover = undefined;
      drawSoon();
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => {
      if (!touches.delete(e.pointerId)) return;
      if (touches.size) {
        gesture = { ...position(), moved: true };
        return;
      }
      const click = gesture && !gesture.moved && e.type === "pointerup";
      gesture = null;
      if (!click || !map) return;
      const x = e.offsetX,
        y = e.offsetY;
      if (mini && contains(mini, x, y)) {
        remember();
        cam = { x: (x - mini.x) / mini.z, y: (y - mini.y) / mini.z, z: cam.z };
      } else {
        const hit = hits.findLast((b) => contains(b, x, y));
        if (hit?.count > 1) {
          remember();
          selected = hit.key;
          offset = hit.offset;
          cam.x += (hit.x + hit.w / 2 - W / 2) / cam.z;
          cam.y += (hit.y + hit.h / 2 - H / 2) / cam.z;
          zoom(W / 2, H / 2, Math.min(W / hit.w, H / hit.h) * 0.9);
        } else if (hit && (hit.offset || selected === hit.key || hit.count)) {
          selected = hit.key;
          offset = hit.offset;
          const item = nodes.get(selected);
          if (offset >= (item.bytes?.length || 0))
            fetchDetail(item.address + offset);
        } else if (hit) focus(hit.key);
        else {
          selected = undefined;
          offset = 0;
        }
      }
      drawSoon();
    };
    new ResizeObserver(drawSoon).observe(canvas);
    new MutationObserver(drawSoon).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return {
      focus,
      at(address) {
        return items
          .filter((o) => address >= o.address && address < o.address + o.size)
          .sort((a, b) => a.size - b.size)[0];
      },
      update(event) {
        const id =
          event.selected +
          "/" +
          event.frame +
          "/" +
          event.frames?.[event.frame]?.name;
        if (event.reason === "start" || (event.map && context !== id)) {
          selected = cam = undefined;
          lastWheel = lastArrow = 0;
          history = [];
          slots.clear();
          offset = 0;
        }
        clearTimeout(timer);
        requested = undefined;
        map = event.map;
        for (const node of $("debugMap").querySelectorAll("button,select"))
          node.disabled = !map;
        if (!map) {
          touches.clear();
          nodes.clear();
          items = [];
          groups = [];
          arrows = [];
          changed = [];
          hover = undefined;
          gesture = null;
          $("mapChanged").hidden =
            $("mapFollow").hidden =
            $("mapGo").hidden =
              true;
          $("mapPath").textContent = "Map";
          $("mapInfo").replaceChildren("Waiting for a runtime stop");
          $("mapZoom").textContent = "";
          picker.replaceChildren();
        } else {
          context = id;
          layout();
          if (selected && !nodes.has(selected)) {
            selected = cam = undefined;
            offset = 0;
          }
          if (selected && offset >= nodes.get(selected).size) offset = 0;
          debugOptions(
            picker,
            [
              ["", "All objects"],
              ...[...nodes.values()].map((o) => [
                o.key,
                (o.group
                  ? "Arena"
                  : o.id
                    ? o.owner
                      ? "Arena object"
                      : "Heap"
                    : o.scope) +
                  " · " +
                  label(o) +
                  (o.group ? "" : " · " + typeName(o)) +
                  " · " +
                  debugHex(o.address),
              ]),
            ],
            selected ?? "",
          );
        }
        drawSoon();
      },
    };
  })();

  // The Variables and write comparison tables share one scrolling model.
  // A page has a nominal height per item. Measure only its rendered groups
  // to account for wrapped values and expanded children in the live view.
  function scrollTable(rows, count, height, pageSize, start, items, view) {
    const extent = Math.min(count, 300000) * height,
      excess = count * height - extent;
    const margin = pageSize * height;
    let shift = 0,
      anchor = 0,
      pending,
      goal,
      extra = [0];
    function position() {
      const space = extent - items.length * height;
      const above = Math.max(0, Math.min(start * height - shift, space));
      view.space(above, space - above);
    }
    function measure() {
      if (!view.groups || !rows.clientHeight) return;
      extra = [0];
      for (const group of view.groups())
        extra.push(
          extra.at(-1) + group.getBoundingClientRect().height - height,
        );
    }
    function offset(i) {
      return (
        i * height + extra[Math.max(0, Math.min(i - start, extra.length - 1))]
      );
    }
    function current() {
      const y = rows.scrollTop + shift;
      let lo = 0,
        hi = count;
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (offset(mid) <= y) lo = mid;
        else hi = mid;
      }
      return { index: lo, within: y - offset(lo) };
    }
    function paint() {
      view.paint(items, start);
      position();
      measure();
    }
    async function refresh() {
      if (excess) position();
      const pos = current(),
        top = pos.index;
      view.remember?.(pos);
      if (
        (!start || top >= start + 8) &&
        (start + items.length === count || top + 18 <= start + items.length)
      ) {
        pending = goal = undefined;
        return;
      }
      const target = Math.max(0, Math.min(count - pageSize, top - 24));
      if (pending === target || target === start) return;
      pending = target;
      const page = await view.load(target);
      if (!rows.isConnected || pending !== target) return;
      pending = undefined;
      if (!page?.length) return;
      // A preceding element in the new window may be expanded. Align an
      // explicit jump to its target after measuring the real row heights.
      const bottom =
        !goal && rows.scrollHeight - rows.clientHeight - rows.scrollTop <= 1;
      const { index, within } = goal ?? current();
      start = target;
      items = page;
      paint();
      if (bottom && start + items.length === count) move(offset(count));
      else seek(index, within);
    }
    // Compress only the middle of very large scroll tracks. Keep a full
    // page at either end and retain pixel precision for local movement.
    function move(top) {
      if (excess) {
        const fraction = Math.max(
          0,
          Math.min(
            1,
            (top - margin) / (extent + excess - 2 * margin - rows.clientHeight),
          ),
        );
        shift = Math.round(fraction * excess);
      }
      rows.scrollTop = top - shift;
      anchor = rows.scrollTop;
      refresh();
    }
    function seek(index, within = 0) {
      goal = { index, within };
      move(offset(index) + within);
    }
    rows.onscroll = () => {
      if (!rows.clientHeight) return;
      if (anchor !== rows.scrollTop) goal = undefined;
      if (excess && anchor !== rows.scrollTop) {
        const delta = rows.scrollTop - anchor;
        if (
          Math.abs(delta) < rows.clientHeight &&
          rows.scrollTop > margin &&
          rows.scrollTop < extent - margin - rows.clientHeight
        )
          return move(anchor + shift + delta);
        const fraction =
          (rows.scrollTop - margin) / (extent - 2 * margin - rows.clientHeight);
        shift = Math.round(excess * Math.max(0, Math.min(1, fraction)));
        anchor = rows.scrollTop;
      }
      refresh();
    };
    paint();
    return { seek, measure };
  }
  const arrayViews = new Map();
  function arrayRows(page, items, hit, depth, path, owner) {
    const { key, total, start, size } = page;
    const stop = debugState.stopId;
    const identity = JSON.stringify([
      debugState.selected,
      key,
      path,
      owner.address,
      owner.type,
    ]);
    let state = arrayViews.get(identity);
    if (!state || state.total !== total) {
      state = { total, index: start, within: 0, draft: "" };
      arrayViews.set(identity, state);
    }
    const tr = el("tr", undefined, "arrayBox"),
      cell = el("td");
    cell.colSpan = 4;
    const bar = el("div", undefined, "variablePage arrayControls");
    const input = el("input");
    input.type = "number";
    input.inputMode = "numeric";
    input.min = 0;
    input.max = total - 1;
    input.required = true;
    input.placeholder = "0";
    input.value = state.draft;
    input.dataset.key = "index." + key;
    input.setAttribute("aria-label", "Index in " + path);
    input.title = "Enter an index from 0 to " + (total - 1);
    input.oninput = () => (state.draft = input.value);
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        jump();
      }
    };
    const go = button("Go to index in " + path, jump);
    go.textContent = "Go";
    go.dataset.key = "go." + key;
    bar.append(
      el("span", "Index"),
      input,
      go,
      el("span", "0 – " + (total - 1), "arrayRange"),
    );
    const rows = el("div", undefined, "arrayRows"),
      space = el("div"),
      table = el("table");
    rows.tabIndex = 0;
    rows.dataset.key = "scroll." + key;
    rows.setAttribute("aria-label", "Scroll " + path);
    table.setAttribute("aria-label", "Elements of " + path);
    const cols = el("colgroup");
    for (const width of ["27%", "31%", "auto", "78px"]) {
      const col = el("col");
      col.style.width = width;
      cols.append(col);
    }
    table.append(cols);
    space.append(table);
    rows.append(space);
    cell.append(bar, rows);
    tr.append(cell);
    function mark() {
      table
        .querySelector(":scope > tbody > tr[data-located]")
        ?.removeAttribute("data-located");
      if (state.target != null)
        table.tBodies[state.target - first]?.rows[0].setAttribute(
          "data-located",
          "",
        );
    }
    function jump() {
      if (!input.reportValidity()) return;
      state.target = input.valueAsNumber;
      mark();
      scroll.seek(state.target, Math.round((height - rows.clientHeight) / 2));
      rows.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    let first;
    const height = 26;
    const scroll = scrollTable(rows, total, height, size, start, items, {
      groups: () => table.tBodies,
      paint(elements, at) {
        first = at;
        table.replaceChildren(cols);
        for (const row of elements)
          debugRows(table.createTBody(), [row], hit, depth, path);
        mark();
      },
      space(above, below) {
        space.style.paddingBlock = above + "px " + below + "px";
      },
      load: (target) => playground.debugVariableRows(stop, page, target),
      remember({ index, within }) {
        state.index = index;
        state.within = within;
        input.placeholder = String(index);
      },
    });
    // These lists can start inside a hidden tab or a collapsed scope.
    // Restore the logical anchor only once the rows can be measured.
    let initial = true;
    const resize = new ResizeObserver(() => {
      if (!rows.isConnected || !rows.clientHeight) return;
      scroll.measure();
      scroll.seek(state.index, state.within);
      if (initial && document.activeElement?.dataset.key === owner.key)
        rows.scrollIntoView({ block: "nearest", inline: "nearest" });
      initial = false;
    });
    resize.observe(rows);
    resize.observe(table);
    return tr;
  }
  function variablePage({ key, start, end, size, more }) {
    const tr = el("tr"),
      td = el("td"),
      bar = el("div", undefined, "variablePage");
    td.colSpan = 4;
    const go = (start) => playground.debugCommand("page", { key, start });
    const prev = button("Previous variables", () =>
      go(Math.max(0, start - size)),
    );
    const next = button("Next variables", () => go(end));
    prev.textContent = "‹ Prev";
    next.textContent = "Next ›";
    prev.disabled = !start;
    next.disabled = !more;
    const index = el("input");
    index.type = "number";
    index.min = 0;
    index.value = start;
    index.title = "Go to a zero-based index with Enter";
    index.setAttribute("aria-label", "Start index");
    index.onkeydown = (e) => {
      if (e.key === "Enter" && index.checkValidity()) {
        e.preventDefault();
        go(index.valueAsNumber);
      }
    };
    bar.append(prev, index, el("span", "– " + (end - 1)), next);
    td.append(bar);
    tr.append(td);
    return tr;
  }
  function setWriteBreakpoints(ranges) {
    playground.debugCommand("dataBreakpoints", { ranges });
  }
  function withoutWriteBreakpoint(point) {
    return debugState.dataBreakpoints.filter((bp) =>
      point.watchId
        ? bp.watchId !== point.watchId
        : bp.watchId || bp.address !== point.address || bp.size !== point.size,
    );
  }
  function removeWriteBreakpoint(point) {
    setWriteBreakpoints(withoutWriteBreakpoint(point));
  }
  function threadLabel(
    id,
    name = debugState?.threads.find((t) => t.id === id)?.name,
  ) {
    const label = id === 0 ? "Main" : id === -1 ? "Signal worker" : "T" + id;
    return name
      ? label + " (" + name.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "�") + ")"
      : label;
  }
  function setRearmThread(point, id) {
    setWriteBreakpoints(
      debugState.dataBreakpoints.map((bp) =>
        bp.watchId === point.watchId
          ? { watchId: point.watchId, rearmThread: id }
          : bp,
      ),
    );
  }
  function watchSize(point) {
    return point.size + " B" + (viewLayout(point.type) ? " + elements" : "");
  }
  function writeDescription(point) {
    if (point.rearm) {
      if (!point.addresses.length) return "Waiting for scope";
      const target =
        point.addresses.length === 1
          ? debugHex(point.address)
          : point.addresses.length + " live addresses";
      return target + " · " + watchSize(point) + " · Any writer";
    }
    return (
      debugHex(point.address) +
      " · " +
      watchSize(point) +
      " · Any thread" +
      (point.scope ? " · Until scope exit" : "")
    );
  }
  function writeMenu(event, tr, point, existing, canRearm, pin) {
    event.preventDefault();
    const menu = $("menu");
    const anchor = tr.querySelector("td:last-child button") || tr;
    const bounds = anchor.getBoundingClientRect();
    const label = existing ? "Remove data breakpoint" : "Break on write";
    const summary = el("div", undefined, "writeMenu");
    summary.append(
      el("code", point.name),
      el(
        "small",
        debugHex(point.address) +
          " · " +
          watchSize(point) +
          " · Writes from any thread",
      ),
    );
    const action = button(label, () => {
      closeMenu();
      if (!tr.isConnected || !debugging) return;
      if (existing) removeWriteBreakpoint(existing);
      else setWriteBreakpoints([...debugState.dataBreakpoints, point]);
    });
    action.className = "writeAction";
    action.textContent = label;
    menu.anchor = anchor;
    menu.replaceChildren(summary, action);
    if (pin) {
      const toggle = button(pin.label, () => {
        closeMenu();
        if (tr.isConnected && debugging) pin.toggle();
      });
      toggle.textContent = pin.label;
      menu.append(toggle);
    }
    if (canRearm) {
      const selected = debugState.selected;
      function choice(text, id) {
        const toggle = button(text, () => {
          closeMenu();
          if (!tr.isConnected || !debugging) return;
          if (existing?.rearm && id !== undefined)
            return setRearmThread(existing, id);
          const keep = existing
            ? withoutWriteBreakpoint(existing)
            : debugState.dataBreakpoints;
          setWriteBreakpoints([
            ...keep,
            { ...point, rearm: id !== undefined, rearmThread: id },
          ]);
        });
        toggle.textContent = text;
        if (id !== undefined) {
          toggle.setAttribute(
            "aria-pressed",
            !!existing?.rearm && (existing.rearmThread ?? null) === id,
          );
          toggle.title =
            "Rearm on future calls and loop iterations. Any thread can trigger a break.";
        }
        menu.append(toggle);
      }
      if (existing?.rearm) choice("Keep only this instance");
      choice("Rearm on " + threadLabel(selected) + " only", selected);
      choice("Rearm on all threads", null);
    }
    menu.hidden = false;
    const x = event.clientX || bounds.left,
      y = event.clientY || bounds.bottom;
    menu.style.left =
      Math.max(6, Math.min(innerWidth - menu.offsetWidth - 8, x)) + "px";
    menu.style.top =
      Math.max(6, Math.min(innerHeight - menu.offsetHeight - 8, y)) + "px";
    action.focus({ preventScroll: true });
  }
  function debugRows(table, rows, hit, depth = 0, parent = "", owner) {
    for (const [i, row] of rows.entries()) {
      if (row.page?.total) {
        table.append(
          arrayRows(row.page, rows.slice(i + 1), hit, depth, parent, owner),
        );
        break;
      }
      if (row.page) {
        table.append(variablePage(row.page));
        continue;
      }
      const tr = el("tr", undefined, row.padding ? "gap" : "");
      const path =
        parent + (parent && !row.name.startsWith("[") ? "." : "") + row.name;
      const name = el("td");
      name.style.paddingLeft = 4 + Math.min(depth, 5) * 10 + "px";
      if (row.expandable) {
        const toggle = button("Expand " + row.name, () =>
          playground.debugCommand("expand", { key: row.key }),
        );
        toggle.textContent = (row.children ? "▾ " : "▸ ") + row.name;
        toggle.setAttribute("aria-expanded", String(!!row.children));
        toggle.dataset.key = row.key;
        name.append(toggle);
      } else name.textContent = row.name;
      const address = el("td");
      if (row.address !== undefined) {
        const link = button("Inspect " + row.name + " in memory", () => {
          openMemory(row.address);
        });
        link.textContent = debugHex(row.address);
        if (
          row.size > 0 &&
          debugState.writeTracking === "memory" &&
          debugState.dataBreakpoints
        ) {
          const point = {
            name: path,
            type: row.type,
            address: row.address,
            size: row.size,
            scope: row.scope,
          };
          const watched = debugState.dataBreakpoints.find(
            (bp) =>
              bp.size === point.size &&
              (bp.addresses
                ? bp.addresses.includes(point.address)
                : bp.address === point.address),
          );
          tr.toggleAttribute("data-watched", !!watched);
          if (
            hit &&
            row.address < hit.address + hit.size &&
            hit.address < row.address + row.size &&
            hit.breakpoints.some(
              (bp) =>
                bp.fields &&
                !bp.ownerExited &&
                row.address >= bp.address &&
                row.address + row.size <= bp.address + bp.size,
            )
          ) {
            tr.dataset.written = "";
            name.title = "Written at this data breakpoint";
          }
          tr.oncontextmenu = (e) => {
            const match = row.key?.match(
              /^(?:frame\.(\d+)\.)?((?:args|locals|(?:shared|tls)\.\d+)\.\d+)/,
            );
            const parts = path.match(
              /[\p{ID_Start}_$][\p{ID_Continue}$]*|\[\d+\]/gu,
            );
            const pin =
              match &&
              parts &&
              displayPath(parts) === path &&
              valuePin(match[2], parts, Number(match[1] || 0));
            writeMenu(e, tr, point, watched, row.canRearm, pin);
          };
          link.title +=
            " · Right-click to " +
            (watched ? "remove the data breakpoint" : "break on write");
          link.setAttribute("aria-haspopup", "true");
        }
        address.append(link);
      }
      const duplicate =
        row.address !== undefined && row.value === "@" + debugHex(row.address);
      const type = row.type || "";
      const annotation = el(
        "td",
        type.replace(/(std::span<.+),\s*4294967295[uUlL]*>$/, "$1>"),
      );
      annotation.title = type;
      const value = el("td", duplicate ? "" : row.value);
      if (!duplicate) value.title = row.value;
      if (row.previous !== undefined) {
        value.dataset.previous = row.previous;
        value.title =
          row.previous +
          (row.wasUninitialized ? " (uninitialized)" : "") +
          " → " +
          row.value;
      }
      if (row.uninitialized) {
        value.dataset.uninitialized = "";
        if (row.partial) {
          const { written, total } = row.partial;
          value.title =
            "Partially initialized · " +
            written +
            " of " +
            total +
            " data bytes written";
          if (duplicate) value.textContent = written + " / " + total + " B";
          else value.title += " · Current storage reads " + row.value;
        } else
          value.title =
            "Uninitialized · " +
            (duplicate
              ? "Expand to inspect the current memory contents"
              : row.value === "undefined"
                ? "No value assigned yet"
                : "Current storage reads " + row.value);
        if (row.previous !== undefined)
          value.title += " · Previously " + row.previous;
      }
      if (row.text) {
        value.append(el("span", row.text, "bufferText"));
        value.title = (value.title ? value.title + " · " : "") + row.text;
      }
      if (row.uninitialized || row.previous !== undefined)
        value.setAttribute("aria-label", value.title);
      tr.append(name, annotation, value, address);
      table.append(tr);
      if (row.children)
        debugRows(table, row.children, hit, depth + 1, path, row);
    }
  }
  function debugOptions(select, items, value) {
    const options = items.map(([id, text]) => new Option(text, String(id)));
    if (
      select.length !== items.length ||
      items.some(
        ([id, text], i) =>
          select.options[i].text !== text ||
          select.options[i].value !== String(id),
      )
    )
      select.replaceChildren(...options);
    select.value = String(value);
    select.disabled = !options.length;
    select.title = select.selectedOptions[0]?.text || "";
  }
  const collapsedScopes = new Set();
  let variableView;
  function debugFrameName(frame) {
    const iteration = frame.iterations?.length
      ? " · iteration " + frame.iterations.map((i) => i + 1).join(" › ")
      : "";
    const phase = {
      start: "before body",
      end: "after body",
      begin: "block start",
      finish: "block end",
    }[frame.phase];
    return frame.name + iteration + (phase ? " · " + phase : "");
  }
  function revealDebugSource() {
    if ($("work").classList.contains("debugFull")) toggleDebugSize();
    if ($("work").classList.contains("debugStacked")) $("work").scrollTop = 0;
  }
  function viewDebugFrame(frame) {
    if (debugStale) return;
    revealDebugSource();
    playground.debugCommand("frame", { id: debugState.selected, frame });
  }
  function renderVariables(scopes, frames, index, thread, current, hit) {
    const variables = $("debugVariables");
    if (variables.contains($("menu").anchor)) closeMenu();
    const marker = $("debugLegend").firstElementChild;
    const estimated = debugState?.writeTracking === "source";
    marker.textContent = estimated
      ? "Uninitialized (estimated)"
      : "Uninitialized";
    marker.title = estimated
      ? "Memory tracking unavailable. Using source locations."
      : "Uninitialized or partially written storage. Hover a value for details.";
    const body = $("debugBody");
    const top = frames[0];
    const key = top && [thread.id, top.path, top.name].join("/");
    // Stepping briefly clears the inspector. Remember its position through
    // that transition and when viewing a caller in the same stack.
    if (variables.querySelector("details"))
      variableView = {
        key: variables.dataset.frame,
        top: variables.scrollTop,
        body: body.scrollTop,
      };
    variables.dataset.frame = key || "";
    const same = key && key === variableView?.key;
    const focusKey = variables.contains(document.activeElement)
      ? document.activeElement.dataset.key
      : null;
    const groups = new Map();
    function group(key, label, owner, context, kind) {
      if (groups.has(key)) return groups.get(key);
      const section = el("details", undefined, kind);
      const header = el("summary");
      header.dataset.key = key;
      header.append(el("b", label), el("code", owner), el("small", context));
      header.title = label + " · " + owner + " · " + context;
      section.append(header);
      section.open = !collapsedScopes.has(key);
      section.ontoggle = () => {
        if (!section.isConnected) return;
        if (section.open) collapsedScopes.delete(key);
        else collapsedScopes.add(key);
      };
      groups.set(key, section);
      return section;
    }
    function table(section, label, rows) {
      const node = el("table");
      const header = node.createTHead().insertRow();
      for (const text of [label, "Type", "Value", "Address"])
        header.append(el("th", text));
      debugRows(node, rows, hit);
      section.append(node);
    }
    const shared = (scope) =>
      scope.title === "Globals" || scope.title === "Thread locals";
    frames.forEach((frame, i) => {
      const name = debugFrameName(frame);
      const where =
        frame.path && frame.line > 0
          ? debugName(frame.path) + ":" + frame.line
          : "Source unavailable";
      const title = "#" + i + " " + name + " · " + where;
      let section;
      if (thread.replay) {
        section = group(key, "Snapshot", name, thread.name, "frame");
        section.firstChild.title = title;
      } else {
        section = el("details", undefined, "frame");
        section.open = frame.open;
        const header = el("summary");
        header.title = title;
        header.dataset.key = "stack." + i;
        header.onclick = (event) => {
          event.preventDefault();
          playground.debugCommand("frameOpen", {
            id: thread.id,
            frame: i,
            open: !section.open,
          });
        };
        const label = el("span", undefined, "frameName");
        label.append(el("code", name), el("span", where, "frameSource"));
        const view = button("View frame " + title, (event) => {
          event.preventDefault();
          event.stopPropagation();
          viewDebugFrame(i);
        });
        view.className = "frameView";
        view.dataset.key = "view." + i;
        view.textContent = "View";
        view.disabled = !current || !frame.path || !(frame.line > 0);
        if (view.disabled)
          view.title = current
            ? "Source unavailable"
            : "Source changed. Restart Debug to view this frame.";
        header.append(el("b", "#" + i), label, el("small", thread.name), view);
        section.append(header);
        groups.set(header.dataset.key, section);
      }
      section.dataset.frame = i;
      if (i === index) section.setAttribute("aria-current", "true");
      if (!thread.replay && !section.open) return;
      const local =
        i === index ? scopes.filter((s) => !shared(s)) : frame.scopes || [];
      for (const scope of local) table(section, scope.title, scope.rows);
      if (!local.length)
        section.append(
          el(
            "p",
            thread.replay
              ? "No variables in scope at this step."
              : "No variables in this frame.",
          ),
        );
    });
    for (const scope of scopes.filter(shared)) {
      const path = scope.path || scope.rows[0]?.path;
      const tls = scope.title === "Thread locals";
      const kind = tls ? "tls" : "globals";
      const owner = group(
        kind + "/" + path,
        scope.title,
        path ? debugName(path) : "Program",
        tls ? thread.name : "Shared",
        kind,
      );
      table(owner, "Name", scope.rows);
    }
    variables.replaceChildren(...groups.values());
    renderPins();
    if (!groups.size)
      variables.textContent = "Select a paused thread to inspect variables.";
    if (focusKey)
      variables
        .querySelector('[data-key="' + CSS.escape(focusKey) + '"]')
        ?.focus({ preventScroll: true });
    if (top && !variables.hidden) {
      variables.scrollTop = same ? variableView.top : 0;
      body.scrollTop = same ? variableView.body : 0;
    }
  }
  function debugThreadName(item) {
    return item.signal
      ? (Object.keys(SIGNALS).find((k) => SIGNALS[k] === item.signal) ||
          "Signal") + " handler"
      : threadLabel(item.id, item.name);
  }
  const writeCenters = new WeakMap();
  const writeResize = new ResizeObserver((entries) => {
    for (const { target } of entries)
      if (target.isConnected) writeCenters.get(target)?.();
  });
  function writeText(text) {
    const preview = el("div", undefined, "writeValues");
    preview.toggleAttribute("data-changed", text.changed);
    preview.append(
      "UTF-8 ",
      el("code", text.before, "before"),
      " → ",
      el("code", text.after, "after"),
    );
    return preview;
  }
  function writeFields(point, hit, index) {
    const section = el("div", undefined, "writeFields");
    const caption = el("div", undefined, "caption");
    const { fieldCount: count, writtenRanges: ranges } = point;
    const total = ranges.reduce((n, [a, b]) => n + b - a, 0);
    if (hit.breakpoints.length > 1) caption.append(el("code", point.name));
    const kind = /^\[\d+\]$/.test(point.fields[0].name) ? "Element" : "Field";
    caption.append(
      el(
        "b",
        total +
          " of " +
          count +
          " " +
          kind.toLowerCase() +
          (count === 1 ? "" : "s") +
          " written",
      ),
    );
    if (!point.changed) caption.append(el("span", "Unchanged"));
    const rows = el("div", undefined, "rows");
    rows.tabIndex = 0;
    rows.setAttribute("aria-label", "Write comparison for " + point.name);
    const table = el("table");
    table.setAttribute("aria-label", "Write to " + point.name);
    table.setAttribute("aria-rowcount", count + 1);
    const header = table.createTHead().insertRow();
    for (const label of [kind, "Before", "After"])
      header.append(el("th", label));
    const body = table.createTBody();
    rows.append(table);
    section.append(caption);
    if (point.text) section.append(writeText(point.text));
    section.append(rows);

    const jumps = el("div", undefined, "jumps");
    const first = button("First written row", () => jump(0));
    const prev = button("Previous written row", () => jump(active - 1));
    const show = button("Show selected write", () => jump(active));
    const next = button("Next written row", () => jump(active + 1));
    const last = button("Last written row", () => jump(total - 1));
    first.textContent = "«";
    prev.textContent = "‹";
    next.textContent = "›";
    last.textContent = "»";
    show.className = "current";
    if (total > 2) jumps.append(first);
    if (total > 1) jumps.append(prev);
    jumps.append(show);
    if (total > 1) jumps.append(next);
    if (total > 2) jumps.append(last);
    caption.append(jumps);

    let active = 0,
      selected = ranges[0][0];
    let start = point.fieldStart;
    const height = 22,
      virtual = count > point.fields.length;
    rows.classList.toggle("virtual", virtual);
    rows.style.setProperty("--row-height", height + "px");
    function paint(fields, at) {
      start = at;
      body.replaceChildren();
      for (const [i, field] of fields.entries()) {
        const row = body.insertRow();
        row.setAttribute("aria-rowindex", start + i + 2);
        row.toggleAttribute("data-written", field.written);
        row.toggleAttribute("data-changed", field.changed);
        if (start + i === selected) row.setAttribute("aria-current", "true");
        const name = el("td", field.name);
        const state = field.written
          ? field.changed
            ? "Written and changed"
            : "Written, unchanged"
          : "Outside the write";
        row.title = [field.type, debugHex(point.address + field.offset), state]
          .filter(Boolean)
          .join(" · ");
        name.setAttribute("aria-label", field.name + " · " + state);
        row.append(
          name,
          el("td", field.before, "before"),
          el("td", field.after, "after"),
        );
      }
    }
    let scroll;
    if (virtual)
      scroll = scrollTable(
        rows,
        count,
        height,
        point.fields.length,
        start,
        point.fields,
        {
          paint,
          space(above, below) {
            body.style.setProperty("--above", above + "px");
            body.style.setProperty("--below", below + "px");
          },
          load: (target) => playground.debugWriteRows(hit.id, index, target),
        },
      );
    else paint(point.fields, start);
    function jump(n) {
      active = n;
      for (const [lo, hi] of ranges) {
        if (n < hi - lo) {
          selected = lo + n;
          break;
        }
        n -= hi - lo;
      }
      first.disabled = prev.disabled = !active;
      last.disabled = next.disabled = active === total - 1;
      show.textContent =
        total === 1 ? "Show write" : active + 1 + " / " + total;
      body.querySelector("[aria-current]")?.removeAttribute("aria-current");
      body.rows[selected - start]?.setAttribute("aria-current", "true");
      if (!rows.clientHeight) return;
      const center = (rows.clientHeight - header.offsetHeight) / 2;
      if (virtual) scroll.seek(selected, height / 2 - center);
      else {
        const row = body.rows[selected];
        rows.scrollTop +=
          row.getBoundingClientRect().top -
          rows.getBoundingClientRect().top -
          header.offsetHeight +
          row.offsetHeight / 2 -
          center;
      }
    }
    jump(0);
    let lastHeight = 0;
    writeCenters.set(rows, () => {
      // A wide value can add a horizontal scrollbar when its page arrives.
      // Keep the user's position when the outside height hasn't changed.
      if (rows.offsetHeight === lastHeight) return;
      lastHeight = rows.offsetHeight;
      if (lastHeight) jump(active);
    });
    writeResize.observe(rows);
    return section;
  }
  function renderWriteHit(writer, hit, viewedHit) {
    const box = $("debugInfo");
    const focus = box.contains(document.activeElement)
      ? document.activeElement.dataset.role
      : null;
    const previous = box.querySelector(".writeHit");
    const same = previous && hit && previous.dataset.hit === String(hit.id);
    if (!same) {
      writeResize.disconnect();
      previous?.remove();
    }
    box.toggleAttribute("data-hit", !!hit);
    if (!hit) return;
    const names = hit.breakpoints.map((bp) => bp.name).join(", ");
    const title =
      "Data breakpoint · " +
      debugThreadName(writer) +
      " wrote " +
      hit.size +
      " B at " +
      debugHex(hit.address) +
      (names ? " · " + names : "");
    const summary = same ? previous : el("div", title, "writeHit");
    if (same) summary.firstChild.nodeValue = title;
    summary.dataset.hit = hit.id;
    if (!same)
      for (const [index, point] of hit.breakpoints.entries()) {
        if (point.fields) {
          summary.append(writeFields(point, hit, index));
          continue;
        }
        const row = el("div", undefined, "writeValues");
        if (hit.breakpoints.length > 1) row.append(el("code", point.name));
        if (point.before === undefined) {
          row.append(el("span", "Write snapshot unavailable"));
        } else {
          row.toggleAttribute("data-changed", point.changed);
          if (point.length < point.size)
            row.append(
              el(
                "small",
                "Bytes " +
                  point.offset +
                  "–" +
                  (point.offset + point.length - 1) +
                  " of " +
                  point.size,
              ),
            );
          const before = el("span", "Before "),
            after = el("span", "After ");
          before.append(el("code", point.before, "before"));
          after.append(el("code", point.after, "after"));
          row.append(before, el("span", "→"), after);
          if (!point.changed && point.length === point.size)
            row.append(el("small", "Unchanged"));
        }
        summary.append(row);
        if (point.text) summary.append(writeText(point.text));
      }
    const links = el("div", undefined, "writeLinks");
    function jump(thread, index, point) {
      const owner = !!point;
      const name = debugThreadName(thread);
      const label = (owner ? "Owner " : "Writer ") + name;
      const target =
        owner && thread.state !== "paused"
          ? thread.state
          : point?.ownerFrame > 0
            ? "frame #" + point.ownerFrame
            : "";
      const link = button(
        "View " + (owner ? "owner " : "writer ") + name,
        () => {
          if (!debugStale) revealDebugSource();
          debugView("debugVariables");
          playground.debugCommand("thread", {
            id: thread.id,
            hitId: hit.id,
            ownerIndex: index,
          });
        },
      );
      link.textContent =
        label +
        (target ? " · " + target : "") +
        (owner && hit.breakpoints.length > 1 ? " · " + point.name : "");
      link.dataset.role = owner ? "owner" + index : "writer";
      link.setAttribute(
        "aria-pressed",
        owner ? viewedHit?.ownerIndex === index : !viewedHit,
      );
      link.title = owner
        ? "View " +
          point.name +
          " on " +
          name +
          (thread.state !== "paused" && point.declaration
            ? " at its declaration"
            : "")
        : "View the write on " + name;
      links.append(link);
    }
    jump(writer);
    const seen = new Set();
    hit.breakpoints.forEach((point, i) => {
      const id = point.ownerThread;
      const key = [
        point.storage,
        id,
        id != null ? point.name : "",
        point.ownerFrame,
        point.declaration?.path,
        point.declaration?.line,
      ].join("/");
      if (seen.has(key)) return;
      seen.add(key);
      const owner = debugState.threads.find((t) => t.id === id);
      if (owner && !point.ownerExited) jump(owner, i, point);
      else
        links.append(
          el(
            "span",
            id != null
              ? "Owner " + threadLabel(id) + " · exited"
              : point.storage === "global"
                ? "Shared global"
                : "Owner unknown",
          ),
        );
    });
    if (same) summary.querySelector(".writeLinks").replaceWith(links);
    else {
      summary.append(links);
      box.prepend(summary);
      for (const rows of summary.querySelectorAll(".writeFields .rows"))
        writeCenters.get(rows)();
    }
    if (focus)
      links
        .querySelector('[data-role="' + focus + '"]')
        ?.focus({ preventScroll: true });
  }
  const stopLabels = {
    entry: "Entry",
    breakpoint: "Breakpoint",
    cursor: "Reached cursor",
    pause: "Paused by request",
    stepOver: "Stepped over",
    stepIn: "Stepped in",
    stepOut: "Stepped out",
  };
  function renderDebugger(event) {
    const previous = debugState;
    debugState = event;
    if (event.runLines) debugRunLines = event.runLines;
    if (event.reason === "unbound")
      notify("No executable location at the cursor.");
    if (previous?.stopId !== event.stopId || previous?.frame !== event.frame) {
      hideRunHere();
      if (previous?.stopId != null) hideHover();
    }
    const {
      threads,
      selected,
      frames = [],
      frame,
      scopes = [],
      memory,
      dataBreakpoints = [],
    } = event;
    const t = threads.find((item) => item.id === selected);
    debugOptions(
      $("debugThreads"),
      threads.map((item) => [
        item.id,
        debugThreadName(item) +
          " · " +
          (item.dataHit
            ? "data breakpoint"
            : stopLabels[item.stopReason] || item.state) +
          (item.location ? " · line " + item.location.line : "") +
          (item.owner != null ? " · waits for " + threadLabel(item.owner) : ""),
      ]),
      selected,
    );
    for (const [id, , action] of debugActions)
      $(id).disabled = !!debugUnavailable(action);
    const paused = threads.filter((item) => item.state === "paused").length;
    const replay = event.trace?.index >= 0;
    $("debugContext").classList.toggle("replay", replay);
    $("debugTrace").hidden = !replay;
    $("debugReplay").hidden =
      debugStale || !event.trace || replay || t?.state !== "paused";
    const memoryTab = $("debugViewBar").querySelector(
      '[aria-controls="debugBytes"]',
    );
    memoryTab.disabled = replay;
    $("debugViewBar").querySelector('[aria-controls="debugMap"]').disabled =
      replay;
    allocationMap.update(event);
    if (replay) {
      const { index, length } = event.trace;
      $("traceRuntime").hidden = event.trace.only;
      const slider = $("tracePosition");
      slider.max = length - 1;
      slider.value = index;
      slider.setAttribute(
        "aria-valuetext",
        "Snapshot " + (index + 1) + " of " + length,
      );
      slider.disabled = debugStale;
      $("traceBack").disabled = debugStale || !index;
      $("traceNext").disabled = debugStale || index === length - 1;
      if (!(previous?.trace?.index >= 0)) debugView("debugVariables");
    }
    $("debugStatus").classList.toggle("paused", paused > 0);
    $("debugStatus").textContent = replay
      ? "Comptime · " + (event.trace.index + 1) + " / " + event.trace.length
      : threads.length
        ? paused + " / " + threads.length + " paused"
        : "Starting debugger…";
    const info = [];
    const view = event.viewedHit;
    const writer = view
      ? threads.find((item) => item.dataHit?.id === view.id)
      : t;
    const hit = writer?.dataHit;
    const owned = view && hit?.breakpoints[view.ownerIndex];
    renderWriteHit(writer, hit, view);
    const label = !replay && t?.state === "paused" && stopLabels[t.stopReason];
    const simple = label && t.location && (!t.returned || frame || debugStale);
    if (!replay && t?.state === "paused") {
      if (simple)
        info.push(
          label + " · " + debugName(t.location.path) + ":" + t.location.line,
        );
      const target = t.interruptedTarget;
      if (target)
        info.push(
          "Run to " +
            debugName(target.path) +
            ":" +
            target.line +
            " interrupted",
        );
    }
    if (!debugStale && !replay && t?.returned && !frame)
      info.push(
        t.canStepIn
          ? "Returned. In enters the next call."
          : "Returned to this call. Next finishes the statement.",
      );
    if (
      event.writeTracking === "source" &&
      (dataBreakpoints.length || previous?.dataBreakpoints?.length)
    )
      info.push("Memory tracking unavailable. Data breakpoints are inactive.");
    if (t?.signal) {
      info.push("Signal " + t.signal + " on the signal stack");
      if (
        threads.find((item) => item.id === 0)?.wait ===
        "signal handler to return"
      )
        info.push("Main has exited. Continue the handler to finish.");
    }
    if (t?.wait)
      info.push(
        "Waiting for " +
          t.wait +
          (t.owner != null ? " held by " + threadLabel(t.owner) : ""),
      );
    if (t?.locks.length) info.push("Holds " + t.locks.map(debugHex).join(", "));
    const current = !debugStale;
    if (current && event.sourceMarks && event.reason !== "edit")
      markCompiledBlocks(event.sourceMarks);
    $("restartEdited").hidden = current;
    $("restartEdited").disabled = restartEdited;
    if (!current)
      info.unshift("Source changed. Undo edits or restart to step.");
    const list = $("debugPoints");
    const refresh =
      !previous ||
      event.reason === "breakpoints" ||
      (previous.selected !== selected &&
        dataBreakpoints.some((bp) => bp.rearm)) ||
      JSON.stringify(previous.dataBreakpoints) !==
        JSON.stringify(dataBreakpoints) ||
      JSON.stringify(previous.breakpoints) !==
        JSON.stringify(event.breakpoints);
    if (refresh) {
      list.replaceChildren();
      $("debugPointCount").textContent = String(
        event.breakpoints.length + dataBreakpoints.length,
      );
      if (!event.breakpoints.length && !dataBreakpoints.length)
        list.textContent =
          "Click a line number or press F9 to set a breakpoint. Right-click a variable to break on write.";
      for (const point of dataBreakpoints) {
        const entry = el("div", undefined, "writePoint");
        const body = el("div", undefined, "writeBody");
        const inspect = button("Inspect " + point.name + " in memory", () => {
          if (debugState.trace?.index >= 0 || !debugState.frames?.length)
            return notify("Pause a thread to inspect memory.");
          const hit = debugState.threads.find((t) =>
            debugState.viewedHit
              ? t.dataHit?.id === debugState.viewedHit.id
              : t.id === debugState.selected,
          )?.dataHit;
          const match = hit?.breakpoints.find((bp) =>
            point.watchId
              ? bp.watchId === point.watchId
              : !bp.watchId &&
                bp.name === point.name &&
                bp.scope === point.scope,
          );
          const target = match?.elements
            ? Math.max(match.address, hit.address)
            : point.addresses?.includes(match?.address)
              ? match.address
              : point.address;
          openMemory(target);
        });
        const detail = el("span", "Write · " + point.name);
        inspect.disabled = point.address == null;
        detail.append(el("small", writeDescription(point)));
        inspect.append(detail);
        body.append(inspect);
        if (point.rearm) {
          const label = el("label", "Auto-rearm");
          const scope = el("select");
          const options = [
            ["", "All threads"],
            [selected, threadLabel(selected) + " only"],
          ];
          if (point.rearmThread != null && point.rearmThread !== selected)
            options.push([
              point.rearmThread,
              threadLabel(point.rearmThread) + " only",
            ]);
          debugOptions(scope, options, point.rearmThread ?? "");
          scope.setAttribute("aria-label", "Rearm " + point.name);
          scope.title =
            "Choose where this declaration rearms. Writes from any thread still break.";
          scope.onchange = () =>
            setRearmThread(
              point,
              scope.value === "" ? null : Number(scope.value),
            );
          label.append(scope);
          body.append(label);
        }
        const remove = button("Remove data breakpoint on " + point.name, () =>
          removeWriteBreakpoint(point),
        );
        remove.textContent = "×";
        entry.append(body, remove);
        list.append(entry);
      }
    }
    for (const bp of event.breakpoints) {
      const marker = debugDocument(bp.path)?.getLineHandle(bp.line - 1)
        ?.gutterMarkers?.debugGutter;
      const where = debugName(bp.path) + ":" + bp.line;
      const note = !bp.actual
        ? "No statement at " + where
        : bp.actual !== bp.line
          ? where + " stops at line " + bp.actual
          : "";
      if (marker) {
        marker.classList.toggle("unverified", !bp.actual);
        marker.title =
          note || "Breakpoint in " + debugName(bp.path) + " on line " + bp.line;
      }
      if (refresh) {
        const entry = button("Go to " + where, () => {
          if (debugStale)
            return notify(
              "Restart Debug to locate this breakpoint in the edited source.",
            );
          revealDebugSource();
          const doc = debugDocument(bp.path, true);
          if (doc && bp.line <= doc.lineCount())
            jumpTo({ line: bp.line - 1, ch: 0 });
        });
        entry.append(
          el(
            "span",
            where +
              (bp.trace
                ? " · comptime"
                : !bp.actual
                  ? " · unresolved"
                  : bp.actual === bp.line
                    ? ""
                    : " → " + bp.actual),
          ),
        );
        entry.classList.toggle("unverified", !bp.actual);
        list.append(entry);
      }
      if (note) info.push(note);
    }
    if (replay)
      info.push(
        "Recorded during compilation · " +
          debugName(frames[0].path) +
          ":" +
          frames[0].line,
      );
    else if (!event.breakpoints.length && !dataBreakpoints.length && !hit)
      info.push("Click a line number or press F9 to set a breakpoint.");
    $("debugInfo").toggleAttribute(
      "data-simple",
      !!simple && info.length === 1 && !hit,
    );
    $("debugNote").textContent = info.join(" · ");
    if (
      event.reason === "state" &&
      previous?.selected === selected &&
      previous?.threads.find((x) => x.id === selected)?.state === t?.state
    )
      return;
    const f = frames[frame];
    if (event.reason !== "frameOpen") {
      clearDebugLine();
      if (hit && event.reason === "thread") clearSourceJump();
      const follow =
        ["stop", "thread", "frame"].includes(event.reason) ||
        previous?.selected !== selected;
      const location = !frame && t?.canStepIn ? t.location : undefined;
      if (f && current)
        showDebugLocation(f, follow, location).catch((error) =>
          notify(error.message),
        );
      else if (current && event.reason === "thread" && owned?.declaration) {
        const { path, line } = owned.declaration;
        const doc = debugDocument(path, true);
        if (doc && line > 0 && line <= doc.lineCount())
          jumpTo({ line: line - 1, ch: 0 });
      }
    }
    if (replay) status(output, "Comptime replay", "busy");
    else if (executing && !waitingForInput) {
      if (paused)
        status(
          output,
          paused + " thread" + (paused === 1 ? "" : "s") + " paused",
          "busy",
          "Paused " + paused,
        );
      else status(output, "Running…", "busy");
    }
    renderVariables(
      scopes,
      frames,
      frame,
      t && { id: t.id, name: replay ? "Zig" : debugThreadName(t), replay },
      current,
      hit,
    );
    if (owned && !f)
      $("debugVariables").textContent =
        debugThreadName(t) +
        " is " +
        t.state +
        ". " +
        (current && owned.declaration
          ? "Declaration at " +
            debugName(owned.declaration.path) +
            ":" +
            owned.declaration.line +
            ". "
          : "") +
        "Variables are available when the thread pauses.";
    if (hit && event.reason === "thread" && f) {
      const variables = $("debugVariables");
      const target =
        owned?.storage === "tls"
          ? [...variables.querySelectorAll(".tls")].find(
              (section) =>
                !owned.declaration ||
                section.firstChild.dataset.key ===
                  "tls/" + owned.declaration.path,
            )
          : variables.querySelector(".frame[aria-current]");
      if (target) {
        target.open = true;
        variables.scrollTop +=
          target.getBoundingClientRect().top -
          variables.getBoundingClientRect().top;
      }
    }
    if (hit && (event.reason === "stop" || event.reason === "thread"))
      $("debugBody").scrollTop = 0;
    const address = $("debugAddress");
    address.disabled = !f || replay;
    if (event.reason === "invalidAddress")
      notify("Address outside program memory.");
    if (document.activeElement !== address || event.reason === "memory") {
      address.value = memory ? debugHex(memory.start) : "";
      address.removeAttribute("aria-invalid");
    }
    const bytes = memory?.bytes;
    const dump = document.createDocumentFragment();
    const previousMemory = memory?.previous;
    const annotate = memoryFields(event.map, memory);
    for (let i = 0; i < bytes?.length; i += 8) {
      const row = Array.from(bytes.slice(i, i + 8));
      dump.append(
        (i ? "\n" : "") +
          (memory.start + i).toString(16).padStart(8, "0") +
          "  ",
      );
      for (const [j, byte] of row.entries()) {
        if (j) dump.append(" ");
        const hex = byte.toString(16).padStart(2, "0");
        const old =
          previousMemory?.bytes[memory.start + i + j - previousMemory.start];
        const cell = el("span");
        if (old === undefined || old === byte) cell.textContent = hex;
        else {
          const change = el("mark", hex);
          change.title = old.toString(16).padStart(2, "0") + " → " + hex;
          cell.append(change);
        }
        cell.dataset.byte = i + j;
        annotate(cell, memory.start + i + j);
        dump.append(cell);
      }
      dump.append(" ".repeat(2 + 3 * (8 - row.length)));
      for (const [j, byte] of row.entries()) {
        const cell = el(
          "span",
          byte >= 32 && byte < 127 ? String.fromCharCode(byte) : ".",
          "ascii",
        );
        cell.dataset.byte = i + j;
        dump.append(cell);
      }
    }
    const memoryView = $("debugMemory");
    if (memory && memoryStart !== memory.start) {
      if (memoryStart != null && !pendingMemory) {
        memoryHistory.push(memoryPosition());
        if (memoryHistory.length > 100) memoryHistory.shift();
        memoryFuture.length = 0;
      }
      memoryStart = memory.start;
      memoryAnchor = null;
      memoryCursor = 0;
    }
    memoryView.replaceChildren(
      bytes?.length ? dump : f ? "Enter a valid address and press Enter." : "",
    );
    if (memoryView.dataset.start !== String(memory?.start)) {
      memoryView.dataset.start = String(memory?.start);
      memoryView.scrollTop = memoryView.scrollLeft = 0;
    }
    const restore =
      memory && pendingMemory?.start === memory.start ? pendingMemory : null;
    if (restore) {
      memoryAnchor = restore.anchor;
      memoryCursor = restore.cursor;
      memoryWidth = restore.width;
      $("memoryOrder").value = restore.order;
      $("memoryInterpreter").open = restore.open;
      pendingMemory = null;
    }
    interpretMemory();
    if (restore) {
      memoryView.scrollLeft = restore.left;
      memoryView.scrollTop = restore.top;
    }
  }
  $("debug").onclick = toggleDebug;
  $("debug").disabled = !interactive;
  $("debugConsole").onclick = () => showDebugger(false);
  $("debugKill").onclick = () =>
    debugState?.trace?.only ? stopProgram() : sendSignal("SIGKILL");
  $("debugClear").onclick = clearBreakpoints;
  $("debugReplay").onclick = () =>
    playground.debugCommand("trace", { index: 0 });
  $("tracePosition").oninput = (e) =>
    playground.debugCommand("trace", { index: e.target.valueAsNumber });
  $("traceBack").onclick = () =>
    playground.debugCommand("trace", { index: debugState.trace.index - 1 });
  $("traceNext").onclick = () =>
    playground.debugCommand("trace", { index: debugState.trace.index + 1 });
  $("traceRuntime").onclick = () => playground.debugCommand("runtime");
  $("debugThreads").onchange = (e) =>
    playground.debugCommand("thread", { id: Number(e.target.value) });
  const memoryHistory = [],
    memoryFuture = [];
  let memoryStart,
    memoryAnchor = null,
    memoryCursor = 0,
    memoryWidth = 4,
    pendingMemory;
  function memoryPosition() {
    const view = $("debugMemory");
    return {
      start: memoryStart,
      anchor: memoryAnchor,
      cursor: memoryCursor,
      width: memoryWidth,
      order: $("memoryOrder").value,
      open: $("memoryInterpreter").open,
      top: view.scrollTop,
      left: view.scrollLeft,
    };
  }
  function openMemory(address) {
    debugView("debugBytes");
    playground.debugCommand("memory", { address });
  }
  function travelMemory(from, to) {
    if (!from.length || pendingMemory || !debugState?.memory) return;
    to.push(memoryPosition());
    pendingMemory = from.pop();
    openMemory(pendingMemory.start);
  }
  $("memoryBack").onclick = () => travelMemory(memoryHistory, memoryFuture);
  $("memoryForward").onclick = () => travelMemory(memoryFuture, memoryHistory);
  function memoryRange() {
    const start =
      memoryAnchor == null
        ? memoryCursor
        : Math.min(memoryAnchor, memoryCursor);
    const width =
      memoryAnchor == null
        ? memoryWidth
        : Math.abs(memoryCursor - memoryAnchor) + 1;
    return {
      start,
      width,
      size: Math.min(width, debugState.memory.bytes.length - start),
    };
  }
  function interpretMemory() {
    const memory = debugState?.memory;
    const panel = $("memoryInterpreter");
    panel.hidden = !memory;
    $("memoryBack").disabled = !memory || !memoryHistory.length;
    $("memoryForward").disabled = !memory || !memoryFuture.length;
    if (!memory) return;
    const { start, width, size } = memoryRange();
    const chooser = $("memoryWidth");
    chooser.options[0].textContent = width + " B selected";
    chooser.value = memoryAnchor == null ? String(memoryWidth) : "range";
    for (const node of $("debugMemory").querySelectorAll("[data-byte]")) {
      const offset = Number(node.dataset.byte);
      node.toggleAttribute(
        "data-selected",
        panel.open && offset >= start && offset < start + size,
      );
      node.classList.toggle("cursor", panel.open && offset === memoryCursor);
    }
    $("memorySelection").textContent =
      debugHex(memory.start + start) + " · " + size + " B";
    const values = $("memoryValues"),
      follow = $("memoryFollow");
    follow.disabled = true;
    follow.textContent = "Follow";
    follow.title = "Select a valid non-null 32-bit address";
    values.replaceChildren();
    const bytes = memory.bytes;
    const text = bufferText(bytes.subarray(start, start + size), size, false);
    if (size !== width || ![1, 2, 4, 8].includes(width)) {
      add("UTF-8", text);
      values.append(
        size !== width
          ? "Not enough bytes in this view. Read from the selection or choose a smaller width."
          : "Select 1, 2, 4 or 8 bytes for numbers. Right-click the selection to watch writes.",
      );
      return;
    }
    const data = new DataView(bytes.buffer, bytes.byteOffset + start, size);
    const little = $("memoryOrder").value === "little",
      bits = size * 8;
    const read = (kind) =>
      data["get" + (size === 8 && kind !== "Float" ? "Big" : "") + kind + bits](
        0,
        little,
      );
    const value = read("Uint");
    function add(label, text) {
      const field = el("span");
      if (label === "UTF-8") field.className = "bufferText";
      field.append(el("small", label), el("code", String(text)));
      values.append(field);
    }
    add("Hex", "0x" + value.toString(16).padStart(2 * size, "0"));
    add(
      "Binary",
      value.toString(2).padStart(bits, "0").match(/.{8}/g).join(" "),
    );
    add("u" + bits, value);
    add("i" + bits, read("Int"));
    if (size >= 4) add("f" + bits, read("Float"));
    add("UTF-8", text);
    if (size === 4 && value > 0 && value < memory.size) {
      follow.disabled = false;
      follow.title = "Read memory at " + debugHex(value);
      follow.textContent = "Follow " + debugHex(value);
      follow.onclick = () => openMemory(value);
    }
  }
  function selectByte(offset, extend = false) {
    const view = $("debugMemory");
    if (!extend) memoryAnchor = null;
    else memoryAnchor ??= memoryCursor;
    memoryCursor = Math.min(
      debugState.memory.bytes.length - 1,
      Math.max(0, offset),
    );
    $("memoryInterpreter").open = true;
    interpretMemory();
    view.focus({ preventScroll: true });
    view
      .querySelector(".cursor")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  $("memoryInterpreter").ontoggle = interpretMemory;
  $("memoryWidth").onchange = (e) => {
    memoryCursor = memoryRange().start;
    memoryAnchor = null;
    memoryWidth = Number(e.target.value);
    interpretMemory();
  };
  $("memoryOrder").onchange = interpretMemory;
  $("debugMemory").onclick = (e) => {
    const byte = e.target.closest("[data-byte]");
    if (byte) selectByte(Number(byte.dataset.byte), e.shiftKey);
  };
  $("debugMemory").onkeydown = (e) => {
    if (!debugState?.memory || e.ctrlKey || e.metaKey || e.altKey) return;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[
      e.key
    ];
    if (!delta) return;
    e.preventDefault();
    // Extend from the leading/trailing edge of the displayed value. Keep
    // a manual one-byte range distinct from the original decoding width.
    if (e.shiftKey && memoryAnchor == null) {
      const { start, size } = memoryRange();
      memoryAnchor = delta > 0 ? start : start + size - 1;
      memoryCursor = delta > 0 ? start + size - 1 : start;
    }
    selectByte(memoryCursor + delta, e.shiftKey);
  };
  $("debugMemory").oncontextmenu = (e) => {
    const cell = e.target.closest("[data-byte]");
    if (!cell || debugState?.writeTracking !== "memory") return;
    const index = Number(cell.dataset.byte);
    let { start, size, width } = memoryRange();
    if (
      !$("memoryInterpreter").open ||
      index < start ||
      index >= start + size
    ) {
      selectByte(index);
      ({ start, size, width } = memoryRange());
    }
    if (size !== width) {
      e.preventDefault();
      return notify(
        "Choose a smaller width or select the exact bytes to watch.",
      );
    }
    const address = debugState.memory.start + start;
    const existing = debugState.dataBreakpoints.find(
      (bp) =>
        bp.size === size &&
        (bp.address === address || bp.addresses?.includes(address)),
    );
    writeMenu(
      e,
      cell,
      { name: debugHex(address), address, size },
      existing,
      false,
    );
  };
  $("debugAddress").oninput = (e) => e.target.removeAttribute("aria-invalid");
  $("debugRead").onsubmit = (e) => {
    e.preventDefault();
    const input = $("debugAddress"),
      text = input.value.trim(),
      address = Number(text);
    if (
      !/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(text) ||
      !Number.isSafeInteger(address) ||
      address >= (debugState?.memorySize ?? 0)
    ) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
      input.select();
      return notify(
        "Enter a decimal or hexadecimal address within program memory.",
      );
    }
    input.removeAttribute("aria-invalid");
    playground.debugCommand("memory", { address });
  };
  function running(value) {
    busy = value;
    $("debug").disabled =
      language === "rs" || !interactive || (busy && !debugging);
    interrupted = false;
    signalControls(false);
    for (const id of [
      "fileActions",
      "catalog",
      "languages",
      "clearArgs",
      "check",
    ])
      $(id).disabled = value;
    programArgs.readOnly = value;
    waitingForInput = false;
    inputState(value && interactive);
    runButton.classList.toggle("busy", value);
    runButton.title = value
      ? shortcutTitle("Terminate worker", "stop")
      : shortcutTitle("Compile and run", "run");
    closeMenu();
    if (filePath && !binary) {
      editor.setOption("readOnly", value);
      if (touchEditor) updateTouchTools();
      updateDocumentState();
    }
  }
  function resumeAfterInput() {
    if (!waitingForInput) return;
    waitingForInput = false;
    status(output, "Running…", "busy");
  }
  $("inputForm").onsubmit = (event) => {
    event.preventDefault();
    const line = stdin.value + "\n";
    if (!compiler().writeStdin(line)) return;
    outputHistory.append("submitted", line);
    stdin.value = "";
    refreshInputLinks();
    stdin.focus();
    resumeAfterInput();
  };
  stdin.onkeydown = (event) => {
    if (
      event.key !== "Enter" ||
      event.isComposing ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    event.preventDefault();
    if (busy && interactive) $("inputForm").requestSubmit();
  };
  $("eof").onclick = () => {
    if (!compiler().closeStdin()) return;
    inputState(false);
    resumeAfterInput();
  };

  // Split arguments locally. No shell expansion, substitutions or redirects.
  function parseArgs(text) {
    const args = [];
    let word = "",
      quote = "",
      started = false;
    for (let i = 0; i < text.length; ++i) {
      const ch = text[i],
        next = text[i + 1];
      if (!quote && /\s/.test(ch)) {
        if (started) args.push(word);
        word = "";
        started = false;
        continue;
      }
      started = true;
      if (ch === quote) quote = "";
      else if (!quote && (ch === '"' || ch === "'")) quote = ch;
      else if (
        ch === "\\" &&
        quote !== "'" &&
        next &&
        (next === "\\" ||
          next === '"' ||
          (!quote && (next === "'" || /\s/.test(next))))
      )
        word += text[++i];
      else word += ch;
    }
    if (quote)
      throw new Error(
        quote === "'" ? "Close the single quote." : "Close the double quote.",
      );
    if (started) args.push(word);
    return args;
  }
  function refreshArgs(error = "") {
    programArgs.setAttribute("aria-invalid", String(!!error));
    $("argsError").textContent = error;
    $("argsError").hidden = !error;
  }
  programArgs.oninput = () => refreshArgs();
  $("clearArgs").onclick = () => {
    programArgs.value = "";
    refreshArgs();
    programArgs.focus();
  };

  async function run(withDebugger = false) {
    if (runButton.disabled) return;
    revealBookConsole();
    if (busy) return stopProgram();
    if (loadFailed) return preloadCompiler();
    if (bridge.editingLesson) lessonApp.markWorking();
    let args;
    try {
      args = parseArgs(programArgs.value);
    } catch (error) {
      showPanels(true);
      selectInput(programArgs);
      refreshArgs(error.message);
      programArgs.focus();
      return;
    }
    if (language !== "rs" && !playground.config) {
      const current = revision;
      if (!(await preloadCompiler()) || current !== revision) return;
    }
    // Let an identical in-flight debug build finish instead of killing its
    // compiler worker and starting the same work again. Stop still aborts it.
    const previousCheck =
      withDebugger === true &&
      checkTask?.debug &&
      !checkTask.cancelled &&
      checkTask.revision === revision
        ? checkTask.done
        : cancelCheck();
    saveFile();
    debugging = withDebugger === true;
    const fileVersion = fileStore.fileRevision();
    changedDuringRun = false;
    showPanels(true);
    let source = sourceDoc.getValue();
    const sample = examples[language][example];
    const originalExample = sourceDoc.isClean() || sample?.source === source;
    resetConsole();
    selectConsole(build);
    if (debugging) {
      debugSnapshot = source;
      debugState = null;
      memoryStart = pendingMemory = undefined;
      memoryHistory.length = memoryFuture.length = 0;
      $("memoryInterpreter").open = false;
      editor.setOption("gutters", [
        "debugRunGutter",
        ...editor.getOption("gutters"),
      ]);
      collapsedScopes.clear();
      arrayViews.clear();
      variableView = null;
      debugView("debugVariables");
      renderDebugger({ threads: [], breakpoints: [], reason: "start" });
    }
    running(true);
    status(build, "Starting compiler…", "busy");
    let report = "",
      started = false,
      markEnd = false;
    function onCompilerEvent(event) {
      if (event.type === "debugger") {
        renderDebugger(event);
      } else if (event.type === "stage") {
        if (event.name === "Replaying comptime") {
          showBuildReport(report, "Succeeded", false, event);
          selectConsole(output);
          showDebugger(true);
        } else if (event.name === "Running") {
          signalControls(true);
          showBuildReport(report, "Succeeded", false, event);
          status(output, "Running…", "busy");
          // A memory retry can emit Running again. Switch only on the first handoff.
          if (!started) {
            selectConsole(output);
            if (debugging) showDebugger(true);
          }
          started = true;
        } else {
          if (executing) {
            signalControls(false);
            stopClock?.();
            status(output, "Ready");
          }
          if (event.name === "Compiling")
            showMetrics({ compileMs: 0 }, "Compile");
          status(
            build,
            event.name === "Loading compiler"
              ? "Preparing libraries…"
              : event.name + "…",
            "busy",
          );
        }
      } else if (event.type === "stdin") {
        waitingForInput = true;
        status(output, "Waiting for input", "busy");
        selectInput(stdin);
        if (!document.querySelector("dialog[open]")) stdin.focus();
      } else if (event.type === "output" || event.type === "warning") {
        // Sanitizer warnings share the program stream, including its write order.
        if (executing || event.runtime)
          outputHistory.append(
            event.type === "warning" ? "warning" : event.stream,
            event.text,
          );
        else report += event.text;
      }
    }
    try {
      if (previousCheck) await previousCheck;
      if (!debugging && !interrupted && !changedDuringRun) {
        const edits = await formattingEdits(source);
        // The editor stays writable. A newer draft must never be replaced by
        // edits computed for the snapshot that started this run.
        if (!interrupted && !changedDuringRun && edits.length) {
          applyFormatting(edits, true);
          source = sourceDoc.getValue();
        }
      }
      if (interrupted) throw new Error("Stopped");
      if (!changedDuringRun) beginBuildReport();
      const result = await compiler().run({
        ...buildOptions(),
        source,
        args,
        debug: debugging && { breakpoints: breakpointLines() },
        interactive,
        captureOutput: false,
        onEvent: onCompilerEvent,
      });
      if (result.traceOnly) {
        status(output, "Trace complete", "ok");
        outputHistory.append(
          "stdout",
          "Comptime trace complete. No runtime entry point.",
        );
        return;
      }
      if (result.phase !== "run") {
        showBuildReport(
          report,
          result.phase === "compile" ? "Build failed" : "Load failed",
          true,
          result,
        );
        return;
      }
      const label = "Exit " + result.code;
      status(output, label, result.code === 0 ? "ok" : "bad");
      showMetrics(result);
      if (
        !result.threads &&
        result.code !== 0 &&
        sample?.threads &&
        originalExample
      ) {
        const tip =
          "Thread creation is unavailable in single-threaded mode. Run python serve.py locally or check your COOP and COEP headers.";
        outputHistory.append(
          "failure",
          (outputHistory.empty ? "" : "\n") + tip + "\n",
        );
      } else if (outputHistory.empty) {
        outputHistory.append(
          result.code === 0 ? "stdout" : "failure",
          result.code === 0 ? "Program finished without output." : label,
        );
      } else markEnd = true;
    } catch (error) {
      const cause = error.message.match(
        /^(?:Killed|Terminated) by (SIG[A-Z0-9]+)/,
      );
      const label =
        cause?.[1] || (error.message === "Stopped" ? "Stopped" : "Error");
      if (!executing && !debugState?.trace?.only) {
        showBuildReport(
          report + (report ? "\n" : "") + error.message,
          label,
          true,
          {},
        );
        return;
      }
      status(output, label, "bad");
      let message = error.message;
      if (debugging && message.includes("wasm_bindgen_")) {
        console.error(error);
        message =
          "The debugger failed in this browser. You can still use Run without breakpoints.";
      }
      outputHistory.append(
        "failure",
        (outputHistory.empty ? "" : "\n") + message,
      );
    } finally {
      if (!outputHistory.empty) outputHistory.finish(markEnd);
      stopClock?.();
      if (debugging) {
        clearDebugLine();
        clearCompiledMarks();
        const tabs = activeDirectory.debugLibraries;
        for (const [path, tab] of tabs)
          if (!debugMarks.has(tab.doc)) tabs.delete(path);
        debugging = false;
        debugState = null;
        debugSnapshot = null;
        debugStale = false;
        debugRunLines = null;
        pins.clear();
        hideRunHere();
        hideHover();
        editor.setOption(
          "gutters",
          editor.getOption("gutters").filter((g) => g !== "debugRunGutter"),
        );
        allocationMap.update({ reason: "start" });
        showDebugger(false);
      }
      running(false);
      if (started) {
        if (args.length || stackedIO.matches) selectInput(programArgs);
        refreshFiles();
        if (fileStore.fileRevision() !== fileVersion) filesChanged();
      }
      if (restartEdited) {
        restartEdited = false;
        run(true);
      } else if (changedDuringRun) scheduleCheck();
    }
  }

  for (const menu of Object.values(standards))
    menu.onchange = () => {
      scheduleInlays(true);
      editor.closeHint();
      hideHover();
      hideSignature();
      ++docRequest;
      if (library) openFile("");
      else showTabs();
      jumps.length = futureJumps.length = 0;
      cancelCheck();
      resetConsole();
      updateStatusBar();
      scheduleCheck();
    };
  // The manual archive is compressed in the offline compiler. Load the credits
  // once, and only create a license's page picker when that row is opened.
  const manualRows = new Map();
  function manualNotice({ id, text, pages }, version) {
    const details = el("details"),
      summary = el("summary"),
      title = el("span", "Linux man-pages ");
    for (const [name] of pages) manualRows.set(name, details);
    title.append(
      el(
        "small",
        version +
          " · " +
          pages.length +
          (pages.length === 1 ? " page" : " pages"),
      ),
    );
    summary.append(title, el("code", id.replaceAll("_", " ")));
    details.append(summary);
    details.ontoggle = () => {
      if (!details.open || details.childElementCount > 1) return;
      const label = el("label", "Manual page"),
        select = el("select"),
        notice = el("pre");
      notice.tabIndex = 0;
      pages.sort(([a], [b]) => a.localeCompare(b));
      for (const [name] of pages)
        select.add(
          new Option(name, name, false, library?.page?.canonical === name),
        );
      select.onchange = () => {
        const [, credit] = pages[select.selectedIndex];
        notice.textContent = [
          credit || "This page’s source does not specify a license.",
          text,
        ]
          .filter(Boolean)
          .join("\n\n");
        notice.scrollTop = 0;
      };
      select.onchange();
      label.append(select);
      details.append(label, notice);
    };
    return details;
  }
  function markCurrentManual() {
    $("currentManual")?.remove();
    const page = library?.page,
      row = manualRows.get(page?.canonical);
    if (!row) return;
    const label = el(
      "span",
      page.key === page.canonical
        ? page.key
        : page.key + " → " + page.canonical,
    );
    label.id = "currentManual";
    row.querySelector("summary span").append(label);
    const select = row.querySelector("select");
    if (select) {
      select.value = page.canonical;
      select.onchange();
    }
  }
  async function loadManualNotices() {
    const list = $("manualNotices");
    if (list.childElementCount) return markCurrentManual();
    list.replaceChildren(el("p", "Loading manual notices…"));
    try {
      const { version, url, groups } = await playground.reference({
        language: "c",
        collection: "man",
        notices: true,
      });
      const link = el("a", "Linux man-pages " + version + " source archive");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const source = el("p");
      source.append(link);
      groups.sort((a, b) => a.id.localeCompare(b.id));
      list.replaceChildren(
        source,
        ...groups.map((group) => manualNotice(group, version)),
      );
      markCurrentManual();
    } catch (error) {
      list.textContent = "Cannot load manual notices. " + error.message;
    }
  }
  $("showNotices").onclick = () => {
    $("thirdParty").focus({ preventScroll: true });
    $("thirdParty").scrollIntoView({ block: "start" });
  };
  $("info").onclick = () => {
    $("about").showModal();
    loadManualNotices();
  };
  $("clear").onclick = () => clearConsole(activeConsole);
  $("clearInput").onclick = () => {
    stdin.value = "";
    refreshInputLinks();
    stdin.focus();
  };
  // The toolbar searches literal text in the active document. Vim's / and
  // :substitute continue to use Vim's own search state and patterns.
  const findPanel = $("findPanel"),
    findText = $("findText"),
    replaceText = $("replaceText");
  let matches = [],
    searchOverlay = null;
  function refreshFind() {
    if (findPanel.hidden) return;
    updateMapMarks();
    const query = findText.value;
    // Use one literal matcher for selections and highlights. Regex matching
    // preserves source offsets even when lowercasing would change the length.
    const literal =
      editor.state.playgroundFoldCase && query
        ? new RegExp(query.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&"), "gi")
        : null;
    function next(text, pos) {
      if (!literal) return text.indexOf(query, pos);
      literal.lastIndex = pos;
      return literal.exec(text)?.index ?? -1;
    }
    matches = [];
    if (query) {
      let line = editor.firstLine();
      editor.eachLine(({ text }) => {
        for (
          let ch = next(text, 0);
          ch >= 0;
          ch = next(text, ch + query.length)
        ) {
          matches.push({
            anchor: CM.Pos(line, ch),
            head: CM.Pos(line, ch + query.length),
          });
        }
        line++;
      });
    }
    if (query !== (searchOverlay?.query ?? "")) {
      if (searchOverlay) editor.removeOverlay(searchOverlay);
      searchOverlay = query
        ? {
            query,
            token(stream) {
              const start = next(stream.string, stream.pos);
              if (start < 0) stream.skipToEnd();
              else if (start > stream.pos) stream.pos = start;
              else {
                stream.pos += query.length;
                return "searching";
              }
            },
          }
        : null;
      if (searchOverlay) editor.addOverlay(searchOverlay);
    }
    const count = matches.length;
    library?.web?.search(matches);
    $("findCount").textContent = !query
      ? ""
      : count
        ? count + (count === 1 ? " match" : " matches")
        : "No matches";
    $("findOne").disabled = !count;
    replaceText.disabled = !!editor.getOption("readOnly");
    $("replaceOne").disabled = $("replaceAll").disabled =
      !count || replaceText.disabled;
  }
  function openFind() {
    if (findPanel.hidden) {
      const selection = editor.getSelection();
      if (
        selection &&
        !selection.includes("\n") &&
        editor.listSelections().length === 1
      )
        findText.value = selection;
      normalMode();
      editor.closeHint();
      hideHover();
      hideSignature();
      findPanel.hidden = false;
      editor.refresh();
      refreshFind();
    }
    findText.focus();
    findText.select();
  }
  function closeFind(focus = true) {
    if (findPanel.hidden) return;
    findPanel.hidden = true;
    library?.web?.search([]);
    if (searchOverlay) editor.removeOverlay(searchOverlay);
    searchOverlay = null;
    matches = [];
    editor.refresh();
    if (focus) editor.focus();
  }
  function matchIndex(backwards) {
    const pos = editor.getCursor(backwards ? "from" : "to");
    if (backwards) {
      for (let i = matches.length - 1; i >= 0; i--)
        if (CM.cmpPos(matches[i].head, pos) <= 0) return i;
      return matches.length - 1;
    }
    const next = matches.findIndex((m) => CM.cmpPos(m.anchor, pos) >= 0);
    return next < 0 ? 0 : next;
  }
  function findOne(backwards = false) {
    if (!matches.length) return;
    const index = matchIndex(backwards);
    const { anchor, head } = matches[index];
    editor.setSelection(anchor, head);
    library?.web?.selection();
    editor.scrollIntoView({ from: anchor, to: head }, 30);
    $("findCount").textContent = index + 1 + " / " + matches.length;
  }
  function replaceMatches(all) {
    if (!matches.length || editor.getOption("readOnly")) return;
    const from = editor.getCursor("from"),
      to = editor.getCursor("to");
    const current = matches.find(
      (m) => !CM.cmpPos(m.anchor, from) && !CM.cmpPos(m.head, to),
    );
    const targets = all ? matches : [current || matches[matchIndex(false)]];
    const value = replaceText.value;
    // Work backwards so earlier offsets stay valid. One operation gives a single undo.
    editor.operation(() => {
      editor.setCursor(targets[0].anchor);
      for (let i = targets.length - 1; i >= 0; i--) {
        const { anchor, head } = targets[i];
        editor.replaceRange(value, anchor, head, "replace");
      }
      const start = targets[0].anchor;
      editor.setCursor(CM.Pos(start.line, start.ch + value.length));
    });
    // A disabled Replace button loses focus after the last match disappears.
    if (all || !matches.length) editor.focus();
    else findOne();
  }
  function toggleFind() {
    if (findPanel.hidden) openFind();
    else closeFind();
  }
  $("find").onclick = toggleFind;
  $("closeFind").onclick = () => closeFind();
  $("findOne").onclick = () => findOne();
  $("replaceOne").onclick = () => replaceMatches(false);
  $("replaceAll").onclick = () => replaceMatches(true);
  findText.oninput = refreshFind;
  findPanel.onkeydown = (e) => {
    if (e.isComposing || (e.target !== findText && e.target !== replaceText))
      return;
    if (
      e.key === "Tab" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !replaceText.disabled
    ) {
      e.preventDefault();
      const next = e.target === findText ? replaceText : findText;
      next.focus();
      next.select();
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (e.target === findText) findOne(e.shiftKey);
    else replaceMatches(false);
  };
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || findPanel.hidden || event.isComposing)
        return;
      if (
        !findPanel.contains(event.target) &&
        !wrapper.contains(event.target) &&
        event.target !== $("copy")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    },
    true,
  );
  editor.on("changes", refreshFind);
  editor.on("optionChange", (cm, key) => {
    if (key === "readOnly") refreshFind();
  });
  editor.on("swapDoc", () => closeFind(false));

  // Keep the code, transient highlights and draggable viewport on separate layers.
  // Scrolling moves only the viewport, even in a large standard-library header.
  function setupCodeMap() {
    const map = $("codeMap"),
      thumb = $("mapThumb");
    const [code, marks] = map.querySelectorAll("canvas");
    const colors = new Map();
    let frame,
      repaint = true,
      remark = true,
      drag;
    const request = () => {
      frame ??= requestAnimationFrame(render);
    };
    function refresh() {
      repaint = remark = true;
      request();
    }
    function highlight() {
      remark = true;
      request();
    }
    function context(canvas) {
      const w = map.clientWidth,
        h = map.clientHeight,
        ratio = window.devicePixelRatio || 1;
      const width = Math.round(w * ratio),
        height = Math.round(h * ratio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return ctx;
    }
    function drawCode(scale) {
      const ctx = context(code),
        w = map.clientWidth;
      const pitch = editor.defaultTextHeight() * scale;
      const step = Math.max(pitch, map.clientHeight / code.height);
      // Scale to the visible text area, independent of long lines and horizontal scrolling.
      const pre = wrapper.querySelector("pre.CodeMirror-line");
      const inset = pre ? parseFloat(getComputedStyle(pre).paddingLeft) : 0;
      const textWidth =
        editor.getScrollInfo().clientWidth -
        editor.getGutterElement().offsetWidth -
        inset;
      const columns = Math.max(1, textWidth / editor.defaultCharWidth());
      const limit = Math.ceil(columns),
        unit = (w - 12) / columns;
      const stroke = Math.min(3, Math.max(0.65, step * 0.7));
      const start = editor.heightAtLine(editor.firstLine(), "local") * scale;
      const end = editor.heightAtLine(editor.lastLine() + 1, "local") * scale;
      function color(style) {
        if (!colors.has(style)) {
          const probe = document.createElement("span");
          probe.className = style ? "cm-" + style.split(" ")[0] : "";
          map.append(probe);
          colors.set(style, getComputedStyle(probe).color);
          probe.remove();
        }
        return colors.get(style);
      }
      // Sample at most one line per physical pixel. Limit work on long lines
      // and use the editor's tokenizer without disturbing its highlighting state.
      const mode = editor.getMode(),
        tab = editor.getOption("tabSize");
      let state,
        previous = -2;
      ctx.globalAlpha = 0.8;
      for (let y = start; y + pitch / 2 < end; y += step) {
        const line = editor.lineAtHeight((y + pitch / 2) / scale, "local");
        if (line > editor.lastLine()) break;
        if (line === previous) continue;
        if (line !== previous + 1) state = CM.startState(mode);
        previous = line;
        const stream = new CM.StringStream(
          editor.getLine(line).slice(0, limit),
          tab,
        );
        let column = 0;
        while (!stream.eol() && column < columns) {
          stream.start = stream.pos;
          const style = mode.token(stream, state);
          if (stream.pos === stream.start) stream.next();
          const token = stream.current(),
            from = column;
          column = CM.countColumn(token, token.length, tab, 0, column);
          if (!token.trim()) continue;
          ctx.fillStyle = color(style);
          const width = Math.min(
            (columns - from) * unit,
            Math.max(0.65, (column - from) * unit - 0.25),
          );
          ctx.fillRect(3 + from * unit, y + (step - stroke) / 2, width, stroke);
        }
      }
    }
    function drawMarks(scale) {
      const ctx = context(marks),
        w = map.clientWidth,
        style = getComputedStyle(map);
      const y = (line) => editor.heightAtLine(line, "local") * scale;
      ctx.fillStyle = style.getPropertyValue("--muted");
      ctx.globalAlpha = 0.35;
      for (const { anchor, head } of editor.listSelections()) {
        if (CM.cmpPos(anchor, head) === 0) continue;
        const top = y(Math.min(anchor.line, head.line)),
          bottom = y(Math.max(anchor.line, head.line) + 1);
        ctx.fillRect(0, top, w, Math.max(2, bottom - top));
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = style.getPropertyValue("--soft");
      ctx.fillRect(0, Math.round(y(editor.getCursor().line)), w, 1);
      ctx.fillStyle = style.getPropertyValue("--gold");
      let last;
      for (const { anchor } of matches) {
        if (last !== anchor.line)
          ctx.fillRect(0, Math.round(y(anchor.line)), w, 2);
        last = anchor.line;
      }
      if (!diagnostics.length) return;
      // Multiple lines can share one pixel. Keep errors in front of warnings.
      const rows = new Map(),
        halfLine = (editor.defaultTextHeight() * scale) / 2;
      for (const d of diagnostics) {
        if (d.doc !== editor.getDoc()) continue;
        const line = editor.getLineNumber(d.handle);
        if (line == null) continue;
        const row = Math.round(y(line) + halfLine);
        if (!rows.has(row) || d.style === "errorLine") rows.set(row, d.style);
      }
      const positions = [...rows.keys()].sort((a, b) => a - b);
      const left = w - Math.min(22, Math.round(w * 0.45)),
        h = map.clientHeight;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#191b21";
      for (const kind of ["warningLine", "errorLine"]) {
        for (let i = 0; i < positions.length; i++) {
          const row = positions[i];
          if (rows.get(row) !== kind) continue;
          // Use stripes where adjacent flags would cover each other's symbols.
          const crowded =
            (i > 0 && row - positions[i - 1] < 14) ||
            (i + 1 < positions.length && positions[i + 1] - row < 14);
          ctx.fillStyle = kind === "errorLine" ? "#ff657b" : "#ffda38";
          drawFlag(ctx, left, w, h, row, crowded);
        }
      }
    }
    function drawFlag(ctx, left, w, h, row, crowded) {
      const half = crowded ? 2 : 6;
      // Keep the tip on the source line even at the ends of the track.
      const mid = Math.max(half + 1, Math.min(h - half - 1, row));
      ctx.beginPath();
      ctx.moveTo(left, row);
      ctx.lineTo(left + half, mid - half);
      ctx.lineTo(w + 1, mid - half);
      ctx.lineTo(w + 1, mid + half);
      ctx.lineTo(left + half, mid + half);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      if (crowded) return;
      const x = Math.round((left + half + w) / 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillRect(x - 1, mid - 4, 2, 5);
      ctx.fillRect(x - 1, mid + 2, 2, 2);
    }
    function geometry() {
      const { top, height, clientHeight } = editor.getScrollInfo();
      const track = map.clientHeight,
        range = height - clientHeight;
      const size = Math.min(
        track,
        Math.max(18, (track * clientHeight) / height),
      );
      const travel = track - size;
      return {
        top,
        range,
        size,
        travel,
        clientHeight,
        scale: track / height,
        offset: range > 0 ? (travel * top) / range : 0,
      };
    }
    function render() {
      frame = null;
      const { height, clientHeight } = editor.getScrollInfo();
      const hidden = !!library?.web || height <= clientHeight + 1;
      if (hidden !== map.hidden) {
        map.hidden = hidden;
        editor.refresh();
      }
      if (map.hidden || !map.clientHeight || !map.clientWidth) return;
      const { top, range, size, offset, scale } = geometry();
      thumb.style.height = size + "px";
      thumb.style.transform = "translateY(" + offset + "px)";
      map.setAttribute("aria-valuenow", Math.round((top * 100) / range));
      if (repaint) drawCode(scale);
      if (remark) drawMarks(scale);
      repaint = remark = false;
    }
    map.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      const { top, offset, size, range, travel, clientHeight, scale } =
        geometry();
      const y = e.clientY - map.getBoundingClientRect().top;
      const within = y - offset,
        inside = within >= 0 && within <= size;
      const edge = inside && (within <= size / 4 || within >= (3 * size) / 4);
      const centered = Math.max(
        0,
        Math.min(range, y / scale - clientHeight / 2),
      );
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        start: e.timeStamp,
        top: inside ? top : centered,
        ratio: range / Math.max(1, travel),
        jump: edge ? centered : null,
      };
      map.setPointerCapture(e.pointerId);
      map.classList.add("dragging");
      if (!inside) editor.scrollTo(null, centered);
    };
    // Wait for release at the thumb's ends so a hold or drag keeps its original grip.
    function edgeClick(e) {
      return (
        drag.jump !== null &&
        e.timeStamp - drag.start < 400 &&
        Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4
      );
    }
    map.onpointermove = (e) => {
      if (drag?.id !== e.pointerId || edgeClick(e)) return;
      drag.jump = null;
      editor.scrollTo(null, drag.top + (e.clientY - drag.y) * drag.ratio);
    };
    map.onpointerup = (e) => {
      if (drag?.id === e.pointerId && edgeClick(e))
        editor.scrollTo(null, drag.jump);
    };
    map.onlostpointercapture = (e) => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      map.classList.remove("dragging");
    };
    map.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey) return;
        e.preventDefault();
        const { top, clientHeight } = editor.getScrollInfo();
        const unit =
          e.deltaMode === 1
            ? editor.defaultTextHeight()
            : e.deltaMode === 2
              ? clientHeight
              : 1;
        editor.scrollTo(null, top + e.deltaY * unit);
      },
      { passive: false },
    );
    map.onkeydown = (e) => {
      const { top, height, clientHeight } = editor.getScrollInfo(),
        line = editor.defaultTextHeight();
      const keys = {
        ArrowUp: top - line,
        ArrowDown: top + line,
        PageUp: top - clientHeight,
        PageDown: top + clientHeight,
        Home: 0,
        End: height,
      };
      if (!Object.hasOwn(keys, e.key)) return;
      e.preventDefault();
      editor.scrollTo(null, keys[e.key]);
    };
    for (const event of ["changes", "swapDoc", "refresh", "fold", "unfold"])
      editor.on(event, refresh);
    editor.on("cursorActivity", highlight);
    editor.on("scroll", request);
    $("theme").addEventListener("click", () => {
      colors.clear();
      refresh();
    });
    refresh();
    return highlight;
  }
  const updateMapMarks = setupCodeMap();
  // Route the built-in CodeMirror search shortcuts to the same panel.
  CM.commands.find = toggleFind;
  CM.commands.findNext = () => (findPanel.hidden ? openFind() : findOne());
  CM.commands.findPrev = () => (findPanel.hidden ? openFind() : findOne(true));
  CM.commands.replace = CM.commands.replaceAll = () => {
    openFind();
    if (!replaceText.disabled) replaceText.focus();
  };
  async function copyText(text, log) {
    try {
      await navigator.clipboard.writeText(text);
      notify("Copied to clipboard");
    } catch {
      if (log) {
        log.focus({ preventScroll: true });
        getSelection().selectAllChildren(log);
      } else {
        editor.focus();
        editor.execCommand("selectAll");
      }
      notify("Press Ctrl+C to copy");
    }
  }
  $("copy").onclick = () => copyText(editor.getValue());
  $("copyOutput").onclick = () =>
    copyText(
      activeConsole === output ? outputHistory.text() : build.log.textContent,
      activeConsole.log,
    );
  // The clipboard permission fallback selects the whole panel. Its DOM
  // contains only the viewport, so supply the retained text on Ctrl+C.
  output.log.addEventListener("copy", (event) => {
    const selection = getSelection();
    if (!event.clipboardData || !selection.rangeCount || selection.isCollapsed)
      return;
    const range = selection.getRangeAt(0);
    if (
      range.startContainer !== output.log ||
      range.endContainer !== output.log
    )
      return;
    event.clipboardData.setData("text/plain", outputHistory.text());
    event.preventDefault();
  });
  runButton.onclick = () => run();
  stdin.oninput = () => {
    playground.noteActivity();
    refreshInputLinks();
  };
  $("toggle").onclick = () =>
    workspace.classList.toggle(mobile.matches ? "open" : "closed");
  $("shade").onclick = () => workspace.classList.remove("open");
  let autoHidden = false;
  function showPanels(visible, temporary = false) {
    restoreShortConsole = restoreDebugConsole = false;
    autoHidden = temporary && !visible;
    const previous = visible ? $("showIO") : $("hideIO");
    const moveFocus = document.activeElement === previous;
    workspace.classList.toggle("panelsHidden", !visible);
    $("togglePanels").setAttribute("aria-expanded", visible);
    if (moveFocus)
      $(visible ? "hideIO" : "showIO").focus({ preventScroll: true });
  }
  function togglePanels() {
    showPanels(workspace.classList.contains("panelsHidden"));
  }
  $("togglePanels").onclick = togglePanels;
  $("hideIO").onclick = () => showPanels(false);
  $("showIO").onclick = () => showPanels(true);
  function splitter(id, variable, area, horizontal, reverse = false) {
    const grip = $(id),
      axis = horizontal ? "clientX" : "clientY";
    function resize(value) {
      const rect = area.getBoundingClientRect();
      const length = horizontal ? rect.width : rect.height;
      const min =
        id === "debugSplit"
          ? 345
          : id === "sidebarSplit"
            ? 190
            : id === "ioSplit"
              ? 264
              : 110;
      const max =
        id === "debugSplit"
          ? length - 560
          : id === "sidebarSplit"
            ? Math.min(450, length - 550)
            : length - (horizontal ? 275 : 175);
      workspace.style.setProperty(
        variable,
        Math.max(min, Math.min(max, value)) + "px",
      );
    }
    function size() {
      const rect = area.getBoundingClientRect(),
        handle = grip.getBoundingClientRect();
      const offset = horizontal
        ? handle.left - rect.left
        : handle.top - rect.top;
      return reverse
        ? (horizontal ? rect.width : rect.height) - offset
        : offset;
    }
    grip.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.classList.add("dragging");
      const start = e[axis],
        initial = size();
      grip.onpointermove = (event) =>
        resize(initial + (event[axis] - start) * (reverse ? -1 : 1));
    };
    grip.onlostpointercapture = () => {
      grip.classList.remove("dragging");
      grip.onpointermove = null;
    };
    grip.ondblclick = () => workspace.style.removeProperty(variable);
    grip.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key))
        return;
      e.preventDefault();
      resize(
        size() +
          ((e.key === "ArrowLeft" || e.key === "ArrowUp") !== reverse
            ? -20
            : 20),
      );
    };
  }
  splitter("sidebarSplit", "--side", workspace, true);
  splitter("filesSplit", "--files", $("sidebar"), false);
  splitter("editorSplit", "--bottom", $("work"), false, true);
  splitter("debugSplit", "--debug-width", $("work"), true, true);
  splitter("ioSplit", "--stdin", $("io"), true, true);
  document.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      document.querySelector("dialog[open]")
    )
      return;
    if (e.key === "Escape") {
      if (vimEnabled && wrapper.contains(e.target)) return;
      if (!$("menu").hidden) {
        $("menu").anchor.focus();
        closeMenu();
      } else if (workspace.classList.contains("open"))
        workspace.classList.remove("open");
      else if ($("work").classList.contains("debugFull")) {
        consume(e);
        toggleDebugSize();
      } else if (!editor.state.completionActive) showPanels(true);
    }
  });
  inputState(false);
  restoreEditorSettings();

  if (stackedIO.matches) selectInput(programArgs);

  const { openManual } = attachManual({
    CM,
    editor,
    get language() {
      return language;
    },
    lookupReference: manual,
    wrapper,
    docTabs,
    activateDoc,
    closeDoc,
    hideHover,
    hideSignature,
    notify,
    get library() {
      return library;
    },
    beginNavigation() {
      const ticket = ++navigationId;
      return () => ticket === navigationId;
    },
  });
  // The pinned source and runtime files have separate autosave queues.
  function saveCurrentFile() {
    if (editor.getOption("readOnly")) return notify("This file is read only.");
    if (!lessonApp) return notify("The workspace is still loading.");

    if (filePath) saveFile();
    else lessonApp.saveDraft();

    const scope = bridge.editingLesson ? "workspace" : "temporary example";
    editor.openNotification(
      el(
        "span",
        `"${filePath || mainName()}" written to ${scope}`,
        "cm-vim-message",
      ),
      { bottom: true, duration: 1600 },
    );
  }

  const scratch = new Map();
  let currentExercise, activeDirectory;

  function snapshotFiles() {
    if (!activeDirectory) return;
    activeDirectory.files = files;
    if (activeDirectory.id) workspaces.saveFiles(activeDirectory.id, files);
  }

  function switchDirectory(lang, name) {
    const sample = !!name;
    const buffer = lang + "/" + name;
    if (sample && !scratch.has(buffer))
      scratch.set(buffer, {
        name,
        files: [],
        stdin: "",
        args: "",
        doc: new CM.Doc(samples[lang][name], modes[lang]),
      });
    const next = sample ? scratch.get(buffer) : currentExercise;
    if (activeDirectory === next && language === lang) return;
    if (activeDirectory === currentExercise && standards[language]) {
      currentExercise.standards[language] = standards[language].value;
    }
    if (!sample && currentExercise.standards[lang] && standards[lang])
      standards[lang].value = currentExercise.standards[lang];
    closeMenu();
    if ($("prompt").open) $("prompt").close();
    activeDirectory = next;
    // Debug marks belong to the current exercise or scratch example.
    activeDirectory.libraries ??= new Map();
    if (!activeDirectory.libraries.has(lang))
      activeDirectory.libraries.set(lang, new Map());
    activeDirectory.debugLibraries = activeDirectory.libraries.get(lang);
    files = next.files;
    filePath = previewPath = "";
    previousFile = library = null;
    fileDocs = new Map();
    expanded.clear();
    // Each exercise owns one synced directory. Load it into the selected
    // compiler tree on every switch, without writing a new sync revision.
    fileStore =
      lang === "rs"
        ? rustFiles
        : {
            getFiles: () => playground.getFiles(lang),
            setFiles: (entries) => playground.setFiles(entries, lang),
            clearFiles: () => playground.clearFiles(lang),
            fileRevision: () => playground.fileRevision(lang),
          };
    fileStore.setFiles(files);
  }

  const bridge = {
    workspace,
    editor,
    openManual,
    openBook(key) {
      const id = "pdf:" + key;
      let tab = docTabs.get(id);
      if (!tab) {
        tab = { id, book: key, path: key + ".pdf", doc: new CM.Doc("", null) };
        docTabs.set(id, tab);
      }
      activateDoc(tab);
    },
    closeBook(key) {
      const tab = docTabs.get("pdf:" + key);
      if (tab) closeDoc(tab);
    },
    stdin,
    programArgs,
    notify,
    workspaces,
    get busy() {
      return busy;
    },
    get lang() {
      return language;
    },
    get editingLesson() {
      return !!currentExercise && activeDirectory === currentExercise;
    },
    get showingMain() {
      return editor.getDoc() === sourceDoc;
    },
    get editingMain() {
      return this.editingLesson && this.showingMain;
    },
    get exampleName() {
      return activeDirectory?.name;
    },
    get source() {
      return sourceDoc.getValue();
    },
    setInput(args, input) {
      programArgs.value = args;
      stdin.value = input;
      refreshArgs();
      refreshInputLinks();
    },
    flushFiles: saveFile,
    goToFile,
    bufferPaths,
    copyFiles() {
      saveFile();
      return structuredClone(files);
    },
    replaceSource(source) {
      goToFile("");
      sourceDoc.replaceRange(
        source,
        { line: 0, ch: 0 },
        { line: sourceDoc.lastLine(), ch: Infinity },
      );
      sourceDoc.setCursor({ line: 0, ch: 0 });
      lessonApp.saveDraft();
    },
    activate(id, lang, buffers, tree) {
      cancelCheck();
      saveFile();
      language = example = null;
      mains.clear();
      currentExercise = { id, files: tree, standards: {} };
      for (const [l, source] of Object.entries(starters)) {
        const draft = buffers[l];
        const doc = new CM.Doc(draft?.source ?? source, modes[l]);
        if (draft?.source == null)
          doc.setCursor({ line: l === "rs" ? 1 : 3, ch: 4 });
        mains.set(l, {
          doc,
          stdin: draft?.input || "",
          args: draft?.args || "",
        });
        if (standards[l]) {
          standards[l].value = draft?.standard || (l === "c" ? "c17" : "c++20");
        }
      }
      select(lang);
    },
    returnToExercise() {
      select(language);
    },
    standard() {
      return standards[language]?.value;
    },
    showTests() {
      revealBookConsole();
      showPanels(true);
      lessonApp.testRequest++;
      selectConsole(tests);
    },
    showIO: showPanels,
    refresh() {
      requestAnimationFrame(() => editor.refresh());
    },
  };

  return bridge;
}
