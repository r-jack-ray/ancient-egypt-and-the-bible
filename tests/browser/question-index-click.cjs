const assert = require("node:assert/strict");

async function checkControls(page, search) {
  await page.evaluateOnNewDocument(() => {
    window.writes = 0;
    const replace = history.replaceState;
    history.replaceState = function (...args) {
      window.writes++;
      return replace.apply(this, args);
    };
  });
  const settings = () => page.evaluate(() => [
    ...Array.from(document.querySelectorAll(".search-controls input, .search-controls select"), el => el.value),
    window.writes
  ]);
  await search(page, { q: "mummies", episode: 291, sort: "time" });
  assert.deepEqual(await settings(), ["mummies", "291", "time", 1]);
  await page.select("[data-sort-control]", "oldest");
  assert.deepEqual(await settings(), ["mummies", "291", "oldest", 2]);
  await page.click("[data-clear-search]");
  assert.deepEqual(await settings(), ["", "", "relevance", 3]);
  assert.equal(new URL(page.url()).search, "");
  assert.equal(await page.evaluate(() => document.activeElement.matches("[data-search-input]")), true);

  const snapshot = () => page.evaluate(() => [
    location.href, history.length, window.writes, document.querySelector("[data-result-count]").textContent,
    document.querySelectorAll("[data-result-item]").length
  ]);
  await page.type("[data-episode-filter]", "291");
  for (const size of [100, 119]) {
    if (size === 119) await page.click("[data-load-more]");
    await page.focus("[data-episode-filter]");
    const link = await page.$("[data-episode-link]");
    const before = await snapshot();
    assert.equal(before.at(-1), size);
    await page.$eval("[data-episode-filter]", el => el.dispatchEvent(new Event("input")));
    await page.click("h1");
    assert.equal(await link.evaluate(el => el.isConnected), true);
    assert.deepEqual(await snapshot(), before);
  }
}

module.exports = async function ({ baseline, newPage, search, docs, watch, videoTarget, results, baseUrl }) {
  const observations = [];
  const cases = [["mummies", 291, 49], ["psalm 82", 164, 40], ["291", 291, 1], ["sues", 289]];
  for (const [text, episode, index] of cases) {
    const source = docs.find(row => row.episode_number === episode && (!index || row.row_index === index));
    for (const action of index ? ["title", "watch"] : ["title"]) {
      const page = await newPage();
      await search(page);
      const control = text === "291" ? "[data-episode-filter]" : "[data-search-input]";
      const selector = action === "title" ? "[data-episode-link]" : "[data-video-link]";
      const empty = await page.$eval(control, el => el.value === "");
      await page.type(control, text);
      const focused = await page.$eval(control, el => el === document.activeElement);
      const original = await results(page);
      const url = page.url();
      // Preserve the original link's identity across blur and the observation across navigation.
      await page.$eval(selector, link => {
        for (const event of ["pointerdown", "pointerup"]) {
          document.addEventListener(event, e => {
            sessionStorage.setItem(event, String(link.isConnected && link.contains(e.target)));
          }, { capture: true, once: true });
        }
      });
      const navigations = [];
      page.on("request", req => {
        if (req.isNavigationRequest() && req.frame() === page.mainFrame()) navigations.push(req.url());
      });
      let popup;
      if (action === "watch") {
        popup = await watch(page, () => page.click(selector));
      } else {
        const loaded = page.waitForSelector("#episode-question-list", { timeout: baseline ? 1500 : 10000 })
          .catch(error => {
            if (!baseline || error.name !== "TimeoutError") throw error;
          });
        await page.click(selector);
        await loaded;
      }
      const [press, release] = await page.evaluate(() =>
        ["pointerdown", "pointerup"].map(event => JSON.parse(sessionStorage.getItem(event)))
      );
      observations.push({ text, action, empty, focused, press, release, navigations, popup });
      if (!baseline) {
        assert.deepEqual([empty, focused, press, release], [true, true, true, true], text + " " + action);
        assert.equal(original[0].content_path, source.content_path);
        if (index) assert.equal(original[0].row_index, index);
        if (action === "watch") {
          assert.equal(popup.targets, 1);
          assert.equal(popup.urls.length, 1);
          assert.deepEqual(videoTarget(popup.urls[0]), [videoTarget(source.video_url)[0], source.start_seconds]);
          assert.deepEqual(navigations, []);
          assert.equal(page.url(), url);
          assert.deepEqual(await results(page), original);
        } else {
          assert.deepEqual(navigations, [page.url()]);
          assert.equal(new URL(page.url()).pathname, new URL(source.content_path, baseUrl).pathname);
          if (index) {
            const card = "#episode-question-list > li:nth-child(" + index + ")";
            assert.equal(await page.$eval(card, el => !el.hidden && el.offsetHeight > 0), true);
          }
        }
      }
      await page.close();
    }
  }
  if (!baseline) {
    const page = await newPage();
    await checkControls(page, search);
    await page.close();
  }
  return observations;
};
