/**
 * The log of the work in a studio: its sessions, the models opened and
 * saved, the edits, the verifications and their results, and the messages
 * shown, each with its time. The log is kept in the storage of the browser
 * and nowhere else: it leaves the browser only when the user saves it into
 * a file (save), and clear deletes it.
 *
 * The entries are [time, kind, text]. The text of the log has one line for
 * each, with its date and time and the time since the start of its
 * session.
 *
 * @author Roberto Metere
 * @license MIT
 */
class StudioLog {
  /**
   * The most entries kept: the oldest go first.
   *
   * @type {number}
   */
  static LIMIT = 5000;

  /**
   * Milliseconds before new entries are written into the storage.
   *
   * @type {number}
   */
  static DELAY = 500;

  /**
   * The entries not yet written into the storage.
   *
   * @type {Array<Array>}
   */
  static pending: any[] = [];

  /**
   * The entries, when the storage of the browser refuses them.
   *
   * @type {Array<Array>|null}
   */
  static memory: any[] | null = null;

  /**
   * The timer of the next write.
   *
   * @type {*}
   */
  static timer: any = null;

  /**
   * Opens a session of the log, which also logs the errors of the page.
   *
   * @param {string} version The version of the application.
   */
  static start(version: string) {
    StudioLog.add("session", I18n.t("{app} {version}, in {language}", { app: StudioCore.app.name, version: version, language: I18n.nameOf(I18n.language()) }));
    if (typeof window !== "undefined") {
      window.addEventListener("error", event => StudioLog.add("error", event.message));
      window.addEventListener("unhandledrejection", event => StudioLog.add("error", String(event.reason && event.reason.message ? event.reason.message : event.reason)));
      window.addEventListener("pagehide", () => StudioLog.flush());
    }
  }

  /**
   * Adds an entry.
   *
   * @param {string} kind What it is about: session, model, edit, verify...
   * @param {string} text What happened.
   */
  static add(kind: string, text: string) {
    StudioLog.pending.push([Date.now(), kind, String(text).replace(/\s*\n\s*/g, " ")]);
    if (!StudioLog.timer) {
      StudioLog.timer = setTimeout(() => StudioLog.flush(), StudioLog.DELAY);
    }
    StudioLog.showCount();
  }

  /**
   * Logs the steps of the history of the edits: a new step, an undo, a
   * redo, a jump.
   *
   * @param {EditHistory} history The history.
   */
  static watch(history: EditHistory) {
    let done = history.done.length;
    let last = history.done[done - 1] || null;
    let next = history.undone[history.undone.length - 1] || null;
    history.subscribe(() => {
      const top = history.done[history.done.length - 1] || null;
      if (history.done.length === done + 1 && top === next) {
        StudioLog.add("redo", top.label);
      } else if (history.done.length === done + 1 && top !== last) {
        StudioLog.add("edit", top.label);
      } else if (history.done.length === done - 1 && last && history.undone[history.undone.length - 1] === last) {
        StudioLog.add("undo", last.label);
      } else if ((history.done.length !== done || top !== last) && history.size) {
        StudioLog.add("history", I18n.t("Step {step} of {count}", { step: history.done.length, count: history.size }));
      }
      done = history.done.length;
      last = top;
      next = history.undone[history.undone.length - 1] || null;
    });
  }

  /**
   * Writes the new entries into the storage.
   */
  static flush() {
    clearTimeout(StudioLog.timer);
    StudioLog.timer = null;
    if (!StudioLog.pending.length) {
      return;
    }
    const entries = StudioLog.stored().concat(StudioLog.pending);
    StudioLog.pending = [];
    StudioLog.write(entries.slice(-StudioLog.LIMIT));
  }

  /**
   * Gives the entries, the oldest first.
   *
   * @return {Array<Array>} The entries: [time, kind, text].
   */
  static entries(): any[] {
    return StudioLog.stored().concat(StudioLog.pending).slice(-StudioLog.LIMIT).sort((a, b) => a[0] - b[0]);
  }

  /**
   * Deletes the log.
   */
  static clear() {
    StudioLog.pending = [];
    StudioLog.write([]);
    StudioLog.showCount();
  }

  /**
   * Reads the entries of the storage.
   *
   * @return {Array<Array>} The entries.
   */
  static stored(): any[] {
    if (StudioLog.memory) {
      return StudioLog.memory.slice();
    }
    try {
      const entries = JSON.parse(localStorage.getItem(StudioCore.storageKey("log")) || "[]");
      return Array.isArray(entries) ? entries.filter(entry => Array.isArray(entry) && entry.length === 3) : [];
    } catch (e) {
      return [];
    }
  }

  /**
   * Writes the entries into the storage; when it is full, the newer half;
   * when it refuses them, they stay in the page.
   *
   * @param {Array<Array>} entries The entries.
   */
  static write(entries: any[]) {
    if (StudioLog.memory) {
      StudioLog.memory = entries;
      return;
    }
    try {
      localStorage.setItem(StudioCore.storageKey("log"), JSON.stringify(entries));
    } catch (e) {
      try {
        localStorage.setItem(StudioCore.storageKey("log"), JSON.stringify(entries.slice(-Math.floor(entries.length/2))));
      } catch (again) {
        StudioLog.memory = entries;
      }
    }
  }

