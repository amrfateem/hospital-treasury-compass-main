/**
 * Splitting a SQL script into statements while it is still arriving, so a 600 MB dump is never
 * held in memory. A `;` inside a quoted string, a quoted identifier or a comment is not a
 * separator — the same rules SQLite's own shell uses to read `.dump` output.
 */
export type StatementSink = (sql: string) => void;

export function createSqlSplitter(sink: StatementSink) {
  let buf = "";
  let quote: "'" | '"' | "`" | "]" | null = null;
  let comment: "line" | "block" | null = null;

  function push(text: string) {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      const next = text[i + 1];

      if (comment === "line") {
        if (ch === "\n") comment = null;
        buf += ch;
        continue;
      }
      if (comment === "block") {
        buf += ch;
        if (ch === "*" && next === "/") {
          buf += "/";
          i += 1;
          comment = null;
        }
        continue;
      }
      if (quote !== null) {
        buf += ch;
        if (quote === "]") {
          if (ch === "]") quote = null;
          continue;
        }
        if (ch === quote) {
          // A doubled quote inside the string is an escaped one.
          if (next === quote) {
            buf += quote;
            i += 1;
            continue;
          }
          quote = null;
        }
        continue;
      }

      if (ch === "-" && next === "-") {
        comment = "line";
        buf += "--";
        i += 1;
        continue;
      }
      if (ch === "/" && next === "*") {
        comment = "block";
        buf += "/*";
        i += 1;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        quote = ch;
        buf += ch;
        continue;
      }
      if (ch === "[") {
        quote = "]";
        buf += ch;
        continue;
      }
      if (ch === ";") {
        const statement = buf.trim();
        buf = "";
        if (statement) sink(statement);
        continue;
      }
      buf += ch;
    }
  }

  /** The last statement, when the file does not end with `;`. */
  function end() {
    const statement = buf.trim();
    buf = "";
    if (statement) sink(statement);
  }

  return { push, end };
}
