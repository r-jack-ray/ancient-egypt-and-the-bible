const assert = require("node:assert/strict");
const test = require("node:test");
const MiniSearch = require("minisearch");
const core = require("../site/assets/js/search-core.js");
const aliases = core.createSearchAliasIndex(require("../site/data/search-aliases.json"));

function model(query) {
  return core.createSearchMatchModel(query, aliases);
}

test("compact references normalize once, including ordinals and numbered John", () => {
  for (const [query, expected] of [
    ["First Samuel28", "1 samuel 28"], ["First Chronicles21", "1 chronicles 21"],
    ["1sam28", "1 sam 28"], ["1John3:1", "1 john 3:1"], ["Second Kings19:12", "2 kings 19:12"],
    ["John3:16", "john 3:16"], ["Daniel7", "daniel 7"], ["Ps82", "ps 82"]
  ]) {
    assert.equal(model(query).query, expected);
    assert.equal(model(expected).query, expected);
  }
});

test("only single verse queries earn exact priority for an entire citation in one field", () => {
  for (const query of ["Exodus 1", "Exodus 1:1-3", "Exodus 1:1, 2:3", "about Exodus 1:1", "2 Exodus 1:1"]) {
    assert.equal(model(query).reference, null, query);
  }
  const {reference, highlightModel} = model("Exodus 1:1");
  assert.ok(core.hasExactReference({short_answer: "See Exod 1:1-3."}, reference));
  for (const text of ["Exodus 1:11", "Exodus 11:1", "Genesis 1:1", "Exodus 1 and 1"]) {
    assert.equal(core.hasExactReference({question: text}, reference), false, text);
  }
  assert.equal(core.hasExactReference({question: "Exodus", short_answer: "1:1"}, reference), false);
  assert.ok(core.hasUnrepresentedHighlightMatch("See Exodus 1:1", "Exodus", highlightModel));
  assert.deepEqual(core.getHighlightSpans("See Exodus 1:1", highlightModel), [{start: 4, end: 14}]);
});

test("a Gospel citation and an epistle citation receive distinct exact priorities", () => {
  const gospel = model("John 3:1").reference;
  const epistle = model("1 John 3:1").reference;
  for (const text of ["1 John 3:1", "First John 3:1", "I John 3:1"]) {
    assert.ok(core.hasExactReference({question: text}, epistle));
    assert.equal(core.hasExactReference({question: text}, gospel), false);
  }
  assert.ok(core.hasExactReference({expanded_answer: "See John 3:1."}, gospel));
  assert.equal(core.hasExactReference({short_answer: "John 3:1"}, epistle), false);
});

test("the same written reference matches the content and episode filter without a timestamp", () => {
  const text = "Second Kings 19:12 points to a place-name association.";
  for (const query of ["2 Kings 19:12", "Second Kings 19:12"]) {
    const match = model(query);
    assert.ok(core.matchesSearchText(text, match));
    assert.ok(core.createSearchEntry({short_answer: text}, match).forwardQuery);
    assert.equal(core.matchesSearchText("second item from Kings 19:12", match), false);
  }
  assert.equal(core.matchesSearchText("second", model("2")), false);
});

test("a written lookup supplements the numeric results with exact, in-scope references only", () => {
  const rows = [
    {question: "2 Kings 19:12"},
    {question: "Second Kings 19:12"},
    {question: "2 Kings 19:12 and Second Kings 19:12"},
    {question: "Second Kings 19:123"},
    {question: "Second Kings 19:12", episode_number: 2},
    {question: "2 Kings 19:123"},
    {question: "Second Kings", short_answer: "19:12"},
    {question: "2 Kings 19:12", episode_number: 2}
  ].map((row, i) => ({search_id: String(i), episode_number: 1, ...row}));
  const index = new MiniSearch(core.createMiniSearchOptions());
  index.addAll(rows);
  const original = index.search("2 kings 19:12").find(hit => hit.id === "2");
  const entries = core.searchIndex(index, rows, model("2 Kings 19:12"), row => row.episode_number === 1);
  assert.deepEqual(entries.map(entry => entry.row.search_id).sort(), ["0", "1", "2", "5"]);
  assert.equal(entries.find(entry => entry.row.search_id === "2").score, original.score);
  entries.find(entry => entry.row.search_id === "5").score = 100000;
  entries.sort(core.compareByRelevance);
  assert.equal(entries.at(-1).row.search_id, "5");
  assert.ok(entries[0].score >= entries[1].score && entries[1].score >= entries[2].score);
});
