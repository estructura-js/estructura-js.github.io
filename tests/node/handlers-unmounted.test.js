'use strict';
// Handlers extension: elements that are out of the page because of unmount() or data-e-handler-ignore. Like any other
// element, one is ended by the .end() of a start node that it was started from, or of the element itself. The .end() of
// another start node leaves it as it was, to be mounted, even if its comment is inside that node, unless another element
// there has its ID. Runs on the DOM of _fake-dom.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

// gc() for the tests that check that what was ended is not kept
require('node:v8').setFlagsFromString('--expose-gc');
const gc = require('node:vm').runInNewContext('gc');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });
const LEGACY = { hide: ['WeakMap', 'Map'], noIsConnected: true };   // As in IE

// <div id="zone"> with a panel that has a button inside, and another button after it
function page(options, attrs) {
  const dom = setup(options);
  const ran = [];
  const note = (name) => function () { ran.push(name + ' ' + this.liveElement.getAttribute('data-v')); };
  const handlers = { panel: note('panel'), save: note('save'), other: note('other') };
  const add = (tagName, name, parent, more) => dom.el(tagName, Object.assign({ 'data-e-handler': name, 'data-e-handler-id': name, 'data-e-handler-event': 'click', 'data-v': '1' }, more), parent);
  const zone = dom.el('div', { id: 'zone' });
  const panel = add('section', 'panel', zone, Object.assign({ id: 'panel' }, attrs));
  const save = add('button', 'save', panel, { 'data-e-handler-propagation': '' });
  const other = add('button', 'other', zone);
  const started = () => Object.keys(handlers).filter((name) => handlers[name][name]).join();
  return { dom, ran, handlers, add, zone, panel, save, other, started };
}

const empty = (node) => { while (node.childNodes.length) { node.removeChild(node.childNodes[0]); } };

test('U-HND-1, V-HND-1: .end() ends the unmounted elements that were started from its start node, and no others', () => {
  for (const options of [{}, LEGACY]) {
    for (const first of ['document', 'selector', 'node']) {
      for (const second of ['document', 'selector', 'node']) {
        const { dom, ran, handlers, zone, panel, save, other, started } = page(options);
        const startNode = { document: undefined, selector: '#zone', node: zone };
        const name = 'started from the ' + first + ', ended with the ' + second;
        dom._handlers(handlers).start(startNode[first]);
        const context = handlers.panel.panel;
        context.unmount();
        dom._handlers(handlers).end(startNode[second]);
        assert.equal(started(), first === second ? '' : 'panel,save', name);

        if (first === second) {
          // The context that somebody kept still returns it to its place, and the next .start() starts it
          assert.equal(context.mounted, false, name);
          assert.equal(context.mount(), panel, name);
          assert.equal(panel.parentNode, zone, name);
          click(dom, save);
          assert.deepEqual(ran, [], name);
          dom._handlers(handlers).start(startNode[second]);
        }
        else {
          dom._handlers(handlers).start(startNode[second]);
          click(dom, other);
          assert.deepEqual(ran.splice(0), ['other 1'], name);
          assert.equal(handlers.panel.panel, context, name + ': the same context');
          assert.equal(context.mount(), panel, name);
        }
        click(dom, save);
        assert.deepEqual(ran, ['save 1', 'panel 1'], name);

        dom._handlers(handlers).end(startNode[second]);
        assert.equal(started(), '', name + ': mounted, it is inside that node');
        assert.equal(dom.html.listenerCount(), 0, name);
        assert.deepEqual(dom.errors, [], name);
      }
    }
  }
});

test('V-HND-1: a panel that is hidden, and shown again for another record, runs the handlers of its last .start()', () => {
  const { dom, ran, handlers, zone, save } = page();
  const next = {};
  for (const name of Object.keys(handlers)) { next[name] = () => { ran.push(name + ' of the next record'); }; }
  const warn = console.warn, warnings = [];
  dom._handlers.console('warn');
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  try {
    dom._handlers(handlers).start('#zone');
    const context = handlers.panel.panel;
    context.unmount();
    dom._handlers(handlers).end('#zone');
    context.mount();
    dom._handlers(next).start('#zone');
    click(dom, save);
  }
  finally { console.warn = warn; }
  assert.deepEqual(ran, ['save of the next record', 'panel of the next record']);
  assert.deepEqual(warnings, []);
  dom._handlers(next).end(zone);
  assert.deepEqual([handlers.panel, handlers.save, next.panel, next.save].map((fn) => Object.keys(fn).length), [0, 0, 0, 0]);
});

