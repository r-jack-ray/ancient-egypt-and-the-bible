const assert = require("node:assert/strict");

const more = "[data-load-more]";
const mobile = { width: 390, height: 844 };
const desktop = { width: 1280, height: 900 };

async function focus(page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    const item = active.closest("[data-result-item]");
    if (!item) return active.tagName;
    const position = Array.from(item.parentNode.children).indexOf(item) + 1;
    return position + (active.matches("[data-video-link]") ? " Watch" : " title");
  });
}

async function measureBaseline(page, search) {
  await page.setViewport(mobile);
  await search(page, { episode: 291 });
  const count = () => page.$$eval("[data-result-item]", items => items.length);
  const before = await count();
  await page.click(more);
  const after = await count();
  const active = await focus(page);
  const top = await page.$$eval("[data-episode-link]", links => links[100].getBoundingClientRect().top);
  await page.keyboard.press("Tab");
  return { before, after, active, nextTab: await focus(page), top, viewport: mobile };
}

async function checkCount(page, shown, total) {
  const state = await page.evaluate(() => {
    const status = document.querySelector('[data-result-count][role="status"]');
    const list = document.querySelector("[data-search-results]");
    return {
      outside: !list.contains(status),
      count: status.textContent.replace(/[^0-9 ]/g, "").trim().split(/ +/).map(Number),
      shown: list.children.length,
      more: document.querySelector("[data-load-more]").checkVisibility()
    };
  });
  assert.deepEqual(state, { outside: true, count: [shown, total], shown, more: shown < total });
}

async function append(page, key, total, shown = 100) {
  await checkCount(page, shown, total);
  // Retain actual nodes across the activation, including the last old Tab stop.
  const inspect = await page.evaluateHandle(() => {
    const list = document.querySelector("[data-search-results]");
    const button = document.querySelector("[data-load-more]");
    const cards = Array.from(list.children);
    const marks = Array.from(list.querySelectorAll("mark"));
    const last = Array.from(cards.at(-1).querySelectorAll("a[href]")).at(-1);
    const status = document.querySelector("[data-result-count]");
    let updates = 0;
    const observer = new MutationObserver(records => { updates += records.length; });
    observer.observe(status, { childList: true, characterData: true, subtree: true });
    last.focus();
    let focusedBeforeHide = false;
    list.addEventListener("focusin", event => {
      if (event.target === list.children[cards.length]?.querySelector("[data-episode-link]")) {
        focusedBeforeHide = !button.hidden;
      }
    }, { once: true });
    const operations = window.pagingOperations;
    return () => {
      observer.disconnect();
      const rect = document.activeElement.getBoundingClientRect();
      return {
        stable: cards.every((card, i) => list.children[i] === card) && marks.every(mark => mark.isConnected),
        visible: rect.top >= 0 && rect.bottom <= innerHeight && rect.height > 0,
        focusedBeforeHide, updates, operations: window.pagingOperations - operations,
        atLast: document.activeElement === last
      };
    };
  });
  await page.keyboard.press("Tab");
  assert.ok(await page.$eval(more, button => {
    const rect = button.getBoundingClientRect();
    return button === document.activeElement && rect.width > 0 && rect.left >= 0 &&
      rect.right <= innerWidth && parseFloat(getComputedStyle(button).outlineWidth) > 0;
  }), "Show more must be visible and keyboard reachable after the last old link");
  if (key === "click") await page.click(more);
  else await page.keyboard.press(key);
  assert.equal(await focus(page), (shown + 1) + " title");
  await checkCount(page, Math.min(total, shown + 100), total);
  assert.deepEqual(await inspect.evaluate(read => read()), {
    stable: true, visible: true, focusedBeforeHide: true, updates: 1, operations: 0, atLast: false
  });
  await page.keyboard.down("Shift");
  await page.keyboard.press("Tab");
  await page.keyboard.up("Shift");
  assert.ok(await inspect.evaluate(read => read().atLast));
  await inspect.dispose();
  await page.keyboard.press("Tab");
}

