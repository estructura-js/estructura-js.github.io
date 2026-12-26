'use strict';
// Handlers extension: what a handler has in progress when its element is ended (the rest of its list, a middleware
// chain that goes on later, a request that then uses this.liveElement, this.success or this.connect), and what is
// left in memory afterwards. Runs on the DOM of _fake-dom.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

// gc() for the tests that check that ended views are not kept
require('node:v8').setFlagsFromString('--expose-gc');
const gc = require('node:vm').runInNewContext('gc');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });

// A view whose only element is replaced by another one with the same ID, as an application does when it shows
// another item: .end(), new HTML and .start()
function viewOf(dom, handlers, attrs) {
  const box = dom.el('div', { id: 'view' });
  let shown = null;
  return (value) => {
    if (shown) {
      dom._handlers(handlers).end(box);
      box.removeChild(shown);
    }
    shown = value === null ? null : dom.el('div', Object.assign({ 'data-v': value }, attrs), box);
    if (shown) { dom._handlers(handlers).start(box); }
    return shown;
  };
}

const valueOf = (ctx) => (ctx && ctx.liveElement ? ctx.liveElement.getAttribute('data-v') : 'no element');

test('T-HND-2: after a handler ends its own element, the rest of its list runs with the context it had', () => {
  for (const middleware of [false, true]) {
    const dom = setup();
    const ran = [];
    const box = dom.el('div', { id: 'box' });
    const handlers = {
      quit(event, data, next) { ran.push('quit'); dom._handlers(handlers).end(box); return next ? next(data) : undefined; },
      other(event, data, next) { ran.push('other ' + (this && this.liveElement ? 'with context' : 'WITHOUT CONTEXT') + ' ' + this.kept); return next ? next(data) : undefined; }
    };
    const attrs = { 'data-e-handler': 'quit, other', 'data-e-handler-id': 'q', 'data-e-handler-event': 'click' };
    if (middleware) { attrs['data-e-handler-middleware'] = ''; }
    const button = dom.el('button', attrs, box);
    dom._handlers(handlers).start(box);
    handlers.other.q.kept = 'data';
    click(dom, button);
    assert.deepEqual(ran, ['quit', 'other with context data'], middleware ? 'middleware' : 'sequential');

    // The next event finds nothing
    click(dom, button);
    assert.equal(ran.length, 2);
    assert.equal(handlers.other.q, undefined);
    assert.deepEqual(dom.errors, []);
  }
});

test('T-HND-2: in a -success list, a handler that ends the elements does not stop the ones that follow for its own element', () => {
  const expected = {
    // "after" has two contexts: the one of the element that runs the list ("m") and the one of another element ("a1")
    sequential: ['stop', 'after m'],
    middleware: ['stop', 'after a1', 'after m']
  };
  for (const mode of Object.keys(expected)) {
    const dom = setup();
    const ran = [];
    const box = dom.el('div', { id: 'box' });
    const handlers = {
      main() { this.success = 1; },
      stop(value, data, next) { ran.push('stop'); dom._handlers(handlers).end(box); return next ? next(data) : undefined; },
      after(value, data, next) { ran.push('after ' + this.liveElement.getAttribute('data-e-handler-id')); return next ? next(data) : undefined; }
    };
    dom.el('i', { 'data-e-handler': 'after', 'data-e-handler-id': 'a1' }, box);
    const attrs = { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'stop, after' };
    if (mode === 'middleware') { attrs['data-e-main-middleware'] = ''; }
    const button = dom.el('button', attrs, box);
    dom._handlers(handlers).start(box);
    click(dom, button);
    assert.deepEqual(ran, expected[mode], mode);
    assert.deepEqual(dom.errors, []);
  }
});

