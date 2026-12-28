// Handlers shared by the example apps
(function () {
  'use strict';

  var
    _generic_token = '********',
    _sessStore = sessStore(),
    // The session is kept under a fixed key and lasts 3 hours from the moment it is saved (data.timestamp). Here it is
    // checked when the page loads: in an application, the server rejects the requests of a session that has expired
    _sessName = btoa('handlers.commons.session'),
    _sessTtl = 3 * 60 * 60 * 1000,
    _grlConnState = false,
    _es = /^es\b/i.test(document.documentElement.lang),
    _required_sess_fields = {
      token: true,
      handler: true,
      success: true,
      user: true
    };

  // The storage of the tab. Reading it fails if the browser blocks the data of the sites: then the session is only kept
  // in memory, and ends with the page
  function sessStore() {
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

  function delay(id, callback, time) {
    clearTimeout(delay[id]);
    delay[id] = setTimeout(callback, time || 5000);
  }

  function delayInt(id, callback, time) {
    clearInterval(delayInt[id]);
    delayInt[id] = setInterval(callback, time || 5000);
  }

  // Joins the two parts with one slash between them
  function concatUri(str, str2) {
    var _endsWithSlash = str.charAt(str.length - 1) === '/';
    var _startsWithSlash = str2.charAt(0) === '/';

    if (!_endsWithSlash && !_startsWithSlash) {
      str2 = '/' + str2;
    }

    if (_endsWithSlash && _startsWithSlash) {
      str2 = str2.slice(1);
    }

    return str + str2;
  }

  // Folder of the page, where the routes and the requests of the forms start: "/app/index.html" gives "/app/", as
  // "/app/" does (GitHub Pages and local servers also serve a page by its file name)
  function basePath() {
    return window.location.pathname.replace(/[^\/]*\.html?$/i, '');
  }

  function hashCode(str, seed) {
    var hash = typeof seed === 'number' ? seed : 5381;
    for (var i = 0; i < str.length; i++) {
      hash = (hash << 5) + hash + str.charCodeAt(i);
    }
    return hash >>> 0;
  }

  // Base64 of the JSON text. btoa() only takes characters up to U+00FF: the others are written as \uXXXX escapes,
  // which JSON.parse() reads back as the same characters after atob()
  function b64json(data) {
    return btoa(JSON.stringify(data).replace(/[^\x00-\xff]/g, function (character) {
      return '\\u' + ('000' + character.charCodeAt(0).toString(16)).slice(-4);
    }));
  }

  function saveSess(data) {
    if (!data || typeof data !== 'object') {
      throw new Error('Unsupported session data.');
    }

    data.timestamp = new Date().getTime();
    data.checksum = hashCode(b64json(data));

    _sessStore.setItem(_sessName, b64json(data));
  }

  function removeSess() {
    _sessStore.removeItem(_sessName);
  }

  // The saved session if it has the required fields (the keys of an object or the items of an array), its content is
  // the one that was saved and it is less than 3 hours old. Otherwise it throws an error; a session that has expired
  // or whose content has changed is also removed from the store.
  function lastSess(required) {
    var content = _sessStore.getItem(_sessName), data;

    if (!content) {
      throw new Error('Session not found or expired.');
    }

    try { data = JSON.parse(atob(content)); }
    catch (e) { data = null; }

    if (!data || !data.checksum || !data.timestamp) {
      removeSess();
      throw new Error('Session altered.');
    }

    if (required) {
      var fields = Array.isArray(required) ? required : Object.keys(required);
      for (var i = 0; i < fields.length; i++) {
        if (typeof data[fields[i]] === 'undefined') {
          throw new Error('"' + fields[i] + '" required.');
        }
      }
    }

    var checksum = Number(data.checksum);
    delete data.checksum;

    if (hashCode(b64json(data)) !== checksum) {
      removeSess();
      throw new Error('Session altered.');
    }

    var age = new Date().getTime() - data.timestamp;
    if (!(age >= 0 && age < _sessTtl)) {
      removeSess();
      throw new Error('Session expired.');
    }

    return data;
  }

  // The interval and the listeners of checkConnection, which last until sign out
  function stopConnectionCheck() {
    clearInterval(delayInt['checkConnection']);
    _events(window).off('online.checkConnection');
    _events(window).off('offline.checkConnection');
  }

  var _e_handlers = {
    hideAccordions: function () {
      for (var _id in _e_handlers.accordion) {
        if (_e_handlers.accordion.hasOwnProperty(_id)) {
          _e_handlers.accordion.call(_e_handlers.accordion[_id], {}, false);
        }
      }
    },

    // A button that shows and hides the panel of "data-e-handler-data". Its state is in "aria-expanded", for the styles
    // and for the screen readers; the panel has "data-hidden", with "no" while it is visible.
    accordion: function (event, customAction) {
      var
        target = _dom('>' + this.initialElement.dataset.eHandlerData),
        targetAttr = 'data-hidden',
        targetAttrVal = target.data(targetAttr),
        targetAction = typeof customAction === 'undefined' ? !targetAttrVal[0] : customAction;

      this.liveElement.setAttribute('aria-expanded', targetAction ? 'true' : 'false');
      target.data(targetAttr, targetAction ? 'no' : '');
    },

    // SIMULATED: the server of the examples only has static files, so this asks for a file with a fixed response and
    // what is written in the form is not sent: any user and password are accepted. In an application, the request
    // sends the form, and the server checks it: _http({ method: 'POST', url: …, data: new FormData(this.liveElement), … })
    forms: function (event) {
      event.preventDefault();

      var
        formId = this.initialElement.dataset.eHandlerId,
        formDataTarget = this.initialElement.dataset.eHandlerData,
        formConnect = this.connect,
        form = this.liveElement;

      // The person who uses the page reads what the server answers. Any other error is for whoever develops it.
      function fail(error, answer) {
        if (!answer || typeof answer !== 'string') {
          console.warn('forms:', error.message);
          answer = _es ? 'No se ha podido completar la solicitud. Inténtelo de nuevo.' : 'The request could not be completed. Try again.';
        }
        error.notice = answer;
        formConnect('error', error);
      }

      // One request at a time: after a double click, the second response would sign in again, even after a sign-out
      if (form.getAttribute('aria-busy') === 'true') { return; }
      form.setAttribute('aria-busy', 'true');
      // The notice of the previous attempt goes away
      formConnect('error', null);

      if (!/^\s*https?:\/\//i.test(formDataTarget)) {
        formDataTarget = concatUri(basePath(), formDataTarget);
      }

      _http({
        url: formDataTarget,
        responseType: 'json',
        timeout: 15000,
        onSuccess: function (r) {
          form.removeAttribute('aria-busy');

          if (!r || typeof r !== 'object') {
            fail(new Error('Response format not supported, Object required.'));
            return;
          }

          // What the server rejects is in "error", or is a text in the place of the data
          var _data = r[formId], _answer = typeof r.error !== 'undefined' ? r.error : _data;
          if (typeof r.error !== 'undefined' || typeof _data === 'string') {
            fail(new Error(_answer), _answer);
            return;
          }

          if (!_data || typeof _data !== 'object') {
            fail(new Error('Response Object."' + formId + '" required as Object.'));
            return;
          }

          // What it opens can fail too: data that are not complete, a storage without free space
          try { formConnect('success', _data); }
          catch (error) {
            fail(error);
            return;
          }

          // The password does not stay in the page once it has been used
          form.querySelectorAll('input[type="password"]').forEach(function (input) { input.value = ''; });
        },
        onError: function (error) {
          form.removeAttribute('aria-busy');
          fail(error);
        },
        // Stopped with the browser: the form can be sent again
        onAbort: function () { form.removeAttribute('aria-busy'); }
      });
    },

    // Only passes the response on: its "success" and "error" handlers are in the attributes of the form
    formsResponse: function () {},

    // Shows an error (an Error or a text), or the "loading", "error" or "success" of an object. With null, it hides the
    // notice and leaves its original text.
    notification: function (event) {
      if (!this.initialElement || !this.liveElement) {
        throw new Error('notification: "data-e-handler-id" required.');
      }

      var _element = _dom(this.initialElement);
      var element = _dom(this.liveElement);

      var _type = _e.type(event);
      var _content;

      delete this.liveElement.dataset.loading;
      delete this.liveElement.dataset.error;
      delete this.liveElement.dataset.success;

      if (_type['Error']) {
        element.data('data-error', '');
        _content = event.notice || event.message || 'Error.';
        this.error = _content;
        element.set('textContent', _content);
      }
      else if (_type['String']) {
        element.data('data-error', '');
        _content = event;
        this.error = _content;
        element.set('textContent', _content);
      }
      else if (_type['Object']) {
        if (event.loading) {
          element.data('data-loading', '');
          _content = typeof event.loading === 'string' ? event.loading : event.message || (_es ? 'Cargando…' : 'Loading…');
          this.success = _content;
        }
        else if (event.error) {
          element.data('data-error', '');
          _content = typeof event.error === 'string' ? event.error : event.message || 'Error.';
          this.error = _content;
        }
        else {
          element.data('data-success', '');
          _content = event.success || event.message || (_es ? 'Completado.' : 'Success.');
          this.success = _content;
        }

        element.set('textContent', _content);
      }

      // Fallback, to restore to original state and content.

      var _success = typeof this.liveElement.dataset.success !== 'undefined';
      var _error = typeof this.liveElement.dataset.error !== 'undefined';
      var _loading = typeof this.liveElement.dataset.loading !== 'undefined';

      if (_success || _error || _loading) {
        element.data('data-hidden', 'no');
        return;
      }

      element.data('data-hidden', '');
      element.set('textContent', _element.get('textContent')[0]);
    },

    remove: function (event) {
      if (!this.liveElement.isConnected) {
        throw new Error('remove: "' + this.initialElement.nodeName + '" Node is disconnected from DOM.');
      }

      this.liveElement.parentNode.removeChild(this.liveElement);
    },

    routesStart: function () {
      var
        _id = this.initialElement.dataset.eHandlerId,
        _currentRouteStr = 'data-e-current-route';

      if (!this.liveElement.isConnected) {
        throw new Error('routesStart: "' + _id + '" Node is disconnected from DOM.');
      }

      if (!this.config) {
        this.config = {
          ref: _routing.start({
            click: false,
            dispatch: false
          }),
          base: basePath()
        };

        _routing.base(this.config.base);

        var _currentRoute = this.liveElement.querySelector('[' + _currentRouteStr + ']');
        if (!_currentRoute || !_currentRoute.dataset.eHandlerRoute) {
          throw new Error('routesStart: "' + _currentRouteStr + '" not found.');
        }

        this.config.scope = _currentRoute.parentNode;
        return;
      }

      if (!this.config.scope.isConnected) {
        throw new Error('routesStart: "' + _currentRouteStr + '" Node is disconnected from DOM.');
      }
    },

    routes: function _e_routes_container(event) {
      var type = _e.type(event);
      if (type.length > 1) {
        throw new Error('routes: Unsupported types "' + type.join(', ') + '"');
      }

      if (!this.mounted) {
        return;
      }

      var
        _routesStartId = this.initialElement.dataset.eHandlerId,
        _routesStart = _e_handlers.routesStart[_routesStartId];

      if (!_routesStart) {
        throw new Error('routes: Required "routesStart" handler for route views container.');
      }

      var
        _routesStartMode = typeof _routesStart.initialElement.dataset.eHandlerStart !== 'undefined',
        _routesEndStart = typeof _routesStart.initialElement.dataset.eHandlerEndStart !== 'undefined';

      if (!_routesStartMode) {
        throw new Error('routes: "data-e-handler-start" required for "' + _routesStartId + '" with "routesStart" handler.');
      }

      if (!_routesEndStart) {
        throw new Error('routes: "data-e-handler-end-start" required for "' + _routesStartId + '".');
      }

      _routing(function (ctx) {
        var _found = false, _focused = false;

        for (var route in _e_routes_container) {
          if (_e_routes_container.hasOwnProperty(route)) {
            var _route = _e_routes_container[route];
            var _routePath = _route.initialElement.dataset.eHandlerRoute;

            if (_routePath && ctx.path === _routePath) {
              if (!_found) { _found = _route; }
              if (_found.liveElement.parentNode !== _routesStart.config.scope && _found.liveElement.parentNode.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
                throw new Error('routes: "' + _routePath + '" route of "' + route + '" cannot be found on "' + _routesStartId + '" scope.');
              }
              continue;
            }

            if (_route.liveElement !== _routesStart.liveElement) {
              if (_route.liveElement.contains(document.activeElement)) { _focused = true; }
              _dom(_route.liveElement).data('data-e-hidden-route', '');
              _route.unmount();
            }
          }
        }

        if (!_found) {
          throw new Error('routes: "' + ctx.path + '" route not found.');
        }

        _dom(_found.liveElement).data('data-e-hidden-route', 'no');
        // After a sign-in, "signedInCheck" has already mounted it
        if (!_found.mounted) { _found.mount(); }

        // The focus was in the view that has left: it goes on in the new one, not at the start of the page
        if (_focused) { _found.liveElement.focus(); }
      });
    },

    signedInSession: function (event) {
      if (!event || typeof event !== 'object') {
        throw new Error('signedInSession: Entry event/data required as Object.');
      }

      for (var key in _required_sess_fields) {
        if (typeof event[key] === 'undefined' || !event[key]) {
          throw new Error('signedInSession: Entry data require: ' + key);
        }
      }

      saveSess(event);
    },

    signedInCheck: function (event) {
      try {
        var session = lastSess(_required_sess_fields);
        session.token = _generic_token;

        if (!_e_handlers.routesStart || !_e_handlers.routes) {
          throw new Error('signedInCheck: "routesStart" and "routes" handlers required.');
        }

        var _route = _e_handlers.routes[session.handler];
        if (!_route) {
          throw new Error('signedInCheck: "routes"."' + session.handler + '" handler not found.');
        }

        var _mounted;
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
        if (!event || typeof event !== 'object' || !Object.keys(event).length) { return; }
        this.error = e.message;
      }
    },

    // Hides the notice after a while: an error stays for longer, since it says what has to be done
    temporalShow: function () {
      var
        _ref = _dom(this.liveElement),
        _original_text = this.initialElement.textContent;

      delay('temporalShow', function () {
        _ref.data('data-hidden', '');
        _ref.set('textContent', _original_text);
      }, typeof this.liveElement.dataset.error !== 'undefined' ? 10000 : 5000);
    },

    // The handlers of "data-e-signout-connect" take out of the page the data of the session, which another person could
    // see after the next sign-in
    signout: function () {
      removeSess();
      stopConnectionCheck();
      this.connect(null);

      var _route = this.initialElement.dataset.eSignoutRoute || '/';
      _routing.redirect(_route);
    },

    checkConnection: function () {
      var _this = this, _prevConnState;

      function connCheckFn() {
        _prevConnState = _grlConnState;
        _grlConnState = navigator.onLine;

        if (_grlConnState !== _prevConnState) {
          if (_grlConnState) {
            _this.connect({ success: _es ? 'En línea.' : 'Online.' });
            return;
          }
          _this.connect({ error: _es ? 'Sin conexión.' : 'Offline.' });
        }
      }

      stopConnectionCheck();
      delayInt('checkConnection', connCheckFn, 2500);
      _events(window).on('online.checkConnection', connCheckFn);
      _events(window).on('offline.checkConnection', connCheckFn);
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

    // Leaves the element with the content that it had at the start
    originalContent: function () {
      this.liveElement.innerHTML = this.initialElement.innerHTML;
    },

    listFromObjectsArray: function (event) {
      if (!Array.isArray(event)) {
        throw new Error('listFromObjectsArray: Entry data/event must be an Array.');
      }

      var _fields = (this.initialElement.dataset.eListFromObjectsArrayFields || '').split(',').map(function (field) {
        return field.trim();
      }).filter(Boolean);

      if (!_fields.length) {
        throw new Error('listFromObjectsArray: Fields list must have comma separated values.');
      }

      for (var i = 0; i < event.length; i++) {
        if (!event[i] || typeof event[i] !== 'object') { continue; }

        // Every field that the object has, also with an empty or false value
        var _collected = {}, _state = false;
        for (var j = 0; j < _fields.length; j++) {
          var _field = _fields[j];
          if (typeof event[i][_field] !== 'undefined') {
            _collected[_field] = event[i][_field];
            _state = true;
          }
        }

        if (_state) {
          this.success = _collected;
        }
      }
    },

    'selectiveAccordion': ['hideAccordions', 'accordion'],
    'route': 'routes'
  };

    _handlers(_e_handlers).public('commons');
})();