test('V-HND-5: the same with data-e-handler-ignore, and .start(element) starts the one that was mounted', () => {
  // Ended with its start node: there is no context, but the one that somebody kept still mounts it
  for (const how of ['the element', 'its start node, after .end()']) {
    const { dom, ran, handlers, zone, panel, save, started } = page({}, { 'data-e-handler-ignore': '' });
    dom._handlers(handlers).start(zone);
    const context = handlers.panel.panel;
    assert.equal(panel.parentNode.nodeType, 11);
    dom._handlers(handlers).end(zone);
    assert.equal(started(), '', how);
    dom._handlers(handlers).start(zone);
    assert.equal(context.mount(), panel, how);
    dom._handlers(handlers).start(zone);
    click(dom, save);
    assert.deepEqual(ran, [], 'the list of elements of that .start() does not have it');

    if (how === 'the element') { dom._handlers(handlers).start(panel); }
    else { dom._handlers(handlers).end(zone); dom._handlers(handlers).start(zone); }
    click(dom, save);
    assert.deepEqual(ran, ['save 1', 'panel 1'], how);
    dom._handlers(handlers).end(zone);
    assert.equal(started(), '', how);
    assert.deepEqual(dom.errors, [], how);
  }

  // Ended with another one: it keeps its context, and its start node starts it once it is mounted
  const { dom, ran, handlers, zone, panel, save, started } = page({}, { 'data-e-handler-ignore': '' });
  dom._handlers(handlers).start();
  dom._handlers(handlers).end(zone);
  dom._handlers(handlers).start(zone);
  assert.equal(handlers.panel.panel.mounted, false);
  assert.equal(handlers.panel.panel.mount(), panel);
  dom._handlers(handlers).start();
  click(dom, save);
  assert.deepEqual(ran, ['save 1', 'panel 1']);
  dom._handlers(handlers).end();
  assert.equal(started(), '');
  assert.deepEqual(dom.errors, []);
});

test('U-HND-1: .end() without arguments ends an unmounted element once its comment has left the page', () => {
  for (const options of [{}, LEGACY]) {
    const { dom, handlers, zone, started } = page(options);
    const elsewhere = dom.el('div', { id: 'elsewhere' });
    dom._handlers(handlers).start('#zone');
    const context = handlers.panel.panel;
    context.unmount();
    dom._handlers(handlers).end();
    assert.equal(started(), 'panel,save', 'its comment is in the page');

    empty(zone);
    dom._handlers(handlers).end(elsewhere);
    assert.equal(started(), 'panel,save', 'another start node');
    assert.equal(context.mount(), undefined, 'it has no place to go back to');
    dom._handlers(handlers).end();
    assert.equal(started(), '');
    assert.equal(dom.html.listenerCount(), 0);
    assert.deepEqual(dom.errors, []);
  }
});

test('U-HND-1: a new element with the same ID takes the place of an unmounted one that was ended or lost its comment', () => {
  for (const way of ['ended', 'without its comment', 'neither']) {
    const { dom, ran, handlers, add, zone, panel } = page();
    dom._handlers(handlers).start(zone);
    handlers.panel.panel.unmount();
    if (way === 'ended') { dom._handlers(handlers).end(zone); }
    if (way === 'without its comment') { empty(zone); }
    const box = dom.el('div', { id: 'box' });
    const next = add('section', 'panel', box, { 'data-v': '2' });
    dom._handlers(handlers).start(box);
    // While the first one can be mounted it is a repeated ID: the context is the one of the first
    assert.equal(handlers.panel.panel.liveElement, way === 'neither' ? panel : next, way);
    click(dom, next);
    assert.deepEqual(ran, [way === 'neither' ? 'panel 1' : 'panel 2'], way);
    assert.equal(panel.parentNode.nodeType, 11, way);
  }
});