test('T-HND-2: next() called after the view was replaced goes on with the element that started the chain', () => {
  for (const kind of ['event', 'success']) {
    const dom = setup();
    const painted = [], waiting = [];
    const handlers = {
      go() { this.success = valueOf(this); },
      load(value, data, next) { data.text = 'item ' + (kind === 'event' ? valueOf(this) : value); waiting.push(() => next(data)); },
      paint(value, data, next) { painted.push(valueOf(this) + ' <- ' + data.text); return next(data); }
    };
    const show = viewOf(dom, handlers, kind === 'event'
      ? { 'data-e-handler': 'load, paint', 'data-e-handler-id': 'item', 'data-e-handler-event': 'click', 'data-e-handler-middleware': '' }
      : { 'data-e-handler': 'go', 'data-e-handler-id': 'item', 'data-e-handler-event': 'click', 'data-e-go-success': 'load, paint', 'data-e-go-middleware': '' });

    click(dom, show('one'));
    click(dom, show('two'));
    waiting[1]();
    waiting[0]();
    assert.deepEqual(painted, ['two <- item two', 'one <- item one'], kind + ': the late response of "one" is not painted in "two"');

    // And with the view already ended: the rest of the chain still runs, as documented
    click(dom, show('three'));
    show(null);
    waiting[2]();
    assert.equal(painted[2], 'three <- item three', kind);
    assert.deepEqual(dom.errors, []);
  }
});

test('T-HND-2: the context of "handler.id" is the one that there was when the middleware chain began, or a new one', () => {
  const dom = setup();
  const ran = [];
  let action = null;
  const handlers = {
    load(event, data, next) { action(); return next(data); },
    status(event, data, next) { ran.push(this.liveElement.getAttribute('id')); return next ? next(data) : undefined; }
  };
  const box = dom.el('div', { id: 'box' });
  const button = dom.el('button', { id: 'own', 'data-e-handler': 'load, status.notice', 'data-e-handler-id': 'b', 'data-e-handler-event': 'click', 'data-e-handler-middleware': '' });
  const notice = (id) => dom.el('p', { id, 'data-e-handler': 'status', 'data-e-handler-id': 'notice' }, box);

  const first = notice('first');
  dom._handlers(handlers).start();
  action = () => { dom._handlers(handlers).end(box); };
  click(dom, button);
  assert.deepEqual(ran, ['first'], 'ended by the previous handler');

  // Without the instance, the own context; one that the previous handler creates is used in the same chain
  box.removeChild(first);
  action = () => {};
  click(dom, button);
  action = () => { notice('second'); dom._handlers(handlers).start(box); };
  click(dom, button);
  assert.deepEqual(ran, ['first', 'own', 'second']);
  assert.deepEqual(dom.errors, []);
});

test('T-HND-2: in sequential mode, a handler that replaces the view gives the next ones the context of the new element', () => {
  const dom = setup();
  const ran = [];
  let show = null;
  const handlers = {
    reload() { show('two'); },
    count() { ran.push('count on ' + valueOf(this)); }
  };
  show = viewOf(dom, handlers, { 'data-e-handler': 'reload, count', 'data-e-handler-id': 'item', 'data-e-handler-event': 'click' });
  click(dom, show('one'));
  assert.deepEqual(ran, ['count on two']);
  assert.deepEqual(dom.errors, []);
});

test('T-HND-5: a handler of a -connect list goes on with its element after .end()', () => {
  const dom = setup();
  const ran = [], waiting = [];
  const handlers = {
    open() { this.connect(valueOf(this)); },
    // Only in the -connect list: .end() keeps its context with the data that it stored
    load(value) {
      this.times = (this.times || 0) + 1;
      waiting.push(() => { ran.push(valueOf(this) + ' <- ' + value); this.success = value; this.connect(value); });
    },
    shown(value) { ran.push('shown in ' + valueOf(this) + ': ' + value); },
    told(value) { ran.push('told ' + valueOf(this) + ': ' + value); }
  };
  const show = viewOf(dom, handlers, {
    'data-e-handler': 'open', 'data-e-handler-id': 'item', 'data-e-handler-event': 'click',
    'data-e-open-connect': 'load', 'data-e-load-success': 'shown', 'data-e-load-connect': 'told'
  });

  // The view is ended while "load" waits
  click(dom, show('one'));
  show(null);
  waiting[0]();
  assert.deepEqual(ran, ['one <- one', 'shown in one: one', 'told one: one']);

  // Another view with the same ID: each response goes to its own element, also through -success and -connect
  ran.length = 0;
  click(dom, show('two'));
  click(dom, show('three'));
  waiting[2]();
  waiting[1]();
  assert.deepEqual(ran, ['three <- three', 'shown in three: three', 'told three: three', 'two <- two', 'shown in two: two', 'told two: two']);
  assert.equal(handlers.load.item.times, 3, 'the data go from one context to the next');
  assert.deepEqual(dom.errors, []);
});

