"use client";

import { useEffect, useState } from "react";

import { MeowTypeLanguage } from "@/data/meowtype";

// Warna sintaks per karakter untuk karakter yang sudah diketik benar (PRD FR-04 B "Layar bermain").
// Shiki dimuat hanya di halaman MeowType. null selama belum siap: karakter memakai warna teks biasa.
export interface CharColor {
  light: string;
  dark: string;
}

const LANGUAGE: Record<MeowTypeLanguage, "javascript" | "typescript" | "python" | "java" | "sql"> = { javascript: "javascript", typescript: "typescript", python: "python", java: "java", sql: "sql" };

export function useSyntaxColors(text: string, language: MeowTypeLanguage | null) {
  const [result, setResult] = useState<{ text: string; colors: (CharColor | undefined)[] } | null>(null);

  useEffect(() => {
    let active = true;
    void import("shiki").then(({ codeToTokens }) =>
      codeToTokens(text, {
        // Locator Rush berisi selector dan locator Playwright; disorot sebagai JavaScript.
        lang: language ? LANGUAGE[language] : "javascript",
        themes: { light: "github-light-default", dark: "github-dark-default" },
      }).then(({ tokens }) => {
        if (!active) return;
        const colors: (CharColor | undefined)[] = new Array(text.length);
        for (const line of tokens) {
          for (const token of line) {
            const style = token.htmlStyle as Record<string, string> | undefined;
            if (!style?.color) continue;
            for (let index = 0; index < token.content.length; index += 1) {
              colors[token.offset + index] = { light: style.color, dark: style["--shiki-dark"] ?? style.color };
            }
          }
        }
        setResult({ text, colors });
      })
    );
    return () => {
      active = false;
    };
  }, [text, language]);

  return result?.text === text ? result.colors : null;
}
