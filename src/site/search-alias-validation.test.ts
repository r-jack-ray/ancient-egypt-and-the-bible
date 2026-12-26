import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalizeSearchQuery, validateHugoSearchAliases } from "./search-alias-validation.js";

test("reference normalization agrees with the browser in one pass", () => {
  const {normalizeBibleReferenceQuery} = require("../../site/assets/js/search-core.js");
  for (const [query, expected] of [
    ["First Samuel28", "1 samuel 28"],
    ["First Chronicles21", "1 chronicles 21"],
    ["1sam28", "1 sam 28"],
    ["II Kings19:12", "2 kings 19:12"],
    ["Third John1:2", "3 john 1:2"],
    ["1John3:1", "1 john 3:1"],
    ["John3:16", "john 3:16"],
    ["Daniel7", "daniel 7"],
    ["Ps82", "ps 82"],
    ["the second question", "the second question"],
  ] as const) {
    const normalized = normalizeSearchQuery(query);
    assert.equal(normalized, expected);
    assert.equal(normalizeSearchQuery(normalized), normalized);
    assert.equal(normalized, normalizeBibleReferenceQuery(query));
  }
});

test("search alias validation checks token aliases, phrase aliases, and expected matches", async () => {
  const repoRoot = await searchFixture();
  try {
    const messages: string[] = [];
    const summary = await validateHugoSearchAliases({
      repoRoot,
      logger: (message) => messages.push(message),
    });
    assert.deepEqual(summary, {
      aliasGroupCount: 1,
      phraseAliasGroupCount: 1,
      questionRowCount: 2,
      queryTestCount: 2,
    });
    assert.deepEqual(messages.slice(-4), [
      "Alias groups: 1",
      "Phrase alias groups: 1",
      "Question rows: 2",
      "Query tests: 2",
    ]);
  } finally {
    await rm(repoRoot, {recursive: true, force: true});
  }
});

test("search alias validation enforces the broad-match ceiling", async () => {
  const repoRoot = await searchFixture();
  try {
    await assert.rejects(
        validateHugoSearchAliases({repoRoot, maxRowsPerAliasGroup: 0, logger: () => undefined}),
        /Alias group \[pharaoh, pharoah\] matches 1 rows; limit is 0\./u,
    );
  } finally {
    await rm(repoRoot, {recursive: true, force: true});
  }
});

test("search alias validation has no implicit corpus-size ceiling", async () => {
  const repoRoot = await broadAliasFixture(1_101);
  try {
    const summary = await validateHugoSearchAliases({repoRoot, logger: () => undefined});
    assert.equal(summary.questionRowCount, 1_101);
  } finally {
    await rm(repoRoot, {recursive: true, force: true});
  }
});

async function searchFixture(): Promise<string> {
  const repoRoot = await mkdtemp(join(tmpdir(), "aeb-search-aliases-"));
  await mkdir(join(repoRoot, "site/data"), {recursive: true});
  await writeFile(
      join(repoRoot, "site/data/search-aliases.json"),
      `${JSON.stringify({
        aliasGroups: [["pharaoh", "pharoah"]],
        phraseAliasGroups: [["dead sea scrolls", "dss"]],
        queryTests: [
          {
            query: "pharoah",
            minResults: 1,
            maxResults: 1,
            expectedMatches: [{questionPage: "questions/example.md", questionContains: "Pharaoh"}],
          },
          {query: "dss", minResults: 1, maxResults: 1},
        ],
      }, null, 2)}\n`,
      "utf8",
  );
  await writeFile(
      join(repoRoot, "site/data/questions.json"),
      `${JSON.stringify([
        {
          episode_number: 1,
          episode_title: "Example",
          question: "Was Pharaoh connected?",
          short_answer: "No.",
          expanded_answer: "The Dead Sea Scrolls are unrelated.",
          question_page: "questions/example.md",
          time_label: "1:00",
        },
        {
          episode_number: 2,
          episode_title: "Another",
          question: "What was found?",
          short_answer: "An artifact.",
          expanded_answer: "An unrelated archaeology question.",
          question_page: "questions/another.md",
          time_label: "2:00",
        },
      ], null, 2)}\n`,
      "utf8",
  );
  return repoRoot;
}

async function broadAliasFixture(questionRowCount: number): Promise<string> {
  const repoRoot = await mkdtemp(join(tmpdir(), "aeb-search-aliases-broad-"));
  await mkdir(join(repoRoot, "site/data"), {recursive: true});
  await writeFile(
      join(repoRoot, "site/data/search-aliases.json"),
      `${JSON.stringify({aliasGroups: [["pharaoh", "pharoah"]]}, null, 2)}\n`,
      "utf8",
  );
  await writeFile(
      join(repoRoot, "site/data/questions.json"),
      `${JSON.stringify(Array.from({length: questionRowCount}, (_, index) => ({
        episode_number: index + 1,
        question: `Synthetic Pharaoh question ${index + 1}`,
      })), null, 2)}\n`,
      "utf8",
  );
  return repoRoot;
}
