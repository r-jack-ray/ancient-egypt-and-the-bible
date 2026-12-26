const assert = require("node:assert/strict");

const filter = "[data-filter-control]";
const reset = "[data-filter-reset]";
const cards = "#episode-question-list [data-filter-item]";
const queryParam = entry => new URL(entry.href).searchParams.get("q");
const numbers = entries => entries.map(entry => entry.row_index).sort((a, b) => a - b);

module.exports = async function ({ baseline, newPage, search, docs, results, expandAll }) {
  const index = await newPage();
  const episode = await newPage();
  const visibleRows = () => episode.$$eval(cards, items =>
    items.flatMap((item, i) => item.hidden ? [] : [i + 1]));

  await search(index, { q: "Krampus" });
  await expandAll(index);
  const krampus = await results(index);
  if (baseline) {
    const href = krampus[0].href;
    await episode.goto(href);
    return {
      href, hits: krampus.length,
      cards: await episode.$$eval(cards, items => items.length),
      visible: (await visibleRows()).length
    };
  }

  // Reuse MiniSearch across titles. Read the emitted links and check actual rendered cards.
  async function query(q, number = "") {
    await index.evaluate((text, number) => {
      document.querySelector("[data-episode-filter]").value = number;
      const input = document.querySelector("[data-search-input]");
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, q, number);
    await expandAll(index);
    return results(index);
  }

  const episodes = new Map(docs.map(row => [row.content_path, row]));
  const episodeNumber = entry => episodes.get(entry.content_path).episode_number;
  async function open(entry, expectedFilter) {
    assert.equal(queryParam(entry), expectedFilter, entry.href);
    assert.equal(Boolean(entry.video), entry.row_index !== null, entry.href);
    await episode.goto(entry.href, { waitUntil: "domcontentloaded" });
    const visible = await visibleRows();
    assert.ok(visible.length, entry.href);
    if (entry.row_index !== null) {
      assert.ok(visible.includes(entry.row_index), entry.href + " hides question " + entry.row_index);
    }
    return visible;
  }

  for (const [text, number, count] of [["Krampus", 291, 119], ["Hysterical Context Error", 208, 64], ["sues", 289, 86]]) {
    const entries = await query(text);
    assert.deepEqual(numbers(entries), [null], text);
    assert.equal(episodeNumber(entries[0]), number);
    assert.equal((await open(entries[0], null)).length, count);
    assert.ok(await index.$("[data-episode-link] mark"));
  }
  const duplicates = await query("Octember");
  assert.deepEqual(duplicates.map(episodeNumber).sort(), [19, 71]);
  assert.deepEqual(numbers(duplicates), [null, null]);

  const mummies = await query("mummies");
  assert.equal(mummies.length, 47);
  const selected = mummies.filter(entry => episodeNumber(entry) === 291);
  assert.deepEqual(numbers(selected), [14, 49, 50]);
  assert.deepEqual(await open(selected[0], "mummies"), [14, 49, 50]);
  const mixed = await query("Krampus mummies");
  assert.deepEqual(numbers(mixed), [14, 49, 50]);
  assert.equal(new Set(mixed.map(entry => entry.video)).size, 3);
  for (const entry of mixed) {
    assert.equal(episodeNumber(entry), 291);
    await open(entry, null);
  }

  for (const [text, path, row] of [["John 1:42", "questions/94-", 39], ["noah", "questions/special-live-stream-fallen-star-", 30]]) {
    const entries = await query(text);
    const pos = entries.findIndex(entry => entry.content_path.startsWith(path) && entry.row_index === row);
    assert.ok(pos >= 0, text);
    await open(entries[pos], text);
    for (const [page, selector] of [
      [index, `[data-result-item]:nth-child(${pos + 1}) [data-result-expanded-answer]`],
      [episode, `${cards}:nth-child(${row}) [data-expanded-answer]`]
    ]) {
      const marks = await page.$$eval(selector + ":not([hidden]) mark", nodes => nodes.map(node => node.textContent.toLowerCase()));
      assert.ok(marks.includes(text.toLowerCase()), text + " at " + page.url());
    }
  }

  const alias = await query("pharoah", 274);
  assert.deepEqual(numbers(alias), [null, 37, 38, 43, 71]);
  // An episode title can match even when the answer is what distinguishes the question.
  const position = alias.findIndex(entry => entry.row_index === 38) + 1;
  const snippet = `[data-result-item]:nth-child(${position}) [data-result-expanded-answer]:not([hidden]) mark`;
  assert.match(await index.$eval(snippet, mark => mark.textContent), /^pharaoh$/i);
  for (const entry of alias) await open(entry, entry.row_index ? "pharoah" : null);
  const markup = await query("em unknown", 192);
  assert.ok(markup.some(entry => entry.row_index === 10));
  await open(markup.find(entry => entry.row_index === 10), null);
  const em = await query("em", 192);
  assert.equal(em.length, 8);
  for (const entry of em) await open(entry, entry.row_index === 18 ? "em" : null);

  console.error("destination: checking reset");
  await episode.bringToFront();
  const url = new URL(krampus[0].href);
  url.search = "?q=Krampus&source=test";
  url.hash = "episode-question-list";
  await episode.goto(url.href);
  assert.deepEqual(await visibleRows(), []);
  await episode.click(reset);
  url.searchParams.delete("q");
  assert.equal(episode.url(), url.href);
  assert.equal(await episode.$eval(filter, input => input.value === "" && document.activeElement === input), true);
  assert.equal((await visibleRows()).length, 119);
  assert.equal(await episode.$("mark, [data-expanded-answer-auto], [data-filter-reset]:not([hidden])"), null);
  await episode.reload();
  assert.equal((await visibleRows()).length, 119);
  await episode.click("[data-expanded-answer-toggle]");
  await episode.type(filter, "Krampus");
  await episode.click(reset);
  assert.equal(await episode.$("[data-expanded-answer][hidden]"), null);

  const settings = { q: "Krampus mummies", episode: "291", sort: "oldest" };
  await search(index, settings);
  await Promise.all([index.waitForNavigation(), index.click("[data-episode-link]")]);
  assert.equal(new URL(index.url()).search, "");
  assert.equal(await index.$$eval(cards + ":not([hidden])", items => items.length), 119);
  await index.goBack();
  await index.waitForSelector("[data-search-input]:enabled");
  assert.deepEqual(await index.evaluate(() => ({
    q: document.querySelector("[data-search-input]").value,
    episode: document.querySelector("[data-episode-filter]").value,
    sort: document.querySelector("[data-sort-control]").value
  })), settings);
  assert.deepEqual(Object.fromEntries(new URL(index.url()).searchParams), settings);
  assert.deepEqual(numbers(await results(index)), [14, 49, 50]);
  await index.click("[data-clear-search]");

  console.error("destination: checking archive coverage");
  const archive = [];
  const independent = new Map([[135, 7], [55, 28], [7, 30]]);
  assert.equal(episodes.size, 304);
  for (const [path, source] of episodes) {
    const own = (await query(source.episode_title)).filter(entry => entry.content_path === path);
    const row = independent.get(source.episode_number);
    assert.deepEqual(numbers(own), row ? [null, row] : [null], path);
    archive.push(...own);
  }
  assert.equal(archive.length, 307);
  console.error("destination: checking archive links");
  await episode.bringToFront();
  for (const entry of archive) {
    await open(entry, entry.row_index ? episodes.get(entry.content_path).episode_title : null);
  }
  return { titles: episodes.size, entries: archive.length, empty: 0, hidden: 0, mummies: mummies.length };
};
