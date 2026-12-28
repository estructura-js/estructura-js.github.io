'use strict';
// Handlers extension: the state contexts (handler[id]), what .end() deletes, this.connect() and the middleware
// chains that go through the contexts of a handler. Runs on the DOM of _fake-dom.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });

test('H-07.4b: .end() deletes the contexts of data-e-handler-start and data-e-handler-end-start', () => {
  const dom = setup();
  const booted = [], late = [];
  const handlers = {
    main() {},
    boot() { booted.push(this.liveElement); },
    last() { late.push(this.liveElement); },
    conn() {},
    ok() {}
  };
  const root = dom.el('div', { id: 'root' });
  const make = () => dom.el('div', {
    'data-e-handler': 'main', 'data-e-handler-id': 'w', 'data-e-handler-start': 'boot', 'data-e-handler-end-start': 'last',
    'data-e-main-connect': 'conn', 'data-e-main-success': 'ok'
  }, root);

  const first = make();
  dom._handlers(handlers).start('#root');
  for (const name of Object.keys(handlers)) { handlers[name].w.note = name; }
  dom._handlers(handlers).end('#root');
  assert.deepEqual(Object.keys(handlers).filter((name) => handlers[name].w), ['conn', 'ok'], '-connect and -success contexts with data are kept');

  root.removeChild(first);
  const second = make();
  dom._handlers(handlers).start('#root');
  assert.equal(handlers.boot.w.liveElement, second);
  assert.equal(handlers.last.w.liveElement, second);
  assert.deepEqual(booted, [first, second]);
  assert.deepEqual(late, [first, second]);

  // Only the ones that are in no other list: not the ones of data-e-handler or of the -start lists
  dom._handlers(handlers).end();
  dom.el('div', {
    'data-e-handler': 'main, ok', 'data-e-handler-id': 'v', 'data-e-handler-start': 'conn',
    'data-e-main-success': 'ok, last', 'data-e-main-connect': 'conn', 'data-e-main-error': 'last'
  });
  dom._handlers(handlers).start();
  for (const name of ['main', 'ok', 'conn', 'last']) { handlers[name].v.note = name; }
  dom._handlers(handlers).end();
  assert.deepEqual(Object.keys(handlers).filter((name) => handlers[name].v), ['last']);
});

test('Z-HND-5: .end() leaves no context of a -success, -error or -connect handler that has stored nothing in it', () => {
  const dom = setup();
  const pending = [];
  const handlers = {
    remove() { this.success = 1; },
    refresh() { pending.push(this); },
    counted() { this.times = (this.times || 0) + 1; },
    flag() { this.ready = false; },
    chained() { this.success = 'done'; }
  };
  const box = dom.el('div', { id: 'box' });
  const row = (id) => dom.el('b', {
    'data-e-handler': 'remove', 'data-e-handler-id': id, 'data-e-handler-event': 'click',
    'data-e-remove-success': 'refresh counted flag chained', 'data-e-remove-error': 'refresh', 'data-e-remove-connect': 'refresh'
  }, box);
  const ids = (name) => Object.keys(handlers[name]);

  // The ones that no handler has used
  for (let i = 0; i < 3; i++) { row('row-' + i); }
  dom._handlers(handlers).start(box);
  assert.equal(ids('refresh').length, 3);
  dom._handlers(handlers).end(box);
  assert.deepEqual(Object.keys(handlers).flatMap(ids), []);

  // Its data, "ready", "success" and "error" are something stored
  box.childNodes.splice(0);
  const button = row('call');
  dom._handlers(handlers).start(box);
  click(dom, button);
  dom._handlers(handlers).end(box);
  assert.deepEqual(['refresh', 'counted', 'flag', 'chained'].map((name) => ids(name).join()), ['', 'call', 'call', 'call']);
  assert.deepEqual([handlers.counted.call.times, handlers.flag.call.ready, handlers.chained.call.success], [1, false, 'done']);
  // An ID with the name of a property of the function: it is again the one of the function
  assert.equal(typeof handlers.refresh.call, 'function');

  // The element is started again: what the handler in progress stores later reaches the new context, also deleting it
  dom._handlers(handlers).start(box);
  const previous = pending[0], current = handlers.refresh.call;
  assert.notEqual(previous, current);
  previous.loaded = 5;
  previous.ready = false;
  assert.deepEqual([current.loaded, current.ready], [5, false]);
  dom._handlers(handlers).end(box);
  dom._handlers(handlers).start(box);
  assert.equal(handlers.refresh.call.loaded, 5);
  previous.loaded++;
  assert.equal(handlers.refresh.call.loaded, 6);

  // Another element with the same ID has nothing to do with it
  dom._handlers(handlers).end(box);
  delete handlers.refresh.call;
  box.childNodes.splice(0);
  row('call');
  dom._handlers(handlers).start(box);
  previous.loaded++;
  assert.equal(handlers.refresh.call.loaded, undefined);
  assert.deepEqual(dom.errors, []);
});

