const assert = require("node:assert/strict");
const test = require("node:test");
const core = require("../site/assets/js/search-core.js");

const aliases = core.createSearchAliasIndex({ aliasGroups: [["pharaoh", "pharoah"]] });
const example = {
  episode_title: "Pharaoh", question: "Who ruled Egypt?", short_answer: "A king.",
  expanded_answer: "The date is unknown.", time_label: "1:12:42", content_path: "questions/first/"
};

function entry(query, fields = {}) {
  return core.createSearchEntry({ ...example, ...fields }, core.createSearchMatchModel(query, aliases));
}

test("a content match across fields survives a matching title and aliases", () => {
  const result = entry("pharoah", { short_answer: "A pharaoh." });
  assert.ok(result.forwardQuery && !result.episodeOnly);
  assert.ok(entry("egypt king date").forwardQuery);
  assert.ok(entry("pharoah").episodeOnly);
});

test("a mixed hit keeps the question without a filter even if the time contains the title token", () => {
  const mixed = entry("42 egypt", { episode_title: "Part 42" });
  assert.ok(!mixed.episodeOnly && !mixed.forwardQuery);
  assert.equal(entry("42 egypt"), null);
  assert.equal(entry("12"), null);
});

test("grouping preserves sorted position, separate streams and independent questions", () => {
  const first = entry("pharaoh");
  const second = entry("pharaoh", { content_path: "questions/second/" });
  const question = entry("pharaoh", { question: "When was Pharaoh born?" });
  const duplicate = entry("pharaoh", { row_index: 99 });
  assert.deepEqual(core.groupSearchEntries([first, second, question, duplicate]), [first, second, question]);
  for (const text of ["", "   ", "?!"]) {
    const unfiltered = entry(text);
    assert.ok(!unfiltered.episodeOnly && !unfiltered.forwardQuery);
  }
});

test("question links forward filters only when they still match the plain episode text", () => {
  const fields = { question: "What about <em>Expedition Unknown</em>?" };
  const markup = entry("em unknown", fields);
  assert.ok(!markup.episodeOnly && !markup.forwardQuery);
  assert.ok(entry("expedition", fields).forwardQuery);
  assert.ok(!entry("unknown", { question: "<custom>Unknown</custom>" }).forwardQuery);
});