  /**
   * Writes the log as text.
   *
   * @return {string} The text: a head, and a line for each entry.
   */
  static text(): string {
    const entries = StudioLog.entries();
    const now = Date.now();
    const lines = [
        I18n.n("Log of {app}, saved on {date} ({zone}): {count} entry.", "Log of {app}, saved on {date} ({zone}): {count} entries.", entries.length, { app: StudioCore.app.name, date: StudioLog.stamp(now).slice(0, 19), zone: StudioLog.zone(now) })
      , I18n.t("The log was kept in the browser only, until it was saved into this file.")
      , ""
    ];
    const width = Math.max(0, ...entries.map(entry => entry[1].length));
    let start = entries.length ? entries[0][0] : now;
    entries.forEach(entry => {
      if (entry[1] === "session") {
        start = entry[0];
      }
      lines.push(StudioLog.stamp(entry[0]) + "  +" + StudioLog.elapsed(entry[0] - start) + "  " + entry[1].padEnd(width) + "  " + entry[2]);
    });
    return lines.join("\n") + "\n";
  }

  /**
   * Gives the name of the file of the log.
   *
   * @return {string} The name, for instance piestudio-log-2026-12-02-1832.txt.
   */
  static fileName(): string {
    const stamp = StudioLog.stamp(Date.now());
    return StudioCore.app.id + "-log-" + stamp.slice(0, 10) + "-" + stamp.slice(11, 13) + stamp.slice(14, 16) + ".txt";
  }

  /**
   * Gives the log to the user as a file.
   */
  static save() {
    const name = StudioLog.fileName();
    StudioLog.add("log", I18n.t("Saved into {file}", { file: name }));
    StudioLog.flush();
    FileEditor.download(name, StudioLog.text());
    Toast.show(I18n.t("The log is saved in {file}; this browser keeps its copy until you clear it (History).", { file: name }), "success", 6000);
  }

  /**
   * Deletes the log, after asking.
   *
   * @param {Dialogs} dialogs The dialogs of the studio.
   * @return {Promise<boolean>} Resolves to true when deleted.
   */
  static ask(dialogs: Dialogs): Promise<boolean> {
    const count = StudioLog.entries().length;
    return dialogs.confirm(I18n.t("Clear the log"), I18n.n("The log has {count} entry: it is deleted from this browser, and only a saved copy keeps it.", "The log has {count} entries: they are deleted from this browser, and only a saved copy keeps them.", count), I18n.t("Clear the log"))
      .then(yes => {
        if (yes) {
          StudioLog.clear();
        }
        return yes;
      });
  }

  /**
   * Builds the bar of the log, for the tab of the history: what the log
   * holds, where it stays, and the buttons that save it and clear it.
   *
   * @return {jQuery} The bar.
   */
  static bar(): JQuery {
    const $bar = $("<div class=\"st-log-bar\"></div>");
    $bar.append($("<span class=\"st-log-note\"></span>").append("<i class=\"fas fa-lock\"></i> ", $("<span></span>").text(I18n.t("The log of your work stays in this browser: it leaves it only when you save it."))));
    $bar.append($("<span class=\"st-muted st-log-count\"></span>").text(StudioLog.countText()));
    $bar.append($("<button type=\"button\" class=\"btn btn-sm st-tool\" data-command=\"saveLog\"></button>").attr("title", I18n.t("Save the log into a file"))
      .append("<i class=\"fas fa-file-arrow-down\"></i> ", $("<span></span>").text(I18n.t("Save log"))));
    $bar.append($("<button type=\"button\" class=\"btn btn-sm st-tool\" data-command=\"clearLog\"></button>").attr("title", I18n.t("Clear the log"))
      .append("<i class=\"far fa-trash-can\"></i>"));
    return $bar;
  }

  /**
   * @return {string} How many entries the log has.
   */
  static countText(): string {
    const count = StudioLog.entries().length;
    return I18n.n("{count} entry", "{count} entries", count);
  }

  /**
   * Shows how many entries the log has, in its bars.
   */
  static showCount() {
    if (typeof document !== "undefined") {
      const text = StudioLog.countText();
      document.querySelectorAll(".st-log-count").forEach(element => {
        element.textContent = text;
      });
    }
  }

  /**
   * Writes a time as the date and the time of the day, with milliseconds.
   *
   * @param {number} time The time.
   * @return {string} For instance 2026-12-02 18:32:05.123.
   */
  static stamp(time: number): string {
    const date = new Date(time);
    const two = n => String(n).padStart(2, "0");
    return date.getFullYear() + "-" + two(date.getMonth() + 1) + "-" + two(date.getDate()) + " " + two(date.getHours()) + ":" + two(date.getMinutes()) + ":" + two(date.getSeconds())
      + "." + String(date.getMilliseconds()).padStart(3, "0");
  }

  /**
   * Writes the offset of the time zone of a time.
   *
   * @param {number} time The time.
   * @return {string} For instance UTC+01:00.
   */
  static zone(time: number): string {
    const offset = -new Date(time).getTimezoneOffset();
    const hours = Math.floor(Math.abs(offset)/60);
    return "UTC" + (offset < 0 ? "-" : "+") + String(hours).padStart(2, "0") + ":" + String(Math.abs(offset) % 60).padStart(2, "0");
  }

  /**
   * Writes a duration.
   *
   * @param {number} ms The duration.
   * @return {string} For instance 0:12:03.
   */
  static elapsed(ms: number): string {
    const seconds = Math.max(0, Math.floor(ms/1000));
    return Math.floor(seconds/3600) + ":" + String(Math.floor(seconds/60) % 60).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  }
}
// ----------------------------------------------------------------
