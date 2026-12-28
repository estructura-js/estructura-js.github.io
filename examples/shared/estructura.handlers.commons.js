// Handlers shared by the example apps
(function () {
  'use strict';

  var
    _store = sessionStore(),
    _sessionName = 'handlers.commons.session',
    // From the moment it is saved. It is checked here when the page loads: in an application, the server does it
    _sessionTime = 3 * 60 * 60 * 1000,
    _sessionFields = ['token', 'handler', 'success', 'user'],
    _es = /^es\b/i.test(document.documentElement.lang),
    _online = false,
    _connectionTimer,
    _noticeTimer;

  // The storage of the tab. If the browser blocks it, the session is kept in memory and ends with the page
  function sessionStore() {
    try { return window.sessionStorage; }
    catch (e) {
      var items = {};
      return {
        getItem: function (name) { return items.hasOwnProperty(name) ? items[name] : null; },
        setItem: function (name, value) { items[name] = value; },
        removeItem: function (name) { delete items[name]; }
      };
    }
  }

  // Folder of the page, where the routes and the requests of the forms start: "/app/" for "/app/index.html" and "/app"
  function basePath() {
    return window.location.pathname.replace(/[^\/]*\.html?$/i, '').replace(/\/?$/, '/');
  }

  function hashCode(str) {
    var hash = 5381;
    for (var i = 0; i < str.length; i++) {
      hash = (hash << 5) + hash + str.charCodeAt(i);
    }
    return hash >>> 0;
  }

  // Base64 of the JSON text. btoa() only takes characters up to U+00FF: the others go as \uXXXX, which JSON.parse() reads
  function b64json(data) {
    return btoa(JSON.stringify(data).replace(/[^\x00-\xff]/g, function (character) {
      return '\\u' + ('000' + character.charCodeAt(0).toString(16)).slice(-4);
    }));
  }

  function saveSession(data) {
    data.timestamp = new Date().getTime();
    data.checksum = hashCode(b64json(data));
    _store.setItem(_sessionName, b64json(data));
  }

  function removeSession() { _store.removeItem(_sessionName); }

  // The saved session. If it has expired or its content has changed, it is removed
  function readSession() {
    var content = _store.getItem(_sessionName), data, checksum, age;

    function reject(message) {
      removeSession();
      throw new Error(message);
    }

    if (!content) { throw new Error('Session not found or expired.'); }

    try { data = JSON.parse(atob(content)); }
    catch (e) {}
    if (!data || !data.checksum || !data.timestamp) { reject('Session altered.'); }

    _sessionFields.forEach(function (name) {
      if (typeof data[name] === 'undefined') { throw new Error('"' + name + '" required.'); }
    });

    checksum = Number(data.checksum);
    delete data.checksum;
    if (hashCode(b64json(data)) !== checksum) { reject('Session altered.'); }

    age = new Date().getTime() - data.timestamp;
    if (!(age >= 0 && age < _sessionTime)) { reject('Session expired.'); }

    return data;
  }

  function stopConnectionCheck() {
    clearInterval(_connectionTimer);
    _events(window).off('online.checkConnection');
    _events(window).off('offline.checkConnection');
  }

  var _e_handlers = {
    hideAccordions: function () {
      Object.keys(_e_handlers.accordion).forEach(function (id) {
        _e_handlers.accordion.call(_e_handlers.accordion[id], {}, false);
      });
    },

    // A button that shows and hides the panel of "data-e-handler-data", which has data-hidden="no" while it is visible
    accordion: function (event, isShown) {
      var panel = _dom('>' + this.initialElement.dataset.eHandlerData);

      if (typeof isShown === 'undefined') { isShown = !panel.data('data-hidden')[0]; }
      this.liveElement.setAttribute('aria-expanded', isShown ? 'true' : 'false');
      panel.data('data-hidden', isShown ? 'no' : '');
    },

    // SIMULATED: the examples have no server. It asks for a file with a fixed response, and what is written in the form is
    // not sent. An application sends it: _http({ method: 'POST', url: …, data: new FormData(this.liveElement), … })
    forms: function (event) {
      event.preventDefault();

      var
        form = this.liveElement,
        connect = this.connect,
        id = this.initialElement.dataset.eHandlerId,
        address = this.initialElement.dataset.eHandlerData;

      function release() { form.removeAttribute('aria-busy'); }

      // The page shows what the server answers. Any other error is for whoever develops it
      function fail(error, answer) {
        if (!answer || typeof answer !== 'string') {
          console.warn('forms:', error.message);
          answer = _es ? 'No se ha podido completar la solicitud. Inténtelo de nuevo.' : 'The request could not be completed. Try again.';
        }
        error.notice = answer;
        connect('error', error);
      }

      // One request at a time
      if (form.getAttribute('aria-busy') === 'true') { return; }
      form.setAttribute('aria-busy', 'true');
      // Hides the previous notice
      connect('error', null);

      _http({
        url: /^\s*https?:\/\//i.test(address) ? address : basePath() + address.replace(/^\//, ''),
        responseType: 'json',
        timeout: 15000,
        onSuccess: function (response) {
          release();

          if (!response || typeof response !== 'object') {
            fail(new Error('Response format not supported, Object required.'));
            return;
          }

          // What the server rejects is in "error", or is a text in the place of the data
          var
            data = response[id],
            isRejected = typeof response.error !== 'undefined',
            answer = isRejected ? response.error : data;

          if (isRejected || typeof data === 'string') {
            fail(new Error(answer), answer);
            return;
          }

          if (!data || typeof data !== 'object') {
            fail(new Error('Response Object."' + id + '" required as Object.'));
            return;
          }

          // The connected handlers can fail too: incomplete data, a storage without free space
          try { connect('success', data); }
          catch (error) {
            fail(error);
            return;
          }

          form.querySelectorAll('input[type="password"]').forEach(function (input) { input.value = ''; });
        },
        onError: function (error) {
          release();
          fail(error);
        },
        // Stopped with the browser
        onAbort: release
      });
    },

    // Passes the response on to the handlers of its "success" and "error" attributes
    formsResponse: function () {},

    // Shows an error (an Error or a text), or the "loading", "error" or "success" of an object. With null, it hides the
    // notice and leaves its original text
    notification: function (event) {
      if (!this.initialElement || !this.liveElement) {
        throw new Error('notification: "data-e-handler-id" required.');
      }

      var
        element = _dom(this.liveElement),
        dataset = this.liveElement.dataset,
        type = _e.type(event),
        state = 'error',
        text;

      delete dataset.loading;
      delete dataset.error;
      delete dataset.success;

      if (type['Error']) { text = event.notice || event.message || 'Error.'; }
      else if (type['String']) { text = event; }
      else if (type['Object']) {
        state = event.loading ? 'loading' : event.error ? 'error' : 'success';
        text = typeof event[state] === 'string' && event[state] || event.message || {
          loading: _es ? 'Cargando…' : 'Loading…',
          error: 'Error.',
          success: _es ? 'Completado.' : 'Success.'
        }[state];
      }
      else {
        element.data('data-hidden', '');
        element.set('textContent', this.initialElement.textContent);
        return;
      }

      dataset[state] = '';
      element.set('textContent', text);
      element.data('data-hidden', 'no');
      this[state === 'error' ? 'error' : 'success'] = text;
    },

    routesStart: function () {
      var name = 'data-e-current-route', current;

      if (!this.liveElement.isConnected) {
        throw new Error('routesStart: "' + this.initialElement.dataset.eHandlerId + '" Node is disconnected from DOM.');
      }

      if (this.config) {
        if (!this.config.scope.isConnected) {
          throw new Error('routesStart: "' + name + '" Node is disconnected from DOM.');
        }
        return;
      }

      current = this.liveElement.querySelector('[' + name + ']');
      if (!current || !current.dataset.eHandlerRoute) {
        throw new Error('routesStart: "' + name + '" not found.');
      }

      _routing.start({ click: false, dispatch: false });
      _routing.base(basePath());
      this.config = { scope: current.parentNode };
    },

    // Shows the view of the current route and unmounts the others
    routes: function _views() {
      if (!this.mounted) { return; }

      var _start = _e_handlers.routesStart[this.initialElement.dataset.eHandlerId];
      if (!_start) { throw new Error('routes: Required "routesStart" handler for route views container.'); }

      _routing(function (ctx) {
        var _found, _isFocused = false;

        Object.keys(_views).forEach(function (id) {
          var _view = _views[id];
          if (_view.liveElement === _start.liveElement) { return; }

          if (_view.initialElement.dataset.eHandlerRoute === ctx.path) {
            _found = _found || _view;
            return;
          }

          if (_view.liveElement.contains(document.activeElement)) { _isFocused = true; }
          _dom(_view.liveElement).data('data-e-hidden-route', '');
          _view.unmount();
        });

        if (!_found) { throw new Error('routes: "' + ctx.path + '" route not found.'); }

        _dom(_found.liveElement).data('data-e-hidden-route', 'no');
        // After a sign-in, "signedInCheck" has already mounted it
        if (!_found.mounted) { _found.mount(); }

        // The focus was in the view that has left: it goes on in the new one, not at the start of the page
        if (_isFocused) { _found.liveElement.focus(); }
      });
    },

    signedInSession: function (event) {
      if (!event || typeof event !== 'object') {
        throw new Error('signedInSession: Entry event/data required as Object.');
      }

      _sessionFields.forEach(function (name) {
        if (!event[name]) { throw new Error('signedInSession: Entry data require: ' + name); }
      });

      saveSession(event);
    },

    signedInCheck: function (event) {
      try {
        var session = readSession(), _route = _e_handlers.routes[session.handler], _mounted;
        session.token = '********';

        if (!_route) {
          throw new Error('signedInCheck: "routes"."' + session.handler + '" handler not found.');
        }

        if (!_route.mounted) {
          _mounted = _route.mount();

          if (_mounted) {
            _handlers(_e_handlers, session.handler).end(_mounted);
            _handlers(_e_handlers, session.handler).start(_mounted);
            _route = _e_handlers.routes[session.handler];
          }
        }

        _routing.redirect(_route.initialElement.dataset.eHandlerRoute);
        this.connect(session);
      }
      catch (e) {
        console.warn('signedInCheck:', e.message);
        // When the page loads, without a sign-in, there may be no session
        if (!event || typeof event !== 'object' || !Object.keys(event).length) { return; }
        this.error = e.message;
      }
    },

    // Hides the notice after a while: later if it is an error, which says what has to be done
    temporalShow: function () {
      var _ref = _dom(this.liveElement), _original_text = this.initialElement.textContent;

      clearTimeout(_noticeTimer);
      _noticeTimer = setTimeout(function () {
        _ref.data('data-hidden', '');
        _ref.set('textContent', _original_text);
      }, typeof this.liveElement.dataset.error !== 'undefined' ? 10000 : 5000);
    },

    // The handlers of "data-e-signout-connect" take the data of the session out of the page
    signout: function () {
      removeSession();
      stopConnectionCheck();
      this.connect(null);
      _routing.redirect(this.initialElement.dataset.eSignoutRoute || '/');
    },

    checkConnection: function () {
      var connect = this.connect;

      function check() {
        if (navigator.onLine === _online) { return; }
        _online = navigator.onLine;
        connect(_online ? { success: _es ? 'En línea.' : 'Online.' } : { error: _es ? 'Sin conexión.' : 'Offline.' });
      }

      stopConnectionCheck();
      _connectionTimer = setInterval(check, 2500);
      _events(window).on('online.checkConnection', check);
      _events(window).on('offline.checkConnection', check);
    },

    textFromObject: function (data) {
      if (!data || typeof data !== 'object') {
        throw new Error('textFromObject: Entry data/event must be an Object.');
      }

      var _field = this.initialElement.dataset.eHandlerField;
      if (_field && typeof data[_field] === 'string') {
        _dom(this.liveElement).set('textContent', data[_field]);
      }
    },

    originalContent: function () {
      this.liveElement.innerHTML = this.initialElement.innerHTML;
    },

    listFromObjectsArray: function (event) {
      if (!Array.isArray(event)) {
        throw new Error('listFromObjectsArray: Entry data/event must be an Array.');
      }

      var _context = this, _fields = (this.initialElement.dataset.eListFromObjectsArrayFields || '').split(',')
        .map(function (field) { return field.trim(); }).filter(Boolean);

      if (!_fields.length) {
        throw new Error('listFromObjectsArray: Fields list must have comma separated values.');
      }

      event.forEach(function (item) {
        if (!item || typeof item !== 'object') { return; }

        // Every field that the object has, also with an empty or false value
        var _data = {};
        _fields.forEach(function (field) {
          if (typeof item[field] !== 'undefined') { _data[field] = item[field]; }
        });
        if (Object.keys(_data).length) { _context.success = _data; }
      });
    },

    'selectiveAccordion': ['hideAccordions', 'accordion'],
    'route': 'routes'
  };

  _handlers(_e_handlers).public('commons');
})();
