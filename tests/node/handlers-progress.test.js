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
