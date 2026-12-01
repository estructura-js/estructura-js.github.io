(function () {
  console.log('Estructura Handlers Commons ready.');

  var
    _generic_token = '********',
    _sessStore = window[atob('c2Vzc2lvblN0b3JhZ2U=')],
    // The session is kept under a fixed key and lasts 3 hours from the moment it is saved (data.timestamp)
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

	function delay(id, callback, time){
      clearTimeout(delay[id]);
   	  delay[id] = setTimeout(callback, time || 5000);
  }

  function delayInt(id, callback, time){
      clearInterval(delayInt[id]);
      delayInt[id] = setInterval(callback, time || 5000);
	}

	function concatUri(str, str2){
      var _lastSlash = str2.charAt(0) === '/';
      var _firstSlash = str.charAt(str.length - 1) === '/';

      if(!_lastSlash && !_firstSlash){
        str2 = '/' + str2;
      }

      if(_lastSlash && _firstSlash){
        str2 = str2.slice(1);
      }

      return str + str2;
	}

  // Folder of the page, where the routes and the requests of the forms start: "/app/index.html" gives "/app/", as
  // "/app/" does (GitHub Pages and local servers also serve a page by its file name)
  function basePath(){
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
  function b64json(data){
    return btoa(JSON.stringify(data).replace(/[^\x00-\xff]/g, function (character) {
      return '\\u' + ('000' + character.charCodeAt(0).toString(16)).slice(-4);
    }));
  }

  function saveSess(data){
    try {
      if(!data || typeof data !== 'object'){
        throw new Error('Unsupported session data.');
      }

      data.timestamp = new Date().getTime();

      var sessContent = b64json(data);

      data.checksum = hashCode(sessContent);
      sessContent = b64json(data);

      _sessStore.setItem(_sessName, sessContent);
    }
    catch(e){
      e.name = 'saveSess';
      throw e;
    }
  }

  // The saved session if it has the required fields (the keys of an object or the items of an array) and is less than
  // 3 hours old; an expired session is removed from the store, as data.del() does
  function lastSess(data, required){
    try {
      data = _sessStore.getItem(_sessName);

      if (!data) {
        throw new Error('Session not found or expired.');
      }

      data = atob(data);
      data = JSON.parse(data);

      if (!data.checksum || !data.timestamp) {
        throw new Error('Unsupported session data.');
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

      if (hashCode(b64json(data)) == checksum) {
        var age = new Date().getTime() - data.timestamp;
        if (!(age >= 0 && age < _sessTtl)) {
          _sessStore.removeItem(_sessName);
          throw new Error('Session expired.');
        }

        console.log('lastSess checksum checked:', checksum);
        data.name = _sessName;
        data.del = function(){
          _sessStore.removeItem(_sessName);
        };
        return data;
      }
    }
    catch(e){
      e.name = 'lastSess';
      throw e;
    }

    return false;
  }

  var _e_handlers = {
    hideAccordions: function (event) {
      var id = this.initialElement.dataset.eHandlerId;
      for (var _id in _e_handlers.accordion) {
        if (_e_handlers.accordion.hasOwnProperty(_id)) {
          _e_handlers.accordion.call(_e_handlers.accordion[_id], {}, false);
        }
      }
    },

    accordion: function (event, customAction) {
      var
        element = _dom(this.liveElement),
        target = _dom('>' + this.initialElement.dataset.eHandlerData),
        elementAttr = 'data-selected',
        targetAttr = 'data-hidden',
        targetAttrVal = target.data(targetAttr),
        targetAction = typeof customAction === 'undefined' ? !targetAttrVal[0] : customAction;

      if (targetAction) {
        element.data(elementAttr, '');
        target.data(targetAttr, 'no');
        return;
      }

      element.data(elementAttr, 'no');
      target.data(targetAttr, '');
    },

    forms: function (event) {
      event.preventDefault();

      var
        form = new FormData(this.liveElement),
        formId = this.initialElement.dataset.eHandlerId,
        formDataTarget = this.initialElement.dataset.eHandlerData,
        formConnect = this.connect;

      if (!/\s*(http\:\/\/|https\:\/\/)/.test(formDataTarget)) {
        formDataTarget = concatUri(basePath(), formDataTarget);
      }

      try {
        form.set('password', _generic_token);

        console.info('forms:', this.initialElement.dataset.eHandlerData, form);
      }
      catch (e) {
        console.warn('forms:', e.message);
      }

      _http({
        url: formDataTarget,
        onSuccess: function (r) {
          try {
            r = JSON.parse(r);

            if (!r || typeof r !== 'object') {
              throw new Error('forms: Response format not supported, Object required.');
            }

            if (typeof r.error !== 'undefined') {
              throw new Error(r.error);
            }

            if (typeof r[formId] === 'undefined') {
              throw new Error('forms: Response requires Object."' + formId + '".');
            }

            if (typeof r[formId] === 'string') {
              throw new Error(r[formId]);
            }

            if (!r[formId] || typeof r[formId] !== 'object') {
              throw new Error('forms: Response Object."' + formId + '" value required as Object.');
            }

            formConnect('success', r[formId]);
          }
          catch (e) {
            // r is what JSON.parse() returned (null, for example), or the response text if it was not JSON
            if (r && typeof r === 'object' && typeof r.error !== 'undefined') {
              e.message = 'forms: ' + r.error;
            }

            formConnect('error', e);
          }
        },
        onError: function (r) {
          formConnect('error', r);
        }
      });
    },

    formsResponse: function (event) {
      var formsResponseId = this.initialElement.dataset.eHandlerId;
      console.log('formsResponse:', formsResponseId);
    },

    notification: function (event) {
      if (!this.initialElement || !this.liveElement) {
        throw new Error('notification: "data-e-handler-id" required.');
      }

      var _element = _dom(this.initialElement);
      var element = _dom(this.liveElement);

      var _type = _e.type(event);
      var _content;

      if (_type['Error']) {
        element.data('data-error', '');
        _content = event.message || 'Error.';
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
        delete this.liveElement.dataset.loading;
        delete this.liveElement.dataset.error;
        delete this.liveElement.dataset.success;

        if (event.loading) {
          element.data('data-loading', '');
          _content = event.loading || event.message || (_es ? 'Cargando…' : 'Loading…')
          this.success = _content;
        }
        else if (event.error) {
          element.data('data-error', '');
          _content = event.error || event.message || 'Error.';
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

        console.log('routesStart base:', this.config.base);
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
        _base = _routing.base(),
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
        var _found = false;

        for (var route in _e_routes_container) {
          if (_e_routes_container.hasOwnProperty(route)) {
            var _route = _e_routes_container[route];
            var _routePath = _route.initialElement.dataset.eHandlerRoute;

            if (_routePath && ctx.path === _routePath) {
              console.log('routes selected route:', _routePath);
              //console.log('routes route:', concatUri(_base, _routePath));

              if (!_found) { _found = _route; }
              if (_found.liveElement.parentNode !== _routesStart.config.scope && _found.liveElement.parentNode.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
                throw new Error('routes: "' + _routePath + '" route of "' + route + '" cannot be found on "' + _routesStartId + '" scope.');
              }
              continue;
            }

            if (_route.liveElement !== _routesStart.liveElement) {
              _dom(_route.liveElement).data('data-e-hidden-route', '');
              _route.unmount();
            }
          }
        }

        if (!_found) {
          throw new Error('routes: "' + ctx.path + '" route not found.');
        }

        _dom(_found.liveElement).data('data-e-hidden-route', 'no');
        _found.mount();
      });
    },

    signedInSession: function (event) {
      if (!event || typeof event !== 'object') {
        throw new Error('signedInSession: Entry event/data required as Object.');
      }

      if (typeof _sessStore === 'undefined') {
        throw new Error('signedInSession: Session store not found.');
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
        console.log('signedInCheck checking...');

        var session = lastSess('3 hours session', _required_sess_fields);
        session.token = _generic_token;

        console.log('signedInCheck session found:', session);
        console.log('signedInCheck origin id:', this.liveElement.dataset.eHandlerId);

        if (!_e_handlers.routesStart || !_e_handlers.routes) {
          throw new Error('signedInCheck: "routesStart" and "routes" handlers required.');
        }

        var _route = _e_handlers.routes[session.handler];
        if (!_route) {
          throw new Error('signedInCheck: "routes"."' + session.handler + '" handler not found.');
        }

        var _mounted;
        if (!_route.mounted) {
          console.info('signedInCheck: ' + session.handler + ': Not mounted:', _route);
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

    temporalShow: function (data) {
      console.log('temporalShow:', data);

      var
        _ref = _dom(this.liveElement),
        _original_text = this.initialElement.textContent;

      delay('temporalShow', function () {
        _ref.data('data-hidden', '');
        _ref.set('textContent', _original_text);
      });
    },

    signout: function (event) {
      console.log('signout...');
      try {
        var session = lastSess();
        session.del();
      }
      catch (e) {
        console.warn('signout:', e.message);
      }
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
            console.info('checkConnection:', true);
            _this.connect({ success: _es ? 'En línea.' : 'Online.' });
            return;
          }
          console.info('checkConnection:', false);
          _this.connect({ error: _es ? 'Sin conexión.' : 'Offline.' });
        }
      }

      delayInt('checkConnection', connCheckFn, 2500);
      _events(window).on('online', connCheckFn);
      _events(window).on('offline', connCheckFn);
    },

    textFromObject: function (data) {
      if (!data || typeof data !== 'object') {
        throw new Error('textFromObject: Entry data/event must be an Object.');
      }

      console.log('textFromObject:', data);

      var
        _ref = _dom(this.liveElement),
        _field = this.initialElement.dataset.eHandlerField,
        _text = (typeof data === 'string' ? data : (_field && typeof data[_field] === 'string' ? data[_field] : false));

      if (_text) {
        _ref.set('textContent', _text);
      }
    },

    listFromObjectsArray: function (event) {
      if (!_e.type(event)['Array']) {
        throw new Error('listFromObjectsArray: Entry data/event must be an Array.');
      }

      console.log('listFromObjectsArray:', event);

      var _fields = this.initialElement.dataset.eListFromObjectsArrayFields;
      if (_fields) {
        _fields = _fields.replace(/\s+/g, '').split(',');
      }

      if (!_fields.length) {
        throw new Error('listFromObjectsArray: Fields list must have comma separated values.');
      }

      for (var i = 0; i < event.length; i++) {
        if (!event[i] || typeof event[i] !== 'object') { continue; }

        var j = _fields.length, _collected = {}, _state = false;
        while (j--) {
          var _field = _fields[j];
          if (event[i][_field]) {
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