test('W-HND-3: .end() frees the IDs of the elements that it finds, also the one that an unmounted element has', () => {
  for (const options of [{}, LEGACY]) {
    for (const first of ['document', 'selector', 'node', 'element']) {
      for (const second of ['document', 'selector', 'node']) {
        for (const way of ['unmounted', 'ignored', 'the new one was started before']) {
          const { dom, ran, handlers, add, zone, panel, other } = page(options, way === 'ignored' ? { 'data-e-handler-ignore': '' } : {});
          const startNode = { document: undefined, selector: '#zone', node: zone, element: panel };
          const name = way + ', started from the ' + first + ', ended with the ' + second;
          dom._handlers(handlers).start(startNode[first]);
          if (way !== 'ignored') { handlers.panel.panel.unmount(); }

          // The form of the next record, with the same ID, is opened before the refresh
          const next = add('section', 'panel', zone, { 'data-v': '2' }), inside = add('button', 'save', next, { 'data-v': '2' });
          if (way === 'the new one was started before') { dom._handlers(handlers).start(next); }
          dom._handlers(handlers).end(startNode[second]);
          dom._handlers(handlers).start(startNode[second]);
          click(dom, next);
          click(dom, inside);
          assert.deepEqual(ran.splice(0), ['panel 2', 'save 2'], name);

          // It is the one that closes, and the page can open the next one
          assert.equal(handlers.panel.panel.liveElement, next, name);
          assert.notEqual(handlers.panel.panel.unmount(), undefined, name);
          assert.deepEqual([...zone.childNodes].filter((node) => node.nodeType === 1), [other], name);
          assert.deepEqual(dom.errors, [], name);
        }
      }
    }
  }
});

test('W-HND-3, control: an unmounted element keeps its ID if .end() has not found another one with it, and so does one in the page', () => {
  const { dom, ran, handlers, add, zone, panel } = page();
  const box = dom.el('div', { id: 'box' });
  dom._handlers(handlers).start(zone);
  const context = handlers.panel.panel;
  context.unmount();
  dom._handlers(handlers).end(box);
  const next = add('section', 'panel', box, { 'data-v': '2' });
  // Another group, or one without that handler, does not reach it either
  dom._handlers({ panel() {} }).end(box);
  dom._handlers({ save: handlers.save }).end(box);
  dom._handlers(handlers).start(box);
  assert.equal(handlers.panel.panel, context, 'a repeated ID: the context is the one of the first');
  assert.equal(context.mount(), panel);
  click(dom, panel);
  assert.deepEqual(ran.splice(0), ['panel 1']);

  // Both in the page: ending the second one leaves the first one as it was
  dom._handlers(handlers).end(box);
  click(dom, panel);
  click(dom, next);
  assert.deepEqual(ran, ['panel 1']);
  assert.equal(handlers.panel.panel, context);
  assert.deepEqual(dom.errors, []);
});

test('U-HND-1: .end() of the unmounted element itself, or of what it contains, ends it', () => {
  for (const [what, argument, left] of [['the element', ({ panel }) => panel, ''], ['its selector', () => '#panel', ''], ['a button inside', ({ save }) => save, 'panel']]) {
    const parts = page();
    const { dom, handlers, panel, started } = parts;
    if (what === 'its selector') { dom._handlers(handlers).start('#panel'); }
    else { dom._handlers(handlers).start(); }
    const context = handlers.panel.panel;
    context.unmount();
    dom._handlers(handlers).end(argument(parts));
    assert.equal(started().replace(',other', '').replace('other', ''), left, what);
    assert.equal(context.mount(), panel, what + ': what has its context can still mount it');
    dom._handlers(handlers).end();
    assert.equal(started(), '', what);
    assert.equal(dom.html.listenerCount(), 0, what);
  }

  // So can a handler of its lists that unmounted it, that also keeps what it had stored for the next .start()
  const { dom, handlers, panel } = page({}, { 'data-e-panel-success': 'shown' });
  handlers.shown = function () {};
  dom._handlers(handlers).start(panel);
  handlers.panel.panel.success = 1;
  handlers.shown.panel.note = 'kept';
  handlers.shown.panel.unmount();
  dom._handlers(handlers).end(panel);
  assert.deepEqual([handlers.panel.panel, handlers.shown.panel.note], [undefined, 'kept']);
  assert.equal(handlers.shown.panel.mount(), panel);
  assert.deepEqual(dom.errors, []);
});

