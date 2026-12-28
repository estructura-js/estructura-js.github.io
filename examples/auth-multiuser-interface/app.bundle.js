// The handlers of the tickets. The data are made up on each visit, and nothing is saved
_events(document).ready(function () {
  'use strict';

  var _es = /^es\b/i.test(document.documentElement.lang);

  function random(limit) { return Math.floor(Math.random() * limit); }

  function timeText(date) {
    return date.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
  }

  // The current hour with a random minute of the given range
  function mockTime(fromMinute, toMinute) {
    var date = new Date();
    date.setMinutes(fromMinute + random(toMinute - fromMinute + 1));
    return timeText(date);
  }

  function mockTicket(id) {
    return {
      n: random(1e6),
      id: id,
      cost: random(11) || 0.5,
      start: mockTime(0, 20),
      end: mockTime(21, 59),
      note: (_es ? 'Nota ' : 'Note ') + random(100)
    };
  }

  // The titles also label the data in the narrow windows, where they are not in columns
  function ticketHTML(ticket) {
    var _titles = _es ? ['Costo', 'Inicio', 'Fin', 'Nota'] : ['Cost', 'Start', 'End', 'Note'];
    return '<li class="ticket"><span class="n">' + ticket.n + '</span><span class="id">' + ticket.id + '</span><span class="attached">' + ['cost', 'start', 'end', 'note'].map(function (field, i) {
      return '<span class="' + field + '" title="' + _titles[i] + '">' + ticket[field] + '</span>';
    }).join('') + '</span></li>';
  }

  function findTicket(list, id) {
    var _ids = list.querySelectorAll('.ticket .id');
    for (var i = 0; i < _ids.length; i++) {
      if (_ids[i].textContent === id) { return _ids[i].parentNode; }
    }
  }

  var _e_app_bundle_handlers = {
    ticket: function (data) {
      this.liveElement.value = typeof data === 'string' ? data : '';
    },

    createNewTicket: function (event) {
      event.preventDefault();
      this.connect(_e_app_bundle_handlers.ticket['ticketValue'].liveElement.value);
    },

    updateNewTicket: function () {
      this.connect(_e_app_bundle_handlers.ticket['ticketValue'].liveElement.value);
    },

    generateNewTicket: function (data) {
      if (typeof data !== 'string') {
        throw new Error('generateNewTicket: Entry data required as String.');
      }

      if (!navigator.onLine) {
        this.error = _es ? 'Sin conexión: no se puede generar el tique.' : 'Offline, cannot generate ticket.';
        return;
      }

      data = data.replace(/\s+/g, '');
      var _wrong = /[^a-zA-Z0-9_.-]+/.exec(data);
      if (_wrong) {
        this.error = (_es ? 'Caracteres no válidos en el ID del tique: ' : 'Wrong ticket ID characters: ') + _wrong[0];
        return;
      }

      if (data.length < 2) {
        this.error = _es ? 'El ID del tique debe tener al menos 2 caracteres.' : 'Ticket ID must have at least 2 characters.';
        return;
      }

      if (data.length > 128) {
        this.error = _es ? 'El ID del tique no debe superar los 128 caracteres.' : 'Ticket ID must not exceed 128 characters.';
        return;
      }

      // The message is for the notice
      var _ticket = mockTicket(data);
      _ticket.message = (_es ? 'Tique creado: ' : 'Ticket created: ') + data;
      this.success = _ticket;
    },

    updateExistentTicket: function (data) {
      if (typeof data !== 'string') {
        throw new Error('updateExistentTicket: Entry data required as String.');
      }

      if (!navigator.onLine) {
        this.error = _es ? 'Sin conexión: no se puede actualizar el tique.' : 'Offline, cannot update ticket.';
        return;
      }

      data = data.replace(/\s+/g, '');
      if (!data) {
        this.error = _es ? 'Escriba el ID del tique.' : 'Enter the ticket ID.';
        return;
      }

      var _ticket = findTicket(this.liveElement, data);
      if (!_ticket) {
        this.error = (_es ? 'No hay ningún tique con el ID: ' : 'There is no ticket with the ID: ') + data;
        return;
      }

      // The ticket ends now, and goes to the top of the list
      _ticket.querySelector('.end').textContent = timeText(new Date());
      this.liveElement.insertBefore(_ticket, this.liveElement.firstChild);
      this.success = { message: (_es ? 'Tique actualizado: ' : 'Ticket updated: ') + data };
    },

    ticketsReport: function () {
      var _costs = document.querySelectorAll('.tickets-list .ticket .cost'), _total = 0;
      for (var i = 0; i < _costs.length; i++) {
        _total += Number(_costs[i].textContent);
      }
      this.connect({ report: (_es ? 'Tiques: ' : 'Tickets: ') + _costs.length + ' · ' + (_es ? 'Costo total: ' : 'Total cost: ') + _total });
    },

    getTickets: function () {
      var _tickets = [];
      while (_tickets.length < 20) {
        _tickets.push(mockTicket('ID' + 'ABCDEFGHIJK'.charAt(random(11)) + random(1e7)));
      }
      this.success = _tickets;
    },

    generateExistentTicket: function (event) {
      if (!event || typeof event !== 'object') {
        throw new Error('generateExistentTicket: Entry data/event must be an object.');
      }

      this.liveElement.insertAdjacentHTML('afterbegin', ticketHTML(event));
    }
  };

  _handlers(_e_app_bundle_handlers).public('signedIn');
  _handlers('commons').start();
});
