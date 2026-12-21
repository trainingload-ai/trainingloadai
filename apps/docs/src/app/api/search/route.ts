import { source } from "@/lib/source";
import { createFromSource } from "fumadocs-core/search/server";
import { createTokenizer as createJapaneseTokenizer } from "@orama/tokenizers/japanese";
import { createTokenizer } from "@orama/tokenizers/mandarin";
import { createIntlWordTokenizer } from "./intl-word-tokenizer";

export const { GET } = createFromSource(source, {
  // https://docs.orama.com/docs/orama-js/supported-languages
  localeMap: {
    zh: {
      components: {
        tokenizer: createTokenizer(),
      },
    },
    // Same tokenizer as zh; Orama does not list "zh-hant" as a built-in language code.
    "zh-hant": {
      components: {
        tokenizer: createTokenizer(),
      },
    },
    en: "english",
    ja: {
      components: {
        tokenizer: createJapaneseTokenizer(),
      },
    },
    "pt-BR": "portuguese",
    // Orama does not ship a Korean stemmer; segment Korean text explicitly.
    ko: {
      components: {
        tokenizer: createIntlWordTokenizer("ko"),
      },
    },
  },
});