test('U-HND-1: an unmounted element inside another unmounted one', () => {
  const { dom, ran, handlers, zone, save, started } = page();
  dom._handlers(handlers).start();
  handlers.save.save.unmount();
  handlers.panel.panel.unmount();
  dom._handlers(handlers).end(zone);
  assert.equal(started(), 'panel,save');
  handlers.panel.panel.mount();
  dom._handlers(handlers).end(zone);
  assert.equal(started(), 'save', 'the panel is in the page and the button is not');
  assert.equal(handlers.save.save.mount(), save);
  click(dom, save);
  assert.deepEqual(ran, ['save 1']);

  dom._handlers(handlers).start(zone);
  assert.equal(started(), 'panel,save,other');
  handlers.panel.panel.unmount();
  dom.body.removeChild(zone);
  dom._handlers(handlers).end(zone);
  assert.equal(started(), '', 'they were started from that node, that is not in the page');
});

test('U-HND-1: an unmounted element that the page puts back without mount() is started', () => {
  for (const attrs of [{}, { 'data-e-handler-ignore': '' }]) {
    const { dom, ran, handlers, zone, panel, save, started } = page({}, attrs);
    dom._handlers(handlers).start(zone);
    if (!panel.parentNode || panel.parentNode === zone) { handlers.panel.panel.unmount(); }
    dom._handlers(handlers).end(zone);
    zone.replaceChild(panel, zone.childNodes.filter((node) => node.nodeType === 8)[0]);
    dom._handlers(handlers).start(zone);
    click(dom, save);
    assert.deepEqual(ran, ['save 1', 'panel 1']);

    // It can leave the page for a while, as any other element, until .end()
    zone.removeChild(panel);
    dom._handlers(handlers).start('#zone');
    zone.appendChild(panel);
    ran.length = 0;
    click(dom, save);
    assert.deepEqual(ran, ['save 1', 'panel 1']);
    dom._handlers(handlers).end(zone);
    assert.equal(started(), '');
  }
});

test('V-HND-4: an element moved with the fragment that unmount() returns is as any other one', () => {
  for (const first of ['document', 'selector']) {
    const dom = setup();
    const ran = [];
    const handlers = { card() { ran.push(this.liveElement.getAttribute('data-e-handler-id')); } };
    const lists = ['from', 'to'].map((id) => dom.el('div', { id }));
    const cards = lists.map((list, i) => dom.el('b', { 'data-e-handler': 'card', 'data-e-handler-id': 'c' + i, 'data-e-handler-event': 'click' }, list));
    const refresh = (startNode) => { dom._handlers(handlers).end(startNode); dom._handlers(handlers).start(startNode); };
    const responds = () => { ran.length = 0; click(dom, cards[0]); return ran.join(); };
    dom._handlers(handlers).start(first === 'document' ? undefined : '#from');
    lists[1].appendChild(handlers.card.c0.unmount());
    assert.equal(responds(), 'c0', first);

    // It is no longer in the list where it was: that list only ends it if it was started from it
    refresh('#from');
    assert.equal(responds(), first === 'document' ? 'c0' : '', first);
    refresh('#to');
    assert.equal(responds(), 'c0', first + ': refreshed where it is now');
    refresh('#from');
    assert.equal(responds(), 'c0', first + ': and then it belongs there');
    dom._handlers(handlers).end();
    assert.deepEqual([Object.keys(handlers.card), dom.html.listenerCount(), dom.errors], [[], 0, []], first);
  }
});

test('Control: an element takes the place of another one with its ID that left the page only once it is in the page', () => {
  for (const options of [{}, LEGACY]) {
    const { dom, ran, handlers, add, zone, other } = page(options);
    dom._handlers(handlers).start();
    // The page prepares another one while the first one is out of it, and in the end it puts the first one back
    const next = add('button', 'other', zone, { 'data-v': '2' });
    zone.removeChild(other);
    zone.removeChild(next);
    dom._handlers(handlers).start(next);
    zone.appendChild(other);
    click(dom, other);
    assert.deepEqual(ran.splice(0), ['other 1']);

    zone.removeChild(other);
    const last = add('button', 'other', zone, { 'data-v': '3' });
    dom._handlers(handlers).start(last);
    click(dom, last);
    assert.deepEqual(ran, ['other 3']);
    assert.deepEqual(dom.errors, []);
  }
});

