const assert = require("node:assert/strict");

module.exports = async function passage({ baseline, newPage, search, docs, results, expandAll }) {
  const page = await newPage();
  const episodes = new Map(docs.map(row => [row.content_path, row.episode_number]));
  const label = row => episodes.get(row.content_path) + "/" + row.row_index;
  const identity = row => [row.content_path, row.row_index];
  const keys = matches => new Set(matches.map(row => JSON.stringify(identity(row))));

  await search(page, { q: "Exodus 1:1" });
  await expandAll(page);
  const rows = await results(page);
  const order = rows.map(identity);
  const position = rows.findIndex(row => label(row) === "281/66") + 1;
  if (baseline) {
    return { order, position };
  }

  assert.equal(order.length, 366);
  assert.equal(keys(rows).size, 366);
  assert.equal(position, 1);

  const destination = await newPage();
  assert.equal(new URL(rows[0].href).searchParams.get("q"), "Exodus 1:1");
  await destination.goto(rows[0].href);
  for (const [view, selector] of [
    [page, "[data-result-item]:first-child [data-result-expanded-answer]"],
    [destination, "#episode-question-list li:nth-child(66):not([hidden]) [data-expanded-answer]"]
  ]) {
    const marks = await view.$$eval(selector + ":not([hidden]) mark", nodes => nodes.map(node => node.textContent));
    assert.ok(marks.includes("Exodus 1:1"), view.url());
  }

  // Reuse the loaded index. These queries fit in the first batch.
  const counts = {};
  async function query(q, count) {
    await page.$eval("[data-search-input]", (input, value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, q);
    const matches = await results(page);
    counts[q] = matches.length;
    if (count !== undefined) assert.equal(matches.length, count, q);
    assert.equal(new URL(page.url()).searchParams.get("q"), q);
    return matches;
  }

  for (const [q, count, expected] of [
    ["First Samuel28", 4, "143/6"],
    ["First Chronicles21", 11, "285/60"],
    ["2 Kings 19:12", 1, "185/55"],
    ["Second Kings 19:12", 1, "185/55"]
  ]) {
    const matches = await query(q, count);
    assert.ok(matches.some(row => label(row) === expected), q);
    for (const row of matches) {
      assert.equal(new URL(row.href).searchParams.get("q"), q, label(row));
      await destination.goto(row.href);
      const visible = await destination.evaluate((index, value) => {
        const card = document.querySelectorAll("#episode-question-list [data-filter-item]")[index - 1];
        return document.querySelector("#episode-question-filter").value === value &&
          !!card && !card.hidden && card.getClientRects().length > 0;
      }, row.row_index, q);
      assert.ok(visible, q + " hid " + label(row));
    }
  }

  const range = await query("Exodus 12:40", 11);
  assert.deepEqual(range.slice(0, 5).map(label), ["285/77", "30/5", "93/22", "111/2", "172/11"]);
  assert.equal(label((await query("1 John 3:1"))[0]), "153/40");
  assert.notEqual(label((await query("John 3:1"))[0]), "153/40");

  for (const [compact, spaced, count] of [
    ["John3:16", "John 3:16", 7],
    ["Daniel7", "Daniel 7", 15],
    ["Ps82", "Psalm 82", 12]
  ]) {
    const compactSet = keys(await query(compact, count));
    assert.equal(compactSet.size, count, compact);
    assert.deepEqual(compactSet, keys(await query(spaced, count)), compact);
  }

  const samuel = await query("1sam28", 9);
  assert.ok(samuel.some(row => label(row) === "177/67"));
  for (const row of samuel) {
    assert.ok(row.video, label(row));
    assert.equal(new URL(row.href).searchParams.get("q"), label(row) === "177/67" ? null : "1sam28");
  }

  for (const sort of ["newest", "oldest", "time"]) {
    await page.select("[data-sort-control]", sort);
    const reference = await query("Exodus 12:40", 11);
    const loose = await query("Exodus 12 40", 11);
    assert.deepEqual(reference.map(identity), loose.map(identity), sort);
  }
  return { order, position, counts, range: range.slice(0, 5).map(label) };
};
