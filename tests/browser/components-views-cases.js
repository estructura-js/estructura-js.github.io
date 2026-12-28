// Components extension: views that replace one another, requests that the browser cancels, retries, the address that
// identifies each file, and coordinators inside others. Components named "slow..." answer late, and the JS of the ones
// named "once..." fails the first time (run.js).
(async function () {
  // Kept: one of the checks replaces the whole <body>
  var stage = document.createElement('div');
  document.body.appendChild(stage);
  _components({ origin: '/c/' });

  var states = [], requested = [];
  function record(id, state) { states.push(id + ':' + state); }
  _components._registerStateObserver(record);
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    requested.push(url);
    return open.apply(this, arguments);
  };

  function make(html) {
    var holder = document.createElement('div');
    holder.innerHTML = html;
    return stage.appendChild(holder.firstElementChild);
  }

  function ran(name) {
    return (window.__ran && window.__ran[name]) || 0;
  }

  function status(id) {
    var inst = _components.get(id);
    return inst ? (inst.status ? inst.status() : 'coordinator') : 'none';
  }

  // The states of the IDs that start with "prefix", in order
  function seen(prefix) {
    return states.filter(function (entry) { return entry.indexOf(prefix) === 0; }).join(' ');
  }

  function requests(url) {
    return requested.filter(function (entry) { return entry === url; }).length;
  }

  // "ms" is for a computer with little else to do: a busy one has three times longer
  async function waitFor(condition, ms) {
    var start = Date.now();
    while (!condition() && Date.now() - start < (ms || 3000) * 3) { await T.wait(20); }
    return condition();
  }

  // Runs fn with the console captured: ["warn: text", ...]
  async function captured(fn) {
    var saved = { warn: console.warn, error: console.error }, messages = [];
    ['warn', 'error'].forEach(function (type) {
      console[type] = function () { messages.push(type + ': ' + [].slice.call(arguments).map(String).join(' ')); };
    });
    try { await fn(); }
    finally { console.warn = saved.warn; console.error = saved.error; }
    return messages;
  }

  // A failed block is reported as a failed check instead of stopping the page
  async function block(name, fn) {
    try { await fn(); }
    catch (e) { T.check(name, false, { threw: String((e && e.stack) || e) }); }
  }

  try {
    await block('X-CMP-1: a view rendered again', async function () {
      var view = make('<main></main>');
      function render(html) {
        view.innerHTML = html;
        _components.scan(view);
      }
      var home = '<div data-e-components="v1home" data-e-components-order="slow100v1a, slow100v1b"><nav data-e-component="slow100v1a" data-e-component-id="v1menu"></nav>' +
        '<section data-e-component="slow100v1b" data-e-component-id="v1panel" data-e-component-required="v1menu"></section></div>';
      var messages = await captured(async function () {
        render(home);
        await T.wait(30);
        states.length = 0;
        render(home);
        await waitFor(function () { return /v1home:(ready|failed)/.test(seen('v1home')); });
      });
      T.check('X-CMP-1: rendered again while it was loading, with the same IDs', messages.length === 0 && status('v1panel') === 'ready' &&
        seen('v1') === 'v1home:loading v1menu:loading v1menu:ready v1panel:loading v1panel:ready v1home:ready', { states: states.slice(), messages: messages });

      // Another view, with the ID of one of the components of the previous one, which was ready
      render('<div data-e-components="v1one" data-e-components-order="v1nav"><nav data-e-component="v1nav" data-e-component-id="v1bar"></nav></div>');
      await waitFor(function () { return /v1one:(ready|failed)/.test(seen('v1one')); });
      states.length = 0;
      messages = await captured(async function () {
        render('<div data-e-components="v1other" data-e-components-order="v1list+v1nav"><p data-e-component="v1list" data-e-component-required="v1bar"></p><nav data-e-component="v1nav" data-e-component-id="v1bar"></nav></div>');
        await waitFor(function () { return /v1other:(ready|failed)/.test(seen('v1other')); });
      });
      var received = 0, bar = _components.get('v1bar');
      if (bar) { bar.on('ping', function () { received++; }); }
      _components.emit('v1bar', 'ping');
      T.check('X-CMP-1: another view that uses one of its IDs, also as a dependency of the same step', messages.length === 0 && received === 1 && status('v1list') === 'ready' &&
        states.indexOf('v1bar:ready') !== -1 && states.indexOf('v1bar:ready') < states.indexOf('v1list:ready') && bar.element === view.querySelector('nav'), { states: states.slice(), messages: messages, received: received });

      // Taken out and put back in the same task (moved, sorted), while another one starts
      var moved = make('<section><div data-e-component="v1moved"></div></section>'), el = moved.firstChild, inst = _components(el).ref();
      await waitFor(function () { return inst.status() === 'ready'; });
      moved.removeChild(el);
      _components(make('<div data-e-component="v1free"></div>'));
      moved.appendChild(el);
      await waitFor(function () { return status('v1free') === 'ready'; });
      T.check('Control: one that is moved in the same task keeps its instance', _components.get('v1moved') === inst && inst.status() === 'ready', status('v1moved'));
    });

    await block('X-CMP-2: the browser cancels the requests', async function () {
      var failed = [], again, messages = await captured(async function () {
        var inst = _components(make('<div data-e-component="slow300cancel" data-e-component-order="js">before</div>')).ref();
        inst.on('error', function (err) { failed.push(err.message); });
        var spare = _components(make('<div data-e-component="slow300cancel2" data-e-component-order="js" data-e-component-fallback="fbk2"></div>')).ref();
        await T.wait(50);
        window.stop();
        await waitFor(function () { return failed.length && status(spare.id) === 'ready'; });
        again = _components(make('<div data-e-component="slow300cancel" data-e-component-id="cancel_again" data-e-component-order="js"></div>')).ref();
        await waitFor(function () { return again.status() === 'ready'; });
      });
      T.check('X-CMP-2: a request that the browser cancels is a load that fails: its error, its fallback, and it can be tried again',
        /The browser canceled the request of \/c\/slow300cancel\/\.js/.test(failed.join()) && status('slow300cancel') === 'failed' && ran('fbk2') === 1 && again.status() === 'ready' && ran('slow300cancel') === 1,
        { failed: failed, messages: messages, again: again && again.status() });
    });

    await block('X-CMP-4: children that the page changes while the previous step loads', async function () {
      var el = make('<div data-e-components="v4" data-e-components-order="slow200v4a, v4news, throws, v4last"><i data-e-component="slow200v4a"></i>' +
        '<div data-e-component="v4news">old</div><div data-e-component="throws" data-e-component-id="v4gone" data-e-component-required="true"></div><i data-e-component="v4last"></i></div>');
      var old = el.querySelector('[data-e-component=v4news]');
      var messages = await captured(async function () {
        _components(el);
        old.outerHTML = '<div data-e-component="v4news">new</div>';
        el.removeChild(el.querySelector('[data-e-component=throws]'));
        await waitFor(function () { return /v4:(ready|failed)/.test(seen('v4:')); });
      });
      T.check('X-CMP-4: one that is rendered again is loaded in its new element', el.querySelector('[data-e-component=v4news]').innerHTML === '<b>v4news</b>' && old.innerHTML === 'old' && ran('v4news') === 1, el.innerHTML);
      T.check('X-CMP-4: one that is removed is not loaded, and its coordinator goes on', /v4:ready/.test(seen('v4:')) && status('v4gone') === 'none' && status('v4last') === 'ready' &&
        messages.length === 1 && /"throws" is in the order of the coordinator "v4", but none/.test(messages[0]), { states: seen('v4'), messages: messages });
    });

    await block('X-CMP-5: trying again', async function () {
      var el = make('<div data-e-component="once_a" data-e-component-order="js"></div>'), attempts = 0, last;
      function attempt() {
        attempts++;
        last = _components(el).ref();
        last.on('error', function () { if (attempts < 3) { attempt(); } });
      }
      await captured(async function () {
        attempt();
        await waitFor(function () { return last.status() === 'ready'; });
      });
      T.check('X-CMP-5: from the "error" listener, it makes a new request', attempts === 2 && ran('once_a') === 1 && requests('/c/once_a/.js') === 2, { attempts: attempts, requests: requests('/c/once_a/.js') });

      var dash = make('<div data-e-components="v5" data-e-components-order="v5ok, once_b, v5last"><i data-e-component="v5ok" data-e-component-order="js"></i>' +
        '<i data-e-component="once_b" data-e-component-id="v5kpis" data-e-component-order="js" data-e-component-required="true"></i><i data-e-component="v5last" data-e-component-required="v5kpis"></i></div>');
      await captured(async function () {
        _components(dash);
        await waitFor(function () { return /v5:failed/.test(seen('v5:')); });
      });
      var first = _components.get('v5ok');
      states.length = 0;
      var messages = await captured(async function () {
        _components(dash);
        await waitFor(function () { return /v5:(ready|failed)/.test(seen('v5:')); });
      });
      T.check('X-CMP-5: a coordinator started again keeps its ID, and tries the children that failed, with theirs', messages.length === 0 && seen('v5') === 'v5:loading v5kpis:loading v5kpis:ready v5last:loading v5last:ready v5:ready' && ran('once_b') === 1, { states: states.slice(), messages: messages });
      T.check('Control: the ones that were ready are kept', _components.get('v5ok') === first && first.status() === 'ready' && ran('v5ok') === 1, ran('v5ok'));
    });

    await block('X-CMP-6: the address of a file', async function () {
      var styles = document.head.querySelectorAll('style').length;
      for (var src of ['/c/v6same/', location.origin + '/c/v6same/', '../c/v6same/', '/c/x/../v6same']) {
        _components(make('<div data-e-component="v6same" data-e-component-src="' + src + '" data-e-component-id="v6_' + requested.length + '"></div>'));
        await waitFor(function () { return stage.lastElementChild.innerHTML === '<b>v6same</b>'; });
      }
      await T.wait(50);
      T.check('X-CMP-6: the same file written in several ways is applied once', ran('v6same') === 1 && document.head.querySelectorAll('style').length === styles + 1 && requested.filter(function (url) { return /v6same.*\.js$/.test(url); }).length === 1,
        requested.filter(function (url) { return /v6same/.test(url); }));

      // The same relative address in two pages: "/c/PGk-SGk8L2k-/.html" and "/h/c/PGk-SGk8L2k-/.html" (see run.js)
      var address = location.pathname + location.search, contents = [];
      for (var page of ['/', '/h/']) {
        history.pushState(null, '', page);
        var el = make('<div data-e-component="v6page" data-e-component-id="v6page' + contents.length + '" data-e-component-src="./c/PGk-SGk8L2k-/" data-e-component-order="html"></div>');
        _components(el);
        await waitFor(function () { return el.firstElementChild; });
        contents.push(el.innerHTML);
      }
      history.pushState(null, '', address);
      T.check('X-CMP-6: the same relative address in another page is another file', contents.join() === '<b>PGk-SGk8L2k-</b>,<i>Hi</i>', contents);
    });

    await block('X-CMP-7: what has already happened when something starts', async function () {
      var splash = make('<div data-e-component="v7splash"></div>');
      _components(splash);
      await waitFor(function () { return status('v7splash') === 'ready'; });
      await captured(async function () {
        _components(make('<div data-e-component="slow200Throws" data-e-component-id="v7shop" data-e-component-order="js" data-e-component-required="v7splash" data-e-component-fallback="v7lite"></div>'));
        splash.parentNode.removeChild(splash);
        await waitFor(function () { return /v7shop:(ready|failed)/.test(seen('v7shop')); });
      });
      T.check('X-CMP-7: a fallback starts although a dependency, which was ready, has left the page', status('v7shop') === 'ready' && ran('v7lite') === 1, seen('v7'));

      // The JS of the component starts, with scan(), the coordinator that its own coordinator starts next
      window.__scan = function () { _components.scan(document.querySelector('[data-e-component=scans]')); };
      var html = btoa('<div data-e-components="v7inner" data-e-components-order="slow100v7"><i data-e-component="slow100v7"></i></div>').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
      var messages = await captured(async function () {
        _components(make('<div data-e-components="v7app" data-e-components-order="scans, v7end"><div data-e-component="scans" data-e-component-src="/h/scans/' + html + '/"></div><i data-e-component="v7end"></i></div>'));
        await waitFor(function () { return /v7app:(ready|failed)/.test(seen('v7app')); });
      });
      T.check('X-CMP-7: a nested coordinator that the JS of its component has started is waited for, not started again', messages.length === 0 &&
        states.filter(function (entry) { return /^(v7inner|v7app|v7end)/.test(entry); }).join(' ') === 'v7app:loading v7inner:loading v7inner:ready v7end:loading v7end:ready v7app:ready', { states: seen('v7'), messages: messages });
    });

    await block('X-CMP-8: coordinators inside others', async function () {
      function levels(id, depth, named) {
        var html = '';
        for (var level = depth; level > 0; level--) {
          html = '<div data-e-components="' + (named || level === 1 ? id + 'c' + level : '') + '" data-e-components-order="' + id + level + '"><i data-e-component="' + id + level + '"></i>' + html + '</div>';
        }
        return html;
      }
      function ready(id, depth) {
        for (var level = 1, text = ''; level <= depth; level++) { text += status(id + level) === 'ready' ? 1 : 0; }
        return text;
      }
      var results = {}, messages = await captured(async function () {
        _components(make(levels('v8a', 4, true)));
        _components(make(levels('v8b', 4, false)));
        _components.scan(make('<section>' + levels('v8c', 4, true) + '</section>'));
        _components.scan(make('<section>' + levels('v8d', 4, false) + '</section>'));
        // The coordinator above waits for all of them
        var html = btoa(levels('v8e', 4, true)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
        _components(make('<div data-e-components="v8app" data-e-components-order="v8shell, v8last"><div data-e-component="v8shell" data-e-component-src="/h/v8shell/' + html + '/"></div><i data-e-component="v8last"></i></div>'));
        await waitFor(function () { return ['v8a', 'v8b', 'v8c', 'v8d', 'v8e'].every(function (id) { return ready(id, 4) === '1111'; }) && /v8app:ready/.test(seen('v8app')); });
      });
      ['v8a', 'v8b', 'v8c', 'v8d', 'v8e'].forEach(function (id) { results[id] = ready(id, 4); });
      T.check('X-CMP-8: each one starts the ones that it has, at any depth, with or without a name', messages.length === 0 && Object.keys(results).every(function (id) { return results[id] === '1111'; }), { results: results, messages: messages });
      T.check('X-CMP-8: the coordinator above waits for all of them', states.indexOf('v8e4:ready') !== -1 && states.indexOf('v8e4:ready') < states.indexOf('v8last:loading'), seen('v8'));

      // A failure at the last level is also of the ones above that wait for it
      var broken = btoa('<div data-e-components="v8x" data-e-components-order=""><div data-e-components="v8y" data-e-components-order=""><div data-e-components="v8z" data-e-components-order="throws"><i data-e-component="throws" data-e-component-id="v8bad" data-e-component-required="true"></i></div></div></div>').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
      await captured(async function () {
        _components(make('<div data-e-components="v8fails" data-e-components-order="v8shell2, v8never"><div data-e-component="v8shell2" data-e-component-src="/h/v8shell2/' + broken + '/"></div><i data-e-component="v8never"></i></div>'));
        await waitFor(function () { return /v8fails:(ready|failed)/.test(seen('v8fails')); });
      });
      T.check('X-CMP-8: and a failure in the last one reaches it', /v8fails:failed/.test(seen('v8fails')) && status('v8never') === 'none', seen('v8'));

      // A coordinator without a name inside another one that has finished: nobody starts it
      var holder = make('<section>' + levels('v8g', 2, false) + '</section>');
      messages = await captured(async function () {
        _components.scan(holder);
        await waitFor(function () { return ready('v8g', 2) === '11'; });
        holder.querySelector('[data-e-components=""]').appendChild(document.createElement('div')).setAttribute('data-e-components', '');
        _components.scan(holder);
      });
      T.check('Control: scan() says that it has not started one that is added to one without a name that has finished', messages.length === 1 && /nothing was started/.test(messages[0]), messages);
    });

    await block('X-CMP-9: the order of the events', async function () {
      var received = [], base = _components(make('<div data-e-component="slow100v9" data-e-component-id="v9base"></div>')).ref();
      ['early', 'late'].forEach(function (name) { base.on(name, function (data) { received.push(data); }); });
      _components(make('<div data-e-component="v9user" data-e-component-required="v9base" data-e-component-order="js"></div>'));
      _components._registerStateObserver(function sends(id, state) {
        if (id !== 'v9user' || state !== 'loading') { return; }
        // It is "loading" since it began to wait: it sends its event when the component it waited for is ready
        _components._registerStateObserver(function when_ready(other, now) {
          if (other === 'v9base' && now === 'ready') { _components.emit('v9base', 'late', 'dependent'); _components._unregisterStateObserver(when_ready); }
        });
        _components._unregisterStateObserver(sends);
      });
      _components._registerStateObserver(function direct(other, now) {
        if (other === 'v9base' && now === 'ready') { _components.emit('v9base', 'late', 'when ready'); _components._unregisterStateObserver(direct); }
      });
      for (var i = 1; i <= 50; i++) { _components.emit('v9base', 'early', i); }
      await waitFor(function () { return received.length >= 51; });
      _components.emit('v9base', 'late', 'after');
      T.check('X-CMP-9: what is sent when it becomes ready goes after what was waiting, also with a full queue', received.length === 52 && received.slice(0, 3).join() === '1,2,3' && received.slice(-2).join() === 'when ready,after', received.slice(-4));
    });

    await block('X-CMP-10: the limit of the cache', async function () {
      var i, total = 130;
      function load(n) { return _components(make('<div data-e-component="v10_' + n + '" data-e-component-id="v10_' + n + '_' + requested.length + '" data-e-component-order="html"></div>')).ref(); }
      var loads = [];
      for (i = 0; i < total; i++) { loads.push(load(i)); }
      await waitFor(function () { return loads.every(function (inst) { return inst.status() === 'ready'; }); });
      load('more');
      await captured(function () { load(20); load(total - 1); });
      await T.wait(100);
      T.check('X-CMP-10: after many loads at the same time, only the last 100 files are kept', requests('/c/v10_20/.html') === 2 && requests('/c/v10_' + (total - 1) + '/.html') === 1, [requests('/c/v10_20/.html'), requests('/c/v10_' + (total - 1) + '/.html')]);
    });

    await block('X-CMP-12: an element that is not in the page', async function () {
      var el = document.createElement('div'), inst, messages;
      messages = await captured(async function () {
        inst = _components(el, { component: 'v12a' }).ref();
        await waitFor(function () { return inst.status() === 'ready'; });
      });
      stage.appendChild(el);
      await T.wait(20);
      T.check('Control: it can load before it is added', messages.length === 0 && _components.get('v12a') === inst && inst.status() === 'ready', messages);
      messages = await captured(async function () {
        inst = _components(document.createElement('div'), { component: 'slow200v12b' }).ref();
        make('<p></p>');
        await T.wait(20);
      });
      T.check('X-CMP-12: if the page changes before, the console says why its instance is destroyed', status('slow200v12b') === 'none' && messages.length === 1 && /"slow200v12b" was destroyed because its element is not in the page/.test(messages[0]), messages);
    });

    await block('X-CMP-13: the "origin" option of a coordinator', async function () {
      _components({ origin: '/none/' });
      try {
        await captured(async function () {
          _components(make('<div><div data-e-component="v13kid"></div><section data-e-components-origin="/c/none/"><div data-e-component="v13own" data-e-components-origin="/c/"></div></section></div>'), { components: 'v13', order: 'v13kid, v13own', origin: '/c' });
          _components(make('<div data-e-component="dualv13" data-e-components="v13dual" data-e-components-order="inner_dualv13"></div>'), { origin: '/c/' });
          await waitFor(function () { return /v13:(ready|failed)/.test(seen('v13:')) && /v13dual:(ready|failed)/.test(seen('v13dual:')) && status('v13own') !== 'loading'; });
        });
      }
      finally { _components({ origin: '/c/' }); }
      T.check('X-CMP-13: its children inherit it, like the attribute', status('v13kid') === 'ready' && status('v13own') === 'ready' && status('inner_dualv13') === 'ready', [status('v13kid'), status('v13own'), status('inner_dualv13')]);
    });

    await block('X-CMP-14: JS that throws an object that is not an Error', async function () {
      var received;
      await captured(async function () {
        _components(make('<div data-e-component="throwsObject" data-e-component-id="v14" data-e-component-order="js"></div>')).ref().on('error', function (err) { received = err; });
        await waitFor(function () { return received; });
      });
      T.check('X-CMP-14: "error" receives an Error, with the object in "cause"', received instanceof Error && received.name === 'v14' && received.cause && received.cause.code === 42, String(received));
    });

    // The part of the address of a component of run.js that gives it this HTML
    function encoded(html) {
      return btoa(html).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    }

    await block('X-CMP-15: elements that leave the page and are in it again when the task ends', async function () {
      function row(text) {
        var el = document.createElement('li');
        el.setAttribute('data-e-component', 'v15row');
        el.setAttribute('data-e-component-order', 'js');
        el.textContent = text;
        return el;
      }
      var list = make('<ul></ul>'), a = row('a'), b = list.appendChild(row('b')), c = list.appendChild(row('c')), rows, received = [], messages;
      await captured(async function () {
        rows = [_components(b).ref(), _components(c).ref()];
        await waitFor(function () { return rows.every(function (inst) { return inst.status() === 'ready'; }); });
      });
      messages = await captured(async function () {
        list.innerHTML = '';
        list.appendChild(a);
        rows.push(_components(a).ref());
        list.appendChild(b);
        list.appendChild(c);
        await waitFor(function () { return rows[2].status() === 'ready'; });
        await T.wait(20);
      });
      rows.forEach(function (inst) {
        inst.on('ping', function () { received.push(inst.element.textContent); });
        _components.emit(inst.id, 'ping');
      });
      T.check('X-CMP-15: a list that is sorted while a row is added keeps the instances of the others, and their IDs', rows.map(function (inst) { return inst.id; }).join() === 'v15row,v15row_1,v15row_2' && received.join() === 'b,c,a' &&
        messages.length === 1 && /Duplicate ID detected for "v15row"\. Automatically registered as "v15row_2"/.test(messages[0]), { ids: rows.map(function (inst) { return inst.id; }), received: received, messages: messages });

      // The same with two that are loading, their events and one that waits for the first of them
      var first = make('<p data-e-component="slow200v15"></p>'), second = document.createElement('p'), one, two, data = [];
      second.setAttribute('data-e-component', 'slow200v15');
      messages = await captured(async function () {
        one = _components(first).ref();
        _components(make('<p data-e-component="v15waits" data-e-component-required="slow200v15"></p>'));
        _components.emit(one.id, 'hello', 'first');
        stage.removeChild(first);
        stage.appendChild(second);
        two = _components(second).ref();
        _components.emit(two.id, 'hello', 'second');
        stage.appendChild(first);
        [one, two].forEach(function (inst, i) { inst.on('hello', function (text) { data.push(i + text); }); });
        await waitFor(function () { return one.status() === 'ready' && two.status() === 'ready' && status('v15waits') === 'ready'; });
      });
      T.check('X-CMP-15: also when they are loading, with the events sent to each one', _components.get('slow200v15') === one && _components.get('slow200v15_1') === two && two.id === 'slow200v15_1' && status('v15waits') === 'ready' &&
        data.sort().join() === '0first,1second' && messages.length === 1, { ids: [one.id, two.id], data: data, messages: messages });

      // A widget that goes from one view to the next one
      var home = '<div data-e-components="v15home" data-e-components-order="v15menu"><nav data-e-component="v15menu"></nav></div>', view = make('<main><section>' + home + '<b data-e-component="v15player"></b></section></main>'), next = document.createElement('section'), player;
      _components.scan(view);
      player = _components(view.querySelector('b')).ref();
      await waitFor(function () { return player.status() === 'ready' && status('v15menu') === 'ready'; });
      messages = await captured(async function () {
        view.innerHTML = '';
        next.innerHTML = home;
        next.appendChild(player.element);
        _components.scan(next);
        view.appendChild(next);
        await waitFor(function () { var menu = _components.get('v15menu'); return menu && menu.element === next.querySelector('nav') && menu.status() === 'ready'; });
      });
      T.check('X-CMP-15: one that goes to the next view, which has the IDs of the previous one', _components.get('v15player') === player && player.status() === 'ready' && _components.get('v15menu').element === next.querySelector('nav') && messages.length === 0, messages);
    });

    await block('X-CMP-16: children that the page changes before their step, and that another one of it requires', async function () {
      var results = {}, changes = {
        removed: function (base) { base.parentNode.removeChild(base); },
        renamed: function (base) {
          var other = base.cloneNode(false);
          other.setAttribute('data-e-component-id', 'v16other');
          base.parentNode.replaceChild(other, base);
        },
        moved: function (base) { stage.appendChild(base); }
      };
      await captured(async function () {
        for (var name in changes) {
          for (var steps of ['user+base', 'base+user']) {
            var id = 'v16' + name + steps.length + steps.charAt(0);
            var el = make('<div data-e-components="' + id + '" data-e-components-order="slow100' + id + ', ' + steps.replace(/\w+/g, id + '$&') + '"><i data-e-component="slow100' + id + '"></i><i data-e-component="' + id + 'base"></i><i data-e-component="' + id + 'user" data-e-component-required="' + id + 'base"></i></div>');
            _components(el);
            changes[name](el.children[1]);
            await waitFor(function () { return /:(ready|failed)/.test(seen(id + ':')); });
            results[name] = (results[name] || '') + [status(id + 'base'), status(id + 'user'), seen(id + ':').split(':').pop()] + ' ';
          }
        }
      });
      T.check('X-CMP-16: with one that is removed, or has another ID, the one that requires it fails instead of waiting forever', results.removed === 'none,failed,failed none,failed,failed ' && results.renamed === 'none,failed,failed none,failed,failed ', results);
      T.check('X-CMP-16: one that has been moved to another place of the page is loaded there', results.moved === 'ready,ready,ready ready,ready,ready ', results);
    });

    await block('X-CMP-17: a coordinator started again, with others inside it', async function () {
      function shell(name, html) { return '<div data-e-component="' + name + '" data-e-component-src="/h/' + name + '/' + encoded(html) + '/"></div>'; }
      // Starts it, waits for its failure and starts it again: the states of the second time
      async function twice(el, id) {
        await captured(async function () {
          _components(el);
          await waitFor(function () { return new RegExp(id + ':failed').test(seen(id + ':')); });
        });
        states.length = 0;
        var messages = await captured(async function () {
          _components(el);
          await waitFor(function () { return /:(ready|failed)/.test(seen(id + ':')); });
        });
        return states.concat(messages).join(' ');
      }
      var result = await twice(make('<div data-e-components="v17a" data-e-components-order="v17shell, once_c">' + shell('v17shell', '<div data-e-components="v17menu" data-e-components-order="v17item"><i data-e-component="v17item"></i></div>') +
        '<i data-e-component="once_c" data-e-component-id="v17report" data-e-component-order="js" data-e-component-required="v17menu"></i></div>'), 'v17a');
      T.check('X-CMP-17: the ones that were ready are kept, with their IDs', result === 'v17a:loading v17report:loading v17report:ready v17a:ready' && status('v17menu') === 'coordinator' && status('v17item') === 'ready', result);

      result = await twice(make('<div data-e-components="v17b" data-e-components-order="v17deep">' + shell('v17deep', '<div data-e-components="v17main" data-e-components-order="v17list"><i data-e-component="v17list"></i><div data-e-components="v17side" data-e-components-order="once_d">' +
        '<i data-e-component="once_d" data-e-component-id="v17news" data-e-component-order="js" data-e-component-required="true"></i></div></div>') + '</div>'), 'v17b');
      T.check('X-CMP-17: the one that failed is tried again, at any depth', result === 'v17b:loading v17side:loading v17news:loading v17news:ready v17side:ready v17b:ready', result);

      // Its first child had been renamed, because another coordinator has one with the same ID
      var other = make('<div data-e-components="v17c" data-e-components-order="v17chart"><i data-e-component="v17chart"></i></div>'), el = make('<div data-e-components="v17d" data-e-components-order="v17chart, once_e"><i data-e-component="v17chart"></i><i data-e-component="once_e" data-e-component-id="v17data" data-e-component-order="js" data-e-component-required="true"></i></div>');
      _components(other);
      await waitFor(function () { return status('v17chart') === 'ready'; });
      result = await twice(el, 'v17d');
      var chart = _components.get('v17chart_1');
      T.check('X-CMP-17: a child that had been renamed is kept', result === 'v17d:loading v17data:loading v17data:ready v17d:ready' && !!chart && chart.element === el.firstChild && ran('v17chart') === 1, result);
      stage.removeChild(other);
      await waitFor(function () { return status('v17c') === 'none'; });
      var messages = await captured(function () { _components(el); });
      T.check('X-CMP-17: and it has its ID when it is free', _components.get('v17chart') === chart && chart.id === 'v17chart' && status('v17chart_1') === 'none' && chart.status() === 'ready' && messages.length === 0, { id: chart && chart.id, messages: messages });

      messages = await captured(function () { _components(el.firstChild); });
      T.check('X-CMP-17: an element that is initialized again keeps its ID', messages.length === 0 && _components.get('v17chart') !== chart && _components.get('v17chart').element === el.firstChild, messages);
    });

    await block('X-CMP-18: views that are started before they are added', async function () {
      var view = make('<main></main>'), html = '<div data-e-components="v18" data-e-components-order="v18menu, v18panel"><i data-e-component="v18menu"></i><i data-e-component="v18panel" data-e-component-required="v18menu"></i></div>';
      var messages = await captured(async function () {
        for (var i = 0; i < 2; i++) {
          var next = document.createElement('div');
          next.innerHTML = html;
          view.innerHTML = '';
          _components.scan(next);
          view.appendChild(next);
        }
        await waitFor(function () { return /v18:(ready|failed)/.test(seen('v18:')); });
      });
      T.check('X-CMP-18: rendered twice in the same task, with the same IDs', messages.length === 0 && seen('v18:') === 'v18:loading v18:loading v18:ready' && status('v18panel') === 'ready', { states: seen('v18'), messages: messages });

      // A component changes the view when it is ready: what is inside it had not started
      view.innerHTML = '<div data-e-components="v18start" data-e-components-order="v18frame"><div data-e-component="v18frame" data-e-component-src="/h/v18frame/' + encoded('<div data-e-components="v18nested" data-e-components-order="v18inner"><i data-e-component="v18inner"></i></div>') + '/"></div></div>';
      messages = await captured(async function () {
        _components.scan(view);
        _components.get('v18frame').on('ready', function () {
          view.innerHTML = '<p data-e-component="v18next"></p>';
          _components(view.firstChild);
        });
        await waitFor(function () { return status('v18next') === 'ready' && status('v18nested') === 'none'; });
      });
      T.check('X-CMP-18: a component that changes the view when it is ready leaves no warnings', status('v18next') === 'ready' && status('v18frame') === 'none' && status('v18nested') === 'none' && messages.length === 0, messages);
    });

    // Starts the coordinators of "next" before it takes the place of what there is in "view"
    function replaceWith(view, next) {
      view.innerHTML = '';
      _components.scan(next);
      view.appendChild(next);
    }

    await block('X-CMP-19: a widget that goes to the next view, and that is in its order', async function () {
      function render(order, children) {
        var next = document.createElement('section');
        next.innerHTML = '<div data-e-components="v19' + order.length + '" data-e-components-order="' + order + '">' + children + '</div>';
        next.firstChild.appendChild(player.element);
        replaceWith(view, next);
      }
      var view = make('<main><div data-e-components="v19" data-e-components-order="v19player"><p data-e-component="v19player"></p></div></main>'), player, received = [], same, messages;
      _components.scan(view);
      await waitFor(function () { return status('v19player') === 'ready'; });
      player = _components.get('v19player');
      player.on('play', function (track) { received.push(track); });

      messages = await captured(async function () {
        render('slow100v19, v19player', '<i data-e-component="slow100v19"></i>');
        same = _components.get('v19player') === player && player.id === 'v19player';
        _components.emit('v19player', 'play', 1);
        same = same && received.length === 1;
        await waitFor(function () { return status('slow100v19') === 'ready'; });
      });
      T.check('X-CMP-19: it keeps its ID, and it receives the events, before its step starts', same && _components.get('v19player') === player && messages.length === 0, { received: received, messages: messages });

      states.length = 0;
      messages = await captured(async function () {
        render('v19controls+v19player, v19end', '<i data-e-component="v19controls" data-e-component-required="v19player"></i><i data-e-component="v19end"></i>');
        await waitFor(function () { return status('v19end') === 'ready'; });
      });
      T.check('X-CMP-19: another one of its step that requires it finds it ready', status('v19controls') === 'ready' && status('v19end') === 'ready' && _components.get('v19player') === player && messages.length === 0, { states: states.join(' '), messages: messages });
    });

    await block('X-CMP-20: a view that is back before the task ends', async function () {
      function section(id, order) {
        var el = document.createElement('section');
        el.innerHTML = '<div data-e-components="' + id + '" data-e-components-order="' + order.join(', ') + '">' + order.map(function (name) {
          return '<i data-e-component="' + name + '" data-e-component-id="' + name.replace('slow200', '') + '"></i>';
        }).join('') + '</div>';
        return el;
      }
      // To the view "b" and back to "a", in the same task
      function bounce() {
        view.removeChild(a);
        view.appendChild(b);
        _components.scan(b);
        view.removeChild(b);
        view.appendChild(a);
      }
      var view = make('<main></main>'), a = section('v20a', ['v20foot', 'slow200v20menu']), b = section('v20b', ['v20foot', 'slow200v20menu']), received = [], now, foot, menu, messages;
      view.appendChild(a);
      _components.scan(view);
      await waitFor(function () { return status('v20menu') === 'loading'; });
      foot = _components.get('v20foot');
      menu = _components.get('v20menu');
      [foot, menu].forEach(function (inst) { inst.on('hi', function (data) { received.push(inst.id + data); }); });
      messages = await captured(async function () {
        _components(make('<p data-e-component="v20header" data-e-component-required="v20menu"></p>'));
        _components.emit('v20menu', 'hi', 1);
        bounce();
        now = [_components.get('v20foot') === foot, _components.get('v20menu') === menu, foot.id, menu.id, menu.status()].join();
        _components.emit('v20foot', 'hi', 2);
        _components.emit('v20menu', 'hi', 3);
        _components(make('<p data-e-component="v20footer" data-e-component-required="v20foot"></p>'));
        await waitFor(function () { return status('v20header') === 'ready' && status('v20footer') === 'ready'; });
      });
      T.check('X-CMP-20: its components have their IDs at once: get(), emit() and "required"', now === 'true,true,v20foot,v20menu,loading' && received.join() === 'v20foot2,v20menu1,v20menu3' && status('v20header') === 'ready' && status('v20footer') === 'ready' &&
        _components.get('v20menu') === menu && status('v20b') === 'none' && messages.length === 0, { now: now, received: received, states: seen('v20'), messages: messages });

      // The one of the other view stays: it is the duplicate, and whoever waits for the ID waits for the first one
      states.length = 0;
      messages = await captured(async function () {
        view.removeChild(a);
        view.appendChild(b);
        _components.scan(b);
        view.appendChild(a);
        now = [_components.get('v20foot') === foot, foot.id, status('v20foot_1') !== 'none'].join();
        await waitFor(function () { return /v20b_?1?:ready/.test(seen('v20b')); });
      });
      T.check('X-CMP-20: if both of them stay, the first one has the ID', now === 'true,v20foot,true' && _components.get('v20foot_1').element === b.querySelector('i') && _components.get('v20menu') === menu &&
        messages.length === 2 && messages.every(function (text) { return /Duplicate ID detected/.test(text); }), { now: now, states: states.join(' '), messages: messages });
    });

    await block('X-CMP-21: a container that is filled out of the page', async function () {
      var list = make('<ul></ul>'), rows, ids, after;
      _components(make('<p data-e-component="v21other"></p>'));
      await waitFor(function () { return status('v21other') === 'ready'; });
      await captured(async function () {
        stage.removeChild(list);
        list.innerHTML = '<li data-e-component="v21"></li><li data-e-component="v21"></li><li data-e-component="v21"></li>';
        rows = [].map.call(list.children, function (el) { return _components(el).ref(); });
        ids = rows.map(function (inst) { return inst.id; }).join();
        stage.appendChild(list);
        await waitFor(function () { return rows.every(function (inst) { return inst.status() === 'ready'; }); });
        after = rows.map(function (inst) { return inst.id; }).join();
      });
      T.check('X-CMP-21: each row keeps the ID that it had when it was started', ids === 'v21,v21_1,v21_2' && after === ids && _components.get('v21') === rows[0], [ids, after]);
    });

    await block('X-CMP-22: what the page sees of a component that leaves it while another one has its ID', async function () {
      var view = make('<main></main>'), html = '<div data-e-components="v22" data-e-components-order="v22menu"><i data-e-component="v22menu" data-e-component-required="slow100v22"></i></div>', old, ids = [], failures = [], first = true, messages;
      function rerender(id, state) {
        if (id !== 'slow100v22' || state !== 'ready' || !first) { return; }
        // The previous view is still waiting: it is ready, or it fails, when this ends
        first = false;
        view.innerHTML = html;
        _components.scan(view);
        ids.push(old.id);
      }
      _components._registerStateObserver(rerender);
      states.length = 0;
      messages = await captured(async function () {
        _components(make('<p data-e-component="slow100v22"></p>'));
        view.innerHTML = html;
        _components.scan(view);
        old = _components.get('v22menu');
        old.on('error', function (err) { failures.push(err.message); });
        await waitFor(function () { return status('v22menu') === 'ready' && _components.get('v22menu') !== old; });
        await T.wait(20);
      });
      _components._unregisterStateObserver(rerender);
      T.check('X-CMP-22: its ID, and not the one that the registry gives it for a moment', ids.join() === 'v22menu' && states.concat(messages, failures).every(function (text) { return text.indexOf('removed') === -1; }) && _components.get('v22menu').element === view.querySelector('i'),
        { ids: ids, states: states.join(' '), messages: messages, failures: failures });
    });

    await block('X-CMP-23: a step whose components are tried again', async function () {
      var el = make('<div data-e-components="v23" data-e-components-order="v23user+once_f"><i data-e-component="v23user" data-e-component-required="v23base"></i><i data-e-component="once_f" data-e-component-id="v23base" data-e-component-order="js"></i></div>');
      await captured(async function () {
        _components(el);
        await waitFor(function () { return /v23:(ready|failed)/.test(seen('v23:')); });
      });
      var before = [status('v23base'), status('v23user')].join();
      states.length = 0;
      var messages = await captured(async function () {
        _components(el);
        await waitFor(function () { return /v23:(ready|failed)/.test(seen('v23:')); });
      });
      T.check('X-CMP-23: the one that requires another one of them waits for its new instance', before === 'failed,failed' && status('v23base') === 'ready' && status('v23user') === 'ready' && /v23:ready/.test(seen('v23:')) && messages.length === 0, { before: before, states: states.join(' '), messages: messages });
    });

    await block('X-CMP-24: a component in a shadow tree', async function () {
      var host = make('<div></div>'), root = host.attachShadow({ mode: 'open' }), el = document.createElement('div'), inst;
      await T.wait(20);
      var messages = await captured(async function () {
        inst = _components(el, { component: 'v24' }).ref();
        root.appendChild(el);
        await waitFor(function () { return inst.status() === 'ready'; });
        root.innerHTML = '';
        make('<p></p>');
        await waitFor(function () { return status('v24') === 'none'; }, 500);
      });
      T.check('X-CMP-24: started before it is added, it is destroyed without warnings when it leaves', status('v24') === 'none' && messages.length === 0, { status: status('v24'), messages: messages });
    });

    await block('X-CMP-25: state observers that start an element again', async function () {
      var el = make('<div data-e-component="throws" data-e-component-id="v25"><b>Original</b></div>'), contents = [], times = 0, errors = 0;
      function again(id, state) {
        if (id !== 'v25' || state !== 'failed' || times++) { return; }
        contents.push(el.innerHTML);
        el.setAttribute('data-e-component', 'v25good');
        _components(el);
      }
      _components._registerStateObserver(again);
      await captured(async function () {
        _components(el).ref().on('error', function () { errors++; });
        await waitFor(function () { return status('v25') === 'ready'; });
      });
      _components._unregisterStateObserver(again);
      T.check('X-CMP-25: when it fails, the element is as it was, and nothing touches the new instance', contents.join() === '<b>Original</b>' && errors === 1 && status('v25') === 'ready' && el.innerHTML === '<b>v25good</b>', { contents: contents, errors: errors, now: el.innerHTML });

      // Its fallback is not loaded if another instance has taken its place
      el = make('<div data-e-component="throws" data-e-component-id="v25b" data-e-component-fallback="v25never"></div>');
      function instead(id, state) {
        if (id !== 'v25b' || state !== 'loading-fallback') { return; }
        _components._unregisterStateObserver(instead);
        _components(el, { component: 'v25other', id: 'v25b' });
      }
      _components._registerStateObserver(instead);
      await captured(async function () {
        _components(el);
        await waitFor(function () { return status('v25b') === 'ready'; });
        await T.wait(50);
      });
      T.check('X-CMP-25: also when its fallback was going to be loaded', status('v25b') === 'ready' && ran('v25other') === 1 && ran('v25never') === 0, [status('v25b'), ran('v25other'), ran('v25never')]);
    });

    await block('X-CMP-26: a browser without MutationObserver', async function () {
      var frame = document.body.appendChild(document.createElement('iframe')), win = frame.contentWindow, doc = win.document, seen_inside = [];
      win.MutationObserver = undefined;
      for (var src of ['/estructura.umd.js', '/extensions/http/estructura.http.js', '/extensions/components/estructura.components.js']) {
        await new Promise(function (resolve, reject) {
          var script = doc.createElement('script');
          script.src = src;
          script.onload = resolve;
          script.onerror = reject;
          doc.body.appendChild(script);
        });
      }
      win._components({ origin: '/c/' });
      var html = '<div data-e-components="v26" data-e-components-order="v26top"><i data-e-component="v26top"></i><div data-e-components="" data-e-components-order="v26deep"><i data-e-component="v26deep"></i></div></div>', main = doc.body.appendChild(doc.createElement('main'));
      function state(id) { var inst = win._components.get(id); return inst ? inst.status() : 'none'; }
      async function scan() {
        win._components.scan();
        await waitFor(function () { return state('v26deep') === 'ready'; });
        seen_inside.push(state('v26top') + ' ' + state('v26deep'));
      }
      main.innerHTML = html;
      await scan();
      win._components.resetCache();
      await scan();
      T.check('X-CMP-26: after resetCache(), the coordinators without a name are started again too', seen_inside.join() === 'ready ready,ready ready', seen_inside);
      document.body.removeChild(frame);
    });

    await block('X-CMP-27: a component that leaves the page in its own "ready", and that the following ones require', async function () {
      var el = make('<div data-e-components="v27" data-e-components-order="v27splash, v27shop, v27foot"><i data-e-component="v27splash"></i><i data-e-component="v27shop" data-e-component-required="v27splash"></i><i data-e-component="v27foot"></i></div>');
      var messages = await captured(async function () {
        _components(el);
        _components.get('v27splash').on('ready', function () { el.removeChild(el.firstChild); });
        await waitFor(function () { return /:(ready|failed)/.test(seen('v27:')); });
      });
      T.check('X-CMP-27: the next step finds it ready', [status('v27shop'), status('v27foot'), seen('v27:')].join() === 'ready,ready,v27:loading v27:ready' && messages.length === 0, { states: states.slice(), messages: messages });

      // In the same step, with the files of the first one in the cache
      function leaves(id, state) {
        if (id === 'v27intro' && state === 'ready') { el.removeChild(el.firstChild); }
      }
      el = make('<div data-e-components="v27b" data-e-components-order="v27splash+v27main"><i data-e-component="v27splash" data-e-component-id="v27intro"></i><i data-e-component="v27main" data-e-component-required="v27intro"></i></div>');
      _components._registerStateObserver(leaves);
      messages = await captured(async function () {
        _components(el);
        await waitFor(function () { return /:(ready|failed)/.test(seen('v27b:')); });
      });
      _components._unregisterStateObserver(leaves);
      T.check('X-CMP-27: and also the ones of its step', [status('v27main'), seen('v27b:')].join() === 'ready,v27b:loading v27b:ready' && el.children.length === 1 && messages.length === 0, { states: states.slice(), messages: messages });
    });

    await block('X-CMP-28: the coordinator of an element that is a component too', async function () {
      // A component whose HTML has another one, which is in the order of the coordinator of its element
      function both(name, id, attributes) {
        return '<div data-e-component="' + name + '" data-e-component-id="' + id + '" data-e-component-src="/h/' + name + '/' + encoded('<i data-e-component="' + id + 'kid"></i>') + '/" data-e-components="' + id + 'in" data-e-components-order="' + id + 'kid" ' + (attributes || '') + '></div>';
      }
      function finished(id) { return function () { return new RegExp(id + ':(ready|failed)').test(seen(id + ':')); }; }
      function all(id) { return [status(id), status(id + 'in'), status(id + 'kid')].join(); }
      var view = make('<main></main>'), messages = await captured(async function () {
        view.innerHTML = '<div data-e-components="v28" data-e-components-order="once_g, v28foot">' + both('once_g', 'v28a') + '<i data-e-component="v28foot"></i></div>';
        _components.scan(view);
        await waitFor(finished('v28'));
        await T.wait(50);
      });
      T.check('X-CMP-28: it does not start if the component fails', all('v28a') === 'failed,none,none' && status('v28foot') === 'ready' && messages.length === 1 && /"v28a" failed/.test(messages[0]), { states: all('v28a'), messages: messages });
      states.length = 0;
      messages = await captured(async function () {
        _components(view.firstChild);
        await waitFor(finished('v28'));
      });
      T.check('X-CMP-28: when the view is tried again, what the component has is loaded', all('v28a') === 'ready,coordinator,ready' && states.join(' ') === 'v28:loading v28a:loading v28a:ready v28ain:loading v28akid:loading v28akid:ready v28ain:ready v28:ready' && messages.length === 0, { states: states.slice(), messages: messages });

      // Its step was not going to start
      messages = await captured(async function () {
        view.innerHTML = '<div data-e-components="v28b" data-e-components-order="once_h, v28halted"><i data-e-component="once_h" data-e-component-order="js" data-e-component-required="true"></i>' + both('v28halted', 'v28c') + '</div>';
        _components.scan(view);
        await waitFor(finished('v28b'));
        await T.wait(50);
      });
      var halted = all('v28c');
      T.check('X-CMP-28: nor if the orchestration halts before its step', halted === 'none,none,none' && messages.length === 2, { states: halted, messages: messages });
      states.length = 0;
      messages = await captured(async function () {
        _components(view.firstChild);
        await waitFor(finished('v28b'));
      });
      T.check('X-CMP-28: which is loaded when the view is tried again', all('v28c') === 'ready,coordinator,ready' && messages.length === 0, { states: states.slice(), messages: messages });

      // Started by the page, and still loading when the coordinator above it finishes
      states.length = 0;
      messages = await captured(async function () {
        view.innerHTML = '<div data-e-components="v28d" data-e-components-order="v28e"><i data-e-component="v28e"></i>' + both('slow200v28', 'v28f') + '</div>';
        _components.scan(view);
        _components(view.firstChild.lastChild);
        await waitFor(finished('v28fin'));
        await T.wait(50);
      });
      T.check('X-CMP-28: it starts once, after the component', states.join(' ') === 'v28d:loading v28e:loading v28f:loading v28e:ready v28d:ready v28f:ready v28fin:loading v28fkid:loading v28fkid:ready v28fin:ready' && messages.length === 0, { states: states.slice(), messages: messages });

      // Its element is started again by the page while it loads
      messages = await captured(async function () {
        view.innerHTML = '<div data-e-components="v28g" data-e-components-order="slow100v28">' + both('slow100v28', 'v28h') + '</div>';
        _components.scan(view);
        _components(view.firstChild.firstChild);
        await waitFor(finished('v28hin'));
        await T.wait(50);
      });
      T.check('X-CMP-28: also when the page starts the component again while it loads', seen('v28hin:') === 'v28hin:loading v28hin:ready' && all('v28h') === 'ready,coordinator,ready' && messages.length === 1 && /initialized again/.test(messages[0]), { states: states.slice(), messages: messages });

      // It leaves the page when it is ready
      view.innerHTML = both('v28last', 'v28i');
      messages = await captured(async function () {
        _components(view.firstChild).ref().on('ready', function () { view.innerHTML = ''; });
        await waitFor(function () { return /:(ready|failed)/.test(seen('v28i:')) && status('v28iin') === 'none'; });
        await T.wait(50);
      });
      T.check('X-CMP-28: if the element leaves the page in the "ready" of the component, there are no warnings', all('v28i') === 'none,none,none' && messages.length === 0, { states: states.slice(), messages: messages });
    });

    await block('X-CMP-29: a component that waits for another one goes to the next view, where that other one waits for it', async function () {
      var view = make('<main><i data-e-component="slow100v29"></i><i data-e-component="v29player" data-e-component-required="slow100v29"></i></main>'), next = document.createElement('section');
      var messages = await captured(async function () {
        [].slice.call(view.children).forEach(function (el) { _components(el); });
        next.innerHTML = '<i data-e-component="slow100v29" data-e-component-required="v29player"></i>';
        next.appendChild(view.lastChild);
        view.innerHTML = '';
        _components(next.firstChild);
        view.appendChild(next);
        await waitFor(function () { return status('v29player') === 'failed' && status('slow100v29') === 'failed'; });
      });
      T.check('X-CMP-29: both of them fail, instead of waiting forever', status('v29player') === 'failed' && status('slow100v29') === 'failed' && /Circular dependency: v29player -> slow100v29 -> v29player/.test(messages.join()), { states: [status('v29player'), status('slow100v29')], messages: messages });
    });

    await block('X-CMP-30: many components with the same ID', async function () {
      var count = 5000, view = make('<ul></ul>'), rows, wrong = [];
      function add() {
        var row = document.createElement('li');
        row.setAttribute('data-e-component', 'v30');
        row.setAttribute('data-e-component-order', 'html');
        view.appendChild(row);
        _components(row);
      }
      await captured(async function () {
        for (var i = 0; i < count; i++) { add(); }
        await waitFor(function () { return status('v30_' + (count - 1)) === 'ready'; });
        rows = [].slice.call(view.children);
        view.innerHTML = '';
        for (i = 0; i < count; i++) { add(); }
        rows.forEach(function (row) { view.appendChild(row); });
        // The ones that are back have their IDs again, and the new ones get others
        [0, 1, count - 1].forEach(function (n) {
          try { if (_components.get(n ? 'v30_' + n : 'v30').element !== rows[n]) { wrong.push(n + ': another one'); } }
          catch (e) { wrong.push(n + ': ' + e); }
        });
        if (!await waitFor(function () { return status('v30_' + (2 * count - 1)) === 'ready'; })) { wrong.push('the last one: ' + status('v30_' + (2 * count - 1))); }
      });
      T.check('X-CMP-30: a list that is taken out and put back after as many new ones keeps its IDs', wrong.length === 0, wrong);
      view.innerHTML = '';
      await waitFor(function () { return status('v30') === 'none'; });
    });

    await block('X-CMP-31: a failure that puts back an element of the page that starts the component again', async function () {
      var el, times = 0, again = null, received = [];
      window.customElements.define('v31-retry', class extends HTMLElement {
        connectedCallback() {
          if (++times !== 2) { return; }
          again = _components(this.parentNode).ref();
          again.on('v31', function (value) { received.push(value); });
          _components.emit('once_i', 'v31', 'sent');
        }
      });
      el = document.createElement('div');
      el.setAttribute('data-e-component', 'once_i');
      el.appendChild(document.createElement('v31-retry'));
      stage.appendChild(el);
      var messages = await captured(async function () {
        _components(el);
        await waitFor(function () { return again && again.status() !== 'loading'; });
      });
      T.check('X-CMP-31: the new instance is loaded, with its events, and the console has the reason of the failure', status('once_i') === 'ready' && _components.get('once_i') === again && received.join() === 'sent' && messages.length === 1 && /status 503/.test(messages[0]), { state: status('once_i'), received: received, messages: messages });
    });

    await block('X-CMP-32: a state observer that renders the view again during scan()', async function () {
      var view = make('<main></main>'), times = 0;
      function render() {
        view.innerHTML = '<div data-e-components="v32a" data-e-components-order="v32b"><i data-e-component="v32b"></i></div><div data-e-components="v32c" data-e-components-order="v32d"><i data-e-component="v32d"></i></div>';
        _components.scan(view);
      }
      function again(id, state) {
        if (id === 'v32a' && state === 'loading' && !times++) { render(); }
      }
      _components._registerStateObserver(again);
      var messages = await captured(async function () {
        render();
        await waitFor(function () { return status('v32b') === 'ready' && status('v32d') === 'ready'; });
        await T.wait(50);
      });
      _components._unregisterStateObserver(again);
      T.check('X-CMP-32: the elements that are not in the page any more are not started', _components.get('v32a').element === view.firstChild && _components.get('v32c').element === view.lastChild && seen('v32c') === 'v32c:loading v32c:ready' && !/not in the page/.test(messages.join()), { states: seen('v32'), messages: messages });
    });

    await block('X-CMP-33: status() of a component that its fallback has replaced', async function () {
      var view = make('<main><i data-e-component="throws" data-e-component-id="v33" data-e-component-fallback="v33other"></i></main>'), inst, now;
      await captured(async function () {
        inst = _components(view.firstChild).ref();
        await waitFor(function () { return inst.status() === 'ready'; });
        now = inst.status();
        view.innerHTML = '<i data-e-component="slow100v33" data-e-component-id="v33"></i>';
        _components(view.firstChild);
      });
      T.check('X-CMP-33: it is not the one of the next component with its ID', now === 'ready' && status('v33') === 'loading' && inst.status() === 'pending', [now, status('v33'), inst.status()]);
      await waitFor(function () { return status('v33') === 'ready'; });
    });

    // The last one: it replaces the <body>, as some navigation libraries do
    await block('X-CMP-11: another <body>', async function () {
      _components(make('<nav data-e-component="v11nav"></nav>'));
      await waitFor(function () { return status('v11nav') === 'ready'; });
      var body = document.createElement('body');
      stage = body.appendChild(document.createElement('div'));
      document.documentElement.replaceChild(body, document.body);
      await waitFor(function () { return status('v11nav') === 'none'; }, 500);
      var after = status('v11nav'), messages = await captured(async function () {
        _components(make('<nav data-e-component="v11nav"></nav>'));
        await waitFor(function () { return status('v11nav') === 'ready'; });
      });
      T.check('X-CMP-11: the components of the previous <body> are destroyed', after === 'none' && messages.length === 0, { after: after, messages: messages });
      stage.innerHTML = '';
      await waitFor(function () { return status('v11nav') === 'none'; }, 500);
      T.check('X-CMP-11: and the ones of the new one, when they leave it', status('v11nav') === 'none', status('v11nav'));
    });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