test('T-HND-5: this.success and this.connect() of an ended element still reach the other elements', () => {
  const dom = setup();
  const ran = [];
  let answer = null;
  const handlers = {
    save() { answer = () => { this.success = 'saved'; this.connect('saved', undefined, 'toast'); }; },
    notify(text) { ran.push(this.liveElement.getAttribute('id') + ' ' + text); }
  };
  dom.el('p', { id: 'toast', 'data-e-handler': 'notify', 'data-e-handler-id': 'toast' });
  const box = dom.el('div', { id: 'box' });
  const button = dom.el('button', { 'data-e-handler': 'save', 'data-e-handler-id': 's', 'data-e-handler-event': 'click', 'data-e-save-success': 'notify.toast', 'data-e-save-connect': 'notify' }, box);
  dom._handlers(handlers).start();
  click(dom, button);
  dom._handlers(handlers).end(box);
  answer();
  assert.deepEqual(ran, ['toast saved', 'toast saved']);
  assert.deepEqual(dom.errors, []);
});

test('T-HND-5: each handler of the lists of an ended element goes on with its own context', () => {
  const dom = setup();
  const ran = [];
  let answer = null;
  const counter = (name) => function (value) { this.runs = (this.runs || 0) + 1; ran.push([name, value, this.runs].join(' ')); };
  const handlers = { save() { answer = () => { this.success = 'saved'; this.connect('told'); }; }, show: counter('show'), store: counter('store'), tell: counter('tell') };
  const button = dom.el('button', { 'data-e-handler': 'save', 'data-e-handler-id': 's', 'data-e-handler-event': 'click', 'data-e-save-success': 'show, store', 'data-e-save-connect': 'tell' });
  dom._handlers(handlers).start();
  click(dom, button);
  dom._handlers(handlers).end();
  answer();
  answer();
  assert.deepEqual(ran, ['show saved 1', 'store saved 1', 'tell told 1', 'show saved 2', 'store saved 2', 'tell told 2']);
  assert.deepEqual(dom.errors, []);
});

test('T-HND-5: an element that a -success handler unmounted can be mounted after .end()', () => {
  const dom = setup();
  const handlers = { go() { this.success = 1; }, hide() { this.unmount(); } };
  const box = dom.el('div', { id: 'box' });
  const button = dom.el('button', { 'data-e-handler': 'go', 'data-e-handler-id': 'b', 'data-e-handler-event': 'click', 'data-e-go-success': 'hide' }, box);
  dom._handlers(handlers).start(box);
  click(dom, button);
  assert.equal(button.parentNode === box, false);
  dom._handlers(handlers).end(box);
  assert.equal(handlers.hide.b.mounted, false);
  assert.equal(handlers.hide.b.mount(), button);
  assert.equal(button.parentNode, box);
  assert.deepEqual(dom.errors, []);
});