module.exports = async function ({ baseline, newPage, search, results, watch, videoTarget, docs, expandAll }) {
  const page = await newPage();
  if (baseline) return measureBaseline(page, search);
  const input = "[data-search-input]";
  const episode = "[data-episode-filter]";
  const sort = "[data-sort-control]";
  const clear = () => page.click("[data-clear-search]");
  const active = selector => page.$eval(selector, node => node === document.activeElement);
  const identify = rows => rows.map(row => [row.content_path, row.row_index]);
  const source = (number, index) => docs.find(d => d.episode_number === number && d.row_index === index);
  const identity = (number, index) => [source(number, index ?? 1).content_path, index];

  for (const viewport of [desktop, mobile]) {
    await page.setViewport(viewport);
    await search(page);
    await page.evaluate(() => {
      window.pagingOperations = 0;
      for (const [object, method] of [[history, "replaceState"], [history, "pushState"], [MiniSearch.prototype, "search"]]) {
        const original = object[method];
        object[method] = function (...args) {
          window.pagingOperations++;
          return original.apply(this, args);
        };
      }
    });
    const tall = viewport === mobile && await page.addStyleTag({
      content: "[data-result-item]:nth-child(101) { min-height: 120vh; }"
    });
    await append(page, "Enter", docs.length);
    if (tall) {
      assert.ok(await page.$eval("[data-result-item]:nth-child(101)", item => item.offsetHeight > innerHeight));
      await tall.evaluate(style => style.remove());
    }
    await append(page, "Space", docs.length, 200);
    await page.focus(sort);
    await page.select(sort, "oldest");
    assert.ok(await active(sort));
    await checkCount(page, 100, docs.length);
    await append(page, "click", docs.length);
    await page.type(episode, "291");
    assert.ok(await active(episode));
    await append(page, "click", 119);
    await page.keyboard.press("Tab");
    assert.equal(await focus(page), "101 Watch");
    await page.focus(input);
    await page.keyboard.press("Tab");
    await checkCount(page, 119, 119);
    await clear();
    await append(page, "Enter", docs.length);
    await page.type(input, "questions");
    assert.ok(await active(input));
    await checkCount(page, 100, 235);
    await page.select(sort, "oldest");
    await append(page, "Space", 235);
    const questions = await results(page);
    assert.deepEqual(identify(questions.slice(100, 103)), [identity(121, null), identity(122, null), identity(122, 33)]);
    assert.ok(await page.$("[data-episode-link]:focus mark"));
    assert.ok(questions.slice(100, 102).every(row => !row.video));
    for (const expected of ["102 title", "103 title"]) {
      await page.keyboard.press("Tab");
      assert.equal(await focus(page), expected);
    }
    await clear();
    await page.select(sort, "newest");
    await page.type(input, "ski");
    await append(page, "Enter", 200);
    const ski = identify(await results(page));
    assert.equal(new Set(ski.map(pair => JSON.stringify(pair))).size, 200);
    assert.deepEqual(ski[97], identity(169, null));
    assert.deepEqual(ski.slice(99, 101), [identity(167, 34), identity(167, 51)]);
    await clear();
    await page.select(sort, "newest");
    await page.type(input, "fas");
    await append(page, "Space", 101);
    const final = (await results(page))[100];
    assert.deepEqual(identify([final]), [identity(8, 25)]);
    assert.equal(new URL(final.href).searchParams.get("q"), "fas");
    const row = source(8, 25);
    const target = [videoTarget(row.video_url)[0], row.start_seconds];
    assert.deepEqual(videoTarget(final.video), target);
    const navigations = [];
    const onRequest = request => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations.push(request.url());
    };
    page.on("request", onRequest);
    const video = await watch(page, () => page.click("[data-result-item]:last-child [data-video-link]"));
    assert.equal(video.targets, 1);
    assert.equal(video.urls.length, 1);
    assert.deepEqual(videoTarget(video.urls[0]), target);
    assert.deepEqual(navigations, []);
    await Promise.all([page.waitForNavigation(), page.click("[data-result-item]:last-child [data-episode-link]")]);
    page.off("request", onRequest);
    assert.deepEqual(navigations, [final.href]);
    assert.equal(page.url(), final.href);
    assert.ok(await page.$eval("#episode-question-list", list => !list.children[24].hidden));
  }

  await search(page, { episode: 276, sort: "newest" });
  await checkCount(page, 100, 100);
  for (const [q, total] of [["separation", 100], ["mummies", 47], ["zzzzzzz", 0]]) {
    await clear();
    await page.select(sort, "newest");
    await page.type(input, q);
    await checkCount(page, total, total);
  }
  await search(page, { q: "Exodus 1:1" });
  await expandAll(page);
  await checkCount(page, 366, 366);
  const order = identify(await results(page));
  assert.equal(new Set(order.map(pair => JSON.stringify(pair))).size, 366);
  assert.deepEqual(order[0], identity(281, 66));
  return { order, viewports: [desktop, mobile], grouped: { questions: 235, ski: 200, fas: 101, separation: 100 } };
};