test('W-HND-1: an element moved with the fragment of unmount() is where the page has put it, not where its comment is', () => {
  for (const options of [{}, LEGACY]) {
    const dom = setup(options);
    const ran = [];
    const handlers = { card() { ran.push(this.liveElement.getAttribute('data-v')); } };
    const [from, to] = ['from', 'to'].map((id) => dom.el('div', { id }));
    const cardWith = (value, list) => dom.el('b', { 'data-e-handler': 'card', 'data-e-handler-id': 'c', 'data-e-handler-event': 'click', 'data-v': value }, list);
    const first = cardWith('1', from);
    dom._handlers(handlers).start();
    const context = handlers.card.c;
    to.appendChild(context.unmount());

    // mount() cannot take it back: it only removes the comment
    assert.equal(from.childNodes.length, 1);
    assert.equal(context.mount(), first);
    assert.deepEqual([from.childNodes.length, first.parentNode === to, context.mounted], [0, true, true]);

    // Its new list is written again without .end(): the new element with its ID takes its place
    from.appendChild(context.unmount());
    empty(from);
    const second = cardWith('2', from);
    dom._handlers(handlers).end('#from');
    dom._handlers(handlers).start('#from');
    click(dom, second);
    assert.deepEqual(ran, ['2']);
    assert.equal(to.childNodes[0].nodeType, 8, 'the comment of the first one is still in the page');

    // Out of the page, .end() without arguments ends it as any other element
    from.appendChild(handlers.card.c.unmount());
    empty(to);
    from.removeChild(second);
    assert.equal(from.childNodes[0].nodeType, 8);
    dom._handlers(handlers).end();
    assert.deepEqual([Object.keys(handlers.card), dom.html.listenerCount(), dom.errors], [[], 0, []]);
  }
});

test('Z-HND-8: a handler of "blur" that unmounts the element while unmount() takes it out of the page', () => {
  for (const names of ['edit', 'edit leave']) {
    const dom = setup(), steps = [];
    const box = dom.el('div', { id: 'box' });
    const field = dom.el('input', { 'data-e-handler': names, 'data-e-handler-id': 'f', 'data-e-handler-event': 'keydown blur' }, box);
    // As Chrome does: "blur" is fired before the removal, and it fails if a listener has already taken the element out
    const replaceChild = box.replaceChild;
    let is_focused = true;
    box.replaceChild = function (node, old) {
      if (old === field && is_focused) {
        is_focused = false;
        dom.dispatch(field, 'blur');
        if (field._parent !== box) { throw new Error('NotFoundError: perhaps it was moved in a "blur" event handler'); }
      }
      return replaceChild.call(this, node, old);
    };
    const handlers = {
      // With two handlers, each one unmounts it with its own context
      edit(event) { if (names === 'edit' || event.type === 'keydown') { steps.push([event.type, this.unmount().nodeType, this.mounted]); } },
      leave(event) { if (event.type === 'blur') { steps.push([event.type, this.unmount().nodeType, this.mounted]); } }
    };
    dom._handlers(handlers).start();
    dom.dispatch(field, 'keydown', { bubbles: true });
    assert.deepEqual(steps, [['blur', 11, false], ['keydown', 11, false]], names);
    assert.deepEqual([dom.errors, box.childNodes.map((node) => node.nodeName)], [[], ['#comment']]);

    assert.equal(handlers.edit.f.mount(), field);
    assert.deepEqual([handlers.edit.f.mounted, box.childNodes], [true, [field]]);
  }
});

test('V-HND-3: what was closed with unmount() and ended gets nothing more, and is not kept in memory', async () => {
  const dom = setup();
  const ran = [];
  const handlers = {
    notice(value) { ran.push(value + ' ' + this.liveElement.getAttribute('data-e-handler-id')); },
    tick() { this.connect('connect'); this.success = 'success'; this.error = 'error'; }
  };
  const clock = dom.el('button', { 'data-e-handler': 'tick', 'data-e-handler-id': 'clock', 'data-e-handler-event': 'click', 'data-e-tick-connect': 'notice', 'data-e-tick-success': 'notice', 'data-e-tick-error': 'notice' });
  dom._handlers(handlers).start(clock);
  const notices = dom.el('div', { id: 'notices' });
  const refs = [];
  (() => {
    for (let i = 0; i < 5; i++) {
      const notice = dom.el('p', { 'data-e-handler': 'notice', 'data-e-handler-id': 'n' + i, 'data-e-handler-event': 'click' }, notices);
      dom._handlers(handlers).start('#notices');
      handlers.notice['n' + i].unmount();
      dom._handlers(handlers).end('#notices');
      refs.push(new WeakRef(notice));
    }
  })();
  assert.equal(notices.childNodes.length, 5, 'their comments are in the page');
  click(dom, clock);
  assert.deepEqual(ran, ['connect clock', 'success clock', 'error clock']);
  assert.deepEqual(Object.keys(handlers.notice), ['clock']);
  await new Promise((resolve) => setImmediate(resolve));
  gc();
  assert.equal(refs.filter((ref) => ref.deref()).length, 0);
  assert.deepEqual(dom.errors, []);
});

