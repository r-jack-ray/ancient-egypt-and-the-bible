(function () {
  var root = document.querySelector("[data-question-search]");
  var template = document.getElementById("question-result-template");
  var episodeTemplate = document.getElementById("episode-result-template");
  var core = window.QuestionSearchCore;

  if (!root || !template || !episodeTemplate || !core) {
    return;
  }

  var basePath = root.getAttribute("data-base-path") || "/";
  var input = root.querySelector("[data-search-input]");
  var episodeFilter = root.querySelector("[data-episode-filter]");
  var sortControl = root.querySelector("[data-sort-control]");
  var clearButton = root.querySelector("[data-clear-search]");
  var loadMoreButton = root.querySelector("[data-load-more]");
  var resultList = root.querySelector("[data-search-results]");
  var resultCount = root.querySelector("[data-result-count]");
  var emptyState = root.querySelector("[data-empty-state]");
  var batchSize = 100;
  var currentEntries = [];
  var currentHighlightModel = null;
  var currentSearchUrl = "";
  var questionBySearchId = {};
  var questions = [];
  var miniSearch = null;
  var searchReady = false;
  var normalize = core.normalize;
  var searchAliasIndex = core.createSearchAliasIndex({});
  var controls = [input, episodeFilter, sortControl, clearButton, loadMoreButton].filter(Boolean);

  function siteUrl(path) {
    return basePath.replace(/\/?$/, "/") + (path || "").replace(/^\/+/, "");
  }

  function resolveSearchUrl(value, fallbackPath) {
    var path = value || fallbackPath;
    if (/^(?:https?:)?\/\//.test(path) || path.charAt(0) === "/") {
      return path;
    }
    return siteUrl(path);
  }

  function addCurrentSearchQuery(url) {
    var query = input ? input.value.trim() : "";
    if (!query) {
      return url;
    }

    try {
      var resolved = new URL(url, window.location.origin);
      resolved.searchParams.set("q", query);
      if (/^(?:https?:)?\/\//.test(url)) {
        return resolved.href;
      }
      return resolved.pathname + resolved.search + resolved.hash;
    } catch (error) {
      var separator = url.indexOf("?") === -1 ? "?" : "&";
      return url + separator + "q=" + encodeURIComponent(query);
    }
  }

  function setControlsDisabled(disabled) {
    controls.forEach(function (control) {
      control.disabled = disabled;
    });
  }

  function setStatus(message) {
    if (resultList) {
      resultList.textContent = "";
    }
    if (resultCount) {
      resultCount.textContent = message;
    }
    if (loadMoreButton) {
      loadMoreButton.hidden = true;
    }
    if (emptyState) {
      emptyState.hidden = true;
    }
  }

  function setError(message) {
    setStatus("");
    if (resultCount) {
      resultCount.textContent = "Search unavailable";
    }
    if (emptyState) {
      emptyState.textContent = message;
      emptyState.hidden = false;
    }
  }

  function fetchJson(url) {
    return fetch(url, { credentials: "same-origin" }).then(function (response) {
      if (!response.ok) {
        throw new Error("HTTP " + response.status + " for " + url);
      }
      return response.json();
    });
  }

  function loadMiniSearchIndex(indexData) {
    var MiniSearchConstructor = window.MiniSearch || (typeof MiniSearch === "function" ? MiniSearch : null);
    var options = core.createMiniSearchOptions();

    if (typeof MiniSearchConstructor !== "function") {
      return Promise.reject(new Error("MiniSearch did not load."));
    }

    if (typeof MiniSearchConstructor.loadJSAsync === "function") {
      return MiniSearchConstructor.loadJSAsync(indexData, options);
    }

    if (typeof MiniSearchConstructor.loadJS === "function") {
      return Promise.resolve(MiniSearchConstructor.loadJS(indexData, options));
    }

    if (typeof MiniSearchConstructor.loadJSON === "function") {
      return Promise.resolve(MiniSearchConstructor.loadJSON(JSON.stringify(indexData), options));
    }

    return Promise.reject(new Error("MiniSearch cannot deserialize the prebuilt index."));
  }

  function prepareDisplayRows(rows, episodeOrder) {
    var orderByPath = new Map(episodeOrder.map(function (path, index) {
      return [path, index];
    }));
    questionBySearchId = {};
    questions = rows || [];
    questions.forEach(function (row) {
      row.episode_order = orderByPath.has(row.content_path) ? orderByPath.get(row.content_path) : episodeOrder.length;
      questionBySearchId[row.search_id] = row;
    });
  }

  function scoreRow(row, matchModel) {
    if (!matchModel.tokens.length) {
      return 1;
    }

    var title = normalize(row.episode_title);
    var question = normalize(row.question);
    var answer = normalize(row.short_answer);
    var expandedAnswer = normalize(row.expanded_answer);
    var query = matchModel.query;

    var score = 10;
    if (question.indexOf(query) !== -1) {
      score += 80;
    }
    if (title.indexOf(query) !== -1) {
      score += 45;
    }
    if (answer.indexOf(query) !== -1) {
      score += 25;
    }
    if (expandedAnswer.indexOf(query) !== -1) {
      score += 12;
    }

    matchModel.tokens.forEach(function (token) {
      if (question.indexOf(token) !== -1) {
        score += 8;
      }
      if (answer.indexOf(token) !== -1) {
        score += 4;
      }
      if (title.indexOf(token) !== -1) {
        score += 5;
      }
      if (expandedAnswer.indexOf(token) !== -1) {
        score += 2;
      }
    });

    return score;
  }

  function exactBoost(row, matchModel) {
    if (!matchModel.tokens.length) {
      return 0;
    }

    var title = normalize(row.episode_title);
    var question = normalize(row.question);
    var answer = normalize(row.short_answer);
    var expandedAnswer = normalize(row.expanded_answer);
    var query = matchModel.query;
    var score = 0;

    if (question.indexOf(query) !== -1) {
      score += 8;
    }
    if (title.indexOf(query) !== -1) {
      score += 5;
    }
    if (answer.indexOf(query) !== -1) {
      score += 3;
    }
    if (expandedAnswer.indexOf(query) !== -1) {
      score += 1.5;
    }

    matchModel.tokens.forEach(function (token) {
      if (question.indexOf(token) !== -1) {
        score += 1.5;
      }
      if (title.indexOf(token) !== -1) {
        score += 1;
      }
      if (answer.indexOf(token) !== -1) {
        score += 0.75;
      }
      if (expandedAnswer.indexOf(token) !== -1) {
        score += 0.35;
      }
    });

    return score;
  }

  function fallbackSearch(matchModel) {
    var scored = [];

    questions.forEach(function (row) {
      if (!matchesFilters(row)) {
        return;
      }

      var entry = core.createSearchEntry(row, matchModel);
      if (entry) {
        entry.score = scoreRow(row, matchModel);
        entry.exactReference = core.hasExactReference(row, matchModel.reference);
        scored.push(entry);
      }
    });

    return scored;
  }

  function searchQuestions(matchModel) {
    if (!matchModel.tokens.length || !miniSearch) {
      return fallbackSearch(matchModel);
    }

    var entries = core.searchIndex(miniSearch, questionBySearchId, matchModel, matchesFilters);
    entries.forEach(function (entry) {
      entry.score += exactBoost(entry.row, matchModel);
    });
    return entries;
  }

  function matchesFilters(row) {
    var episode = episodeFilter ? parseInt(episodeFilter.value, 10) : NaN;
    if (!Number.isNaN(episode) && row.episode_number !== episode) {
      return false;
    }

    return true;
  }

  function setText(selector, value, node) {
    var target = node.querySelector(selector);
    if (target) {
      target.textContent = value || "";
    }
  }

  function appendHighlightedText(target, value, highlightModel) {
    var text = value || "";
    var matches = core.getHighlightSpans(text, highlightModel);

    target.textContent = "";
    if (!matches.length) {
      target.textContent = text;
      return;
    }

    var cursor = 0;
    matches.forEach(function (match) {
      if (match.start > cursor) {
        target.appendChild(document.createTextNode(text.slice(cursor, match.start)));
      }
      var marker = document.createElement("mark");
      marker.textContent = text.slice(match.start, match.end);
      target.appendChild(marker);
      cursor = match.end;
    });

    if (cursor < text.length) {
      target.appendChild(document.createTextNode(text.slice(cursor)));
    }
  }

  function hasExpandedAnswerOnlyMatch(row, highlightModel) {
    if (!row.expanded_answer || !highlightModel) {
      return false;
    }

    return core.hasUnrepresentedHighlightMatch(row.expanded_answer, [
      row.question,
      row.short_answer
    ].join(" "), highlightModel);
  }

  function appendResultBatch() {
    var start = resultList.childElementCount;
    var batch = document.createDocumentFragment();
    var highlightModel = currentHighlightModel;

    currentEntries.slice(start, start + batchSize).forEach(function (entry) {
      var row = entry.row;
      var fragment = (entry.episodeOnly ? episodeTemplate : template).content.cloneNode(true);
      var item = fragment.querySelector("[data-result-item]");
      var episodeLink = fragment.querySelector("[data-episode-link]");
      var videoLink = fragment.querySelector("[data-video-link]");
      var questionNode = fragment.querySelector("[data-result-question]");
      var answerNode = fragment.querySelector("[data-result-answer]");
      var expandedAnswerNode = fragment.querySelector("[data-result-expanded-answer]");

      var label = row.is_numbered ? "Livestream #" + row.episode_number : "Livestream";
      setText("[data-result-meta]", entry.episodeOnly ? label : label + " · question " + row.row_index, fragment);

      if (episodeLink) {
        var url = siteUrl(row.content_path);
        episodeLink.href = entry.forwardQuery ? addCurrentSearchQuery(url) : url;
        appendHighlightedText(episodeLink, row.episode_title || "Question page", highlightModel);
      }
      if (videoLink) {
        videoLink.href = row.video_url;
        videoLink.setAttribute("aria-label", "Watch video at " + row.time_label);
        videoLink.title = "Watch video at " + row.time_label;
        videoLink.textContent = "";
        var videoLabel = document.createElement("span");
        var videoTime = document.createElement("strong");
        videoLabel.textContent = "Watch";
        videoTime.textContent = row.time_label;
        videoLink.appendChild(videoLabel);
        videoLink.appendChild(videoTime);
      }
      if (questionNode) {
        appendHighlightedText(questionNode, row.question, highlightModel);
      }
      if (answerNode) {
        appendHighlightedText(answerNode, row.short_answer, highlightModel);
      }
      if (expandedAnswerNode) {
        var showExpandedAnswer = hasExpandedAnswerOnlyMatch(row, highlightModel);
        expandedAnswerNode.hidden = !showExpandedAnswer;
        if (showExpandedAnswer) {
          appendHighlightedText(expandedAnswerNode, row.expanded_answer, highlightModel);
        } else {
          expandedAnswerNode.textContent = "";
        }
      }

      if (item) {
        batch.appendChild(item);
      }
    });

    var firstAdded = batch.firstElementChild;
    resultList.appendChild(batch);
    var shown = resultList.childElementCount;
    var total = currentEntries.length;
    if (resultCount) {
      resultCount.textContent = shown.toLocaleString() + " of " + total.toLocaleString() + " results";
    }
    if (emptyState) {
      emptyState.hidden = total !== 0;
    }
    // Move focus off Show more before hiding it, even for the last batch.
    if (start && firstAdded) {
      firstAdded.querySelector("[data-episode-link]").focus({ preventScroll: true });
      firstAdded.scrollIntoView({ block: "start", inline: "nearest" });
    }
    if (loadMoreButton) {
      loadMoreButton.hidden = shown >= total;
    }
  }

  function searchUrl() {
    var params = new URLSearchParams();
    if (input && input.value.trim()) {
      params.set("q", input.value.trim());
    }
    if (episodeFilter && episodeFilter.value.trim()) {
      params.set("episode", episodeFilter.value.trim());
    }
    if (sortControl && sortControl.value !== "relevance") {
      params.set("sort", sortControl.value);
    }

    var query = params.toString();
    return window.location.pathname + (query ? "?" + query : "");
  }

  function updateUrl() {
    currentSearchUrl = searchUrl();
    window.history.replaceState({}, "", currentSearchUrl);
  }

  function applySearch() {
    if (!searchReady) {
      return;
    }

    var matchModel = core.createSearchMatchModel(input ? input.value : "", searchAliasIndex);
    var highlightModel = matchModel.highlightModel;
    var scored = searchQuestions(matchModel);
    var sortMode = sortControl ? sortControl.value : "relevance";

    var compare = sortMode === "oldest" ? core.compareByOldest :
      sortMode === "time" ? core.compareByTime : core.compareByNewest;
    scored.sort(function (a, b) {
      if (matchModel.tokens.length && sortMode === "relevance") {
        return core.compareByRelevance(a, b);
      }
      return compare(a.row, b.row) || core.compareByNewest(a.row, b.row);
    });

    currentEntries = matchModel.tokens.length ? core.groupSearchEntries(scored) : scored;
    currentHighlightModel = highlightModel;
    resultList.textContent = "";
    appendResultBatch();
    updateUrl();
  }

  function hydrateFromUrl() {
    var params = new URLSearchParams(window.location.search);
    if (input && params.has("q")) {
      input.value = params.get("q");
    }
    if (episodeFilter && params.has("episode")) {
      episodeFilter.value = params.get("episode");
    }
    if (sortControl && params.has("sort")) {
      sortControl.value = params.get("sort");
    }
  }

  [input, episodeFilter, sortControl].forEach(function (control) {
    if (control) {
      // A text or number change on blur can detach the pressed link before click.
      control.addEventListener(control === sortControl ? "change" : "input", function () {
        if (searchUrl() === currentSearchUrl) {
          return;
        }
        applySearch();
      });
    }
  });

  if (clearButton) {
    clearButton.addEventListener("click", function () {
      if (input) {
        input.value = "";
      }
      if (episodeFilter) {
        episodeFilter.value = "";
      }
      if (sortControl) {
        sortControl.value = "relevance";
      }
      applySearch();
      if (input) {
        input.focus();
      }
    });
  }

  if (loadMoreButton) {
    loadMoreButton.addEventListener("click", appendResultBatch);
  }

  hydrateFromUrl();
  setControlsDisabled(true);
  setStatus("Loading search index...");

  Promise.all([
    fetchJson(resolveSearchUrl(root.getAttribute("data-search-manifest-url"), "search/manifest.json")),
    fetchJson(resolveSearchUrl(root.getAttribute("data-search-docs-url"), "search/docs.json")),
    fetchJson(resolveSearchUrl(root.getAttribute("data-search-index-url"), "search/index.json"))
  ]).then(function (results) {
    var manifest = results[0] || {};
    var docs = results[1] || [];
    var indexData = results[2] || {};

    searchAliasIndex = core.createSearchAliasIndex(manifest.alias_config || {});
    prepareDisplayRows(docs, manifest.episode_order || []);
    return loadMiniSearchIndex(indexData);
  }).then(function (loadedMiniSearch) {
    miniSearch = loadedMiniSearch;
    searchReady = true;
    setControlsDisabled(false);
    applySearch();
  }).catch(function (error) {
    setControlsDisabled(true);
    setError("Search index files could not be loaded. " + (error && error.message ? error.message : ""));
  });
})();