// Y-HND-1: a handler that adds content to its view scans it again as the documentation says (.end() and .start()), and
// what the ones of its -success list store has to reach the next run, whoever scans and whenever it is stored
test('Y-HND-1: an element that is started again keeps the data of its -success and -connect handlers', () => {
  const scan = (dom, handlers) => { dom._handlers(handlers).end('#box'); dom._handlers(handlers).start('#box'); };
  const count = (ctx) => { ctx.total = (ctx.total || 0) + 1; return ctx.total; };
  const ways = {
    'the handler scans, then this.success': { more(dom, handlers) { scan(dom, handlers); this.success = 1; } },
    'the -success handler scans, then stores': { more() { this.success = 1; }, done: scan },
    '.end(), this.success and .start()': { more(dom, handlers) { dom._handlers(handlers).end('#box'); this.success = 1; dom._handlers(handlers).start('#box'); } },
    'this.connect() after the scan': { more(dom, handlers) { scan(dom, handlers); this.connect('last', (handlers.done.m.last || 0) + 1); this.success = 1; }, expected: (ctx) => ctx.last === ctx.total }
  };
  for (const way of Object.keys(ways)) {
    const dom = setup(), totals = [];
    const handlers = {
      more() { ways[way].more.call(this, dom, handlers); },
      done() { if (ways[way].done) { ways[way].done(dom, handlers); } totals.push(count(this)); }
    };
    const button = dom.el('button', { 'data-e-handler': 'more', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-more-success': 'done', 'data-e-more-connect': 'done' }, dom.el('div', { id: 'box' }));
    dom._handlers(handlers).start('#box');
    for (let i = 0; i < 4; i++) { click(dom, button); }
    assert.deepEqual(totals, [1, 2, 3, 4], way);
    assert.equal(handlers.done.m.total, 4, way);
    assert.ok(!ways[way].expected || ways[way].expected(handlers.done.m), way + ': the data of this.connect()');
    assert.deepEqual(dom.errors, [], way);
  }
});

test('Y-HND-1: what is stored later, and what the page changes between .end() and .start()', () => {
  const dom = setup(), box = dom.el('div', { id: 'box' });
  const handlers = { main() { this.success = 1; }, done() { this.total = (this.total || 0) + 1; } };
  const attrs = { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'done' };
  const button = dom.el('button', attrs, box);
  const start = () => dom._handlers(handlers).start(box), end = () => dom._handlers(handlers).end(box);
  start();
  click(dom, button);
  const waiting = handlers.done.m;

  // A request that ends after the scan stores its data where the next runs look for it, however many times the element
  // was started again. It also sees what they have stored meanwhile
  waiting.ready = false;
  for (let i = 0; i < 3; i++) { end(); start(); }
  assert.notEqual(handlers.done.m, waiting);
  waiting.answer = 'late';
  waiting.total++;
  waiting.ready = true;
  handlers.done.m.other = 1;
  assert.deepEqual([handlers.done.m.answer, handlers.done.m.total, handlers.done.m.ready], ['late', 2, true]);
  assert.deepEqual([waiting.other, 'other' in waiting, 'missing' in waiting], [1, true, false]);

  // Also what it stores or deletes while the element is ended
  let previous = handlers.done.m;
  end();
  previous.total = 5;
  delete previous.other;
  previous.ready = false;
  assert.equal(handlers.done.m.total, 2);
  start();
  assert.deepEqual([handlers.done.m.total, 'other' in handlers.done.m, handlers.done.m.ready], [5, false, false]);

  // Unless the page has changed that data there: then that is what counts. A reference to that context stays valid
  previous = handlers.done.m;
  end();
  const between = handlers.done.m;
  between.total = 0;
  between.added = 1;
  delete between.answer;
  between.ready = true;
  previous.total = 7;
  previous.answer = 'later';
  start();
  assert.equal(handlers.done.m, between);
  assert.deepEqual([between.total, between.added, 'answer' in between, between.ready], [0, 1, false, true]);

  // Another element with the same ID takes the data, and nothing of what a handler of the first one stores later
  previous = handlers.done.m;
  end();
  box.removeChild(button);
  const other = dom.el('button', attrs, box);
  start();
  previous.total = 9;
  assert.equal(previous.liveElement, button);
  assert.deepEqual([handlers.done.m.liveElement === other, handlers.done.m.total], [true, 0]);
  assert.deepEqual(dom.errors, []);
});

test('Y-HND-1: a handler in progress goes on with the element, the copy and the lists that it had', () => {
  const dom = setup(), box = dom.el('div', { id: 'box' }), ran = [];
  const handlers = { main() { this.success = 1; }, done() {}, one() { ran.push('one'); }, two() { ran.push('two'); } };
  const button = dom.el('button', { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'done', 'data-e-done-success': 'one', title: 'first' }, box);
  dom._handlers(handlers).start(box);
  const previous = handlers.done.m, copy = previous.initialElement;
  button.setAttribute('title', 'loading');
  button.setAttribute('data-e-done-success', 'two');
  dom._handlers(handlers).end(box);
  dom._handlers(handlers).start(box);
  assert.equal(previous.initialElement, copy);
  assert.deepEqual([previous.initialElement.getAttribute('title'), handlers.done.m.initialElement.getAttribute('title')], ['first', 'loading']);
  previous.success = 1;
  handlers.done.m.success = 1;
  assert.deepEqual(ran, ['one', 'two']);

  // An element that it unmounted can still be mounted
  const last = handlers.done.m;
  last.unmount();
  assert.equal(box.childNodes.includes(button), false);
  dom._handlers(handlers).end();
  dom._handlers(handlers).start(button);
  last.mount();
  assert.equal(box.childNodes.includes(button), true);
  assert.deepEqual(dom.errors, []);
});

test('Y-HND-1: the context of a handler in progress is still an ordinary object', () => {
  const dom = setup(), box = dom.el('div', { id: 'box' });
  const handlers = { main() { this.success = 1; }, done() { this.n = 1; Object.defineProperty(this, 'fixed', { value: 1, enumerable: true, configurable: true }); } };
  const button = dom.el('button', { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'done' }, box);
  dom._handlers(handlers).start(box);
  click(dom, button);
  const previous = handlers.done.m;
  dom._handlers(handlers).end(box);
  dom._handlers(handlers).start(box);
  previous.later = 2;
  assert.deepEqual([Object.keys(previous).slice(-3), Object.assign({}, previous).n, Object.prototype.hasOwnProperty.call(previous, 'later')], [['n', 'fixed', 'later'], 1, true]);
  assert.throws(() => { previous.fixed = 2; }, TypeError);

  // What it deletes, it no longer has. The one in use keeps it, and they share it again when it is assigned
  delete previous.n;
  assert.deepEqual([previous.n, 'n' in previous, handlers.done.m.n], [undefined, false, 1]);
  previous.n = 3;
  assert.deepEqual([previous.n, handlers.done.m.n], [3, 3]);

  // The objects that inherit from it have their own properties
  const a = Object.create(previous), b = Object.create(previous);
  a.n = a.other = 'a';
  b.n = b.other = 'b';
  assert.deepEqual([a.n, a.other, b.n, b.other, previous.n, 'other' in previous], ['a', 'a', 'b', 'b', 3, false]);
  assert.deepEqual(dom.errors, []);
});

test('Y-HND-1: a handler that never ends keeps its context and the one in use, not the ones in between', async () => {
  const dom = setup(), box = dom.el('div', { id: 'box' }), copies = [];
  const handlers = { main() { this.success = 1; }, done() {} };
  dom.el('button', { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'done' }, box);
  dom._handlers(handlers).start(box);
  const previous = handlers.done.m;
  for (let i = 0; i < 40; i++) {
    dom._handlers(handlers).end(box);
    dom._handlers(handlers).start(box);
    copies.push(new WeakRef(handlers.done.m));
  }
  for (let i = 0; i < 3; i++) { await new Promise((resolve) => { setTimeout(resolve, 5); }); gc(); }
  assert.ok(copies.filter((copy) => copy.deref()).length <= 2, 'contexts in memory: ' + copies.filter((copy) => copy.deref()).length);
  previous.n = 1;
  assert.equal(handlers.done.m.n, 1);
});

test('Y-HND-1: without Proxy, the data that a handler in progress stores stays in its context', () => {
  const { Proxy: saved } = globalThis;
  delete globalThis.Proxy;
  try {
    const dom = setup(), box = dom.el('div', { id: 'box' });
    const handlers = { main() { this.success = 1; }, done() { this.total = (this.total || 0) + 1; } };
    const button = dom.el('button', { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'done' }, box);
    dom._handlers(handlers).start(box);
    click(dom, button);
    const previous = handlers.done.m;
    dom._handlers(handlers).end(box);
    dom._handlers(handlers).start(box);
    previous.total = 5;
    click(dom, button);
    assert.deepEqual([previous.total, handlers.done.m.total], [5, 2]);
    assert.deepEqual(dom.errors, []);
  }
  finally { globalThis.Proxy = saved; }
});

test('T-HND-6, T-HND-12: ended views are not kept in memory', async () => {
  const cases = {
    '-success handler': { 'data-e-open-success': 'ok' },
    '-connect handler': { 'data-e-open-connect': 'told' },
    'unmounted once ended': {}
  };
  for (const name of Object.keys(cases)) {
    const dom = setup();
    const handlers = { open() {}, ok() {}, told() {} };
    const box = dom.el('div', { id: 'box' });
    const refs = [];
    (() => {
      for (let i = 0; i < 5; i++) {
        const view = dom.el('section', Object.assign({ 'data-e-handler': 'open', 'data-e-handler-id': 'item-' + i, 'data-e-handler-event': 'click' }, cases[name]), box);
        dom._handlers(handlers).start(box);
        const context = handlers.open['item-' + i];
        dom._handlers(handlers).end(box);
        if (name === 'unmounted once ended') {
          context.unmount();
          box.removeChild(box.childNodes[0]);
        }
        else { box.removeChild(view); }
        refs.push(new WeakRef(view));
      }
    })();
    await new Promise((resolve) => setImmediate(resolve));
    gc();
    assert.equal(refs.filter((ref) => ref.deref()).length, 0, name);
    assert.deepEqual(dom.errors, [], name);
  }
});

test('T-HND-4: the third argument of this.connect() limits it to those IDs, also when it is an empty list', () => {
  const dom = setup();
  let ran = [], ids, times = 0;
  const handlers = {
    send() { this.connect('go', undefined, ids); this.connect('mark', times, ids); },
    row(value) { ran.push(value + ' ' + this.liveElement.getAttribute('data-e-handler-id')); }
  };
  for (const id of ['1', '2']) { dom.el('i', { 'data-e-handler': 'row', 'data-e-handler-id': id }); }
  const button = dom.el('button', { 'data-e-handler': 'send', 'data-e-handler-id': 'b', 'data-e-handler-event': 'click', 'data-e-send-connect': 'row' });
  dom._handlers(handlers).start();
  for (const [value, expected] of [[[], []], [undefined, ['1', '2', 'b']], [null, ['1', '2', 'b']], ['2', ['2']], [['2', '1'], ['1', '2']], [2, ['2']], [[1], ['1']], ['none', []]]) {
    const name = String(JSON.stringify(value));
    ran = [];
    ids = value;
    times++;
    click(dom, button);
    assert.deepEqual(ran.sort(), expected.map((id) => 'go ' + id), name + ': runs the handler');
    assert.deepEqual(Object.keys(handlers.row).filter((id) => handlers.row[id].mark === times).sort(), expected, name + ': assigns the property');
  }
  assert.deepEqual(dom.errors, []);
});

test('T-HND-10: an error in the handlers of an element does not stop the ones of its ancestors', () => {
  const dom = setup();
  const ran = [];
  const boom = new Error('boom');
  const attrs = (name, more) => Object.assign({ 'data-e-handler': name, 'data-e-handler-id': name, 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, more);
  const main = dom.el('main', attrs('outer'));
  const middle = dom.el('div', attrs('middle'), main);
  const button = dom.el('button', attrs('inner, last', { 'data-e-handler-id': 'inner' }), middle);
  const handlers = {
    inner() { ran.push('inner'); throw boom; },
    last() { ran.push('last'); },
    middle() { ran.push('middle'); throw new Error('second'); },
    outer() { ran.push('outer'); }
  };
  dom._handlers(handlers).start();
  click(dom, button);
  assert.deepEqual(ran, ['inner', 'middle', 'outer'], 'only the rest of the list of the element that failed is left out');
  assert.equal(dom.errors.length, 1, 'one error for the event, with both messages');
  assert.match(dom.errors[0].message, /"inner" sequential: boom\n"middle" sequential: second/);
  assert.equal(dom.errors[0].cause.cause, boom, 'and the first one as its cause');
});
