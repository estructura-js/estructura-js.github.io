// Shared by the browser test pages: record checks, then post them to tests/browser/run.js.
(function () {
  var cases = [];
  window.T = {
    // Origin of the second test server (another origin than the page)
    other: new URLSearchParams(location.search).get('other') || '',
    check: function (name, ok, detail) {
      cases.push({ name: name, ok: !!ok, detail: ok ? undefined : JSON.stringify(detail, function (key, value) {
        return value && value.nodeType ? '<' + value.nodeName + '>' : value;
      }) });
    },
    // The checks recorded until now; with an argument, it starts with those of a previous load of the page
    cases: function (previous) {
      if (previous) { cases = previous.concat(cases); }
      return cases;
    },
    wait: function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    },
    done: function (fatal) {
      // The stack of Firefox does not have the message
      var stack = String((fatal && fatal.stack) || '');
      var body = fatal ? { fatal: stack.indexOf(String(fatal)) === -1 ? fatal + '\n' + stack : stack } : { cases: cases };
      fetch('/result', { method: 'POST', body: JSON.stringify(body) });
    }
  };
})();