test('H-07.4c: the error of a middleware chain names the instance that failed', () => {
  const dom = setup();
  const handlers = {
    main() { this.success = 1; },
    ok(value, data, next) {
      if (this.liveElement.getAttribute('data-e-handler-id') === 'i3') { throw new Error('boom'); }
      return next(data);
    }
  };
  for (const id of ['i1', 'i2', 'i3']) { dom.el('div', { 'data-e-handler': 'ok', 'data-e-handler-id': id }); }
  const button = dom.el('button', { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-success': 'ok', 'data-e-main-middleware': '' });
  dom._handlers(handlers).start();
  click(dom, button);
  assert.equal(dom.errors.length, 1);
  assert.match(dom.errors[0].message, /"ok\.i3" direct middleware execution: boom/);
});

test('H-07.4d: connected and middleware handlers run only on the instance contexts', () => {
  const dom = setup();
  const calls = [];
  const handlers = {
    main() { this.connect('hello'); this.success = 'done'; },
    conn() { calls.push(this && this.liveElement ? 'conn on context' : 'conn on other'); },
    ok(value, data, next) { calls.push(this && this.liveElement ? 'ok on context' : 'ok on other'); return next(data); }
  };
  handlers.conn.config = { retries: 3 };
  handlers.conn.version = 2;
  handlers.ok.config = { retries: 3 };
  const button = dom.el('button', {
    'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click',
    'data-e-main-connect': 'conn', 'data-e-main-success': 'ok', 'data-e-main-middleware': ''
  });
  dom._handlers(handlers).start();
  Function.prototype.extra = { inherited: true };
  try { click(dom, button); }
  finally { delete Function.prototype.extra; }
  assert.deepEqual(dom.errors, []);
  assert.deepEqual(calls, ['conn on context', 'ok on context']);
});

test('H-07.4e: this.connect(name) delivers any name; only the reserved names are refused as properties', () => {
  const dom = setup();
  const got = [];
  const handlers = {
    main() {
      for (const value of ['ready', 'mount', 'constructor', 'toString', 'go']) { this.connect(value); }
      this.connect('constructor', 'assigned');
      this.connect('ready', 'refused');
    },
    conn(value) { got.push(value); }
  };
  const button = dom.el('button', { 'data-e-handler': 'main', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-main-connect': 'conn' });
  dom._handlers(handlers).start();
  click(dom, button);
  assert.deepEqual(dom.errors, []);
  assert.deepEqual(got, ['ready', 'mount', 'constructor', 'toString', 'go']);
  assert.equal(handlers.conn.m.constructor, 'assigned');
  assert.equal(handlers.conn.m.ready, true);
});

test('N-14: an ID that is the name of a property of functions works like any other ID', () => {
  const ids = ['name', 'length', 'prototype', 'call', 'apply', 'bind', 'toString', 'constructor', 'caller', 'arguments', '__proto__', 'hasOwnProperty'];
  const dom = setup();
  const clicked = [], reached = [];
  const handlers = {
    press() { clicked.push(this.liveElement.getAttribute('data-e-handler-id')); },
    send() { this.connect('ping'); },
    conn() { reached.push(this.liveElement.getAttribute('data-e-handler-id')); }
  };
  const buttons = ids.map((id) => dom.el('button', { 'data-e-handler': 'press', 'data-e-handler-id': id, 'data-e-handler-event': 'click' }));
  for (const id of ids) { dom.el('p', { 'data-e-handler': 'conn', 'data-e-handler-id': id }); }
  const sender = dom.el('button', { 'data-e-handler': 'send', 'data-e-handler-id': 'sender', 'data-e-handler-event': 'click', 'data-e-send-connect': 'conn' });
  const original = Object.getOwnPropertyDescriptor(handlers.press, 'name');
  dom._handlers(handlers).start();

  for (let i = 0; i < ids.length; i++) {
    const own = Object.getOwnPropertyDescriptor(handlers.press, ids[i]);
    assert.equal(own && own.value && own.value.liveElement, buttons[i], ids[i] + ' is an own property with its context');
    click(dom, buttons[i]);
  }
  assert.deepEqual(clicked, ids);
  click(dom, sender);
  assert.deepEqual(reached.sort(), ids.concat('sender').sort(), 'this.connect() reaches every instance');
  assert.deepEqual(dom.errors, []);

  dom._handlers(handlers).end();
  for (const id of ids) {
    const own = Object.getOwnPropertyDescriptor(handlers.press, id);
    assert.equal(!!(own && own.value && own.value.liveElement), false, id + ' is released');
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(handlers.press, 'name'), original, 'the name of the function is back');
  assert.equal(handlers.press.length, 0);
  assert.equal(typeof handlers.press.call, 'function');
});

test('N-14: an ID that cannot be stored on the handler fails with an error that names it', () => {
  const cases = [
    { id: 'prototype', fn: function () {}, message: /"prototype" is a property of the function that cannot be replaced/ },
    { id: 'x', fn: Object.freeze(function () {}), message: /the function does not accept new properties/ },
    { id: 'config', fn: Object.assign(function () {}, { config: { retries: 3 } }), message: /the function already has its own property "config"/ }
  ];
  for (const { id, fn, message } of cases) {
    const dom = setup();
    dom.el('div', { 'data-e-handler': 'f', 'data-e-handler-id': id });
    assert.throws(() => dom._handlers({ f: fn }).start(), (e) => new RegExp('Instance ID "' + id + '" cannot be used with handler "f"').test(e.message) && message.test(e.message), id);
  }

  // With errors(false) the element is skipped and the user's property is kept
  const dom = setup();
  dom._handlers.errors(false);
  const handlers = { f: Object.assign(function () {}, { config: { retries: 3 } }), g() {} };
  dom.el('div', { 'data-e-handler': 'f', 'data-e-handler-id': 'config' });
  dom.el('div', { 'data-e-handler': 'g', 'data-e-handler-id': 'other' });
  dom._handlers(handlers).start();
  assert.deepEqual(handlers.f.config, { retries: 3 });
  assert.ok(handlers.g.other.liveElement);
});

test('N-15: .end() deletes contexts only, not an own property of the handler with the name of an ID', () => {
  const dom = setup();
  const handlers = { a() {}, b() {} };
  handlers.a.config = { retries: 3 };
  dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'x' });
  dom.el('div', { 'data-e-handler': 'b', 'data-e-handler-id': 'config' });
  dom._handlers(handlers).start();
  assert.ok(handlers.b.config.liveElement);
  dom._handlers(handlers).end();
  assert.deepEqual(handlers.a.config, { retries: 3 });
  assert.equal(handlers.b.config, undefined);
  assert.equal(handlers.a.x, undefined);
});

test('Control: contexts, sequential handlers, -start, -end-start, -success and connect', () => {
  const dom = setup();
  const log = [];
  const handlers = {
    first(event) { log.push('first ' + (event && event.type)); this.count = (this.count || 0) + 1; },
    second() { log.push('second'); this.success = 'payload'; },
    done(value) { log.push('done ' + value); },
    early() { log.push('start'); },
    late() { log.push('end-start'); },
    status(value) { this.liveElement.setAttribute('data-status', value); },
    send() { this.connect('Sending', undefined, 'notice'); this.connect('lastSent', 7, 'notice'); }
  };
  const button = dom.el('button', {
    'data-e-handler': 'first, second', 'data-e-handler-id': 'b', 'data-e-handler-event': 'click',
    'data-e-handler-start': 'early', 'data-e-handler-end-start': 'late', 'data-e-second-success': 'done'
  });
  const notice = dom.el('p', { 'data-e-handler': 'status', 'data-e-handler-id': 'notice' });
  const sender = dom.el('button', { 'data-e-handler': 'send', 'data-e-handler-id': 's', 'data-e-handler-event': 'click', 'data-e-send-connect': 'status' });
  dom._handlers(handlers).start();
  assert.deepEqual(log, ['start', 'end-start']);

  click(dom, button);
  assert.deepEqual(log, ['start', 'end-start', 'first click', 'second', 'done payload']);
  assert.equal(handlers.first.b.count, 1);
  assert.equal(handlers.first.b.liveElement, button);
  assert.equal(handlers.first.b.initialElement.getAttribute('data-e-handler-id'), 'b');

  click(dom, sender);
  assert.equal(notice.getAttribute('data-status'), 'Sending');
  assert.equal(handlers.status.notice.lastSent, 7);
  assert.equal(handlers.status.s.liveElement, sender, '-connect creates a context under the ID of the element');
  assert.equal(sender.getAttribute('data-status'), null, 'the ids argument limits the connection');

  dom._handlers(handlers).end();
  assert.equal(handlers.first.b, undefined);
  assert.equal(handlers.done.b, undefined, 'nor of a -success handler that has stored nothing');
  assert.equal(handlers.status.notice, undefined);
  assert.deepEqual(dom.errors, []);
});

test('U-HND-3: initialElement has the values that the -start handler of an element around it has written', () => {
  const dom = setup();
  const handlers = { load() { field.value = 'Ana'; }, edit() {}, plain() {} };
  const section = dom.el('section', { 'data-e-handler': 'load', 'data-e-handler-id': 'section', 'data-e-handler-start': '' });
  const form = dom.el('form', { 'data-e-handler': 'edit', 'data-e-handler-id': 'form' }, section);
  const field = dom.el('input', { name: 'name' }, form);
  const inner = dom.el('p', { 'data-e-handler': 'plain', 'data-e-handler-id': 'p' }, form);
  dom.el('b', { 'data-e-handler': 'plain', 'data-e-handler-id': 'b' }, inner);
  dom._handlers(handlers).start();
  assert.equal(handlers.load.section.initialElement.querySelector('[name]').value, undefined, 'the copy of the element itself is from before');
  assert.equal(handlers.edit.form.initialElement.querySelector('[name]').value, 'Ana');
  assert.equal(handlers.plain.b.initialElement.parentNode, handlers.plain.p.initialElement, 'without handlers in between, one copy for all');
  assert.equal(handlers.plain.p.initialElement.parentNode, handlers.edit.form.initialElement);
});

test('Control: middleware chain on an event, and unmount() / mount()', () => {
  const dom = setup();
  const steps = [], returned = [];
  const handlers = {
    step(event, data, next) { data.n = (data.n || 0) + 1; steps.push(data.n); returned.push(next(data)); return returned[0]; },
    'triple-step': ['step', 'step', 'step'],
    panel() {}
  };
  const button = dom.el('button', { 'data-e-handler': 'triple-step', 'data-e-handler-id': 't', 'data-e-handler-event': 'click', 'data-e-handler-middleware': '' });
  const panel = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p' });
  const hidden = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'h', 'data-e-handler-ignore': '' });
  dom._handlers(handlers).start();
  click(dom, button);
  assert.deepEqual(steps, [1, 2, 3]);
  assert.equal(returned.length, 3);
  assert.ok(returned.every((data) => data && data.n === 3), 'after the last handler, next(data) returns the data');

  assert.equal(dom.body.contains(hidden), false, 'data-e-handler-ignore unmounts the element');
  assert.equal(handlers.panel.h.mounted, false);
  assert.equal(handlers.panel.h.mount(), hidden);
  assert.equal(dom.body.contains(hidden), true);
  assert.equal(handlers.panel.h.mounted, true);

  const fragment = handlers.panel.p.unmount();
  assert.equal(fragment.nodeType, 11);
  assert.equal(dom.body.contains(panel), false);
  assert.equal(handlers.panel.p.mount(), panel);
  assert.equal(dom.body.contains(panel), true);

  // While its place is out of the page, it cannot be mounted
  const view = dom.el('div', {});
  view.appendChild(panel);
  handlers.panel.p.unmount();
  dom.body.removeChild(view);
  assert.equal(handlers.panel.p.mount(), undefined);
  assert.equal(handlers.panel.p.mounted, false);
  assert.equal(view.contains(panel), false);
  dom.body.appendChild(view);
  assert.equal(handlers.panel.p.mount(), panel);
  assert.equal(panel.parentNode, view);
});

test('Control: .public() groups are imported by name', () => {
  const dom = setup();
  const ran = [];
  dom._handlers({ logger() { ran.push('logger'); } }).public('common');
  const button = dom.el('button', { 'data-e-handler': 'logger, local', 'data-e-handler-id': 'b', 'data-e-handler-event': 'click' });
  dom._handlers('common', { local() { ran.push('local'); } }).start();
  click(dom, button);
  assert.deepEqual(ran, ['logger', 'local']);
  assert.throws(() => dom._handlers({}).public('common'), /Handlers public name already used: common/);
  assert.throws(() => dom._handlers('missing'), /must be an Object/);
});
