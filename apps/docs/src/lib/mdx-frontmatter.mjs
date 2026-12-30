/**
 * Lightweight, dependency-free YAML frontmatter parser for MDX documentation.
 * Keeps runtime API routes decoupled from fumadocs-mdx compiled bundles.
 */

const FRONTMATTER_PATTERN = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * Unescape a YAML double-quoted string literal.
 * @param {string} raw
 * @returns {string}
 */
function unescapeDoubleQuoted(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\" || i + 1 >= raw.length) {
      out += ch;
      continue;
    }
    const next = raw[++i];
    switch (next) {
      case '"':
        out += '"';
        break;
      case "\\":
        out += "\\";
        break;
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "t":
        out += "\t";
        break;
      case "/":
        out += "/";
        break;
      case "u": {
        const hex = raw.slice(i + 1, i + 5);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(Number.parseInt(hex, 16));
          i += 4;
        } else {
          out += "\\u";
        }
        break;
      }
      default:
        out += next;
        break;
    }
  }
  return out;
}

/**
 * Parse a single-line YAML scalar value.
 * @param {string} value
 * @returns {string}
 */
function parseYamlScalar(value) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (
    trimmed.length >= 2 &&
    trimmed.startsWith('"') &&
    trimmed.endsWith('"')
  ) {
    return unescapeDoubleQuoted(trimmed.slice(1, -1));
  }
  if (
    trimmed.length >= 2 &&
    trimmed.startsWith("'") &&
    trimmed.endsWith("'")
  ) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

/**
 * Parse YAML frontmatter fields used by docs Markdown/search consumers and
 * return the remaining MDX body without frontmatter.
 *
 * @param {string} source
 * @returns {{
 *   title?: string;
 *   description?: string;
 *   seoTitle?: string;
 *   seoDescription?: string;
 *   body: string;
 * }}
 */
export function parseMdxFrontmatter(source) {
  const match = FRONTMATTER_PATTERN.exec(source);
  if (!match) {
    return { body: source.replace(/^\uFEFF/, "") };
  }

  const block = match[1];
  const body = source.slice(match[0].length);
  const lines = block.split(/\r?\n/);

  /** @type {Record<string, string>} */
  const fields = {};
  const targetKeys = new Set([
    "title",
    "description",
    "seoTitle",
    "seoDescription",
  ]);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const keyMatch = /^([A-Za-z][A-Za-z0-9_-]*):(.*)$/.exec(line);
    if (!keyMatch) continue;

    const key = keyMatch[1];
    if (!targetKeys.has(key)) continue;

    const rest = keyMatch[2].trim();
    if (rest === "|" || rest === "|-" || rest === "|+" || rest === ">" || rest === ">-" || rest === ">+") {
      const folded = rest.startsWith(">");
      /** @type {string[]} */
      const blockLines = [];
      let baseIndent = -1;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (nextLine.trim() === "") {
          blockLines.push("");
          i++;
          continue;
        }
        const indentMatch = /^( +)/.exec(nextLine);
        if (!indentMatch) break;
        const indent = indentMatch[1].length;
        if (baseIndent < 0) baseIndent = indent;
        if (indent < baseIndent) break;
        blockLines.push(nextLine.slice(baseIndent));
        i++;
      }
      const joined = folded
        ? blockLines
            .join("\n")
            .replace(/([^\n])\n([^\n])/g, "$1 $2")
            .trim()
        : blockLines.join("\n").trim();
      if (joined) fields[key] = joined;
      continue;
    }

    if (rest) {
      const parsed = parseYamlScalar(rest);
      if (parsed) fields[key] = parsed;
    }
  }

  return {
    ...(fields.title ? { title: fields.title } : {}),
    ...(fields.description ? { description: fields.description } : {}),
    ...(fields.seoTitle ? { seoTitle: fields.seoTitle } : {}),
    ...(fields.seoDescription ? { seoDescription: fields.seoDescription } : {}),
    body,
  };
}