test('U-HND-1: the unmounted elements of the views that were replaced are not kept in memory', async () => {
  const dom = setup();
  const handlers = { panel() {} };
  const refs = [];
  (() => {
    for (let i = 0; i < 6; i++) {
      // Each view has its own container and its own IDs. Half of them are ended, and the rest only leave the page
      const box = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'box' + i });
      const panel = dom.el('p', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p' + i, 'data-e-handler-event': 'click' }, box);
      dom._handlers(handlers).start(box);
      handlers.panel['p' + i].unmount();
      assert.equal(panel.parentNode.nodeType, 11);
      if (i % 2) { dom._handlers(handlers).end(box); }
      dom.body.removeChild(box);
      refs.push(new WeakRef(panel));
    }
    dom._handlers(handlers).end();
  })();
  await new Promise((resolve) => setImmediate(resolve));
  gc();
  assert.equal(refs.filter((ref) => ref.deref()).length, 0);
  assert.deepEqual(Object.keys(handlers.panel), []);
  assert.deepEqual(dom.errors, []);
});

test('U-HND-1: the page can move the place of an unmounted element into that same element: it is nowhere', () => {
  for (const options of [{}, LEGACY]) {
    const { dom, ran, handlers, add, zone, panel, save, started } = page(options);
    dom._handlers(handlers).start();
    handlers.panel.panel.unmount();
    panel.appendChild(zone);
    // A walk that does not end reads parentNode for ever: this makes it an error
    let reads = 0;
    Object.defineProperty(dom.stats, 'parentReads', { get: () => reads, set(value) { reads = value; assert.ok(reads < 10000, 'the walk ends'); } });

    // Something new inside it, and an element with its ID in the page
    const late = add('button', 'other', zone, { 'data-e-handler-id': 'late' });
    dom._handlers(handlers).start(late);
    assert.equal(handlers.other.late.liveElement, late);
    const next = add('section', 'panel', undefined, { 'data-v': '2' });
    dom._handlers(handlers).start(next);
    click(dom, next);
    assert.deepEqual(ran, ['panel 2']);
    dom._handlers(handlers).end();
    assert.deepEqual([started(), Object.keys(handlers.other), save.parentNode === panel], ['', [], true]);
    assert.equal(dom.html.listenerCount(), 0);
    assert.deepEqual(dom.errors, []);
  }
});

test('U-HND-5, V-HND-6: .end(node) and mount() do the same work whatever the number of elements unmounted elsewhere', () => {
  const done = [5, 300].map((unmounted) => {
    const dom = setup();
    // The work is what the library asks the page: reads of parentNode and calls to contains()
    const node = Object.getPrototypeOf(dom.html), contains = node.contains;
    let calls = 0;
    node.contains = function (other) { calls++; return contains.call(this, other); };
    const work = () => { const count = dom.stats.parentReads + calls; dom.stats.parentReads = calls = 0; return count; };
    const handlers = { a() {} };
    const list = dom.el('div', { id: 'list' });
    for (let i = 0; i < unmounted; i++) { dom.el('p', { 'data-e-handler': 'a', 'data-e-handler-id': 'o' + i }, dom.el('div', {}, list)); }
    const view = dom.el('div', { id: 'view' });
    dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'v', 'data-e-handler-event': 'click' }, view);
    dom._handlers(handlers).start();
    for (let i = 0; i < unmounted; i++) { handlers.a['o' + i].unmount(); }

    work();
    dom._handlers(handlers).end(view);
    const ended = work();
    assert.equal(handlers.a.v, undefined);
    assert.equal(Object.keys(handlers.a).length, unmounted);
    dom._handlers(handlers).end(list);
    dom._handlers(handlers).start(list);

    work();
    assert.ok(handlers.a.o0.mount());
    return [ended, work()];
  });
  assert.deepEqual(done[0], done[1], 'the same with 5 and with 300');
});
